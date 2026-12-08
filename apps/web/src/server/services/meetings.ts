import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { isTerminalMeetingStatus, toProcessingErrorCode, type JobType, type SummaryLanguage } from "@speaklyt/shared";
import type {
  ActiveJobDTO,
  MeetingDetailDTO,
  MeetingListFilters,
  MeetingStatusDTO,
  MeetingSummaryDTO,
  Paginated,
} from "@/lib/api/types";
import { getAccessibleWorkspaceIds, requireMeetingAccess } from "../authz";
import { prisma } from "../db";
import { asSummaryLanguage, asTranscriptionLanguage, iso } from "../dto";
import { ApiError, conflict } from "../http/errors";
import { deleteFilesBestEffort } from "../storage";
import { ACTIVE_JOB_STATUSES, enqueueJob, lockMeeting, type TranscriptionPayload } from "./jobs";
import {
  actionItemInclude,
  cursorWhere,
  decodeCursor,
  encodeCursor,
  meetingSummaryInclude,
  toActionItemDTO,
  toMeetingSummaryDTO,
  type MeetingWithSummary,
} from "./mappers";

export type { MeetingListFilters };

/** Open (OPEN + IN_PROGRESS) action item counts per meeting. */
async function openCounts(meetingIds: string[]): Promise<Map<string, number>> {
  if (meetingIds.length === 0) return new Map();
  const rows = await prisma.actionItem.groupBy({
    by: ["meetingId"],
    where: { meetingId: { in: meetingIds }, status: { in: ["OPEN", "IN_PROGRESS"] } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.meetingId, r._count._all]));
}

export async function toSummaries(meetings: MeetingWithSummary[]): Promise<MeetingSummaryDTO[]> {
  const counts = await openCounts(meetings.map((m) => m.id));
  return meetings.map((m) => toMeetingSummaryDTO(m, counts.get(m.id) ?? 0));
}

export async function listMeetings(userId: string, filters: MeetingListFilters): Promise<Paginated<MeetingSummaryDTO>> {
  const workspaceIds = await getAccessibleWorkspaceIds(userId);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const and: Prisma.MeetingWhereInput[] = [{ workspaceId: { in: workspaceIds } }];
  if (filters.q) {
    const q = filters.q;
    and.push({
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
        { originalFileName: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  if (filters.status?.length) and.push({ status: { in: filters.status } });
  if (filters.language) {
    and.push({
      OR: [{ detectedLanguage: filters.language }, { detectedLanguage: null, language: filters.language }],
    });
  }
  if (filters.cursor) {
    const c = decodeCursor(filters.cursor);
    if (!c) throw new ApiError("VALIDATION_ERROR", "Invalid cursor", { fieldErrors: { cursor: ["INVALID_CURSOR"] }, formErrors: [] });
    and.push(cursorWhere(c));
  }
  const rows = await prisma.meeting.findMany({
    where: { AND: and },
    include: meetingSummaryInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  return {
    items: await toSummaries(page),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

const detailInclude = {
  ...meetingSummaryInclude,
  jobs: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 5 },
  actionItems: { include: actionItemInclude, orderBy: [{ source: "asc" }, { createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.MeetingInclude;

type MeetingWithDetail = Prisma.MeetingGetPayload<{ include: typeof detailInclude }>;

function retryTarget(m: { transcript: unknown; jobs: { jobType: JobType }[] }): JobType {
  return m.transcript !== null && m.jobs[0]?.jobType === "ANALYSIS" ? "ANALYSIS" : "TRANSCRIPTION";
}

function toDetail(m: MeetingWithDetail): MeetingDetailDTO {
  const open = m.actionItems.filter((a) => a.status === "OPEN" || a.status === "IN_PROGRESS").length;
  const summary = toMeetingSummaryDTO(m, open);
  const active = m.jobs.find((j) => (ACTIVE_JOB_STATUSES as readonly string[]).includes(j.status));
  const activeJob: ActiveJobDTO | null = active
    ? {
        id: active.id,
        jobType: active.jobType,
        status: active.status as ActiveJobDTO["status"],
        cancelRequested: active.cancelRequested,
        attempts: active.attempts,
        maxAttempts: active.maxAttempts,
      }
    : null;
  const failedOrCancelled = m.status === "FAILED" || m.status === "CANCELLED";
  return {
    ...summary,
    audioMimeType: m.audioMimeType,
    activeJob,
    lastJobType: m.jobs[0]?.jobType ?? null,
    canCancel: activeJob !== null && !activeJob.cancelRequested,
    canRetry: failedOrCancelled && activeJob === null && (retryTarget(m) === "ANALYSIS" || summary.hasAudio),
    canReanalyze: summary.hasTranscript && activeJob === null,
    actionItems: m.actionItems.map(toActionItemDTO),
  };
}

async function loadDetail(meetingId: string): Promise<MeetingDetailDTO> {
  const m = await prisma.meeting.findUnique({ where: { id: meetingId }, include: detailInclude });
  if (!m) throw new ApiError("NOT_FOUND", "Meeting not found");
  return toDetail(m);
}

export async function getMeetingDetail(userId: string, meetingId: string): Promise<MeetingDetailDTO> {
  await requireMeetingAccess(userId, meetingId);
  return loadDetail(meetingId);
}

/** Internal (already authorized). */
export const getMeetingDetailUnchecked = loadDetail;

async function loadStatus(meetingId: string): Promise<MeetingStatusDTO> {
  const m = await prisma.meeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      status: true,
      processingStage: true,
      processingProgress: true,
      errorCode: true,
      errorMessage: true,
      updatedAt: true,
      transcript: { select: { id: true } },
      analysis: { select: { id: true } },
      jobs: { where: { status: { in: [...ACTIVE_JOB_STATUSES] } }, select: { cancelRequested: true }, take: 1 },
    },
  });
  if (!m) throw new ApiError("NOT_FOUND", "Meeting not found");
  return {
    id: m.id,
    status: m.status,
    stage: m.processingStage ?? null,
    progress: m.processingProgress,
    errorCode: toProcessingErrorCode(m.errorCode),
    errorMessage: m.errorMessage,
    cancelRequested: m.jobs[0]?.cancelRequested ?? false,
    hasTranscript: m.transcript !== null,
    hasAnalysis: m.analysis !== null,
    updatedAt: iso(m.updatedAt),
  };
}

export async function getMeetingStatus(userId: string, meetingId: string): Promise<MeetingStatusDTO> {
  await requireMeetingAccess(userId, meetingId);
  return loadStatus(meetingId);
}

export async function updateMeeting(
  userId: string,
  meetingId: string,
  input: { title?: string; description?: string | null },
): Promise<MeetingDetailDTO> {
  await requireMeetingAccess(userId, meetingId);
  const data: Prisma.MeetingUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.description !== undefined) data.description = input.description;
  await prisma.meeting.update({ where: { id: meetingId }, data });
  return loadDetail(meetingId);
}

export async function deleteMeeting(userId: string, meetingId: string): Promise<void> {
  const meeting = await requireMeetingAccess(userId, meetingId);
  await prisma.$transaction(async (tx) => {
    await tx.processingJob.updateMany({
      where: { meetingId, status: { in: [...ACTIVE_JOB_STATUSES] } },
      data: { cancelRequested: true },
    });
    await tx.meeting.deleteMany({ where: { id: meetingId } });
  });
  await deleteFilesBestEffort([meeting.audioFilePath]);
}

export async function cancelMeetingProcessing(userId: string, meetingId: string): Promise<MeetingStatusDTO> {
  await requireMeetingAccess(userId, meetingId);
  await prisma.$transaction(async (tx) => {
    await lockMeeting(tx, meetingId);
    const job = await tx.processingJob.findFirst({
      where: { meetingId, status: { in: [...ACTIVE_JOB_STATUSES] } },
      orderBy: { createdAt: "desc" },
    });
    if (!job || job.cancelRequested) throw conflict("NOT_CANCELLABLE", "Nothing to cancel");
    if (job.status === "PENDING") {
      const res = await tx.processingJob.updateMany({
        where: { id: job.id, status: "PENDING" },
        data: { status: "CANCELLED", completedAt: new Date() },
      });
      if (res.count === 1) {
        await tx.meeting.update({ where: { id: meetingId }, data: { status: "CANCELLED" } });
        return;
      }
    }
    // RUNNING (or claimed in the meantime): ask the worker to stop.
    const res = await tx.processingJob.updateMany({
      where: { id: job.id, status: "RUNNING" },
      data: { cancelRequested: true },
    });
    if (res.count === 0) throw conflict("NOT_CANCELLABLE", "Nothing to cancel");
  });
  return loadStatus(meetingId);
}

const RETRYABLE = new Set(["FAILED", "CANCELLED"]);

export async function retryMeeting(userId: string, meetingId: string): Promise<MeetingDetailDTO> {
  await requireMeetingAccess(userId, meetingId);
  await prisma.$transaction(async (tx) => {
    await lockMeeting(tx, meetingId);
    const m = await tx.meeting.findUniqueOrThrow({
      where: { id: meetingId },
      include: {
        transcript: { select: { id: true } },
        user: { select: { autoAnalyze: true } },
        jobs: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      },
    });
    const hasActive = m.jobs.some((j) => (ACTIVE_JOB_STATUSES as readonly string[]).includes(j.status));
    if (!RETRYABLE.has(m.status) || hasActive) throw conflict("NOT_RETRYABLE", "Meeting cannot be retried");
    const target = retryTarget(m);
    const summaryLanguage = asSummaryLanguage(m.summaryLanguage);
    await tx.meeting.update({
      where: { id: meetingId },
      data: { status: "QUEUED", processingStage: "QUEUED", processingProgress: 0, errorCode: null, errorMessage: null },
    });
    if (target === "ANALYSIS") {
      await enqueueJob(tx, meetingId, "ANALYSIS", { summaryLanguage });
      return;
    }
    if (!m.audioFilePath) throw conflict("AUDIO_UNAVAILABLE", "Audio file is no longer available");
    const lastTx = m.jobs.find((j) => j.jobType === "TRANSCRIPTION");
    const prev = (lastTx?.payload ?? {}) as Partial<TranscriptionPayload>;
    const payload: TranscriptionPayload = {
      language: asTranscriptionLanguage(typeof prev.language === "string" ? prev.language : m.language),
      analyze: typeof prev.analyze === "boolean" ? prev.analyze : m.user.autoAnalyze,
      summaryLanguage,
    };
    await enqueueJob(tx, meetingId, "TRANSCRIPTION", payload);
  });
  return loadDetail(meetingId);
}

export async function reanalyzeMeeting(
  userId: string,
  meetingId: string,
  summaryLanguage: SummaryLanguage,
): Promise<MeetingDetailDTO> {
  await requireMeetingAccess(userId, meetingId);
  await prisma.$transaction(async (tx) => {
    await lockMeeting(tx, meetingId);
    const m = await tx.meeting.findUniqueOrThrow({
      where: { id: meetingId },
      include: {
        transcript: { select: { id: true } },
        jobs: { where: { status: { in: [...ACTIVE_JOB_STATUSES] } }, select: { id: true }, take: 1 },
      },
    });
    if (!m.transcript) throw conflict("NO_TRANSCRIPT", "Meeting has no transcript");
    if (m.jobs.length > 0 || !isTerminalMeetingStatus(m.status)) throw conflict("JOB_ACTIVE", "A job is already active");
    await tx.meeting.update({
      where: { id: meetingId },
      data: {
        summaryLanguage,
        status: "QUEUED",
        processingStage: "QUEUED",
        processingProgress: 0,
        errorCode: null,
        errorMessage: null,
      },
    });
    await enqueueJob(tx, meetingId, "ANALYSIS", { summaryLanguage });
  });
  return loadDetail(meetingId);
}
