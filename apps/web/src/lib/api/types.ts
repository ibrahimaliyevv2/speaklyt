// Shared API DTOs — the contract in docs/API.md §2. Used by route handlers,
// server services and client components. Dates are ISO strings.
import type { MeetingStatus, ProcessingStage, JobType, JobStatus, ActionItemStatus, ActionItemSource,
  TranscriptionLanguage, SummaryLanguage, UiLocale, TranscriptSegment, DetailedSummarySection, KeyPoint,
  Decision, Sentiment, Objection, SalesInsights, FollowUpSuggestion, ProcessingErrorCode } from "@speaklyt/shared";
import type { SENTIMENT_LEVELS } from "@speaklyt/shared";

export type ISODateTime = string;
export type ISODate = string;
export interface Paginated<T> { items: T[]; nextCursor: string | null }
export interface UserRef { id: string; name: string }
export interface MeetingRef { id: string; title: string }

export interface UserDTO {
  id: string; name: string; email: string; avatarUrl: string | null; locale: UiLocale; createdAt: ISODateTime;
}
export interface WorkspaceDTO { id: string; name: string; role: "OWNER" | "ADMIN" | "MEMBER"; isPersonal: boolean }
export interface MeDTO { user: UserDTO; workspaces: WorkspaceDTO[]; preferences: PreferencesDTO }

export interface MeetingSummaryDTO {
  id: string; workspaceId: string; title: string; description: string | null;
  originalFileName: string; fileSize: number; audioDuration: number | null; hasAudio: boolean;
  language: TranscriptionLanguage; detectedLanguage: string | null; summaryLanguage: SummaryLanguage;
  status: MeetingStatus; processingStage: ProcessingStage | null; processingProgress: number;
  errorCode: ProcessingErrorCode | null; errorMessage: string | null;
  hasTranscript: boolean; hasAnalysis: boolean;
  summaryPreview: string | null;          // first 200 chars of executiveSummary
  actionItemCount: number; openActionItemCount: number; // open = OPEN + IN_PROGRESS
  createdBy: UserRef; processedAt: ISODateTime | null; createdAt: ISODateTime; updatedAt: ISODateTime;
}
export interface ActiveJobDTO {
  id: string; jobType: JobType; status: Extract<JobStatus, "PENDING" | "RUNNING">;
  cancelRequested: boolean; attempts: number; maxAttempts: number;
}
export interface MeetingDetailDTO extends MeetingSummaryDTO {
  audioMimeType: string;
  activeJob: ActiveJobDTO | null;
  lastJobType: JobType | null;
  canCancel: boolean;     // activeJob != null && !activeJob.cancelRequested
  canRetry: boolean;      // status FAILED|CANCELLED and (retry target is ANALYSIS or hasAudio)
  canReanalyze: boolean;  // hasTranscript && activeJob == null
  actionItems: ActionItemDTO[]; // all items of this meeting, AI first then by createdAt
}
export interface MeetingStatusDTO {
  id: string; status: MeetingStatus; stage: ProcessingStage | null; progress: number;
  errorCode: ProcessingErrorCode | null; errorMessage: string | null;
  cancelRequested: boolean; hasTranscript: boolean; hasAnalysis: boolean; updatedAt: ISODateTime;
}
export interface TranscriptDTO {
  meetingId: string; language: string; fullText: string; segments: TranscriptSegment[];
  durationSeconds: number | null; model: string; createdAt: ISODateTime; updatedAt: ISODateTime;
}
export interface AnalysisDTO {
  meetingId: string; outputLanguage: string; executiveSummary: string | null;
  detailedSummary: DetailedSummarySection[]; keyPoints: KeyPoint[]; decisions: Decision[];
  sentiment: Sentiment | null; objections: Objection[]; salesInsights: SalesInsights | null;
  followUpSuggestions: FollowUpSuggestion[];
  model: string; generatedAt: ISODateTime; // = meeting_analyses.updated_at
}
export interface ActionItemDTO {
  id: string; meeting: MeetingRef; workspaceId: string; title: string; description: string | null;
  assignee: string | null; dueDate: ISODate | null; dueDateText: string | null;
  status: ActionItemStatus; source: ActionItemSource; evidence: string | null; evidenceTimestamp: number | null;
  userModified: boolean; createdBy: UserRef | null; completedAt: ISODateTime | null;
  createdAt: ISODateTime; updatedAt: ISODateTime;
}
export interface CountByKey<K extends string = string> { key: K; count: number }
export interface InsightDTO {
  type: "decision" | "keyPoint"; text: string; timestamp: number | null; meeting: MeetingRef; createdAt: ISODateTime;
}
export interface DashboardDTO {
  totals: { meetings: number; recordedSeconds: number; processedMeetings: number; pendingActionItems: number };
  recentMeetings: MeetingSummaryDTO[];                                    // 5 newest
  activity: { date: ISODate; meetings: number; recordedSeconds: number }[]; // exactly 30 days, oldest first, zero-filled
  languageDistribution: CountByKey[];  // key = detectedLanguage ?? language ("auto" → "unknown"), desc by count
  recentInsights: InsightDTO[];        // ≤10 from newest analyses: decisions first, then key points
}
export type AnalyticsRange = "7d" | "30d" | "90d" | "365d";
export interface AnalyticsDTO {
  range: AnalyticsRange; from: ISODateTime; to: ISODateTime;
  bucket: "day" | "week" | "month";   // 7d,30d → day; 90d → week (Mon); 365d → month
  totals: {
    meetings: number; recordedSeconds: number; avgDurationSeconds: number | null;
    processedMeetings: number; failedMeetings: number; avgProcessingSeconds: number | null; // processedAt - createdAt
    actionItemsCreated: number; actionItemsCompleted: number; completionRate: number | null; // 0..1
    decisions: number; salesMeetings: number;
  };
  series: { bucketStart: ISODate; meetings: number; recordedSeconds: number; actionItemsCreated: number; actionItemsCompleted: number }[]; // zero-filled
  languageDistribution: CountByKey[];
  sentimentDistribution: CountByKey<(typeof SENTIMENT_LEVELS)[number]>[];
  actionItemsByStatus: CountByKey<ActionItemStatus>[];
  actionItemsBySource: CountByKey<ActionItemSource>[];
}
export interface PreferencesDTO {
  locale: UiLocale; defaultTranscriptionLanguage: TranscriptionLanguage; defaultSummaryLanguage: SummaryLanguage;
  autoAnalyze: boolean; retentionDays: number | null; deleteAudioAfterProcessing: boolean;
}
export interface SystemStatusDTO {
  worker: "online" | "offline"; workerId: string | null; version: string | null; currentJobId: string | null;
  stt: { model: string; azModel: string | null; device: string; computeType: string; loaded: boolean } | null;
  llm: { model: string | null; status: "available" | "model_missing" | "unreachable" | "unknown" };
  queue: { pending: number; running: number };
  maxUploadBytes: number; checkedAt: ISODateTime;
}

// ── Filters & request bodies (docs/API.md §4–§8) ────────────────────────────
import type { LanguageCode } from "@speaklyt/shared";

export interface MeetingListFilters {
  q?: string; status?: MeetingStatus[]; language?: LanguageCode; cursor?: string; limit?: number;
}
export interface ActionItemListFilters {
  q?: string; status?: ActionItemStatus[]; meetingId?: string; source?: ActionItemSource; cursor?: string; limit?: number;
}
export interface UpdateMeetingBody { title?: string; description?: string | null }
export interface ReanalyzeBody { summaryLanguage: SummaryLanguage }
export interface CreateActionItemBody {
  meetingId: string; title: string; description?: string | null;
  assignee?: string | null; dueDate?: ISODate | null; status?: ActionItemStatus;
}
export interface UpdateActionItemBody {
  title?: string; description?: string | null; assignee?: string | null; dueDate?: ISODate | null; status?: ActionItemStatus;
}
export type UpdatePreferencesBody = Partial<PreferencesDTO>;
export interface UpdateProfileBody { name?: string; email?: string; avatarUrl?: string | null }
export interface ChangePasswordBody { currentPassword: string; newPassword: string }
export interface DeleteAccountBody { password: string }
export interface RegisterBody { name: string; email: string; password: string }
export interface LoginBody { email: string; password: string }

export type ApiErrorCode =
  | "VALIDATION_ERROR" | "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE" | "RATE_LIMITED" | "INTERNAL" | "SERVICE_UNAVAILABLE";
export interface ApiErrorBody { error: { code: ApiErrorCode; message: string; details?: unknown } }
