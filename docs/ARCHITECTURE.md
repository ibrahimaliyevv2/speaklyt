# Speaklyt — Architecture

Self-hosted meeting intelligence: upload audio → local Whisper (faster-whisper) transcription → local Ollama LLM analysis → summary, decisions, action items, sentiment, sales insights. Nothing leaves the host at runtime.

Companion docs: [DATABASE.md](./DATABASE.md) (tables, SQL), [API.md](./API.md) (REST contract, DTOs, service layer).
Sources of truth: `apps/web/prisma/schema.prisma` (DB), `packages/shared/src/*` (enums, languages, upload formats, analysis JSON contract).

---

## 1. System overview

```
 Browser (React 19, TanStack Query, next-intl)
   │  HTTPS, cookie speaklyt_session
   │  XHR multipart upload (progress = "Uploading", browser-only)
   │  GET /api/meetings/:id/status every 2s while non-terminal
   ▼
┌──────────────────────────── apps/web (Next.js 16 App Router) ───────────────────────────┐
│ proxy.ts (optimistic cookie redirect)                                                    │
│ Server Components ──► src/server/services/* ◄── src/app/api/**/route.ts (thin handlers) │
│                        │ Prisma 7 (@prisma/adapter-pg)      │ storage/ (local FS)        │
└────────────────────────┼────────────────────────────────────┼────────────────────────────┘
                         │ INSERT job + pg_notify             │ write <ws>/<meeting>.<ext>
                         ▼                                    ▼
                ┌──────────────────┐                 ┌────────────────────────┐
                │ PostgreSQL       │                 │ AUDIO_STORAGE_PATH     │
                │ app tables +     │                 │ (shared docker volume) │
                │ processing_jobs  │                 └───────────▲────────────┘
                └───▲──────────┬───┘                             │ read / delete
       LISTEN/poll, │          │ raw SQL (psycopg 3)             │
       claim, write │          ▼                                 │
┌───────────────────┴──────── apps/ai-worker (Python 3.12) ──────┴─────────────────────────┐
│ job loop ─► PyAV decode → 16 kHz mono ─► faster-whisper (STT_MODEL / STT_MODEL_AZ)       │
│          ─► chunked LLM analysis ─► Ollama HTTP /api/chat (OLLAMA_BASE_URL)             │
│ heartbeat thread · housekeeping (hourly) · HTTP health server :WORKER_PORT (/health)    │
└──────────────────────────────────────────────────────────────────────────────────────────┘
         ▲ GET /health (2s timeout) from web for system status       ┌───────────────┐
         └───────────────────────────────────────────────────────────│ Redis (opt.)  │◄─ web rate limiter
                                                                     └───────────────┘
```

## 2. Components & responsibilities

| Component | Owns | Does NOT do |
|---|---|---|
| `apps/web` | UI, auth/sessions, authorization, upload validation + storage, enqueueing jobs, cancel/retry/delete, CRUD on action items, dashboard/analytics queries, exports (txt/pdf/json), Prisma schema + migrations + seed | Any audio decoding, STT or LLM calls |
| `apps/ai-worker` | Claiming jobs, audio decode (PyAV), STT, LLM analysis, evidence verification, writing transcripts/analyses/AI action items, progress + heartbeat, stale-job recovery, housekeeping (retention, expired sessions), `/health` | Schema migrations, user-facing auth, serving files |
| `packages/shared` | TS constants (languages, statuses, stages, audio formats), zod schemas for analysis + transcript segments, formatters | Runtime I/O |
| PostgreSQL | All durable state incl. the job queue | — |
| Redis (optional) | Rate-limit counters (`REDIS_URL`); in-memory fallback when unset (single instance only) | Job queue |
| Ollama | Local LLM (`OLLAMA_MODEL`) | — |

## 3. Job protocol

Channel: `speaklyt_jobs`. Payload of NOTIFY = job id (text). NOTIFY is a wake-up hint only; the table is the truth.

### 3.1 Invariants
- At most **one non-terminal job** (`PENDING`/`RUNNING`) per meeting. Web enforces by locking the meeting row (`SELECT ... FOR UPDATE`) before checking/inserting.
- While a meeting has a `PENDING` job its status is `QUEUED`; while `RUNNING`, `PROCESSING`. Exception: the chained ANALYSIS job created by a successful TRANSCRIPTION keeps the meeting `PROCESSING` / stage `ANALYZING` / progress 0 (avoids UI flicker).
- `meetings.processing_progress` and `processing_jobs.progress` are 0–100 **within the current stage**.
- The worker always sets `updated_at = now()` on UPDATE (Prisma's `@updatedAt` is client-side only).

### 3.2 Enqueue (web)
```ts
await prisma.$transaction(async (tx) => {
  const meeting = await tx.meeting.create({ data: { id, ..., status: "QUEUED", processingStage: "QUEUED", processingProgress: 0 } });
  const job = await tx.processingJob.create({ data: { meetingId: id, jobType: "TRANSCRIPTION", status: "PENDING",
    payload: { language, analyze, summaryLanguage } } });
  await tx.$executeRaw`SELECT pg_notify('speaklyt_jobs', ${job.id})`;   // delivered on COMMIT
});
```
`analyze` = form field `analyze` if given, else `user.autoAnalyze`.

### 3.3 Claim (worker)
Worker `LISTEN speaklyt_jobs` on a dedicated autocommit connection; on notify **or** every `WORKER_POLL_INTERVAL` seconds it tries to claim until none are left. Exact SQL in DATABASE.md §6.
On claim: `status='RUNNING', attempts=attempts+1, worker_id, started_at=now(), heartbeat_at=now(), progress=0`; meeting → `status='PROCESSING', error_message=NULL, error_code=NULL`.

### 3.4 Heartbeat & stale recovery
- Worker thread: `UPDATE processing_jobs SET heartbeat_at=now(), updated_at=now() WHERE id=$1` every ~10 s while running; same statement returns `cancel_requested`.
- Every poll cycle any worker runs stale recovery for `status='RUNNING' AND heartbeat_at < now() - WORKER_STALE_AFTER`:
  - `attempts < max_attempts` → job `PENDING`, `worker_id=NULL`, `run_after=now()`; meeting `QUEUED`/stage `QUEUED`/progress 0.
  - else → job `FAILED`, `error_code='PROCESSING_TIMEOUT'` + English `error_message`; meeting `FAILED` (same).

### 3.5 Progress
| Stage | Set by | Progress meaning |
|---|---|---|
| `QUEUED` | web on enqueue / retry | 0 |
| `PREPARING_AUDIO` | worker, TRANSCRIPTION | 0 → 100 decode/resample (coarse) |
| `TRANSCRIBING` | worker, TRANSCRIPTION | `floor(last_segment.end / duration * 100)` — real |
| `ANALYZING` | worker, ANALYSIS pass 1 | chunks done / total chunks (+ reduce step) |
| `GENERATING_INSIGHTS` | worker, ANALYSIS pass 2 | sub-steps done / total |
| `COMPLETED` | worker on success | 100 |

Worker writes both `processing_jobs.{stage,progress}` and `meetings.{status='PROCESSING',processing_stage,processing_progress}`, throttled to ≤ 1 write / 2 s per job (always write on stage change).

### 3.6 TRANSCRIPTION job
1. `PREPARING_AUDIO`: resolve `AUDIO_STORAGE_PATH/<audio_file_path>`; missing → FAILED `AUDIO_MISSING` (no retry). Decode with PyAV → 16 kHz mono float32; decode error → `AUDIO_DECODE_FAILED`; zero-length/silent → `AUDIO_EMPTY`.
2. Model selection: `payload.language=='az'` → `STT_MODEL_AZ` (if set) else `STT_MODEL`. For `auto`, detect language on the first 30 s with `STT_MODEL`; if `az` and `STT_MODEL_AZ` set, transcribe with the az model.
3. `TRANSCRIBING`: audio > `STT_CHUNK_SECONDS` is split at the lowest-energy point (silence) within ±10 s of each boundary; each chunk transcribed with VAD, beam `STT_BEAM_SIZE`; segment timestamps offset by chunk start; segment ids renumbered 0..n. Check `cancel_requested` after every segment.
4. Success, one transaction:
   - upsert `transcripts` (`full_text`, `segments`, `language`, `processing_metadata`);
   - meeting `detected_language`, `audio_duration`;
   - if `users.delete_audio_after_processing` → delete file after commit, set `audio_file_path=NULL`;
   - job `COMPLETED`, progress 100, `completed_at`;
   - if `payload.analyze`: insert ANALYSIS job `{summaryLanguage}` + `pg_notify`; meeting `PROCESSING`/`ANALYZING`/0.
     else: meeting `COMPLETED`, stage `COMPLETED`, progress 100, `processed_at=now()`.

### 3.7 ANALYSIS job
1. Load transcript; resolve output language: `summaryLanguage=='same'` → `transcripts.language`.
2. `ANALYZING` (pass 1): split segments into chunks fitting `OLLAMA_NUM_CTX` (token estimate ≈ chars/3.5, leaving room for prompt + output). Map: per chunk extract summary notes, key points, decisions, action items (each with verbatim `evidence`). Reduce: merge/dedupe into `executiveSummary`, `detailedSummary`, `keyPoints`, `decisions`, `actionItems`. Short transcripts = single call.
3. `GENERATING_INSIGHTS` (pass 2): sentiment, objections, salesInsights (null if not a sales conversation), followUpSuggestions.
4. Every Ollama call: `POST {OLLAMA_BASE_URL}/api/chat`, `stream:false`, `think:false`, `format: <JSON schema of the expected object>`, `options:{num_ctx: OLLAMA_NUM_CTX, temperature: 0.2}`. Parse → validate with pydantic (mirror of `packages/shared/src/analysis.ts`). One repair retry on invalid JSON, then `LLM_INVALID_OUTPUT`.
5. Evidence verification: normalize (casefold, collapse whitespace, strip punctuation) and check `evidence` is a substring of the normalized transcript (fuzzy ratio ≥ 0.9 over a sliding window allowed). Items whose required evidence fails are **dropped**; optional evidence (key points, purchaseIntent) failing → set `null`. `timestamp` = start of the segment containing the match (overrides the LLM's value).
6. Success, one transaction:
   - upsert `meeting_analyses` (all columns; `objections` = copy of `salesInsights.objections` or the top-level list);
   - `DELETE FROM action_items WHERE meeting_id=$1 AND source='AI' AND user_modified=false`;
   - insert new AI action items (`source='AI'`, `workspace_id` from meeting, `evidence`, `evidence_timestamp`, `due_date` from `dueDate`), skipping titles that case-insensitively equal a surviving user-modified item;
   - job `COMPLETED`; meeting `COMPLETED`/`COMPLETED`/100, `processed_at=now()`, `summary_language` unchanged.

### 3.8 Failures & retries
- Job gets `error_code` (stable code), `error_message` (user-safe English text) + `error_detail` (traceback/internal text, never sent to clients). Meeting gets the same `error_code` and `error_message`. Web maps codes → localized text (see API.md §1.6).
- Codes: `AUDIO_MISSING`, `AUDIO_DECODE_FAILED`, `AUDIO_EMPTY`, `STT_FAILED`, `STT_MODEL_UNAVAILABLE`, `LLM_UNAVAILABLE`, `LLM_MODEL_MISSING`, `LLM_INVALID_OUTPUT`, `ANALYSIS_FAILED`, `PROCESSING_TIMEOUT`, `INTERNAL`.
- Transient (Ollama connection refused/timeout/5xx, DB serialization error): if `attempts < max_attempts` → job `PENDING`, `run_after = now() + 30s * 2^(attempts-1)` (30 s, 60 s, …), meeting `QUEUED` (or stays `PROCESSING`/`ANALYZING` for a chained ANALYSIS); else FAILED.
- Permanent (decode failure, missing file, invalid output after repair): FAILED immediately.
- ANALYSIS failure: meeting `FAILED`, transcript remains and is viewable; retry re-runs only ANALYSIS.

### 3.9 Cancel / delete
- Cancel `PENDING` job: web, in one txn, job `CANCELLED` + meeting `CANCELLED` (stage left as-is).
- Cancel `RUNNING` job: web sets `cancel_requested=true` (meeting unchanged; UI shows "Cancelling…"). Worker checks the flag between segments (STT), between chunks/LLM calls (analysis) and on each heartbeat; then marks job `CANCELLED`, `completed_at=now()`, meeting `CANCELLED`, and discards partial output (nothing written).
- Delete meeting: web sets `cancel_requested=true` on any active job, deletes the audio file, deletes the meeting row (cascades). Worker must treat "meeting/job row gone" (UPDATE affects 0 rows, FK violation on insert) as cancellation: roll back, log, move on.

### 3.10 Retry / reanalyze (web)
- Retry allowed when meeting is `FAILED` or `CANCELLED`. New job type = `ANALYSIS` if a transcript exists **and** the latest job was ANALYSIS; otherwise `TRANSCRIPTION` (requires `audio_file_path` not null, else 409). TRANSCRIPTION payload copied from the latest TRANSCRIPTION job (language/analyze), `summaryLanguage = meeting.summary_language`. `max_attempts` default 3, fresh `attempts=0`.
- Reanalyze: requires transcript and no active job; sets `meetings.summary_language`, enqueues ANALYSIS `{summaryLanguage}`.
- Both: meeting `QUEUED`/`QUEUED`/0, `error_message=NULL, error_code=NULL`, then `pg_notify`.

### 3.11 Housekeeping (worker, hourly, guarded by `pg_try_advisory_lock(hashtext('speaklyt_housekeeping'))`)
- Retention: for users with `retention_days` not null, meetings with `user_id = user` and `created_at < now() - retention_days` and status not in (`QUEUED`,`PROCESSING`): delete audio file, then `DELETE FROM meetings` (cascade).
- `DELETE FROM sessions WHERE expires_at < now()`.
- Orphaned tmp uploads older than 24 h in `AUDIO_STORAGE_PATH/tmp/` are removed.

### 3.12 Worker health server
`GET {AI_WORKER_URL}/health` (bind `0.0.0.0:WORKER_PORT`, default 8001), no auth (internal network only — do not expose publicly):
```json
{ "status": "ok", "workerId": "host-1234", "version": "0.1.0",
  "stt": { "model": "large-v3-turbo", "azModel": null, "device": "cpu", "computeType": "int8", "loaded": true },
  "llm": { "baseUrl": "http://ollama:11434", "model": "qwen3:4b", "reachable": true, "modelAvailable": true },
  "currentJobId": null }
```
`status`: `"ok"` | `"degraded"` (LLM unreachable or model missing). `llm` checked via `GET /api/tags`, cached 15 s.

## 4. Processing pipeline (10 steps)

| # | Step | Where | Notes |
|---|---|---|---|
| 1 | Receive | web `POST /api/meetings` | Auth, CSRF, upload rate limit, `Content-Length` ≤ `MAX_UPLOAD_SIZE` |
| 2 | Validate | web | Extension in `AUDIO_FORMATS`, magic bytes match, fields zod-validated |
| 3 | Store | web `storage/` | Stream to `tmp/<uuid>.part`, rename to `<workspaceId>/<meetingId>.<ext>` |
| 4 | Job | web | Meeting + TRANSCRIPTION job in one txn, `pg_notify` |
| 5 | Convert | worker | PyAV decode → 16 kHz mono (`PREPARING_AUDIO`) |
| 6 | STT | worker | faster-whisper, silence-cut chunks (`TRANSCRIBING`) |
| 7 | Save segments | worker | Upsert `transcripts` (segments JSON, full text, metadata) |
| 8 | Status | worker | Meeting status/stage/progress; detected language; duration |
| 9 | Analysis | worker | ANALYSIS job: pass 1 + pass 2, evidence verification |
| 10 | Notify | web ← poll | Client polls `/status`; on terminal status invalidates detail queries + toast |

## 5. State machine

```
                 upload
                   │
                   ▼
   ┌──────────► QUEUED ───claim──► PROCESSING ──success(no analyze / analysis)──► COMPLETED
   │ retry /      │  ▲                │   │  stages: PREPARING_AUDIO → TRANSCRIBING
   │ reanalyze    │  │ transient /    │   │          → ANALYZING → GENERATING_INSIGHTS
   │              │  └─ stale reset ──┘   │
   │           cancel                fail │ cancel (worker honours flag)
   │              ▼                       ▼            ▼
   ├────────── CANCELLED              FAILED        CANCELLED
   └──────────────────────────────────┘
   COMPLETED ──reanalyze──► QUEUED (transcript kept)
```
| From | Event | To | Actor |
|---|---|---|---|
| — | upload | QUEUED / stage QUEUED | web |
| QUEUED | claim | PROCESSING | worker |
| QUEUED | cancel | CANCELLED | web |
| PROCESSING | stage advance | PROCESSING | worker |
| PROCESSING | TRANSCRIPTION ok, analyze | PROCESSING / ANALYZING (job PENDING) | worker |
| PROCESSING | final success | COMPLETED / stage COMPLETED | worker |
| PROCESSING | transient error / stale reset | QUEUED | worker |
| PROCESSING | permanent error / attempts exhausted | FAILED | worker |
| PROCESSING | cancel_requested observed | CANCELLED | worker |
| FAILED, CANCELLED | retry | QUEUED | web |
| COMPLETED, FAILED, CANCELLED (with transcript) | reanalyze | QUEUED | web |

Terminal: `COMPLETED`, `FAILED`, `CANCELLED` (`isTerminalMeetingStatus`). On FAILED/CANCELLED the stage is left where it stopped (UI shows where it failed).

## 6. Security model

- **Isolation**: every query on meetings/transcripts/analyses/action items/jobs is scoped by workspace membership (`workspace_members.user_id = currentUser`). Helpers in `src/server/authz.ts`: `getAccessibleWorkspaceIds(userId)`, `requireMeetingAccess(userId, meetingId)`, `requireActionItemAccess(userId, id)`. Not found **or** not a member → `404 NOT_FOUND` (never 403; never reveal existence). Every user gets a personal workspace (role OWNER) at sign-up.
- **Sessions**: 32 random bytes (base64url) token in cookie `speaklyt_session` (`HttpOnly; SameSite=Lax; Path=/; Secure` in production; `Max-Age` 30 d). DB stores SHA-256(token) only. Sliding expiry: when `last_used_at` is older than 1 h, update `last_used_at` and `expires_at = now()+30d` and re-set the cookie. Logout / password change / account deletion delete sessions (password change keeps only the current session).
- **Passwords**: argon2id via `@node-rs/argon2` (memoryCost 19456 KiB, timeCost 2, parallelism 1). Length 8–128. Login does a dummy verify when the email is unknown (timing).
- **CSRF**: all non-GET/HEAD `/api/*` requests must carry `Origin` equal to the origin of `APP_URL`; if `Origin` is absent, `Sec-Fetch-Site` must be `same-origin`; else `403 FORBIDDEN`. Plus SameSite=Lax cookie.
- **proxy.ts**: optimistic only — redirects `/app/**` to `/login` when the cookie is absent and `/login|/register` to `/app` when present. Authoritative checks in `requireUser()` (server code) for every page and route.
- **Rate limits** (fixed window, Redis `INCR`+`EXPIRE`, in-memory Map fallback); exceed → `429 RATE_LIMITED` + `Retry-After`:

| Key | Limit |
|---|---|
| login: `ip+email` | 10 / 15 min |
| login: `ip` | 50 / 15 min |
| register: `ip` | 5 / h |
| upload: `userId` | 20 / h |
| password change / account delete: `userId` | 5 / 15 min |
| general API: `userId` (or `ip` if anonymous) | 300 / min |

- **Upload validation**: `Content-Length` and streamed byte count ≤ `MAX_UPLOAD_SIZE` (default 500 MB, `DEFAULT_MAX_UPLOAD_BYTES`) → else `413`. Extension must be in `AUDIO_FORMATS`; magic bytes of the first 12 bytes must match the extension → else `415`:

| ext | Magic bytes | Stored `audio_mime_type` |
|---|---|---|
| mp3 | `49 44 33` ("ID3") or `FF Ex`/`FF Fx` frame sync | `audio/mpeg` |
| wav | `52 49 46 46` ("RIFF") + bytes 8–11 `57 41 56 45` ("WAVE") | `audio/wav` |
| m4a | bytes 4–7 `66 74 79 70` ("ftyp") | `audio/mp4` |
| webm | `1A 45 DF A3` (EBML) | `audio/webm` |

  Client-supplied MIME type is ignored for trust decisions. Original filename stored for display only; never used in paths.
- **File access**: files live under `AUDIO_STORAGE_PATH` (outside `public/`). Keys built only from DB ids; storage layer rejects keys containing `..` or absolute paths. Audio served only by `GET /api/meetings/:id/audio` after `requireMeetingAccess`, with Range support, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`.
- **Errors**: `error_detail`, stack traces and internal messages are never returned; `INTERNAL` responses carry a generic message and a request id logged server-side.
- **Headers** (next.config): `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, strict CSP with self + inline styles as needed.

## 7. Privacy

- Audio, transcripts and analyses are stored only in the self-hosted Postgres + volume. STT (faster-whisper) and LLM (Ollama) run locally; the only network calls made by the worker are to `OLLAMA_BASE_URL` and Postgres. Model weights are downloaded once (Hugging Face / `ollama pull`) at setup time or pre-provisioned; set `HF_HUB_OFFLINE=1` to forbid runtime downloads.
- The web app makes no third-party runtime calls: fonts are self-hosted via `next/font` (Google Fonts fetched at **build** time), no analytics, no external CDNs.
- Transcript content is never auto-translated; only the analysis output language is configurable.
- Users control retention (`retention_days`) and immediate audio deletion (`delete_audio_after_processing`); account deletion removes all owned data and files.

## 8. Frontend status updates

- During upload: XHR `upload.onprogress` drives the browser-only `UPLOADING` stage.
- After 201: TanStack Query `useMeetingStatus(id)` polls `GET /api/meetings/:id/status` with `refetchInterval: (q) => isTerminalMeetingStatus(q.state.data?.status) ? false : 2000` and `refetchIntervalInBackground: false`. On transition to terminal: invalidate `["meeting", id]`, `["meeting", id, "transcript"]`, `["meeting", id, "analysis"]`, `["meetings"]`, `["action-items"]`, `["dashboard"]`.
- Lists show live status by polling `GET /api/meetings` every 5 s only while any visible item is non-terminal.
- Chosen over SSE/WebSockets: works behind any reverse proxy/buffering, stateless, survives restarts, trivial to cache-bust; the status endpoint is a single indexed PK lookup.

## 9. Extensibility (worker interfaces)

```python
class SpeechToText(Protocol):
    name: str
    def load(self) -> None: ...
    def transcribe(self, audio: np.ndarray, sr: int, language: str | None,
                   on_segment: Callable[[Segment], None], should_cancel: Callable[[], bool]) -> TranscriptionResult: ...

class LLMProvider(Protocol):
    name: str
    def chat_json(self, messages: list[dict], schema: dict, *, num_ctx: int) -> dict: ...
    def health(self) -> LLMHealth: ...

class TextToSpeech(Protocol):   # reserved: Piper / Kokoro (not implemented)
    def synthesize(self, text: str, language: str, voice: str | None) -> bytes: ...
```
Implementations: `FasterWhisperSTT`, `OllamaLLM`. Selected by env (`STT_PROVIDER=faster-whisper`, `LLM_PROVIDER=ollama` — future values for paid APIs). Diarization slot: `segments[].speaker` stays `null` until a diarizer is configured.

## 10. Directory layout

```
speaklyt/
├─ apps/
│  ├─ web/
│  │  ├─ prisma/ schema.prisma, migrations/, seed.ts
│  │  ├─ messages/{en,az}/{common,marketing,auth,app}.json
│  │  └─ src/
│  │     ├─ proxy.ts
│  │     ├─ app/ (marketing)/, (auth)/login, register, app/** (signed-in UI), api/**/route.ts
│  │     ├─ components/ ui/ (shadcn), meetings/, action-items/, dashboard/, …
│  │     ├─ i18n/request.ts          # locale resolution + namespace merge
│  │     ├─ lib/api/ types.ts (DTOs), client.ts (fetch wrapper), hooks/*.ts (TanStack Query)
│  │     ├─ server/                  # import "server-only"
│  │     │  ├─ env.ts db.ts authz.ts rate-limit.ts
│  │     │  ├─ auth/ password.ts session.ts index.ts (requireUser, getCurrentUser)
│  │     │  ├─ http/ errors.ts (ApiError) responses.ts parse.ts (zod body/query)
│  │     │  ├─ storage/ index.ts local.ts
│  │     │  └─ services/ meetings uploads transcripts analysis action-items dashboard
│  │     │              analytics exports preferences account system (.ts)
│  │     └─ generated/prisma/        # prisma-client output (gitignored)
│  └─ ai-worker/
│     ├─ pyproject.toml
│     └─ speaklyt_worker/ main.py config.py db.py queue.py heartbeat.py health.py housekeeping.py
│        audio/ (decode.py, chunking.py) stt/ (base.py, faster_whisper.py)
│        llm/ (base.py, ollama.py) analysis/ (schema.py, prompts.py, pipeline.py, evidence.py)
├─ packages/shared/src/ analysis.ts languages.ts processing.ts upload.ts format.ts index.ts
├─ docker/ docker-compose.yml, web.Dockerfile, worker.Dockerfile
└─ docs/ ARCHITECTURE.md DATABASE.md API.md
```

Web layering rules: route handlers = authenticate → validate (zod) → call service → respond; no Prisma in route handlers or components. Server Components may import `src/server/services/*`; client components only use `src/lib/api/hooks`. Services return DTOs from `src/lib/api/types.ts` (dates as ISO strings) and throw `ApiError` for expected failures.

## 11. Environment variables

| Var | Used by | Default | Meaning |
|---|---|---|---|
| `DATABASE_URL` | web, worker | — (required) | Postgres connection string |
| `REDIS_URL` | web | unset | Rate-limit store; unset → in-memory |
| `AUTH_SECRET` | web | — (required, ≥32 chars) | HMAC key for signed values (e.g. rate-limit key hashing); not used for session tokens |
| `APP_URL` | web | `http://localhost:3000` | Public origin; CSRF origin check, absolute links |
| `AUDIO_STORAGE_PATH` | web, worker | `./storage/audio` (docker: `/data/audio`) | Shared audio root |
| `MAX_UPLOAD_SIZE` | web | `524288000` | Max upload bytes |
| `OLLAMA_BASE_URL` | worker | `http://localhost:11434` | Ollama API |
| `OLLAMA_MODEL` | worker | `qwen3:4b` | Chat model |
| `OLLAMA_NUM_CTX` | worker | `8192` | Context window passed as `num_ctx` |
| `STT_MODEL` | worker | `large-v3-turbo` | faster-whisper model name or CTranslate2 dir |
| `STT_MODEL_AZ` | worker | unset | Model for az / auto-detected az |
| `STT_DEVICE` | worker | `auto` | `cpu` \| `cuda` \| `auto` |
| `STT_COMPUTE_TYPE` | worker | `int8` on CPU, `float16` on CUDA | CTranslate2 compute type |
| `STT_BEAM_SIZE` | worker | `5` | Beam size |
| `STT_CHUNK_SECONDS` | worker | `1200` | Target chunk length for long audio |
| `AI_WORKER_URL` | web | `http://localhost:8001` | Worker health base URL |
| `WORKER_PORT` | worker | `8001` | Health server port |
| `WORKER_POLL_INTERVAL` | worker | `5` | Seconds between fallback polls |
| `WORKER_STALE_AFTER` | worker | `600` | Seconds without heartbeat before a RUNNING job is stale |
| `LOG_LEVEL` | web, worker | `info` | `debug`\|`info`\|`warn`\|`error` |

`src/server/env.ts` validates web vars with zod at startup and fails fast; the worker validates with pydantic-settings.

## 12. Architecture decision records

| # | Decision | Rationale | Trade-off |
|---|---|---|---|
| ADR-1 | Postgres `processing_jobs` + `LISTEN/NOTIFY` + `SKIP LOCKED` instead of Redis/BullMQ | One durable source of truth; enqueue is transactional with the meeting row; Python worker needs no Node queue lib; one less service on the job path | Lower throughput ceiling (irrelevant at meeting-upload rates); we implement retries/stale recovery ourselves |
| ADR-2 | Custom DB sessions instead of next-auth | Small surface (email+password), full control of cookie/expiry/revocation, no adapter churn across Next 16/Prisma 7 | We own security-sensitive code → keep it small and tested |
| ADR-3 | Polling `/status` every 2 s instead of SSE | Robust behind proxies/buffering, stateless, no long-lived connections in serverless-ish runtimes | ≤ 2 s latency, small request overhead |
| ADR-4 | PyAV for decoding instead of ffmpeg CLI | Bundled libav wheels → no system ffmpeg, no subprocess/shell, in-process streaming decode | Wheel size; limited to formats PyAV's build supports (covers mp3/wav/m4a/webm) |
| ADR-5 | JSON columns for analysis sections & segments | Always read/written as a whole; schema versioned in `packages/shared` + pydantic; easy re-analysis | No SQL-level querying inside sections (objections denormalized column for that) |
| ADR-6 | next-intl without locale routing | App is behind auth; locale is a user preference, URLs stay stable; SEO for marketing pages not locale-critical | No per-locale URLs for marketing pages |
