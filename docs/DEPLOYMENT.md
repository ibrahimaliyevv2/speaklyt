# Deployment

Speaklyt is designed to run on a single self-hosted server with Docker Compose.
Everything — audio, transcripts, models, the LLM — stays on that server.

## Reference deployment

1. Server: Linux, Docker 24+, 4+ CPU cores and 16 GB RAM minimum for
   `large-v3-turbo` + `qwen3:4b` on CPU; an NVIDIA GPU (8 GB+ VRAM) makes
   processing several times faster. Disk: models (~2–8 GB) + audio.
2. Clone the repo, `cp .env.example .env`, and set at least:
   - `AUTH_SECRET` — long random string
   - `APP_URL` — the public HTTPS URL, e.g. `https://speaklyt.example.com`
     (used for the CSRF Origin check and secure cookies)
   - `POSTGRES_PASSWORD` — non-default password
   - `OLLAMA_MODEL`, `STT_MODEL` (and optionally `STT_MODEL_AZ`) for your hardware
3. `docker compose up -d --build` (add `-f docker/compose.gpu.yml` for GPUs).
4. `docker compose exec ollama ollama pull "$OLLAMA_MODEL"`.
5. Put a TLS-terminating reverse proxy in front of `web:3000` (Caddy, nginx,
   Traefik). Raise the proxy's request body limit to at least `MAX_UPLOAD_SIZE`
   and its timeouts for large uploads, e.g. nginx `client_max_body_size 600m;`
   `proxy_request_buffering off;`.

Only the web app needs to be reachable from outside. Postgres, Redis, Ollama and
the worker health port should stay on the internal Docker network (the compose
file publishes only port 3000).

## Operations

| Task | How |
|---|---|
| Upgrade | `git pull && docker compose up -d --build` (the `migrate` service applies new migrations first) |
| Backups | `pg_dump` the `postgres-data` database **and** back up the `audio-data` volume together |
| Logs | `docker compose logs -f web ai-worker` |
| Scale processing | Run more workers: `docker compose up -d --scale ai-worker=2` (jobs are claimed with `SKIP LOCKED`; each worker loads its own models — mind RAM/VRAM) |
| Multiple web instances | Set `REDIS_URL` so rate limits are shared; all instances must mount the same audio volume |
| Data retention | Per-user setting; the worker's hourly housekeeping deletes expired meetings and their audio |

## Security checklist

- HTTPS only; `APP_URL` uses `https://` so session cookies get `Secure`.
- Strong `AUTH_SECRET` and `POSTGRES_PASSWORD`; `.env` readable only by the deploy user.
- Don't expose Ollama (11434), Postgres (5432), Redis (6379) or the worker (8001) publicly.
- Audio is never served statically; it's streamed through an authorized route.
- Keep the host and images patched; rebuild periodically.

## Privacy note

With this setup no meeting data leaves your server: transcription (faster-whisper)
and analysis (Ollama) run locally. Model weights are downloaded once from
Hugging Face / the Ollama registry. If you configure an external STT/LLM
provider in the future, meeting content would be sent to that provider —
document that for your users.
