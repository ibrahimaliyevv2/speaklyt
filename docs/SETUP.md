# Setup — local development

Two ways to run Speaklyt: **Docker Compose** (everything in containers) or
**native** (web app + worker on your machine, no Docker needed). Both use the
same `.env` in the repo root.

```bash
cp .env.example .env
# set AUTH_SECRET:
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Option A — Docker Compose

Requirements: Docker 24+ with Compose v2, ~10 GB free disk (images + models).

```bash
docker compose up -d --build
docker compose exec ollama ollama pull qwen3:4b    # once; any model works, set OLLAMA_MODEL
open http://localhost:3000
```

- `migrate` applies database migrations and exits; `web` and `ai-worker` start after it.
- The Whisper model (`STT_MODEL`, default `large-v3-turbo`, ~1.6 GB) is
  downloaded into the `models` volume on the first transcription. To fetch it
  up front:
  `docker compose exec ai-worker python -c "from faster_whisper import WhisperModel; WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')"`
- Demo data (optional): `docker compose run --rm -e SEED_DEMO=1 migrate pnpm exec tsx prisma/seed.ts`
- NVIDIA GPU: `docker compose -f docker-compose.yml -f docker/compose.gpu.yml up -d --build`
  (needs the NVIDIA Container Toolkit). Sets `STT_DEVICE=cuda`, `STT_COMPUTE_TYPE=float16`
  and gives Ollama the GPU.

## Option B — Native

Requirements: Node 22+ with pnpm 10 (`corepack enable`), [uv](https://docs.astral.sh/uv/)
(it installs Python 3.12 for you), [Ollama](https://ollama.com).
No ffmpeg is needed — audio is decoded with PyAV (bundled FFmpeg libraries).

```bash
pnpm install

# 1. Database — any PostgreSQL 15+ works. Without one, run an embedded server:
pnpm db:local                  # keeps running; Postgres on localhost:5433 (UTF-8)
pnpm db:deploy                 # in another terminal: apply migrations
pnpm db:seed                   # optional demo data: demo@speaklyt.local / demo12345

# 2. Web app
pnpm dev                       # http://localhost:3000

# 3. LLM
ollama pull qwen3:4b           # or qwen3:1.7b on small machines (set OLLAMA_MODEL)

# 4. AI worker
cd apps/ai-worker
uv python install 3.12
uv sync
uv run python -m speaklyt_worker
```

Check the worker: `curl http://127.0.0.1:8001/health`. In the app, the sidebar
status indicator shows whether the worker and the LLM model are reachable.

If you use your own PostgreSQL, create the database with UTF-8 encoding
(Azerbaijani text needs it):
`CREATE DATABASE speaklyt TEMPLATE template0 ENCODING 'UTF8';`

Redis is optional. Without `REDIS_URL` rate limits are kept in memory (fine for
a single web instance).

## Choosing models for your hardware

| Machine | `STT_MODEL` | `OLLAMA_MODEL` | Notes |
|---|---|---|---|
| Laptop, 8 GB RAM, no GPU | `small` (dev) / `large-v3-turbo` (slow) | `qwen3:1.7b` | Expect transcription slower than real time with turbo |
| Desktop, 16–32 GB RAM, no GPU | `large-v3-turbo` (int8) | `qwen3:4b`–`qwen3:8b` | Good default for self-hosting |
| NVIDIA GPU ≥ 8 GB VRAM | `large-v3-turbo` (float16) | `qwen3:8b`+ | Real-time factors well below 1 |

For Azerbaijani, evaluate `STT_MODEL_AZ=hasan0v/whisper-turbo-az-ct2` on your own
recordings first — see [AI_MODELS.md](AI_MODELS.md) §2 and §7.

## Useful commands

| Command | What |
|---|---|
| `pnpm --filter web typecheck` / `lint` / `test` | TypeScript, ESLint, Vitest (uses the `speaklyt_test` DB) |
| `pnpm --filter web test:e2e` | Playwright end-to-end tests |
| `pnpm db:studio` | Browse the database |
| `cd apps/ai-worker && uv run pytest -m "not slow"` | Worker tests |
| `cd apps/ai-worker && uv run python eval/run_eval.py --help` | STT evaluation (WER/CER) |

## Troubleshooting

- **"AI analysis service is not reachable"** — start Ollama and make sure
  `OLLAMA_BASE_URL` is right; then press *Retry* on the meeting (only the analysis
  re-runs; the transcript is kept).
- **"Model not available"** — `ollama pull <OLLAMA_MODEL>`.
- **Meeting stays "Queued"** — the worker isn't running or can't reach the DB.
  Check its log and `/health`.
- **Garbled Azerbaijani letters / encoding errors** — your database isn't UTF-8.
  Recreate it as shown above.
- **Uploads rejected** — only MP3, WAV, M4A and WEBM are accepted, up to
  `MAX_UPLOAD_SIZE` bytes. The file's content is checked, not only its extension.
