"""LLM provider interface.

The analysis pipeline only needs "send chat messages, get a JSON string that
should follow this JSON schema". Implement :class:`LLM` to add another local
runtime (llama.cpp server, vLLM, ...) or an external provider later.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(frozen=True)
class ChatMessage:
    role: str  # "system" | "user" | "assistant"
    content: str

    def as_dict(self) -> dict[str, str]:
        return {"role": self.role, "content": self.content}


@dataclass(frozen=True)
class LLMStatus:
    reachable: bool
    model_available: bool
    detail: str | None = None


class LLM(Protocol):
    model: str

    def ensure_ready(self) -> None:
        """Raise TransientError (LLM_UNAVAILABLE) if the service is unreachable
        or PermanentError (LLM_MODEL_MISSING) if the model is not installed."""
        ...

    def status(self) -> LLMStatus: ...

    def chat_json(self, messages: list[ChatMessage], schema: dict[str, Any]) -> str:
        """Return the raw assistant content, constrained to ``schema`` if supported."""
        ...
