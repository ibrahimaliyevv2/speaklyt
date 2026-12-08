"""Pydantic mirror of packages/shared/src/analysis.ts (the stored contract), plus
the looser "LLM output" models that are sent to Ollama as JSON schemas.

Field names are camelCase on purpose: they are the JSON keys of the contract.
Like zod objects, unknown keys are ignored (stripped).
"""

from __future__ import annotations

import copy
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

# ── Stored contract (mirror of analysis.ts) ──────────────────────────────────

Evidence = Annotated[str, StringConstraints(min_length=1)]
Timestamp = Annotated[float, Field(ge=0)] | None
IsoDate = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d{2}-\d{2}$")]

SENTIMENT_LEVELS = ("positive", "neutral", "negative", "mixed")
PURCHASE_INTENT_LEVELS = ("low", "medium", "high", "unclear")
SentimentLevel = Literal["positive", "neutral", "negative", "mixed"]
PurchaseIntentLevel = Literal["low", "medium", "high", "unclear"]


class _Model(BaseModel):
    model_config = ConfigDict(extra="ignore")


class DetailedSummarySection(_Model):
    heading: str
    content: str


class KeyPoint(_Model):
    point: str
    evidence: Evidence | None
    timestamp: Timestamp


class Decision(_Model):
    decision: str
    context: str | None
    evidence: Evidence
    timestamp: Timestamp


class ExtractedActionItem(_Model):
    title: str
    description: str | None
    assignee: str | None
    dueDateText: str | None
    dueDate: IsoDate | None
    evidence: Evidence
    timestamp: Timestamp


class SentimentShift(_Model):
    description: str
    timestamp: Timestamp


class Sentiment(_Model):
    overall: SentimentLevel
    score: Annotated[float, Field(ge=-1, le=1)] | None
    summary: str
    shifts: list[SentimentShift]


class Objection(_Model):
    objection: str
    response: str | None
    resolved: bool | None
    evidence: Evidence
    timestamp: Timestamp


class PurchaseIntent(_Model):
    level: PurchaseIntentLevel
    evidence: Evidence | None


class PricingConcern(_Model):
    concern: str
    evidence: Evidence
    timestamp: Timestamp


class UnansweredQuestion(_Model):
    question: str
    evidence: Evidence
    timestamp: Timestamp


class FollowUpOpportunity(_Model):
    opportunity: str
    rationale: str | None


class SalesInsights(_Model):
    purchaseIntent: PurchaseIntent | None
    objections: list[Objection]
    pricingConcerns: list[PricingConcern]
    unansweredQuestions: list[UnansweredQuestion]
    followUpOpportunities: list[FollowUpOpportunity]


class FollowUpSuggestion(_Model):
    suggestion: str
    rationale: str | None


class MeetingAnalysisData(_Model):
    outputLanguage: str
    executiveSummary: str | None
    detailedSummary: list[DetailedSummarySection]
    keyPoints: list[KeyPoint]
    decisions: list[Decision]
    actionItems: list[ExtractedActionItem]
    sentiment: Sentiment | None
    objections: list[Objection]
    salesInsights: SalesInsights | None
    followUpSuggestions: list[FollowUpSuggestion]


class TranscriptSegment(_Model):
    id: int
    start: Annotated[float, Field(ge=0)]
    end: Annotated[float, Field(ge=0)]
    text: str
    speaker: str | None
    avgLogprob: float | None = None
    noSpeechProb: float | None = None


# ── LLM output models (what we ask the model to produce) ─────────────────────
# Lenient on purpose: invalid individual items are dropped later by grounding
# instead of failing the whole response. Timestamps are never taken from the
# model; they come from the matched transcript segment.


class LlmKeyPoint(_Model):
    point: str
    evidence: str | None = None


class LlmDecision(_Model):
    decision: str
    context: str | None = None
    evidence: str


class LlmActionItem(_Model):
    title: str
    description: str | None = None
    assignee: str | None = None
    dueDateText: str | None = None
    dueDate: str | None = None
    evidence: str


class LlmSection(_Model):
    heading: str
    content: str


class Pass1Extraction(_Model):
    """Map step of pass 1 (one transcript chunk)."""

    notes: list[str] = Field(default_factory=list)
    keyPoints: list[LlmKeyPoint] = Field(default_factory=list)
    decisions: list[LlmDecision] = Field(default_factory=list)
    actionItems: list[LlmActionItem] = Field(default_factory=list)


class Pass1Summary(_Model):
    """Reduce step of pass 1 (over chunk notes)."""

    executiveSummary: str | None = None
    detailedSummary: list[LlmSection] = Field(default_factory=list)


class Pass1Full(Pass1Summary):
    """Single-call pass 1 for transcripts that fit in one context window."""

    keyPoints: list[LlmKeyPoint] = Field(default_factory=list)
    decisions: list[LlmDecision] = Field(default_factory=list)
    actionItems: list[LlmActionItem] = Field(default_factory=list)


class LlmObjection(_Model):
    objection: str
    response: str | None = None
    resolved: bool | None = None
    evidence: str


class LlmConcern(_Model):
    concern: str
    evidence: str


class LlmQuestion(_Model):
    question: str
    evidence: str


class LlmShift(_Model):
    description: str
    evidence: str | None = None


class LlmOpportunity(_Model):
    opportunity: str
    rationale: str | None = None


class LlmSuggestion(_Model):
    suggestion: str
    rationale: str | None = None


class LlmPurchaseIntent(_Model):
    level: PurchaseIntentLevel
    evidence: str | None = None


class Pass2Extraction(_Model):
    """Map step of pass 2 (one transcript chunk)."""

    toneNotes: list[str] = Field(default_factory=list)
    shifts: list[LlmShift] = Field(default_factory=list)
    salesSignals: bool = False
    objections: list[LlmObjection] = Field(default_factory=list)
    pricingConcerns: list[LlmConcern] = Field(default_factory=list)
    unansweredQuestions: list[LlmQuestion] = Field(default_factory=list)
    purchaseIntentEvidence: list[str] = Field(default_factory=list)


class LlmSentiment(_Model):
    overall: SentimentLevel
    score: float | None = None
    summary: str


class Pass2Synthesis(_Model):
    """Reduce step of pass 2 (over chunk insights)."""

    sentiment: LlmSentiment | None = None
    isSalesConversation: bool = False
    purchaseIntent: LlmPurchaseIntent | None = None
    followUpOpportunities: list[LlmOpportunity] = Field(default_factory=list)
    followUpSuggestions: list[LlmSuggestion] = Field(default_factory=list)


class Pass2Full(Pass2Synthesis):
    """Single-call pass 2 for transcripts that fit in one context window."""

    shifts: list[LlmShift] = Field(default_factory=list)
    objections: list[LlmObjection] = Field(default_factory=list)
    pricingConcerns: list[LlmConcern] = Field(default_factory=list)
    unansweredQuestions: list[LlmQuestion] = Field(default_factory=list)


def json_schema_for(model: type[BaseModel]) -> dict[str, Any]:
    """Self-contained JSON schema for Ollama's ``format`` (refs inlined,
    titles/defaults removed, every property required so the grammar always
    emits the full object)."""
    raw = model.model_json_schema()
    defs = raw.pop("$defs", {})

    def walk(node: Any) -> Any:
        if isinstance(node, dict):
            if "$ref" in node:
                name = node["$ref"].split("/")[-1]
                return walk(copy.deepcopy(defs[name]))
            out = {k: walk(v) for k, v in node.items() if k not in ("title", "default")}
            if out.get("type") == "object" and "properties" in out:
                out["required"] = list(out["properties"].keys())
                out["additionalProperties"] = False
            return out
        if isinstance(node, list):
            return [walk(v) for v in node]
        return node

    return walk(raw)
