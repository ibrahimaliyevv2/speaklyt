import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  extensionOf,
  isAllowedAudioExtension,
  SUMMARY_LANGUAGES,
  TRANSCRIPTION_LANGUAGES,
  type AudioExtension,
} from "@speaklyt/shared";
import type { MeetingDetailDTO } from "@/lib/api/types";
import { getPersonalWorkspaceId, requireWorkspaceAccess } from "../authz";
import { prisma } from "../db";
import { asSummaryLanguage, asTranscriptionLanguage } from "../dto";
import { env } from "../env";
import { ApiError } from "../http/errors";
import { validationError } from "../http/parse";
import { getStorage, type TempUpload } from "../storage";
import { CANONICAL_MIME, MAGIC_BYTES_NEEDED, matchesMagicBytes } from "../uploads/magic";
import { getBoundary, MultipartError, parseMultipart } from "../uploads/multipart";
import { nullableText, trimmed } from "../validation/common";
import { enqueueJob } from "./jobs";
import { getMeetingDetailUnchecked } from "./meetings";

/** Multipart overhead tolerated on top of MAX_UPLOAD_SIZE for the Content-Length pre-check. */
const FORM_OVERHEAD_BYTES = 64 * 1024;

export const uploadFieldsSchema = z.object({
  title: trimmed(1, 200),
  description: nullableText(2000).optional(),
  language: z.enum(TRANSCRIPTION_LANGUAGES).optional(),
  summaryLanguage: z.enum(SUMMARY_LANGUAGES).optional(),
  analyze: z.enum(["true", "false"]).optional(),
  workspaceId: z.string().trim().min(1).max(64).optional(),
});

const KNOWN_FIELDS = new Set(["title", "description", "language", "summaryLanguage", "analyze", "workspaceId"]);

function unsupported(message: string) {
  return new ApiError("UNSUPPORTED_MEDIA_TYPE", message);
}

function tooLarge() {
  return new ApiError("PAYLOAD_TOO_LARGE", `File exceeds the maximum upload size of ${env.MAX_UPLOAD_SIZE} bytes`);
}

function badRequest(field: string, code: string, message: string) {
  return new ApiError("VALIDATION_ERROR", message, { fieldErrors: { [field]: [code] }, formErrors: [] });
}

/** Streams a multipart upload to storage, validates it and enqueues TRANSCRIPTION. */
export async function createMeetingFromUpload(userId: string, request: Request): Promise<MeetingDetailDTO> {
  const boundary = getBoundary(request.headers.get("content-type"));
  if (!boundary) throw unsupported("Expected multipart/form-data");
  const maxBytes = env.MAX_UPLOAD_SIZE;
  const contentLength = Number(request.headers.get("content-length") ?? NaN);
  if (Number.isFinite(contentLength) && contentLength > maxBytes + FORM_OVERHEAD_BYTES) throw tooLarge();
  if (!request.body) throw badRequest("file", "REQUIRED", "Missing file");

  const fields: Record<string, string> = {};
  let fileSeen = false;
  let fileName = "";
  let ext: AudioExtension | null = null;
  let temp: TempUpload | null = null;
  let head = Buffer.alloc(0);
  let sniffed = false;
  let size = 0;
  let validated: z.infer<typeof uploadFieldsSchema> | null = null;

  const sniff = () => {
    if (sniffed) return;
    sniffed = true;
    if (!matchesMagicBytes(ext!, head)) throw unsupported("File content does not match its audio type");
  };

  try {
    await parseMultipart(request.body, boundary, {
      onField(name, value) {
        if (fileSeen) return; // fields must precede the file; ignore trailing ones
        if (KNOWN_FIELDS.has(name)) fields[name] = value;
      },
      async onFileStart(part) {
        if (part.name !== "file") return;
        if (fileSeen) throw badRequest("file", "MULTIPLE_FILES", "Exactly one file is allowed");
        fileSeen = true;
        const parsed = uploadFieldsSchema.safeParse(fields);
        if (!parsed.success) throw validationError(parsed.error);
        validated = parsed.data;
        fileName = part.filename.split(/[\\/]/).pop()!.trim().slice(0, 255);
        if (!fileName || !isAllowedAudioExtension(fileName)) throw unsupported("Unsupported file type");
        ext = extensionOf(fileName) as AudioExtension;
        temp = await getStorage().beginUpload();
      },
      async onFileData(chunk) {
        if (!temp) return; // non-"file" file parts are ignored
        size += chunk.byteLength;
        if (size > maxBytes) throw tooLarge();
        if (!sniffed) {
          head = Buffer.concat([head, chunk.subarray(0, MAGIC_BYTES_NEEDED - head.length)]);
          if (head.length >= MAGIC_BYTES_NEEDED) sniff();
        }
        await temp.write(chunk);
      },
      onFileEnd() {
        if (temp && size > 0) sniff();
      },
    });

    if (!fileSeen || !temp) {
      if (!validated) {
        const parsed = uploadFieldsSchema.safeParse(fields);
        if (!parsed.success) throw validationError(parsed.error);
      }
      throw badRequest("file", "REQUIRED", "Missing file");
    }
    if (size === 0) throw badRequest("file", "EMPTY", "File is empty");
    const input = validated!;

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const workspaceId = input.workspaceId ?? (await getPersonalWorkspaceId(userId));
    if (input.workspaceId) await requireWorkspaceAccess(userId, input.workspaceId);

    const meetingId = randomUUID().replace(/-/g, "");
    const key = `${workspaceId}/${meetingId}.${ext}`;
    const language = input.language ?? asTranscriptionLanguage(user.defaultTranscriptionLanguage);
    const summaryLanguage = input.summaryLanguage ?? asSummaryLanguage(user.defaultSummaryLanguage);
    const analyze = input.analyze !== undefined ? input.analyze === "true" : user.autoAnalyze;

    await (temp as TempUpload).commit(key);
    try {
      await prisma.$transaction(async (tx) => {
        await tx.meeting.create({
          data: {
            id: meetingId,
            workspaceId,
            userId,
            title: input.title,
            description: input.description ?? null,
            originalFileName: fileName,
            audioFilePath: key,
            audioMimeType: CANONICAL_MIME[ext!],
            fileSize: size,
            language,
            summaryLanguage,
            status: "QUEUED",
            processingStage: "QUEUED",
            processingProgress: 0,
          },
        });
        await enqueueJob(tx, meetingId, "TRANSCRIPTION", { language, analyze, summaryLanguage });
      });
    } catch (e) {
      await getStorage().delete(key).catch(() => {});
      throw e;
    }
    temp = null;
    return getMeetingDetailUnchecked(meetingId);
  } catch (e) {
    if (temp) await (temp as TempUpload).discard();
    if (e instanceof MultipartError) throw new ApiError("VALIDATION_ERROR", `Malformed upload: ${e.message}`, { fieldErrors: {}, formErrors: ["MALFORMED_MULTIPART"] });
    throw e;
  }
}
