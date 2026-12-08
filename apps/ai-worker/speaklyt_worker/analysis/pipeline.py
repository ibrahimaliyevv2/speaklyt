"""Two-pass, map-reduce meeting analysis with evidence grounding.

Pass 1 (stage ANALYZING): summaries, key points, decisions, action items.
Pass 2 (stage GENERATING_INSIGHTS): sentiment, sales insights, follow-ups.
Transcripts that fit one context window use one call per pass; longer ones
are mapped chunk by chunk and reduced over the chunk notes.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import re
import time
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

from speaklyt_worker.analysis import prompts
from speaklyt_worker.analysis.chunking import (
    chunk_token_budget,
    chunk_transcript,
    dedupe,
)
from speaklyt_worker.analysis.grounding import (
    TranscriptIndex,
    assignee_supported,
    mentions_absolute_date,
)
from speaklyt_worker.analysis.schema import (
    Decision,
    DetailedSummarySection,
    ExtractedActionItem,
    FollowUpOpportunity,
    FollowUpSuggestion,
    KeyPoint,
    LlmActionItem,
    LlmConcern,
    LlmDecision,
    LlmKeyPoint,
    LlmObjection,
    LlmQuestion,
    LlmShift,
    MeetingAnalysisData,
    Objection,
    Pass1Extraction,
    Pass1Full,
    Pass1Summary,
    Pass2Extraction,
    Pass2Full,
    Pass2Synthesis,
    PricingConcern,
    PurchaseIntent,
    SalesInsights,
    Sentiment,
    SentimentShift,
    UnansweredQuestion,
    json_schema_for,
)
from speaklyt_worker.errors import ErrorCode, PermanentError
from speaklyt_worker.llm.base import LLM, ChatMessage

log = logging.getLogger(__name__)

M = TypeVar("M", bound=BaseModel)

STAGE_ANALYZING = "ANALYZING"
STAGE_INSIGHTS = "GENERATING_INSIGHTS"

MAX_KEY_POINTS = 12


def _strip_wrappers(raw: str) -> str:
    """Remove <think> blocks and ``` fences some models emit despite `format`."""
    text = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
    fence = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, flags=re.DOTALL)
    return fence.group(1) if fence else text


def parse_model(raw: str, model: type[M]) -> M:
    """Parse + validate; raises ValueError with a readable message."""
    text = _strip_wrappers(raw)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"invalid JSON: {exc}") from exc
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        raise ValueError(f"schema validation failed: {exc}") from exc


@dataclass
class AnalysisStats:
    llm_calls: int = 0
    repairs: int = 0
    dropped: Counter = field(default_factory=Counter)


@dataclass
class AnalysisResult:
    analysis: MeetingAnalysisData
    metadata: dict[str, Any]


class AnalysisPipeline:
    def __init__(
        self,
        llm: LLM,
        *,
        num_ctx: int,
        on_progress: Callable[[str, float], None] = lambda _s, _p: None,
        check_cancel: Callable[[], None] = lambda: None,
    ):
        self.llm = llm
        self.num_ctx = num_ctx
        self.on_progress = on_progress
        self.check_cancel = check_cancel
        self.stats = AnalysisStats()

    # ── LLM call with one repair retry ───────────────────────────────────────

    def call(self, messages: list[ChatMessage], model: type[M]) -> M:
        schema = json_schema_for(model)
        self.check_cancel()
        raw = self.llm.chat_json(messages, schema)
        self.stats.llm_calls += 1
        try:
            return parse_model(raw, model)
        except ValueError as first:
            log.warning("LLM output invalid (%s); attempting one repair", str(first)[:300])
            self.stats.repairs += 1
            self.check_cancel()
            raw2 = self.llm.chat_json(prompts.repair_messages(messages, raw, str(first)), schema)
            self.stats.llm_calls += 1
            try:
                return parse_model(raw2, model)
            except ValueError as second:
                raise PermanentError(
                    f"LLM output invalid after repair: {second}; raw={raw2[:1000]!r}",
                    ErrorCode.LLM_INVALID_OUTPUT,
                ) from second

    # ── grounding ────────────────────────────────────────────────────────────

    def _ground_key_points(self, idx: TranscriptIndex, items: list[LlmKeyPoint]) -> list[KeyPoint]:
        out = []
        for kp in items:
            if not kp.point.strip():
                continue
            m = idx.find(kp.evidence)
            if kp.evidence and not m:
                self.stats.dropped["keyPointEvidence"] += 1
            out.append(KeyPoint(point=kp.point.strip(), evidence=m.quote if m else None,
                                timestamp=m.timestamp if m else None))
        return out

    def _ground_decisions(self, idx: TranscriptIndex, items: list[LlmDecision]) -> list[Decision]:
        out = []
        for d in items:
            m = idx.find(d.evidence)
            if not m or not d.decision.strip():
                self.stats.dropped["decisions"] += 1
                continue
            out.append(Decision(decision=d.decision.strip(), context=_clean(d.context), evidence=m.quote,
                                timestamp=m.timestamp))
        return out

    def _ground_action_items(self, idx: TranscriptIndex, items: list[LlmActionItem]) -> list[ExtractedActionItem]:
        out = []
        for a in items:
            m = idx.find(a.evidence)
            if not m or not a.title.strip():
                self.stats.dropped["actionItems"] += 1
                continue
            assignee = _clean(a.assignee)
            if assignee and not assignee_supported(assignee, m.quote):
                self.stats.dropped["assignees"] += 1
                assignee = None
            due_text = _clean(a.dueDateText)
            due = _valid_iso_date(a.dueDate)
            if due and not mentions_absolute_date(due_text, m.quote):
                self.stats.dropped["dueDates"] += 1
                due = None
            out.append(ExtractedActionItem(
                title=a.title.strip()[:300],
                description=_clean(a.description),
                assignee=assignee,
                dueDateText=due_text,
                dueDate=due,
                evidence=m.quote,
                timestamp=m.timestamp,
            ))
        return out

    def _ground_objections(self, idx: TranscriptIndex, items: list[LlmObjection]) -> list[Objection]:
        out = []
        for o in items:
            m = idx.find(o.evidence)
            if not m or not o.objection.strip():
                self.stats.dropped["objections"] += 1
                continue
            out.append(Objection(objection=o.objection.strip(), response=_clean(o.response), resolved=o.resolved,
                                 evidence=m.quote, timestamp=m.timestamp))
        return out

    def _ground_concerns(self, idx: TranscriptIndex, items: list[LlmConcern]) -> list[PricingConcern]:
        out = []
        for c in items:
            m = idx.find(c.evidence)
            if not m or not c.concern.strip():
                self.stats.dropped["pricingConcerns"] += 1
                continue
            out.append(PricingConcern(concern=c.concern.strip(), evidence=m.quote, timestamp=m.timestamp))
        return out

    def _ground_questions(self, idx: TranscriptIndex, items: list[LlmQuestion]) -> list[UnansweredQuestion]:
        out = []
        for q in items:
            m = idx.find(q.evidence)
            if not m or not q.question.strip():
                self.stats.dropped["unansweredQuestions"] += 1
                continue
            out.append(UnansweredQuestion(question=q.question.strip(), evidence=m.quote, timestamp=m.timestamp))
        return out

    def _ground_shifts(self, idx: TranscriptIndex, items: list[LlmShift]) -> list[SentimentShift]:
        out = []
        for s in items:
            if not s.description.strip():
                continue
            m = idx.find(s.evidence)
            out.append(SentimentShift(description=s.description.strip(), timestamp=m.timestamp if m else None))
        return out

    # ── main entry ───────────────────────────────────────────────────────────

    def run(self, segments: list[dict[str, Any]], *, transcript_language: str, output_language: str) -> AnalysisResult:
        started = time.monotonic()
        idx = TranscriptIndex(segments)
        chunks = chunk_transcript(segments, chunk_token_budget(self.num_ctx))
        transcript_chars = sum(len(str(s.get("text", ""))) for s in segments)
        lang_kwargs = {"output_language": output_language, "transcript_language": transcript_language}

        if not chunks or transcript_chars == 0:
            analysis = _empty_analysis(output_language)
            self.on_progress(STAGE_INSIGHTS, 100)
            return AnalysisResult(analysis, self._metadata(0, started, transcript_chars))

        self.llm.ensure_ready()
        n = len(chunks)

        # ── pass 1 ──
        self.on_progress(STAGE_ANALYZING, 0)
        if n == 1:
            p1 = self.call(prompts.pass1_full(chunks[0].text, **lang_kwargs), Pass1Full)
            summary: Pass1Summary = p1
            raw_kp, raw_dec, raw_ai = p1.keyPoints, p1.decisions, p1.actionItems
        else:
            notes: list[list[str]] = []
            raw_kp, raw_dec, raw_ai = [], [], []
            for c in chunks:
                ext = self.call(prompts.pass1_extract(c.text, index=c.index, total=n, **lang_kwargs),
                                Pass1Extraction)
                notes.append([x.strip() for x in ext.notes if x.strip()])
                raw_kp += ext.keyPoints
                raw_dec += ext.decisions
                raw_ai += ext.actionItems
                self.on_progress(STAGE_ANALYZING, (c.index + 1) / (n + 1) * 100)
            raw_dec = dedupe(raw_dec, key=lambda d: d.decision, evidence=lambda d: d.evidence)
            raw_ai = dedupe(raw_ai, key=lambda a: a.title, evidence=lambda a: a.evidence)
            summary = self.call(
                prompts.pass1_reduce(notes, decisions=[d.decision for d in raw_dec],
                                     action_items=[a.title for a in raw_ai], **lang_kwargs),
                Pass1Summary,
            )
        key_points = dedupe(self._ground_key_points(idx, raw_kp), key=lambda k: k.point,
                            evidence=lambda k: k.evidence)[:MAX_KEY_POINTS]
        decisions = self._ground_decisions(idx, raw_dec)
        action_items = dedupe(self._ground_action_items(idx, raw_ai), key=lambda a: a.title,
                              evidence=lambda a: a.evidence)
        self.on_progress(STAGE_ANALYZING, 100)

        # ── pass 2 ──
        self.on_progress(STAGE_INSIGHTS, 0)
        if n == 1:
            p2 = self.call(prompts.pass2_full(chunks[0].text, **lang_kwargs), Pass2Full)
            synth: Pass2Synthesis = p2
            raw_shifts, raw_obj, raw_conc, raw_q = p2.shifts, p2.objections, p2.pricingConcerns, p2.unansweredQuestions
        else:
            tone: list[str] = []
            raw_shifts, raw_obj, raw_conc, raw_q = [], [], [], []
            intent_quotes: list[str] = []
            sales_parts = 0
            for c in chunks:
                ext2 = self.call(prompts.pass2_extract(c.text, index=c.index, total=n, **lang_kwargs),
                                 Pass2Extraction)
                tone += ext2.toneNotes
                raw_shifts += ext2.shifts
                raw_obj += ext2.objections
                raw_conc += ext2.pricingConcerns
                raw_q += ext2.unansweredQuestions
                intent_quotes += [q for q in ext2.purchaseIntentEvidence if idx.find(q)]
                sales_parts += int(ext2.salesSignals)
                self.on_progress(STAGE_INSIGHTS, (c.index + 1) / (n + 1) * 100)
            raw_obj = dedupe(raw_obj, key=lambda o: o.objection, evidence=lambda o: o.evidence)
            raw_conc = dedupe(raw_conc, key=lambda o: o.concern, evidence=lambda o: o.evidence)
            raw_q = dedupe(raw_q, key=lambda o: o.question, evidence=lambda o: o.evidence)
            synth = self.call(
                prompts.pass2_reduce(
                    {
                        "partsWithSalesContent": f"{sales_parts} of {n}",
                        "toneNotes": tone,
                        "toneShifts": [s.description for s in raw_shifts],
                        "objections": [o.objection for o in raw_obj],
                        "pricingConcerns": [c.concern for c in raw_conc],
                        "unansweredQuestions": [q.question for q in raw_q],
                        "purchaseIntentQuotes": intent_quotes[:10],
                    },
                    **lang_kwargs,
                ),
                Pass2Synthesis,
            )

        sentiment = None
        if synth.sentiment is not None:
            score = synth.sentiment.score
            sentiment = Sentiment(
                overall=synth.sentiment.overall,
                score=None if score is None else max(-1.0, min(1.0, float(score))),
                summary=synth.sentiment.summary.strip(),
                shifts=self._ground_shifts(idx, raw_shifts),
            )

        objections = self._ground_objections(idx, raw_obj)
        sales: SalesInsights | None = None
        if synth.isSalesConversation:
            intent = None
            if synth.purchaseIntent is not None:
                m = idx.find(synth.purchaseIntent.evidence)
                intent = PurchaseIntent(level=synth.purchaseIntent.level, evidence=m.quote if m else None)
            sales = SalesInsights(
                purchaseIntent=intent,
                objections=objections,
                pricingConcerns=self._ground_concerns(idx, raw_conc),
                unansweredQuestions=self._ground_questions(idx, raw_q),
                followUpOpportunities=[
                    FollowUpOpportunity(opportunity=o.opportunity.strip(), rationale=_clean(o.rationale))
                    for o in synth.followUpOpportunities if o.opportunity.strip()
                ],
            )
        self.on_progress(STAGE_INSIGHTS, 100)

        analysis = MeetingAnalysisData(
            outputLanguage=output_language,
            executiveSummary=_clean(summary.executiveSummary),
            detailedSummary=[
                DetailedSummarySection(heading=s.heading.strip(), content=s.content.strip())
                for s in summary.detailedSummary if s.content.strip()
            ],
            keyPoints=key_points,
            decisions=dedupe(decisions, key=lambda d: d.decision, evidence=lambda d: d.evidence),
            actionItems=action_items,
            sentiment=sentiment,
            objections=sales.objections if sales else [],
            salesInsights=sales,
            followUpSuggestions=[
                FollowUpSuggestion(suggestion=s.suggestion.strip(), rationale=_clean(s.rationale))
                for s in synth.followUpSuggestions if s.suggestion.strip()
            ],
        )
        # Round-trip through the contract model as a final guard.
        analysis = MeetingAnalysisData.model_validate(analysis.model_dump())
        return AnalysisResult(analysis, self._metadata(n, started, transcript_chars))

    def _metadata(self, chunks: int, started: float, transcript_chars: int) -> dict[str, Any]:
        return {
            "model": getattr(self.llm, "model", None),
            "promptVersion": prompts.PROMPT_VERSION,
            "chunks": chunks,
            "durationMs": int((time.monotonic() - started) * 1000),
            "transcriptChars": transcript_chars,
            "numCtx": self.num_ctx,
            "llmCalls": self.stats.llm_calls,
            "repairs": self.stats.repairs,
            "droppedUngrounded": dict(self.stats.dropped),
        }


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


def _valid_iso_date(value: str | None) -> str | None:
    if not value or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value.strip()):
        return None
    try:
        return dt.date.fromisoformat(value.strip()).isoformat()
    except ValueError:
        return None


def _empty_analysis(output_language: str) -> MeetingAnalysisData:
    return MeetingAnalysisData(
        outputLanguage=output_language,
        executiveSummary=None,
        detailedSummary=[],
        keyPoints=[],
        decisions=[],
        actionItems=[],
        sentiment=None,
        objections=[],
        salesInsights=None,
        followUpSuggestions=[],
    )
