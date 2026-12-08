"""Worker configuration, read once from environment variables.

Every variable is documented in apps/ai-worker/README.md. Defaults are chosen
for a CPU-only box; nothing here is a secret except DATABASE_URL.
"""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

SUPPORTED_LANGUAGES = ("az", "en", "tr", "ru")
TRANSCRIPTION_LANGUAGES = ("auto", *SUPPORTED_LANGUAGES)
SUMMARY_LANGUAGES = ("same", *SUPPORTED_LANGUAGES)

# Prisma-only connection string parameters that libpq/psycopg reject.
_PRISMA_ONLY_PARAMS = {
    "schema",
    "connection_limit",
    "pool_timeout",
    "pgbouncer",
    "socket_timeout",
    "statement_cache_size",
}


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    if value is None or value.strip() == "":
        return default
    return value.strip()


def _env_int(name: str, default: int) -> int:
    value = _env(name)
    return int(value) if value is not None else default


def _env_float(name: str, default: float) -> float:
    value = _env(name)
    return float(value) if value is not None else default


def _env_bool(name: str, default: bool) -> bool:
    value = _env(name)
    if value is None:
        return default
    return value.lower() in {"1", "true", "yes", "on"}


def normalize_database_url(url: str) -> str:
    """Strip Prisma-specific query parameters (e.g. ``?schema=public``) so the
    same DATABASE_URL works for both the web app and psycopg."""
    parts = urlsplit(url)
    if not parts.query:
        return url
    kept = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k not in _PRISMA_ONLY_PARAMS]
    return urlunsplit(parts._replace(query=urlencode(kept)))


def find_repo_root() -> Path | None:
    """The monorepo root when running from a checkout (``<root>/apps/ai-worker``),
    else None (e.g. inside the Docker image, where the code lives in /app)."""
    here = Path(__file__).resolve()
    worker_dir = here.parents[1]
    if worker_dir.name == "ai-worker" and worker_dir.parent.name == "apps":
        return worker_dir.parent.parent
    return None


def load_dotenv_file(path: Path, environ: dict[str, str] | None = None) -> int:
    """Minimal .env loader (KEY=VALUE, optional quotes, ``export`` prefix,
    ``#`` comments). Never overrides variables that are already set.
    Returns the number of variables added."""
    env = os.environ if environ is None else environ
    if not path.is_file():
        return 0
    added = 0
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not key.replace("_", "").isalnum():
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        elif " #" in value:
            value = value.split(" #", 1)[0].rstrip()
        if key not in env:
            env[key] = value
            added += 1
    return added


def resolve_storage_path(value: str, repo_root: Path | None) -> Path:
    """Relative AUDIO_STORAGE_PATH values are relative to the repo root (same
    meaning as for the web app, e.g. ``./storage/audio``); otherwise the CWD."""
    p = Path(value)
    if p.is_absolute() or repo_root is None:
        return p
    return (repo_root / p).resolve()


def _default_worker_id() -> str:
    return f"{socket.gethostname()}-{os.getpid()}"


@dataclass(frozen=True)
class Settings:
    database_url: str = ""
    audio_storage_path: Path = Path("./storage/audio")
    worker_id: str = field(default_factory=_default_worker_id)
    worker_host: str = "127.0.0.1"
    worker_port: int = 8001
    poll_interval: float = 3.0
    heartbeat_interval: float = 10.0
    stale_after: int = 600
    housekeeping_interval: int = 3600
    retry_backoff_base: int = 30
    log_level: str = "INFO"

    # Speech-to-text
    stt_model: str = "large-v3-turbo"
    stt_model_az: str | None = None
    stt_device: str = "auto"  # cpu | cuda | auto
    stt_compute_type: str | None = None  # None: int8 on CPU, float16 on CUDA
    stt_cpu_threads: int = 0  # 0 = CTranslate2 default
    stt_beam_size: int = 5
    stt_chunk_seconds: int = 1200
    stt_vad: bool = True
    stt_model_dir: str | None = None  # download/cache root; None = HF_HOME cache
    stt_initial_prompts: dict[str, str] = field(default_factory=dict)

    # LLM (Ollama)
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen3:4b"
    ollama_num_ctx: int = 8192
    ollama_temperature: float = 0.2
    ollama_timeout: float = 900.0
    ollama_keep_alive: str = "10m"

    @classmethod
    def from_env(cls, *, load_dotenv: bool = True) -> Settings:
        repo_root = find_repo_root()
        if load_dotenv and repo_root is not None:
            load_dotenv_file(repo_root / ".env")  # real env vars always win
        d = cls()
        prompts = {}
        for lang in SUPPORTED_LANGUAGES:
            value = _env(f"STT_INITIAL_PROMPT_{lang.upper()}")
            if value:
                prompts[lang] = value
        return cls(
            database_url=normalize_database_url(_env("DATABASE_URL", "") or ""),
            audio_storage_path=resolve_storage_path(_env("AUDIO_STORAGE_PATH") or str(d.audio_storage_path),
                                                    repo_root),
            worker_id=_env("WORKER_ID") or d.worker_id,
            worker_host=_env("WORKER_HOST") or d.worker_host,
            worker_port=_env_int("WORKER_PORT", d.worker_port),
            poll_interval=_env_float("WORKER_POLL_INTERVAL", d.poll_interval),
            heartbeat_interval=_env_float("WORKER_HEARTBEAT_INTERVAL", d.heartbeat_interval),
            stale_after=_env_int("WORKER_STALE_AFTER", d.stale_after),
            housekeeping_interval=_env_int("WORKER_HOUSEKEEPING_INTERVAL", d.housekeeping_interval),
            retry_backoff_base=_env_int("WORKER_RETRY_BACKOFF", d.retry_backoff_base),
            log_level=(_env("LOG_LEVEL") or d.log_level).upper(),
            stt_model=_env("STT_MODEL") or d.stt_model,
            stt_model_az=_env("STT_MODEL_AZ"),
            stt_device=(_env("STT_DEVICE") or d.stt_device).lower(),
            stt_compute_type=_env("STT_COMPUTE_TYPE"),
            stt_cpu_threads=_env_int("STT_CPU_THREADS", d.stt_cpu_threads),
            stt_beam_size=_env_int("STT_BEAM_SIZE", d.stt_beam_size),
            stt_chunk_seconds=_env_int("STT_CHUNK_SECONDS", d.stt_chunk_seconds),
            stt_vad=_env_bool("STT_VAD", d.stt_vad),
            stt_model_dir=_env("STT_MODEL_DIR"),
            stt_initial_prompts=prompts,
            ollama_base_url=(_env("OLLAMA_BASE_URL") or d.ollama_base_url).rstrip("/"),
            ollama_model=_env("OLLAMA_MODEL") or d.ollama_model,
            ollama_num_ctx=_env_int("OLLAMA_NUM_CTX", d.ollama_num_ctx),
            ollama_temperature=_env_float("OLLAMA_TEMPERATURE", d.ollama_temperature),
            ollama_timeout=_env_float("OLLAMA_TIMEOUT", d.ollama_timeout),
            ollama_keep_alive=_env("OLLAMA_KEEP_ALIVE") or d.ollama_keep_alive,
        )
