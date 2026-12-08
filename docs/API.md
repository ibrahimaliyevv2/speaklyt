# Speaklyt — REST API contract

Base path `/api`. All bodies JSON (`Content-Type: application/json`) unless stated. Implemented as Next.js route handlers in `apps/web/src/app/api/**/route.ts` that only: authenticate → validate (zod) → call a service in `src/server/services/*` → respond.

**Shared types** (`*DTO`, request bodies, error codes) live in `apps/web/src/lib/api/types.ts`; backend services and frontend hooks import the same definitions. Enum/literal types come from `@speaklyt/shared`.

---

## 1. Conventions

### 1.1 Auth
- Session cookie `speaklyt_session` (see ARCHITECTURE §6). "Auth: user" = valid session required, else `401 UNAUTHORIZED`.
- Mutating methods (`POST|PATCH|PUT|DELETE`) must pass the same-origin check (`Origin` == origin of `APP_URL`, or `Sec-Fetch-Site: same-origin` when `Origin` absent), else `403 FORBIDDEN`. Applies to auth endpoints too.
- Resources outside the user's workspaces → `404 NOT_FOUND` (identical to non-existent).

### 1.2 Error envelope
```ts
type ApiErrorCode =
  | "VALIDATION_ERROR"       // 400 (also malformed JSON)
  | "UNAUTHORIZED"           // 401 (no/expired session; bad login credentials on /auth/login only)
  | "FORBIDDEN"              // 403 (CSRF/origin check failed only)
  | "NOT_FOUND"              // 404
  | "CONFLICT"               // 409 (state does not allow the action, duplicate email)
  | "PAYLOAD_TOO_LARGE"      // 413
  | "UNSUPPORTED_MEDIA_TYPE" // 415
  | "RATE_LIMITED"           // 429 (+ Retry-After header, seconds)
  | "INTERNAL"               // 500
  | "SERVICE_UNAVAILABLE";   // 503
interface ApiErrorBody { error: { code: ApiErrorCode; message: string; details?: unknown } }
```
- `VALIDATION_ERROR.details` = `{ fieldErrors: Record<string, string[]>; formErrors: string[] }` (zod `flattenError`).
- `RATE_LIMITED.details` = `{ retryAfterSeconds: number }`.
- `CONFLICT.details` may carry `{ reason: string }` (machine-readable, listed per endpoint).
- `message` is English, for logs/fallback; the UI shows localized text keyed by `code` (+ `details.reason`).

### 1.3 Pagination
Cursor-based, newest first: `?cursor=<opaque>&limit=<1..100, default 20>`. Response `Paginated<T> = { items: T[]; nextCursor: string | null }`. Cursor = base64url of `{ createdAt, id }` (keyset on `(created_at desc, id desc)`); invalid cursor → 400.

### 1.4 Formats
- Timestamps: ISO 8601 UTC strings (`"2026-11-21T10:15:00.000Z"`), type `ISODateTime = string`.
- Calendar dates (`dueDate`, activity days): `"YYYY-MM-DD"`, type `ISODate = string`. Day buckets are **UTC**.
- Durations in seconds (number). Sizes in bytes.
- Empty optional strings in requests are normalized to `null`. Strings are trimmed.

### 1.5 Status codes
200 OK, 201 Created (POST creating a resource), 204 No Content (DELETE, logout), 206 Partial Content (audio Range).

### 1.6 Processing error codes
`meetings.error_code` stores a stable code and `meetings.error_message` a user-safe English message (both written by the worker). DTOs expose `errorCode` and `errorMessage`. UI translates `errorCode` via `app.json` → `processingErrors.<code>`.
```ts
type ProcessingErrorCode = "AUDIO_MISSING" | "AUDIO_DECODE_FAILED" | "AUDIO_EMPTY" | "STT_FAILED" | "STT_MODEL_UNAVAILABLE"
  | "LLM_UNAVAILABLE" | "LLM_MODEL_MISSING" | "LLM_INVALID_OUTPUT" | "ANALYSIS_FAILED" | "PROCESSING_TIMEOUT" | "INTERNAL";
```
Unknown stored values are reported as `"INTERNAL"`.

---

## 2. Shared types (`apps/web/src/lib/api/types.ts`)

```ts
import type { MeetingStatus, ProcessingStage, JobType, JobStatus, ActionItemStatus, ActionItemSource,
  TranscriptionLanguage, SummaryLanguage, UiLocale, TranscriptSegment, DetailedSummarySection, KeyPoint,
  Decision, Sentiment, Objection, SalesInsights, FollowUpSuggestion, SENTIMENT_LEVELS } from "@speaklyt/shared";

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
```
`unknown` llm status = worker offline. Filter types (`MeetingListFilters`, `ActionItemListFilters`) and request bodies below are exported from the same file (zod schemas for them live in `src/server/validation/*` or alongside services; their `z.infer` must equal these types).

---

## 3. Auth

### POST /api/auth/register — public
Body `{ name: string (1..100), email: string (email, ≤254, lowercased), password: string (8..128) }`
→ **201** `{ user: UserDTO }` + session cookie. Creates user (locale from current resolved locale), personal workspace + OWNER membership in one txn.
Errors: 400, 409 `CONFLICT` (`reason:"EMAIL_TAKEN"`), 429.

### POST /api/auth/login — public
Body `{ email: string, password: string (1..128) }` → **200** `{ user: UserDTO }` + cookie.
Errors: 400, 401 (`"Invalid email or password"`, same for unknown email), 429.

### POST /api/auth/logout — user (no error if already signed out)
→ **204**; deletes session row, clears cookie.

### GET /api/auth/me — user
→ **200** `MeDTO`. Errors: 401.

---

## 4. Meetings

### GET /api/meetings — user
Query:
| Param | Type | Notes |
|---|---|---|
| q | string ≤200 | Case-insensitive match on title, description, original_file_name |
| status | `MeetingStatus` | optional; may repeat (`status=QUEUED&status=PROCESSING`) |
| language | `"az"\|"en"\|"tr"\|"ru"` | matches `detected_language`, else `language` |
| cursor, limit | | §1.3 |
→ **200** `Paginated<MeetingSummaryDTO>` across all accessible workspaces.

### POST /api/meetings — user, rate limit `upload`
`multipart/form-data`, streamed to disk (never buffered whole). Clients **must append text fields before `file`**.
| Field | Type | Required |
|---|---|---|
| title | string 1..200 | yes (UI defaults to filename without extension) |
| description | string ≤2000 | no |
| language | `TranscriptionLanguage` | no, default user `defaultTranscriptionLanguage` |
| summaryLanguage | `SummaryLanguage` | no, default user `defaultSummaryLanguage` |
| analyze | `"true"\|"false"` | no, default user `autoAnalyze` |
| workspaceId | string | no, default personal workspace (must be member, else 404) |
| file | binary | yes, exactly one; ext mp3/wav/m4a/webm |
→ **201** `MeetingDetailDTO` (status `QUEUED`). Side effects: file at `<workspaceId>/<meetingId>.<ext>`, TRANSCRIPTION job + `pg_notify`.
Errors: 400 (missing file/fields, empty file), 413 (`Content-Length` or streamed bytes > `MAX_UPLOAD_SIZE`; partial file deleted), 415 (extension or magic bytes not an allowed audio type; also non-multipart request), 429. Any failure removes the tmp file.

### GET /api/meetings/:id — user
→ **200** `MeetingDetailDTO`. Errors: 404.

### PATCH /api/meetings/:id — user
Body (≥1 field) `{ title?: string (1..200); description?: string | null (≤2000) }` → **200** `MeetingDetailDTO`. Errors: 400, 404.

### DELETE /api/meetings/:id — user
→ **204**. Sets `cancel_requested` on any active job, deletes audio file, deletes meeting (cascade). Errors: 404.

### GET /api/meetings/:id/status — user (polled every 2 s)
→ **200** `MeetingStatusDTO`. Response header `Cache-Control: no-store`. Errors: 404. Counts toward the general limit (30 req/min per polled meeting fits within 300/min).

### POST /api/meetings/:id/cancel — user
No body. Active job PENDING → job + meeting `CANCELLED`; RUNNING → `cancel_requested=true`.
→ **200** `MeetingStatusDTO`. Errors: 404, 409 (`reason:"NOT_CANCELLABLE"` — no active job or already requested).

### POST /api/meetings/:id/retry — user
No body. Allowed when status `FAILED|CANCELLED`. Job type rule: ARCHITECTURE §3.10.
→ **200** `MeetingDetailDTO` (status `QUEUED`). Errors: 404, 409 (`reason:"NOT_RETRYABLE"` wrong status or active job; `reason:"AUDIO_UNAVAILABLE"` transcription needed but audio deleted).

### POST /api/meetings/:id/reanalyze — user
Body `{ summaryLanguage: SummaryLanguage }`. Requires transcript and no active job (any terminal status). Updates `summary_language`, enqueues ANALYSIS. User-modified action items are kept.
→ **200** `MeetingDetailDTO`. Errors: 400, 404, 409 (`reason:"NO_TRANSCRIPT"` | `"JOB_ACTIVE"`).

### GET /api/meetings/:id/transcript — user
→ **200** `TranscriptDTO`. Errors: 404 (meeting not accessible **or** no transcript yet — use `hasTranscript` to avoid calling).

### GET /api/meetings/:id/analysis — user
→ **200** `AnalysisDTO`. Errors: 404 (no access or no analysis). Action items come from `MeetingDetailDTO.actionItems` / `GET /api/action-items?meetingId=`.

### GET /api/meetings/:id/audio — user
Streams the file. Headers: `Content-Type: <audio_mime_type>`, `Accept-Ranges: bytes`, `Content-Length`, `Cache-Control: private, no-store`, `Content-Disposition: inline; filename*=UTF-8''<original_file_name>`.
- No `Range` → **200** full body. `Range: bytes=a-b` (single range only) → **206** + `Content-Range: bytes a-b/size`. Unsatisfiable → **416** with `Content-Range: bytes */size` (empty body).
Errors: 404 (no access, `audio_file_path` null, or file missing on disk).

### GET /api/meetings/:id/export?format=txt|pdf|json — user
| format | Content-Type | Content |
|---|---|---|
| txt | `text/plain; charset=utf-8` | Header (title, date, duration, language), executive summary, key points, decisions, action items, then transcript lines `[m:ss] text` |
| pdf | `application/pdf` | Same content rendered with pdfkit (embedded TTF with Latin-Ext + Cyrillic glyphs for az/tr/ru) |
| json | `application/json` | `{ meeting: MeetingDetailDTO; transcript: TranscriptDTO \| null; analysis: AnalysisDTO \| null; exportedAt: ISODateTime }` |
Always `Content-Disposition: attachment; filename="<slugified-title>-<YYYY-MM-DD>.<ext>"`. Headings in the export use the requester's UI locale.
Errors: 400 (bad format), 404, 409 (`reason:"NO_TRANSCRIPT"` for txt/pdf).

---

## 5. Action items

### GET /api/action-items — user
Query: `q` (≤200, title/description/assignee), `status` (`ActionItemStatus`, repeatable), `meetingId`, `source` (`AI|MANUAL`), `cursor`, `limit`. Sort `created_at desc, id desc`.
→ **200** `Paginated<ActionItemDTO>`. Unknown/inaccessible `meetingId` → 200 with empty items (no existence leak).

### POST /api/action-items — user
Body:
```ts
interface CreateActionItemBody {
  meetingId: string; title: string /*1..300*/; description?: string | null /*≤2000*/;
  assignee?: string | null /*≤200*/; dueDate?: ISODate | null; status?: ActionItemStatus /*default OPEN*/;
}
```
Creates `source=MANUAL`, `created_by_id=user`, `workspace_id` = meeting's. `completedAt=now()` if status DONE.
→ **201** `ActionItemDTO`. Errors: 400, 404 (meeting).

### PATCH /api/action-items/:id — user
Body (≥1 field): `{ title?; description?; assignee?; dueDate?: ISODate | null; status?: ActionItemStatus }` (same constraints).
Rules:
- **Any** successful PATCH of a `source=AI` item sets `userModified=true` (including status-only changes, so a re-analysis never wipes an item the user has touched/completed).
- `status→DONE` sets `completedAt=now()`; any other status sets `completedAt=null`.
- Setting `dueDate` clears `dueDateText`.
→ **200** `ActionItemDTO`. Errors: 400, 404.

### DELETE /api/action-items/:id — user
→ **204**. Errors: 404. (Deleting an AI item is final for the current analysis; a re-analysis may extract it again.)

---

## 6. Dashboard & analytics

### GET /api/dashboard — user
→ **200** `DashboardDTO`. `processedMeetings` = status COMPLETED; `pendingActionItems` = status OPEN|IN_PROGRESS; `recordedSeconds` = Σ `audio_duration`.

### GET /api/analytics?range=7d|30d|90d|365d — user
Default `30d`. → **200** `AnalyticsDTO`. Window: `to = now()`, `from` = start of UTC day `range` days ago. Meetings counted by `created_at`; action items completed by `completed_at`. Errors: 400.

---

## 7. Settings & account

### GET /api/me/preferences — user → **200** `PreferencesDTO`

### PATCH /api/me/preferences — user
Body (≥1 field) `Partial<PreferencesDTO>` with `retentionDays: integer 1..3650 | null`. Changing `locale` also sets `NEXT_LOCALE` cookie. Retention applies at next hourly housekeeping.
→ **200** `PreferencesDTO`. Errors: 400.

### PATCH /api/me/profile — user
Body (≥1) `{ name?: string (1..100); email?: string (email); avatarUrl?: string (https?:// URL ≤2048) | null }`
→ **200** `UserDTO`. Errors: 400, 409 (`reason:"EMAIL_TAKEN"`).

### POST /api/me/password — user, rate limit `sensitive`
Body `{ currentPassword: string; newPassword: string (8..128, ≠ current) }` → **204**; all other sessions revoked.
Errors: 400 (wrong current password → `VALIDATION_ERROR` with `fieldErrors.currentPassword = ["INVALID_PASSWORD"]`; 401 is reserved for "not signed in" so the client can auto-redirect on any 401), 429.

### DELETE /api/me — user, rate limit `sensitive`
Body `{ password: string }` → **204**, cookie cleared. Deletes: owned workspaces (+ their meetings, items, jobs, files), meetings created in other workspaces (+ files), memberships, sessions, user. Active jobs get `cancel_requested` first.
Errors: 400 (wrong password → `fieldErrors.password = ["INVALID_PASSWORD"]`), 429.

### POST /api/locale — public
Body `{ locale: UiLocale }` → **204**. Sets `NEXT_LOCALE` cookie (`Path=/; Max-Age=31536000; SameSite=Lax`, not httpOnly). If signed in also updates `users.locale`. Client then calls `router.refresh()`.

---

## 8. System

### GET /api/system/status — user
Calls `GET {AI_WORKER_URL}/health` with 2 s timeout (`AbortSignal.timeout(2000)`) and counts the queue (DATABASE §6). Never fails because of the worker.
→ **200** `SystemStatusDTO` (`worker:"offline"`, `stt:null`, `llm.status:"unknown"` on timeout/error). Errors: 401.

---

## 9. Endpoint summary

| Method | Path | Success | Auth |
|---|---|---|---|
| POST | /api/auth/register | 201 `{user}` | public |
| POST | /api/auth/login | 200 `{user}` | public |
| POST | /api/auth/logout | 204 | user |
| GET | /api/auth/me | 200 `MeDTO` | user |
| GET | /api/meetings | 200 `Paginated<MeetingSummaryDTO>` | user |
| POST | /api/meetings | 201 `MeetingDetailDTO` | user |
| GET/PATCH | /api/meetings/:id | 200 `MeetingDetailDTO` | user |
| DELETE | /api/meetings/:id | 204 | user |
| GET | /api/meetings/:id/status | 200 `MeetingStatusDTO` | user |
| POST | /api/meetings/:id/cancel | 200 `MeetingStatusDTO` | user |
| POST | /api/meetings/:id/retry | 200 `MeetingDetailDTO` | user |
| POST | /api/meetings/:id/reanalyze | 200 `MeetingDetailDTO` | user |
| GET | /api/meetings/:id/transcript | 200 `TranscriptDTO` | user |
| GET | /api/meetings/:id/analysis | 200 `AnalysisDTO` | user |
| GET | /api/meetings/:id/audio | 200/206 bytes | user |
| GET | /api/meetings/:id/export | 200 file | user |
| GET | /api/action-items | 200 `Paginated<ActionItemDTO>` | user |
| POST | /api/action-items | 201 `ActionItemDTO` | user |
| PATCH | /api/action-items/:id | 200 `ActionItemDTO` | user |
| DELETE | /api/action-items/:id | 204 | user |
| GET | /api/dashboard | 200 `DashboardDTO` | user |
| GET | /api/analytics | 200 `AnalyticsDTO` | user |
| GET/PATCH | /api/me/preferences | 200 `PreferencesDTO` | user |
| PATCH | /api/me/profile | 200 `UserDTO` | user |
| POST | /api/me/password | 204 | user |
| DELETE | /api/me | 204 | user |
| POST | /api/locale | 204 | public |
| GET | /api/system/status | 200 `SystemStatusDTO` | user |

---

## 10. Server service layer (`apps/web/src/server/services/*`)

All files start with `import "server-only"`. Functions take the authenticated `userId` first and enforce workspace authorization themselves (route handlers and Server Components never pass unchecked ids to Prisma). Return types are exactly the API response types; expected failures throw `ApiError(code, message, details?)` from `src/server/http/errors.ts` (Server Components map `NOT_FOUND` → `notFound()`).

```ts
// meetings.ts
export interface MeetingListFilters { q?: string; status?: MeetingStatus[]; language?: LanguageCode; cursor?: string; limit?: number }
listMeetings(userId: string, filters: MeetingListFilters): Promise<Paginated<MeetingSummaryDTO>>;
getMeetingDetail(userId: string, meetingId: string): Promise<MeetingDetailDTO>;
getMeetingStatus(userId: string, meetingId: string): Promise<MeetingStatusDTO>;
updateMeeting(userId: string, meetingId: string, input: { title?: string; description?: string | null }): Promise<MeetingDetailDTO>;
deleteMeeting(userId: string, meetingId: string): Promise<void>;
cancelMeetingProcessing(userId: string, meetingId: string): Promise<MeetingStatusDTO>;
retryMeeting(userId: string, meetingId: string): Promise<MeetingDetailDTO>;
reanalyzeMeeting(userId: string, meetingId: string, summaryLanguage: SummaryLanguage): Promise<MeetingDetailDTO>;

// uploads.ts
createMeetingFromUpload(userId: string, request: Request): Promise<MeetingDetailDTO>; // parses multipart stream, validates, stores, enqueues

// transcripts.ts / analysis.ts
getTranscript(userId: string, meetingId: string): Promise<TranscriptDTO>;
getAnalysis(userId: string, meetingId: string): Promise<AnalysisDTO>;

// action-items.ts
export interface ActionItemListFilters { q?: string; status?: ActionItemStatus[]; meetingId?: string; source?: ActionItemSource; cursor?: string; limit?: number }
listActionItems(userId: string, filters: ActionItemListFilters): Promise<Paginated<ActionItemDTO>>;
createActionItem(userId: string, input: CreateActionItemBody): Promise<ActionItemDTO>;
updateActionItem(userId: string, id: string, input: UpdateActionItemBody): Promise<ActionItemDTO>;
deleteActionItem(userId: string, id: string): Promise<void>;

// dashboard.ts / analytics.ts
getDashboardData(userId: string): Promise<DashboardDTO>;
getAnalytics(userId: string, range: AnalyticsRange): Promise<AnalyticsDTO>;

// exports.ts
exportMeeting(userId: string, meetingId: string, format: "txt" | "pdf" | "json", locale: UiLocale):
  Promise<{ body: ReadableStream<Uint8Array> | string; contentType: string; fileName: string }>;

// preferences.ts
getPreferences(userId: string): Promise<PreferencesDTO>;
updatePreferences(userId: string, input: Partial<PreferencesDTO>): Promise<PreferencesDTO>;

// account.ts
getMe(userId: string): Promise<MeDTO>;
registerUser(input: { name: string; email: string; password: string; locale: UiLocale }): Promise<UserDTO>;
updateProfile(userId: string, input: { name?: string; email?: string; avatarUrl?: string | null }): Promise<UserDTO>;
changePassword(userId: string, currentSessionId: string, input: { currentPassword: string; newPassword: string }): Promise<void>;
deleteAccount(userId: string, password: string): Promise<void>;

// system.ts
getSystemStatus(): Promise<SystemStatusDTO>;
```
Auth helpers (`src/server/auth/`): `getCurrentUser(): Promise<{ user: UserDTO; sessionId: string } | null>` (cached per request with React `cache`), `requireUser()` (throws `ApiError("UNAUTHORIZED")` in route handlers; in pages use `requireUserOrRedirect()` → `redirect("/login")`), `createSession(userId, meta)`, `destroySession(sessionId)`, `verifyLogin(email, password): Promise<UserDTO | null>`.

### Client hooks (`apps/web/src/lib/api/hooks/*`) — query keys
`["me"]`, `["meetings", filters]`, `["meeting", id]`, `["meeting", id, "status"]`, `["meeting", id, "transcript"]`, `["meeting", id, "analysis"]`, `["action-items", filters]`, `["dashboard"]`, `["analytics", range]`, `["preferences"]`, `["system-status"]`. Mutations invalidate the affected keys; `apiFetch` in `src/lib/api/client.ts` throws `ApiClientError { status, code, message, details }` parsed from the envelope.
