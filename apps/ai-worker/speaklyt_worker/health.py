"""Tiny health endpoint (stdlib http.server in a daemon thread).

GET /health → {status, workerId, version, stt{...}, llm{...}, currentJobId}
Internal-network only: no auth, never expose publicly.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from speaklyt_worker import __version__
from speaklyt_worker.config import Settings

log = logging.getLogger(__name__)

LLM_STATUS_TTL = 15.0


class WorkerState:
    def __init__(self, settings: Settings, stt_provider: Any = None, llm: Any = None):
        self.settings = settings
        self.stt_provider = stt_provider
        self.llm = llm
        self.current_job_id: str | None = None
        self._llm_cache: tuple[float, dict[str, Any]] | None = None
        self._lock = threading.Lock()

    def llm_status(self) -> dict[str, Any]:
        with self._lock:
            now = time.monotonic()
            if self._llm_cache and now - self._llm_cache[0] < LLM_STATUS_TTL:
                return self._llm_cache[1]
            reachable = available = False
            if self.llm is not None:
                st = self.llm.status()
                reachable, available = st.reachable, st.model_available
            value = {
                "baseUrl": self.settings.ollama_base_url,
                "model": self.settings.ollama_model,
                "reachable": reachable,
                "modelAvailable": available,
            }
            self._llm_cache = (now, value)
            return value

    def snapshot(self) -> dict[str, Any]:
        provider = self.stt_provider
        loaded = provider.loaded_models() if provider is not None else []
        llm = self.llm_status()
        return {
            "status": "ok" if llm["reachable"] and llm["modelAvailable"] else "degraded",
            "workerId": self.settings.worker_id,
            "version": __version__,
            "stt": {
                "model": self.settings.stt_model,
                "azModel": self.settings.stt_model_az,
                "device": getattr(provider, "device", self.settings.stt_device),
                "computeType": getattr(provider, "compute_type", self.settings.stt_compute_type),
                "loaded": self.settings.stt_model in loaded,
                "loadedModels": loaded,
            },
            "llm": llm,
            "currentJobId": self.current_job_id,
        }


def make_handler(state: WorkerState) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path.split("?")[0] not in ("/health", "/healthz"):
                self._send(404, {"error": "not found"})
                return
            try:
                self._send(200, state.snapshot())
            except Exception as exc:  # never crash the server thread
                log.exception("health snapshot failed")
                self._send(500, {"status": "error", "error": type(exc).__name__})

        def _send(self, code: int, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, fmt: str, *args: Any) -> None:  # quiet access log
            log.debug("health: " + fmt, *args)

    return Handler


def start_health_server(state: WorkerState, host: str, port: int) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((host, port), make_handler(state))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, name="health", daemon=True).start()
    log.info("health server on http://%s:%d/health", host, server.server_address[1])
    return server
