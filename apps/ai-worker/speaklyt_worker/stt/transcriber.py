"""Engine-agnostic long-form transcription: language detection, model choice,
silence-aware chunking, timestamp offsetting and real progress reporting."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from speaklyt_worker import __version__
from speaklyt_worker.audio import SAMPLE_RATE, AudioChunk, plan_chunks
from speaklyt_worker.config import SUPPORTED_LANGUAGES, Settings
from speaklyt_worker.errors import (
    ErrorCode,
    JobCancelled,
    MeetingGone,
    PermanentError,
    ShutdownRequested,
    WorkerError,
)
from speaklyt_worker.stt.base import SttProvider, SttSegment, TranscribeOptions

log = logging.getLogger(__name__)

# Suggested (not default) value for STT_INITIAL_PROMPT_AZ; see docs/AI_MODELS.md.
# Initial prompts bias spelling/punctuation but can leak into the output on
# near-silent audio, so they are opt-in and should be evaluated first.
SUGGESTED_INITIAL_PROMPT_AZ = "Salam. Bu, Azərbaycan dilində işgüzar görüşdür."


@dataclass
class TranscriptResult:
    language: str
    language_probability: float | None
    segments: list[dict[str, Any]]
    full_text: str
    duration: float
    model: str
    metadata: dict[str, Any] = field(default_factory=dict)


def offset_segments(segments: list[SttSegment], offset: float, first_id: int) -> list[dict[str, Any]]:
    """Convert chunk-relative segments to transcript segments (shared
    ``transcriptSegmentSchema``) with absolute timestamps and sequential ids."""
    out: list[dict[str, Any]] = []
    next_id = first_id
    for seg in segments:
        text = seg.text.strip()
        if not text:
            continue
        item: dict[str, Any] = {
            "id": next_id,
            "start": round(max(0.0, seg.start + offset), 3),
            "end": round(max(0.0, seg.end + offset), 3),
            "text": text,
            "speaker": None,  # no diarization configured; never invent speakers
        }
        if seg.avg_logprob is not None:
            item["avgLogprob"] = round(seg.avg_logprob, 4)
        if seg.no_speech_prob is not None:
            item["noSpeechProb"] = round(seg.no_speech_prob, 4)
        out.append(item)
        next_id += 1
    return out


def choose_model(settings: Settings, language: str) -> str:
    if language == "az" and settings.stt_model_az:
        return settings.stt_model_az
    return settings.stt_model


def initial_prompt_for(settings: Settings, language: str) -> str | None:
    return settings.stt_initial_prompts.get(language)


def transcribe_audio(
    audio: np.ndarray,
    *,
    requested_language: str,
    settings: Settings,
    provider: SttProvider,
    on_progress: Callable[[float], None] = lambda _p: None,
    check_cancel: Callable[[], None] = lambda: None,
) -> TranscriptResult:
    """Transcribe the full signal. ``on_progress`` gets 0..100 (last segment
    end / duration). ``check_cancel`` is called between segments and chunks
    and may raise JobCancelled / MeetingGone."""
    duration = audio.size / SAMPLE_RATE
    started = time.monotonic()
    detection_prob: float | None = None

    try:
        if requested_language == "auto":
            detection = provider.get(settings.stt_model).detect_language(audio)
            language, detection_prob = detection.language, detection.probability
            log.info("auto-detected language %s (p=%.2f)", language, detection_prob)
        elif requested_language in SUPPORTED_LANGUAGES:
            language = requested_language
        else:
            raise PermanentError(f"unsupported language {requested_language!r}", ErrorCode.STT_FAILED)

        model_name = choose_model(settings, language)
        stt = provider.get(model_name)
        check_cancel()

        chunks: list[AudioChunk] = plan_chunks(audio, settings.stt_chunk_seconds)
        options = TranscribeOptions(
            language=language,
            beam_size=settings.stt_beam_size,
            vad=settings.stt_vad,
            initial_prompt=initial_prompt_for(settings, language),
        )
        segments: list[dict[str, Any]] = []
        for chunk in chunks:
            offset = chunk.start_seconds
            piece = audio[chunk.start_sample : chunk.end_sample]
            for seg in stt.transcribe(piece, options):
                new = offset_segments([seg], offset, len(segments))
                segments.extend(new)
                if new:
                    on_progress(min(100.0, new[-1]["end"] / duration * 100) if duration else 100.0)
                check_cancel()
            on_progress(min(100.0, chunk.end_seconds / duration * 100) if duration else 100.0)
            check_cancel()
    except (JobCancelled, MeetingGone, ShutdownRequested, WorkerError):
        raise
    except Exception as exc:
        raise PermanentError(f"transcription failed: {exc!r}", ErrorCode.STT_FAILED) from exc

    full_text = " ".join(s["text"] for s in segments)
    processing_seconds = time.monotonic() - started
    metadata = {
        "model": model_name,
        "device": stt.device,
        "computeType": stt.compute_type,
        "durationSeconds": round(duration, 3),
        "processingSeconds": round(processing_seconds, 3),
        "realTimeFactor": round(processing_seconds / duration, 4) if duration else None,
        "languageProbability": round(detection_prob, 4) if detection_prob is not None else None,
        "requestedLanguage": requested_language,
        "chunks": [{"start": round(c.start_seconds, 3), "end": round(c.end_seconds, 3)} for c in chunks],
        "vad": settings.stt_vad,
        "beamSize": settings.stt_beam_size,
        "initialPrompt": options.initial_prompt is not None,
        "workerVersion": __version__,
    }
    return TranscriptResult(
        language=language,
        language_probability=detection_prob,
        segments=segments,
        full_text=full_text,
        duration=duration,
        model=model_name,
        metadata=metadata,
    )
