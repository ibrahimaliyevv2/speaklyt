import "server-only";
import type { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import {
  toProcessingErrorCode,
  type ActionItemSource,
  type ActionItemStatus,
  type MeetingStatus,
  type ProcessingStage,
} from "@speaklyt/shared";
import type { ActionItemDTO, MeetingSummaryDTO } from "@/lib/api/types";
import { asSummaryLanguage, asTranscriptionLanguage, iso, isoDateOnly, isoOrNull } from "../dto";

/** Parses a JSON column defensively: logs and returns `fallback` on mismatch. */
export function parseJsonColumn<T>(schema: z.ZodType<T>, value: unknown, fallback: T, label: string): T {
  if (value === null || value === undefined) return fallback;
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  console.warn(`[data] invalid JSON in ${label}: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  return fallback;
}

export const meetingSummaryInclude = {
  user: { select: { id: true, name: true } },
  transcript: { select: { id: true } },
  analysis: { select: { executiveSummary: true } },
  _count: { select: { actionItems: true } },
} satisfies Prisma.MeetingInclude;

export type MeetingWithSummary = Prisma.MeetingGetPayload<{ include: typeof meetingSummaryInclude }>;

export function toMeetingSummaryDTO(m: MeetingWithSummary, openActionItemCount: number): MeetingSummaryDTO {
  const summary = m.analysis?.executiveSummary ?? null;
  return {
    id: m.id,
    workspaceId: m.workspaceId,
    title: m.title,
    description: m.description,
    originalFileName: m.originalFileName,
    fileSize: m.fileSize,
    audioDuration: m.audioDuration,
    hasAudio: m.audioFilePath !== null,
    language: asTranscriptionLanguage(m.language),
    detectedLanguage: m.detectedLanguage,
    summaryLanguage: asSummaryLanguage(m.summaryLanguage),
    status: m.status as MeetingStatus,
    processingStage: (m.processingStage ?? null) as ProcessingStage | null,
    processingProgress: m.processingProgress,
    errorCode: toProcessingErrorCode(m.errorCode),
    errorMessage: m.errorMessage,
    hasTranscript: m.transcript !== null,
    hasAnalysis: m.analysis !== null,
    summaryPreview: summary ? (summary.length > 200 ? summary.slice(0, 200) : summary) : null,
    actionItemCount: m._count.actionItems,
    openActionItemCount,
    createdBy: { id: m.user.id, name: m.user.name },
    processedAt: isoOrNull(m.processedAt),
    createdAt: iso(m.createdAt),
    updatedAt: iso(m.updatedAt),
  };
}

export const actionItemInclude = {
  meeting: { select: { id: true, title: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.ActionItemInclude;

export type ActionItemWithRefs = Prisma.ActionItemGetPayload<{ include: typeof actionItemInclude }>;

export function toActionItemDTO(a: ActionItemWithRefs): ActionItemDTO {
  return {
    id: a.id,
    meeting: { id: a.meeting.id, title: a.meeting.title },
    workspaceId: a.workspaceId,
    title: a.title,
    description: a.description,
    assignee: a.assignee,
    dueDate: isoDateOnly(a.dueDate),
    dueDateText: a.dueDateText,
    status: a.status as ActionItemStatus,
    source: a.source as ActionItemSource,
    evidence: a.evidence,
    evidenceTimestamp: a.evidenceTimestamp,
    userModified: a.userModified,
    createdBy: a.createdBy ? { id: a.createdBy.id, name: a.createdBy.name } : null,
    completedAt: isoOrNull(a.completedAt),
    createdAt: iso(a.createdAt),
    updatedAt: iso(a.updatedAt),
  };
}

// ── Keyset cursor (created_at desc, id desc) ─────────────────────────────────
export interface Cursor {
  createdAt: Date;
  id: string;
}

export function encodeCursor(c: { createdAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ createdAt: c.createdAt.toISOString(), id: c.id })).toString("base64url");
}

/** Returns null for invalid cursors (caller → 400). */
export function decodeCursor(s: string): Cursor | null {
  try {
    const o = JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as { createdAt?: unknown; id?: unknown };
    if (typeof o.createdAt !== "string" || typeof o.id !== "string" || o.id.length > 64) return null;
    const d = new Date(o.createdAt);
    if (Number.isNaN(d.getTime())) return null;
    return { createdAt: d, id: o.id };
  } catch {
    return null;
  }
}

export function cursorWhere(c: Cursor) {
  return {
    OR: [{ createdAt: { lt: c.createdAt } }, { createdAt: c.createdAt, id: { lt: c.id } }],
  };
}
