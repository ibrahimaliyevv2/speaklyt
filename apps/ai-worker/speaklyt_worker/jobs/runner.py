"""Runs one claimed job and maps every outcome onto the DB state machine."""

from __future__ import annotations

import logging
import traceback

import psycopg

from speaklyt_worker.errors import (
    TRANSCRIPT_AVAILABLE_SUFFIX,
    ErrorCode,
    JobCancelled,
    MeetingGone,
    WorkerError,
    user_message,
)
from speaklyt_worker.jobs.analysis import run_analysis
from speaklyt_worker.jobs.context import JobContext, ShutdownRequested
from speaklyt_worker.jobs.transcription import run_transcription

log = logging.getLogger(__name__)

HANDLERS = {
    "TRANSCRIPTION": run_transcription,
    "ANALYSIS": run_analysis,
}


def backoff_seconds(base: int, attempts: int) -> int:
    """30 s, 60 s, 120 s, ... (attempts is the 1-based attempt that just failed)."""
    return int(base * (2 ** max(0, attempts - 1)))


def run_job(ctx: JobContext) -> str:
    """Execute the job; returns the resulting job status for logging/tests."""
    job, repo = ctx.job, ctx.repo
    handler = HANDLERS.get(job.job_type)
    try:
        if handler is None:
            raise WorkerError(f"unknown job type {job.job_type!r}", ErrorCode.INTERNAL)
        handler(ctx)
        return "COMPLETED"
    except JobCancelled:
        log.info("job %s cancelled by user", job.id)
        repo.cancel_job(job)
        return "CANCELLED"
    except MeetingGone:
        log.info("job %s: meeting %s was deleted; stopping quietly", job.id, job.meeting_id)
        return "GONE"
    except ShutdownRequested:
        log.info("job %s handed back to the queue (worker shutdown)", job.id)
        repo.release_job(job)
        return "RELEASED"
    except psycopg.errors.ForeignKeyViolation:
        log.info("job %s: meeting %s vanished during write; stopping quietly", job.id, job.meeting_id)
        return "GONE"
    except WorkerError as exc:
        return _handle_error(ctx, exc.code, exc.user_message, exc.detail, exc.transient)
    except (psycopg.OperationalError, psycopg.errors.SerializationFailure) as exc:
        return _handle_error(ctx, ErrorCode.INTERNAL, user_message(ErrorCode.INTERNAL), repr(exc), True)
    except Exception as exc:
        log.exception("job %s crashed", job.id)
        return _handle_error(ctx, ErrorCode.INTERNAL, user_message(ErrorCode.INTERNAL), repr(exc), False)


def _handle_error(ctx: JobContext, code: ErrorCode, message: str, detail: str, transient: bool) -> str:
    job, repo = ctx.job, ctx.repo
    full_detail = f"{detail}\n\n{traceback.format_exc()}"
    if transient and job.attempts < job.max_attempts:
        delay = backoff_seconds(ctx.settings.retry_backoff_base, job.attempts)
        log.warning("job %s transient failure (%s), retry %d/%d in %ss: %s", job.id, code, job.attempts + 1,
                    job.max_attempts, delay, detail)
        repo.retry_job(job, delay_seconds=delay, code=str(code), message=message, detail=full_detail)
        return "PENDING"
    if job.job_type == "ANALYSIS" and not message.endswith(TRANSCRIPT_AVAILABLE_SUFFIX) and _has_transcript(ctx):
        message += TRANSCRIPT_AVAILABLE_SUFFIX
    log.error("job %s failed (%s): %s", job.id, code, detail)
    repo.fail_job(job, code=str(code), message=message, detail=full_detail)
    return "FAILED"


def _has_transcript(ctx: JobContext) -> bool:
    try:
        return ctx.repo.get_transcript(ctx.job.meeting_id) is not None
    except Exception:
        return False
