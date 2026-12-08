# Speaklyt AI worker

Python 3.12 service that turns uploaded meeting audio into a transcript
(faster-whisper) and a structured, evidence-grounded analysis (local LLM via
Ollama). It talks to the web app only through PostgreSQL (job queue +
result tables) and the shared audio directory. No paid AI APIs.

Model choices, Azerbaijani findings, hardware sizing and the evaluation method
are in [`docs/AI_MODELS.md`](../../docs/AI_MODELS.md). The job protocol is in
[`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) §3 and the SQL in
[`docs/DATABASE.md`](../../docs/DATABASE.md) §6.

## Quick start (local, no Docker)

```bash
cd apps/ai-worker
uv python install 3.12
uv sync                      # creates .venv with runtime + dev deps (~310 MB)

# Ollama (separate install: https://ollama.com) — pull the analysis model once
ollama pull qwen3:4b

# Optional: pre-download the Whisper model (otherwise fetched on first job)
uv run python -c "from faster_whisper import WhisperModel; WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')"

# Reads the repo-root .env automatically; or export explicitly:
export DATABASE_URL=postgresql://speaklyt:speaklyt@localhost:5433/speaklyt
export AUDIO_STORAGE_PATH=./storage/audio          # relative to the repo root, same as the web app
uv run python -m speaklyt_worker
curl http://127.0.0.1:8001/health
```

On a small CPU box set `STT_MODEL=small` (or `base`) while developing;
`large-v3-turbo` is the production default.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | — (required) | Postgres URL; Prisma-only params such as `?schema=public` are stripped |
| `AUDIO_STORAGE_PATH` | `./storage/audio` | Root for `meetings.audio_file_path` keys (must be the web app's storage dir); relative values are resolved against the repo root |
| `WORKER_ID` | `<hostname>-<pid>` | Written to `processing_jobs.worker_id` |
| `WORKER_HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Health server bind address |
| `WORKER_PORT` | `8001` | Health server port (`GET /health`) |
| `WORKER_POLL_INTERVAL` | `3` | Seconds between polls when no NOTIFY arrives |
| `WORKER_HEARTBEAT_INTERVAL` | `10` | Seconds between heartbeats while a job runs |
| `WORKER_STALE_AFTER` | `600` | RUNNING jobs without heartbeat for this long are requeued / failed |
| `WORKER_HOUSEKEEPING_INTERVAL` | `3600` | Retention / expired sessions / tmp cleanup period (s) |
| `WORKER_RETRY_BACKOFF` | `30` | Transient retry delay base: `base * 2^(attempts-1)` s |
| `LOG_LEVEL` | `INFO` | Python logging level |
| `STT_MODEL` | `large-v3-turbo` | faster-whisper model name, HF CTranslate2 repo id, or local CT2 directory |
| `STT_MODEL_AZ` | unset | Model used when the language is `az` (requested or auto-detected), e.g. `hasan0v/whisper-turbo-az-ct2` — evaluate first |
| `STT_DEVICE` | `auto` | `cpu`, `cuda` or `auto` (CUDA if CTranslate2 sees a GPU) |
| `STT_COMPUTE_TYPE` | `int8` on CPU, `float16` on CUDA | CTranslate2 compute type (`int8_float16`, `float32`, …) |
| `STT_CPU_THREADS` | `0` (library default) | CTranslate2 intra-op threads on CPU |
| `STT_BEAM_SIZE` | `5` | Beam search width |
| `STT_CHUNK_SECONDS` | `1200` | Long audio is split into ~20 min chunks, cut at the quietest point within ±10 s |
| `STT_VAD` | `true` | Silero VAD filtering (strongly recommended) |
| `STT_MODEL_DIR` | unset (→ `HF_HOME` cache) | Download/cache root for models |
| `STT_INITIAL_PROMPT_AZ` / `_EN` / `_TR` / `_RU` | unset | Optional per-language Whisper initial prompt (orthography nudge) |
| `HF_HOME` | `~/.cache/huggingface` (`/models` in Docker) | Hugging Face cache |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama server |
| `OLLAMA_MODEL` | `qwen3:4b` | Analysis model (must be pulled: `ollama pull <model>`) |
| `OLLAMA_NUM_CTX` | `8192` | Context window; transcripts larger than ~4.6k tokens are map-reduced |
| `OLLAMA_TEMPERATURE` | `0.2` | Sampling temperature |
| `OLLAMA_TIMEOUT` | `900` | Per-request timeout (s); CPU inference of long chunks is slow |
| `OLLAMA_KEEP_ALIVE` | `10m` | How long Ollama keeps the model loaded between calls |

## Layout

```
speaklyt_worker/
  config.py           env → Settings
  db.py               every SQL statement (psycopg 3)
  queue.py            LISTEN/NOTIFY thread, heartbeat thread
  audio.py            safe path resolution, PyAV decode, silence-aware chunking
  storage.py          audio deletion, tmp cleanup
  stt/                SpeechToText protocol, faster-whisper provider, long-form transcriber
  llm/                LLM protocol, Ollama client
  analysis/           pydantic contract mirror, prompts, chunking, grounding, pipeline
  jobs/               TRANSCRIPTION / ANALYSIS handlers, runner (outcome → DB state)
  housekeeping.py     retention, expired sessions, tmp uploads (advisory-locked)
  health.py           GET /health
  tts/                extension point only (Piper/Kokoro), not implemented
  eval/               WER/CER/RTF evaluation CLI + FLEURS sampler
scripts/convert_model.py   HF Transformers Whisper → CTranslate2
eval/                      run_eval.py, fetch_fleurs.py, manifest example (data/ and results/ are git-ignored)
```

Adding a provider: implement `stt.base.SttProvider`/`SpeechToText` or
`llm.base.LLM` and construct it in `main.Worker`; nothing else changes.

## Behaviour notes

- **Error reporting**: on failure both `processing_jobs` and `meetings` get
  `error_code` (stable code, see `errors.ErrorCode`) and `error_message`
  (user-safe English sentence). Internal details/tracebacks go to
  `processing_jobs.error_detail` only.
- **Transient errors** (Ollama unreachable/timeout/5xx, DB hiccups) are retried
  with backoff until `max_attempts`; permanent ones fail immediately.
- **Cancellation** is checked between STT segments, between chunks and between
  LLM calls (plus every heartbeat); nothing partial is written.
- **Shutdown** (SIGINT/SIGTERM) hands the running job back to the queue without
  consuming an attempt.
- **Speakers** are always `null`: no diarization model is configured, and the
  worker never invents speaker labels.
- The worker logs an error at start-up if the database is not UTF8 encoded
  (Azerbaijani `ə` and Cyrillic cannot be stored otherwise).

## Tests

```bash
uv run ruff check .
uv run pytest                    # fast suite, no Postgres/Ollama/network needed
uv run pytest -m slow -s         # real STT smoke test: downloads faster-whisper tiny (~75 MB) + FLEURS clips
SPEAKLYT_TEST_DATABASE_URL=postgresql://…/speaklyt uv run pytest tests/test_db_integration.py -v
```

The integration test needs a migrated database (`pnpm db:deploy`) and creates
and deletes its own rows.

## Evaluating STT models

```bash
# 1. a small sample of FLEURS az_az test (CC-BY-4.0): streams the archive, stops after N clips
uv run python eval/fetch_fleurs.py --lang az_az --count 50 --out eval/data/fleurs_az
# 2. compare models (WER, CER, real-time factor, language-ID accuracy)
uv run python -m speaklyt_worker.eval --manifest eval/data/fleurs_az/manifest.jsonl \
    --model large-v3-turbo --model hasan0v/whisper-turbo-az-ct2 --out eval/results
```

Results are written as JSON + Markdown in `eval/results/`. Your own recordings
work too: write a JSONL manifest (`eval/manifest.example.jsonl`).

## Docker

```bash
docker build -t speaklyt-worker apps/ai-worker
docker run --rm --env-file .env -e DATABASE_URL=… -e OLLAMA_BASE_URL=http://ollama:11434 \
  -v speaklyt-models:/models -v speaklyt-audio:/data/audio -p 8001:8001 speaklyt-worker
```

The image runs as a non-root user, never downloads models at build/start, and
caches them in the `/models` volume (`HF_HOME`). For NVIDIA GPUs build with
`--build-arg WITH_CUDA=1` (installs the CUDA 12 cuBLAS + cuDNN 9 runtime wheels
CTranslate2 needs and sets `LD_LIBRARY_PATH`; `docker/compose.gpu.yml` does
this) and set `STT_DEVICE=cuda`. The host needs the NVIDIA driver and
nvidia-container-toolkit.

## Configuration loading

- The repo-root `.env` is loaded at start-up when running from a checkout; real
  environment variables always take precedence.
- A relative `AUDIO_STORAGE_PATH` (e.g. `./storage/audio`) is resolved against
  the repo root, the same way the web app interprets it. In Docker use an
  absolute path (`/data/audio`).
