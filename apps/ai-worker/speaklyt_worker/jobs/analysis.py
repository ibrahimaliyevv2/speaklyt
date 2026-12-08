"""ANALYSIS job: LLM analysis of an existing transcript."""

from __future__ import annotations

import logging

from speaklyt_worker.analysis.pipeline import AnalysisPipeline
from speaklyt_worker.analysis.prompts import resolve_output_language
from speaklyt_worker.config import SUPPORTED_LANGUAGES
from speaklyt_worker.errors import ErrorCode, MeetingGone, PermanentError
from speaklyt_worker.jobs.context import JobContext

log = logging.getLogger(__name__)


def run_analysis(ctx: JobContext) -> None:
    job, repo, settings = ctx.job, ctx.repo, ctx.settings
    meeting = repo.get_meeting(job.meeting_id)
    if meeting is None:
        raise MeetingGone(job.meeting_id)
    transcript = repo.get_transcript(job.meeting_id)
    if transcript is None:
        raise PermanentError("ANALYSIS job but no transcript exists", ErrorCode.ANALYSIS_FAILED)

    transcript_language = transcript.language if transcript.language in SUPPORTED_LANGUAGES else "en"
    requested = job.payload.get("summaryLanguage") or meeting.summary_language or "same"
    output_language = resolve_output_language(requested, transcript_language)
    if output_language not in SUPPORTED_LANGUAGES:
        output_language = transcript_language

    ctx.report("ANALYZING", 0, force=True)
    pipeline = AnalysisPipeline(
        ctx.llm,
        num_ctx=settings.ollama_num_ctx,
        on_progress=lambda stage, pct: ctx.report(stage, pct),
        check_cancel=ctx.check_cancel,
    )
    result = pipeline.run(transcript.segments, transcript_language=transcript_language,
                          output_language=output_language)
    ctx.check_cancel()
    inserted = repo.complete_analysis(
        job,
        workspace_id=meeting.workspace_id,
        analysis=result.analysis.model_dump(mode="json"),
        metadata=result.metadata,
    )
    log.info("job %s: analysis stored (%d chunks, %d LLM calls, %d action items, %d ms)", job.id,
             result.metadata["chunks"], result.metadata["llmCalls"], inserted, result.metadata["durationMs"])
