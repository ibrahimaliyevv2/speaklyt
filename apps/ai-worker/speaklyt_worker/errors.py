"""Error types plus the stable error codes and user-safe messages written on failure.

On failure the worker writes, on both ``processing_jobs`` and ``meetings``:
- ``error_code``: one of :class:`ErrorCode` (mirrors PROCESSING_ERROR_CODES in
  packages/shared/src/processing.ts); the web app localizes it;
- ``error_message``: a short user-safe English sentence (fallback text).
``processing_jobs.error_detail`` additionally gets internal detail and the
traceback; it is never shown to end users.
"""

from __future__ import annotations

from enum import StrEnum


class ErrorCode(StrEnum):
    AUDIO_MISSING = "AUDIO_MISSING"
    AUDIO_DECODE_FAILED = "AUDIO_DECODE_FAILED"
    AUDIO_EMPTY = "AUDIO_EMPTY"
    STT_FAILED = "STT_FAILED"
    STT_MODEL_UNAVAILABLE = "STT_MODEL_UNAVAILABLE"
    LLM_UNAVAILABLE = "LLM_UNAVAILABLE"
    LLM_MODEL_MISSING = "LLM_MODEL_MISSING"
    LLM_INVALID_OUTPUT = "LLM_INVALID_OUTPUT"
    ANALYSIS_FAILED = "ANALYSIS_FAILED"
    PROCESSING_TIMEOUT = "PROCESSING_TIMEOUT"
    INTERNAL = "INTERNAL"


DEFAULT_MESSAGES: dict[ErrorCode, str] = {
    ErrorCode.AUDIO_MISSING: "The audio file could not be found. Please upload it again.",
    ErrorCode.AUDIO_DECODE_FAILED: "The audio file could not be read. It may be corrupted or in an unsupported format.",
    ErrorCode.AUDIO_EMPTY: "The audio file contains no audible speech.",
    ErrorCode.STT_FAILED: "Transcription failed. Please try again.",
    ErrorCode.STT_MODEL_UNAVAILABLE: "The speech recognition model could not be loaded. Please contact your administrator.",
    ErrorCode.LLM_UNAVAILABLE: "The AI analysis service is not reachable. Please try again later.",
    ErrorCode.LLM_MODEL_MISSING: "The AI analysis model is not installed on the server.",
    ErrorCode.LLM_INVALID_OUTPUT: "The AI model returned an invalid analysis. Please try again.",
    ErrorCode.ANALYSIS_FAILED: "AI analysis failed. Please try again.",
    ErrorCode.PROCESSING_TIMEOUT: "Processing took too long and was stopped. Please try again.",
    ErrorCode.INTERNAL: "An unexpected error occurred while processing this meeting.",
}

TRANSCRIPT_AVAILABLE_SUFFIX = " The transcript is available; only the AI analysis failed."


def user_message(code: ErrorCode, *, transcript_available: bool = False) -> str:
    msg = DEFAULT_MESSAGES.get(code, DEFAULT_MESSAGES[ErrorCode.INTERNAL])
    if transcript_available:
        msg += TRANSCRIPT_AVAILABLE_SUFFIX
    return msg


class WorkerError(Exception):
    """A failure with a stable code, a user-safe message and internal detail."""

    code: ErrorCode = ErrorCode.INTERNAL
    transient: bool = False

    def __init__(self, detail: str, code: ErrorCode | None = None, message: str | None = None):
        super().__init__(detail)
        self.detail = detail
        if code is not None:
            self.code = code
        self._message = message

    @property
    def user_message(self) -> str:
        return self._message or user_message(self.code)


class PermanentError(WorkerError):
    """Retrying will not help (bad audio, missing model, invalid output...)."""


class TransientError(WorkerError):
    """Worth retrying later (service unreachable, timeouts, DB hiccups)."""

    transient = True


class JobCancelled(Exception):
    """The user requested cancellation (cancel_requested = true)."""


class ShutdownRequested(Exception):
    """The worker is stopping; the job is handed back to the queue."""


class MeetingGone(Exception):
    """The meeting (and its job, by cascade) was deleted while we were working."""
