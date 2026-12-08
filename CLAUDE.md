# Speaklyt — project guide for Claude Code

Self-hosted AI meeting intelligence: upload audio → local Whisper transcription →
local Ollama analysis (summaries, decisions, action items, sentiment, sales
insights). No paid AI APIs. Azerbaijani is a first-class language.

## Layout
| Path | What |
|---|---|
| `apps/web` | Next.js 16 App Router app: UI, REST API (`src/app/api`), business logic (`src/server`) |
| `apps/web/prisma` | Prisma 7 schema + migrations (the web app owns the DB schema) |
| `apps/ai-worker` | Python 3.12 worker: job queue consumer, faster-whisper STT, Ollama analysis |
| `packages/shared` | `@speaklyt/shared`: languages, statuses, error codes, upload rules, **analysis zod schemas** |
| `docs/` | ARCHITECTURE, DATABASE, API (contracts), DESIGN_SYSTEM, AI_MODELS, SETUP, DEPLOYMENT, TESTING |

## Commands
```bash
pnpm install                     # JS deps (workspace)
pnpm db:local                    # embedded Postgres on :5433 (no Docker needed)
pnpm db:deploy && pnpm db:seed   # migrate + demo data (demo@speaklyt.local / demo12345)
pnpm dev                         # web on :3000
pnpm --filter web typecheck | lint | test | test:e2e | build
cd apps/ai-worker && uv sync && uv run python -m speaklyt_worker   # worker
cd apps/ai-worker && uv run pytest -m "not slow" && uv run ruff check .
docker compose up -d --build     # everything
```

## Architecture decisions (don't change casually — see docs/ARCHITECTURE.md)
- **Job queue is Postgres** (`processing_jobs`, `FOR UPDATE SKIP LOCKED` + `LISTEN/NOTIFY speaklyt_jobs`). Redis is only for rate limiting (optional).
- The worker writes to the DB with raw SQL against **snake_case mapped** names. Renaming a mapped column/table breaks the worker. Prisma's `@updatedAt` is client-side only → the worker sets `updated_at` itself.
- Analysis JSON shape is defined once in `packages/shared/src/analysis.ts` and mirrored by `apps/ai-worker/speaklyt_worker/analysis/schema.py`. Change both together.
- Grounding rule: decisions / action items / objections carry verbatim `evidence` verified against the transcript; follow-ups are labelled suggestions; missing info is null/[] — never invented. No fake speakers (no diarization yet).
- Auth is custom: argon2id + DB sessions (`speaklyt_session` cookie stores a random token; DB stores its SHA-256). Mutating API calls require a same-origin `Origin`.
- Authorization is by workspace membership; inaccessible resources return **404**.
- Progress shown to users is real (worker-written stage + %); the UI polls `GET /api/meetings/:id/status`.
- i18n: next-intl without locale routing; locale from `NEXT_LOCALE` cookie. Messages are split per area: `apps/web/messages/{en,az}/{common,marketing,auth,app}.json` — add every key to both locales.

## Conventions
- TypeScript strict. Route handlers stay thin: auth → validate (zod) → `src/server/services/*` → respond. Server-only code imports `"server-only"`.
- DTOs live in `apps/web/src/lib/api/types.ts`; client data access goes through `src/lib/api/hooks.ts` (TanStack Query).
- Design: follow `docs/DESIGN_SYSTEM.md` — token utilities only (no raw hex / gray-*), one accent (forest green), KPI strips not card grids, facts-vs-suggestions visual language, `<main id="main">` on every page, respect reduced motion.
- Next 16 specifics: `proxy.ts` (not middleware), `params`/`searchParams` are Promises. Check `apps/web/node_modules/next/dist/docs/` when unsure.
- Prisma CLI is pinned to 7.x (matching `@prisma/client`); don't upgrade to 8 without migrating the workflow.
- Never commit `.env`, audio, or model files. Demo data is prefixed "[Demo]".
