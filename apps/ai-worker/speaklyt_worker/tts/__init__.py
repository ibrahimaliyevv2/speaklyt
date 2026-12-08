"""Text-to-speech extension point — NOT implemented.

Speaklyt does not synthesize speech today. If a feature needs it (e.g. reading
a summary aloud), add a provider here behind this protocol and keep it
self-hosted, matching the rest of the worker:

- Piper (https://github.com/rhasspy/piper, MIT; ONNX voices, fast on CPU;
  check voice availability/quality for az/tr/ru before committing), or
- Kokoro (Apache-2.0 82M model; limited language coverage — verify az/tr/ru).

Suggested wiring: a ``TTS`` job type handled in ``jobs/``, config via
``TTS_ENGINE`` / ``TTS_VOICE_<LANG>`` env vars, output written under
``AUDIO_STORAGE_PATH`` like uploads. Nothing imports this module yet.
"""

from __future__ import annotations

from typing import Protocol


class TextToSpeech(Protocol):
    name: str

    def synthesize(self, text: str, *, language: str, voice: str | None = None) -> bytes:
        """Return encoded audio (e.g. WAV/Opus) for ``text``."""
        ...
