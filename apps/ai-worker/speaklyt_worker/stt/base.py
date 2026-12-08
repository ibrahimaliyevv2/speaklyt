"""Speech-to-text provider interface.

Add another engine (e.g. a hosted API or whisper.cpp) by implementing
:class:`SpeechToText` and returning it from :class:`SttProvider.get`. The
transcription pipeline (``stt/transcriber.py``) only talks to this protocol.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np


@dataclass(frozen=True)
class SttSegment:
    """One recognized segment; times are relative to the audio passed in."""

    start: float
    end: float
    text: str
    avg_logprob: float | None = None
    no_speech_prob: float | None = None


@dataclass(frozen=True)
class LanguageDetection:
    language: str
    probability: float
    all_probabilities: dict[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class TranscribeOptions:
    language: str
    beam_size: int = 5
    vad: bool = True
    initial_prompt: str | None = None


class SpeechToText(Protocol):
    """A loaded speech recognition model."""

    name: str
    device: str
    compute_type: str

    def detect_language(self, audio: np.ndarray) -> LanguageDetection: ...

    def transcribe(self, audio: np.ndarray, options: TranscribeOptions) -> Iterator[SttSegment]:
        """Lazily yield segments (16 kHz mono float32 input) in time order."""
        ...


class SttProvider(Protocol):
    """Creates / caches SpeechToText instances by model name."""

    def get(self, model_name: str) -> SpeechToText: ...

    def loaded_models(self) -> list[str]: ...
