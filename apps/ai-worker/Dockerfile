# Speaklyt AI worker (CPU image).
#   docker build -t speaklyt-worker apps/ai-worker
#   docker run --env-file .env -v speaklyt-models:/models -v speaklyt-audio:/data/audio speaklyt-worker
#
# Models are NOT downloaded at build or start: faster-whisper fetches them on
# first use into the /models volume (HF_HOME), or pre-download them with
#   docker run --rm -v speaklyt-models:/models speaklyt-worker \
#     python -c "from faster_whisper import WhisperModel; WhisperModel('large-v3-turbo')"
# For NVIDIA GPUs build with --build-arg WITH_CUDA=1 and run with STT_DEVICE=cuda.

FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/app/.venv \
    HF_HOME=/models \
    HF_HUB_DISABLE_TELEMETRY=1 \
    WORKER_HOST=0.0.0.0 \
    WORKER_PORT=8001 \
    AUDIO_STORAGE_PATH=/data/audio

COPY --from=ghcr.io/astral-sh/uv:0.9.5 /uv /usr/local/bin/uv

WORKDIR /app

# Dependencies first (cached layer). faster-whisper/ctranslate2/av ship
# manylinux wheels with bundled FFmpeg + OpenMP, so no apt packages are needed.
COPY pyproject.toml uv.lock* README.md ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --no-dev --no-install-project $( [ -f uv.lock ] && echo --frozen )

COPY speaklyt_worker ./speaklyt_worker
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --no-dev $( [ -f uv.lock ] && echo --frozen )

# GPU support (docker/compose.gpu.yml passes WITH_CUDA=1): CTranslate2 4.x
# needs the CUDA 12 cuBLAS and cuDNN 9 runtime libraries. They are installed
# from PyPI wheels into the venv, so the python:3.12-slim base still works
# (the host needs an NVIDIA driver + nvidia-container-toolkit).
ARG WITH_CUDA=0
RUN --mount=type=cache,target=/root/.cache/uv \
    if [ "$WITH_CUDA" = "1" ]; then \
      uv pip install --python /app/.venv/bin/python "nvidia-cublas-cu12>=12.4,<13" "nvidia-cudnn-cu12>=9,<10"; \
    fi
# Harmless when the directories don't exist (CPU image).
ENV LD_LIBRARY_PATH=/app/.venv/lib/python3.12/site-packages/nvidia/cublas/lib:/app/.venv/lib/python3.12/site-packages/nvidia/cudnn/lib

RUN groupadd --system --gid 10001 speaklyt \
 && useradd --system --uid 10001 --gid speaklyt --home-dir /app --shell /usr/sbin/nologin speaklyt \
 && mkdir -p /models /data/audio \
 && chown -R speaklyt:speaklyt /models /data /app

USER speaklyt
VOLUME ["/models"]
EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request,sys; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=4); sys.exit(0)"

ENV PATH="/app/.venv/bin:$PATH"
CMD ["python", "-m", "speaklyt_worker"]
