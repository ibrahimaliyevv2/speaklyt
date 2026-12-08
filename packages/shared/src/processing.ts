/** Mirrors the Prisma enums in apps/web/prisma/schema.prisma. */
export const MEETING_STATUSES = ["QUEUED", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

/** Real pipeline stages, in order. "UPLOADING" exists only in the browser. */
export const PROCESSING_STAGES = [
  "QUEUED",
  "PREPARING_AUDIO",
  "TRANSCRIBING",
  "ANALYZING",
  "GENERATING_INSIGHTS",
  "COMPLETED",
] as const;
export type ProcessingStage = (typeof PROCESSING_STAGES)[number];
export type ClientProcessingStage = "UPLOADING" | ProcessingStage;

export const JOB_TYPES = ["TRANSCRIPTION", "ANALYSIS"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = ["PENDING", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const ACTION_ITEM_STATUSES = ["OPEN", "IN_PROGRESS", "DONE"] as const;
export type ActionItemStatus = (typeof ACTION_ITEM_STATUSES)[number];

export const ACTION_ITEM_SOURCES = ["AI", "MANUAL"] as const;
export type ActionItemSource = (typeof ACTION_ITEM_SOURCES)[number];

/** Stable codes written to meetings.error_code / processing_jobs.error_code. */
export const PROCESSING_ERROR_CODES = [
  "AUDIO_MISSING",
  "AUDIO_DECODE_FAILED",
  "AUDIO_EMPTY",
  "STT_FAILED",
  "STT_MODEL_UNAVAILABLE",
  "LLM_UNAVAILABLE",
  "LLM_MODEL_MISSING",
  "LLM_INVALID_OUTPUT",
  "ANALYSIS_FAILED",
  "PROCESSING_TIMEOUT",
  "INTERNAL",
] as const;
export type ProcessingErrorCode = (typeof PROCESSING_ERROR_CODES)[number];

export function toProcessingErrorCode(value: string | null | undefined): ProcessingErrorCode | null {
  if (value == null) return null;
  return (PROCESSING_ERROR_CODES as readonly string[]).includes(value) ? (value as ProcessingErrorCode) : "INTERNAL";
}

export function isTerminalMeetingStatus(status: MeetingStatus): boolean {
  return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
}
