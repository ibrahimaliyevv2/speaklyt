"""Ollama client (``/api/tags`` + ``/api/chat`` with JSON-schema structured output)."""

from __future__ import annotations

import logging
from typing import Any

import httpx

from speaklyt_worker.errors import ErrorCode, PermanentError, TransientError
from speaklyt_worker.llm.base import ChatMessage, LLMStatus

log = logging.getLogger(__name__)


def model_matches(wanted: str, installed: str) -> bool:
    """``qwen3`` matches ``qwen3:latest``; tags must otherwise match exactly."""
    w = wanted if ":" in wanted else f"{wanted}:latest"
    i = installed if ":" in installed else f"{installed}:latest"
    return w == i


class OllamaLLM:
    def __init__(
        self,
        base_url: str,
        model: str,
        *,
        num_ctx: int = 8192,
        temperature: float = 0.2,
        timeout: float = 900.0,
        keep_alive: str | None = "10m",
        transport: httpx.BaseTransport | None = None,
    ):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.num_ctx = num_ctx
        self.temperature = temperature
        self.keep_alive = keep_alive
        self._client = httpx.Client(
            base_url=self.base_url,
            timeout=httpx.Timeout(timeout, connect=5.0),
            transport=transport,
        )
        self._think_supported = True

    def close(self) -> None:
        self._client.close()

    # ── readiness ────────────────────────────────────────────────────────────

    def _installed_models(self, timeout: float | None = None) -> list[str]:
        try:
            resp = self._client.get("/api/tags", timeout=timeout) if timeout else self._client.get("/api/tags")
            resp.raise_for_status()
        except (httpx.TransportError, httpx.HTTPStatusError) as exc:
            raise TransientError(
                f"Ollama at {self.base_url} not reachable: {exc!r}", ErrorCode.LLM_UNAVAILABLE
            ) from exc
        data = resp.json()
        return [m.get("name") or m.get("model") or "" for m in data.get("models", [])]

    def ensure_ready(self) -> None:
        installed = self._installed_models()
        if not any(model_matches(self.model, name) for name in installed):
            raise PermanentError(
                f"Ollama model {self.model!r} is not installed (installed: {installed}). "
                f"Fix: run `ollama pull {self.model}` on the Ollama host.",
                ErrorCode.LLM_MODEL_MISSING,
                message=(
                    f"The AI analysis model ({self.model}) is not installed on the server. "
                    f"An administrator needs to run `ollama pull {self.model}`."
                ),
            )

    def status(self) -> LLMStatus:
        try:
            installed = self._installed_models(timeout=3.0)
        except TransientError as exc:
            return LLMStatus(reachable=False, model_available=False, detail=exc.detail)
        return LLMStatus(reachable=True, model_available=any(model_matches(self.model, n) for n in installed))

    # ── chat ─────────────────────────────────────────────────────────────────

    def _payload(self, messages: list[ChatMessage], schema: dict[str, Any]) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [m.as_dict() for m in messages],
            "stream": False,
            "format": schema,
            "options": {"temperature": self.temperature, "num_ctx": self.num_ctx},
        }
        if self._think_supported:
            payload["think"] = False  # qwen3: skip the reasoning trace (much faster, JSON-only output)
        if self.keep_alive:
            payload["keep_alive"] = self.keep_alive
        return payload

    def chat_json(self, messages: list[ChatMessage], schema: dict[str, Any]) -> str:
        for _ in range(2):
            try:
                resp = self._client.post("/api/chat", json=self._payload(messages, schema))
            except httpx.TransportError as exc:  # connect errors, timeouts, resets
                raise TransientError(f"Ollama request failed: {exc!r}", ErrorCode.LLM_UNAVAILABLE) from exc

            if resp.status_code == 200:
                data = resp.json()
                content = (data.get("message") or {}).get("content")
                if not isinstance(content, str):
                    raise PermanentError(f"Ollama response has no content: {str(data)[:500]}",
                                         ErrorCode.LLM_INVALID_OUTPUT)
                return content

            body = resp.text[:1000]
            if resp.status_code == 400 and "think" in body.lower() and self._think_supported:
                # Older Ollama / non-thinking model rejects the `think` flag: retry without it.
                log.info("Ollama rejected think=false (%s); retrying without it", body)
                self._think_supported = False
                continue
            if resp.status_code == 404 and "not found" in body.lower():
                raise PermanentError(
                    f"Ollama model {self.model!r} not found: {body}. Fix: `ollama pull {self.model}`.",
                    ErrorCode.LLM_MODEL_MISSING,
                    message=(
                        f"The AI analysis model ({self.model}) is not installed on the server. "
                        f"An administrator needs to run `ollama pull {self.model}`."
                    ),
                )
            if resp.status_code >= 500:
                # Includes out-of-memory while loading the model; retry later.
                raise TransientError(f"Ollama HTTP {resp.status_code}: {body}", ErrorCode.LLM_UNAVAILABLE)
            raise PermanentError(f"Ollama HTTP {resp.status_code}: {body}", ErrorCode.ANALYSIS_FAILED)
        raise PermanentError("Ollama rejected the request twice", ErrorCode.ANALYSIS_FAILED)
