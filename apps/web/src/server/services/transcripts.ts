import "server-only";
import { transcriptSegmentsSchema } from "@speaklyt/shared";
import type { TranscriptDTO } from "@/lib/api/types";
import { requireMeetingAccess } from "../authz";
import { prisma } from "../db";
import { iso } from "../dto";
import { ApiError } from "../http/errors";
import { parseJsonColumn } from "./mappers";

/** Internal: transcript DTO for an already-authorized meeting, or null. */
export async function loadTranscript(meetingId: string): Promise<TranscriptDTO | null> {
  const t = await prisma.transcript.findUnique({
    where: { meetingId },
    include: { meeting: { select: { audioDuration: true } } },
  });
  if (!t) return null;
  const meta = (t.processingMetadata ?? {}) as { model?: unknown; durationSeconds?: unknown };
  return {
    meetingId,
    language: t.language,
    fullText: t.fullText,
    segments: parseJsonColumn(transcriptSegmentsSchema, t.segments, [], `transcripts.segments(${meetingId})`),
    durationSeconds:
      t.meeting.audioDuration ?? (typeof meta.durationSeconds === "number" ? meta.durationSeconds : null),
    model: typeof meta.model === "string" ? meta.model : "unknown",
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
  };
}

export async function getTranscript(userId: string, meetingId: string): Promise<TranscriptDTO> {
  await requireMeetingAccess(userId, meetingId);
  const t = await loadTranscript(meetingId);
  if (!t) throw new ApiError("NOT_FOUND", "Transcript not found");
  return t;
}
