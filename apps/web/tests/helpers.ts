import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { POST as registerPOST } from "@/app/api/auth/register/route";

export const BASE = "http://localhost:3000";

export interface ReqOptions {
  body?: unknown;
  rawBody?: BodyInit;
  cookie?: string;
  headers?: Record<string, string>;
  origin?: string | null;
  ip?: string;
}

export function randomIp(): string {
  const b = randomBytes(3);
  return `10.${b[0]}.${b[1]}.${b[2]}`;
}

export function makeReq(method: string, path: string, opts: ReqOptions = {}): NextRequest {
  const headers = new Headers(opts.headers);
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.origin !== null && method !== "GET") headers.set("origin", opts.origin ?? BASE);
  headers.set("x-forwarded-for", opts.ip ?? randomIp());
  let body: BodyInit | undefined = opts.rawBody;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers.set("content-type", "application/json");
  }
  return new NextRequest(`${BASE}${path}`, { method, headers, body, ...(body ? { duplex: "half" } : {}) } as never);
}

export const ctx = <P extends Record<string, string>>(params: P) => ({ params: Promise.resolve(params) });

export function setCookies(res: Response): string[] {
  return res.headers.getSetCookie();
}

/** "name=value" for a cookie set by the response, or null. */
export function cookieFrom(res: Response, name: string): string | null {
  for (const c of setCookies(res)) {
    const [pair] = c.split(";");
    if (pair!.startsWith(`${name}=`)) return pair!;
  }
  return null;
}

export function uniqueEmail(prefix = "user"): string {
  return `${prefix}-${randomBytes(6).toString("hex")}@test.local`;
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  cookie: string;
  workspaceId: string;
}

export async function registerTestUser(name = "Test User", password = "password123"): Promise<TestUser> {
  const email = uniqueEmail();
  const res = await registerPOST(makeReq("POST", "/api/auth/register", { body: { name, email, password } }));
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${await res.text()}`);
  const { user } = (await res.json()) as { user: { id: string } };
  const cookie = cookieFrom(res, "speaklyt_session")!;
  const ws = await prisma.workspace.findFirstOrThrow({ where: { ownerId: user.id } });
  return { id: user.id, email, password, cookie, workspaceId: ws.id };
}

export const SEGMENTS = [
  { id: 0, start: 0, end: 4.5, text: "Salam, bu gün büdcəni müzakirə edirik.", speaker: null },
  { id: 1, start: 4.5, end: 9, text: "We agreed to launch the beta on Friday.", speaker: null },
  { id: 2, start: 65, end: 70, text: "Привет, Ölkə və şəhər üzrə hesabat hazırdır.", speaker: null },
];

/** Inserts a meeting (optionally with transcript/analysis) directly. */
export async function createMeeting(
  user: { id: string; workspaceId: string },
  opts: {
    status?: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED" | "CANCELLED";
    title?: string;
    transcript?: boolean;
    analysis?: boolean;
    audioFilePath?: string | null;
    audioDuration?: number | null;
    language?: string;
    detectedLanguage?: string | null;
    createdAt?: Date;
    data?: Partial<Prisma.MeetingUncheckedCreateInput>;
  } = {},
) {
  const meeting = await prisma.meeting.create({
    data: {
      workspaceId: user.workspaceId,
      userId: user.id,
      title: opts.title ?? "Büdcə görüşü — Ə ə Ğ ğ İ ı Ş ş Ç ç Ö ö Ü ü",
      originalFileName: "meeting.mp3",
      audioFilePath: opts.audioFilePath === undefined ? null : opts.audioFilePath,
      audioMimeType: "audio/mpeg",
      audioDuration: opts.audioDuration === undefined ? 70 : opts.audioDuration,
      fileSize: 1234,
      language: opts.language ?? "az",
      detectedLanguage: opts.detectedLanguage === undefined ? "az" : opts.detectedLanguage,
      status: opts.status ?? "COMPLETED",
      processingStage: opts.status === "COMPLETED" || !opts.status ? "COMPLETED" : "QUEUED",
      processingProgress: opts.status === "COMPLETED" || !opts.status ? 100 : 0,
      processedAt: opts.status === "COMPLETED" || !opts.status ? new Date() : null,
      ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
      ...opts.data,
    },
  });
  if (opts.transcript) {
    await prisma.transcript.create({
      data: {
        meetingId: meeting.id,
        fullText: SEGMENTS.map((s) => s.text).join("\n"),
        segments: SEGMENTS,
        language: "az",
        processingMetadata: { model: "large-v3-turbo", durationSeconds: 70 },
      },
    });
  }
  if (opts.analysis) {
    await prisma.meetingAnalysis.create({
      data: {
        meetingId: meeting.id,
        outputLanguage: "az",
        executiveSummary: "Komanda büdcəni və beta buraxılışını müzakirə etdi.",
        detailedSummary: [{ heading: "Büdcə", content: "Ölkə və şəhər üzrə hesabat hazırdır." }],
        keyPoints: [{ point: "Hesabat hazırdır", evidence: "hesabat hazırdır", timestamp: 65 }],
        decisions: [
          { decision: "Beta cümə günü buraxılacaq", context: null, evidence: "We agreed to launch the beta on Friday.", timestamp: 4.5 },
        ],
        sentiment: { overall: "positive", score: 0.6, summary: "Müsbət", shifts: [] },
        objections: [],
        salesInsights: {
          purchaseIntent: { level: "medium", evidence: null },
          objections: [],
          pricingConcerns: [],
          unansweredQuestions: [],
          followUpOpportunities: [],
        },
        followUpSuggestions: [{ suggestion: "Hesabatı paylaşın", rationale: null }],
        generationMetadata: { model: "qwen3:4b" },
      },
    });
  }
  return meeting;
}

export async function addJob(
  meetingId: string,
  jobType: "TRANSCRIPTION" | "ANALYSIS",
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED",
  payload: Prisma.InputJsonValue = { language: "az", analyze: true, summaryLanguage: "same" },
) {
  return prisma.processingJob.create({ data: { meetingId, jobType, status, payload } });
}

/** Minimal valid 44-byte-header WAV with a few samples. */
export function tinyWav(samples = 8): Buffer {
  const data = Buffer.alloc(samples * 2);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** multipart/form-data body with fields first, then the file. */
export function multipart(
  fields: Record<string, string>,
  file?: { name: string; data: Buffer; type?: string },
): { body: Buffer; contentType: string } {
  const boundary = `----speaklyt${randomBytes(8).toString("hex")}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type ?? "application/octet-stream"}\r\n\r\n`,
      ),
      file.data,
      Buffer.from("\r\n"),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** Splits a buffer into a ReadableStream of small chunks (exercises boundary splitting). */
export function chunkedStream(buf: Buffer, chunkSize: number): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= buf.length) return controller.close();
      controller.enqueue(new Uint8Array(buf.subarray(offset, offset + chunkSize)));
      offset += chunkSize;
    },
  });
}
