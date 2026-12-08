"""TRANSCRIPTION job: decode → (detect language) → transcribe → store."""

from __future__ import annotations

import gc
import logging

from speaklyt_worker.audio import decode_audio, is_silent, resolve_audio_path
from speaklyt_worker.config import SUMMARY_LANGUAGES, TRANSCRIPTION_LANGUAGES
from speaklyt_worker.errors import ErrorCode, MeetingGone, PermanentError
from speaklyt_worker.jobs.context import JobContext
from speaklyt_worker.storage import delete_audio_file
from speaklyt_worker.stt.transcriber import transcribe_audio

log = logging.getLogger(__name__)

MIN_AUDIO_SECONDS = 0.3


def run_transcription(ctx: JobContext) -> None:
    job, repo, settings = ctx.job, ctx.repo, ctx.settings
    meeting = repo.get_meeting(job.meeting_id)
    if meeting is None:
        raise MeetingGone(job.meeting_id)

    language = job.payload.get("language") or meeting.language or "auto"
    if language not in TRANSCRIPTION_LANGUAGES:
        log.warning("job %s: unknown language %r, using auto", job.id, language)
        language = "auto"
    summary_language = job.payload.get("summaryLanguage") or meeting.summary_language or "same"
    if summary_language not in SUMMARY_LANGUAGES:
        summary_language = "same"
    analyze = bool(job.payload.get("analyze", False))

    # ── PREPARING_AUDIO ──
    ctx.report("PREPARING_AUDIO", 0, force=True)
    path = resolve_audio_path(settings.audio_storage_path, meeting.audio_file_path)
    audio = decode_audio(path, on_progress=lambda f: ctx.report("PREPARING_AUDIO", f * 100))
    duration = audio.size / 16000
    if duration < MIN_AUDIO_SECONDS or is_silent(audio):
        raise PermanentError(f"audio is empty or silent ({duration:.2f}s)", ErrorCode.AUDIO_EMPTY)
    if not repo.set_audio_duration(job.meeting_id, round(duration, 3)):
        raise MeetingGone(job.meeting_id)
    ctx.report("PREPARING_AUDIO", 100)

    # ── TRANSCRIBING ──
    ctx.report("TRANSCRIBING", 0, force=True)
    result = transcribe_audio(
        audio,
        requested_language=language,
        settings=settings,
        provider=ctx.stt,
        on_progress=lambda p: ctx.report("TRANSCRIBING", p),
        check_cancel=ctx.check_cancel,
    )
    del audio
    gc.collect()
    if not result.segments:
        raise PermanentError("no speech recognized (VAD/STT returned no segments)", ErrorCode.AUDIO_EMPTY)
    ctx.check_cancel()

    outcome = repo.complete_transcription(
        job,
        full_text=result.full_text,
        segments=result.segments,
        language=result.language,
        metadata=result.metadata,
        duration=round(duration, 3),
        analyze=analyze,
        summary_language=summary_language,
    )
    log.info("job %s: transcribed %.1fs of %s audio into %d segments in %.1fs (model %s)", job.id, duration,
             result.language, len(result.segments), result.metadata["processingSeconds"], result.model)
    if outcome.audio_to_delete:
        delete_audio_file(settings.audio_storage_path, outcome.audio_to_delete)
