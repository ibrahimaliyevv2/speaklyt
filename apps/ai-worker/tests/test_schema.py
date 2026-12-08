import json

import pytest
from fakes import FakeLLM
from pydantic import ValidationError

from speaklyt_worker.analysis.pipeline import AnalysisPipeline, parse_model
from speaklyt_worker.analysis.schema import (
    MeetingAnalysisData,
    Pass1Full,
    TranscriptSegment,
    json_schema_for,
)
from speaklyt_worker.errors import ErrorCode, PermanentError

VALID = {
    "outputLanguage": "az",
    "executiveSummary": "Qısa xülasə.",
    "detailedSummary": [{"heading": "Giriş", "content": "Mətn."}],
    "keyPoints": [{"point": "Qiymət", "evidence": None, "timestamp": None}],
    "decisions": [{"decision": "Pilot", "context": None, "evidence": "pilot layihəni", "timestamp": 10.0}],
    "actionItems": [{"title": "Göndər", "description": None, "assignee": "İlham", "dueDateText": "cümə",
                     "dueDate": None, "evidence": "İlham göndərəcək", "timestamp": 16}],
    "sentiment": {"overall": "mixed", "score": 0.1, "summary": "...", "shifts": []},
    "objections": [],
    "salesInsights": {
        "purchaseIntent": {"level": "medium", "evidence": None},
        "objections": [],
        "pricingConcerns": [{"concern": "bahadır", "evidence": "bir az bahadır", "timestamp": 5}],
        "unansweredQuestions": [],
        "followUpOpportunities": [{"opportunity": "Endirim", "rationale": None}],
    },
    "followUpSuggestions": [{"suggestion": "Zəng et", "rationale": None}],
}


def test_contract_accepts_valid_document_and_strips_unknown_keys():
    doc = dict(VALID, extra="ignored")
    m = MeetingAnalysisData.model_validate(doc)
    dumped = m.model_dump(mode="json")
    assert "extra" not in dumped
    assert set(dumped) == set(VALID)
    assert dumped["actionItems"][0]["timestamp"] == 16.0


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: d["decisions"][0].update(evidence=""),
        lambda d: d["actionItems"][0].update(dueDate="next friday"),
        lambda d: d["sentiment"].update(overall="angry"),
        lambda d: d["sentiment"].update(score=1.5),
        lambda d: d["keyPoints"][0].update(timestamp=-1),
        lambda d: d["salesInsights"]["purchaseIntent"].update(level="very high"),
        lambda d: d.pop("followUpSuggestions"),
    ],
)
def test_contract_rejects_invalid(mutate):
    doc = json.loads(json.dumps(VALID))
    mutate(doc)
    with pytest.raises(ValidationError):
        MeetingAnalysisData.model_validate(doc)


def test_transcript_segment_contract():
    TranscriptSegment.model_validate({"id": 0, "start": 0, "end": 1.5, "text": "x", "speaker": None})
    with pytest.raises(ValidationError):
        TranscriptSegment.model_validate({"id": 0, "start": -1, "end": 1, "text": "x", "speaker": None})


def test_json_schema_is_self_contained_and_strict():
    schema = json_schema_for(Pass1Full)
    text = json.dumps(schema)
    assert "$ref" not in text and "$defs" not in text
    assert set(schema["required"]) == set(schema["properties"])
    item = schema["properties"]["actionItems"]["items"]
    assert item["type"] == "object" and "evidence" in item["required"]


def test_parse_model_handles_fences_and_think_blocks():
    raw = "<think>hmm</think>\n```json\n{\"executiveSummary\": null}\n```"
    m = parse_model(raw, Pass1Full)
    assert m.executiveSummary is None and m.actionItems == []
    with pytest.raises(ValueError):
        parse_model("{not json", Pass1Full)


def _pipeline(llm):
    return AnalysisPipeline(llm, num_ctx=8192)


def test_repair_path_recovers_after_one_invalid_answer(az_segments):
    good = {"executiveSummary": "OK", "detailedSummary": [], "keyPoints": [], "decisions": [], "actionItems": []}
    llm = FakeLLM({
        "pass1_full": ["{\"executiveSummary\": ", good],  # truncated JSON, then valid
        "pass2_full": {"sentiment": None, "isSalesConversation": False, "purchaseIntent": None,
                       "followUpOpportunities": [], "followUpSuggestions": [], "shifts": [], "objections": [],
                       "pricingConcerns": [], "unansweredQuestions": []},
    })
    p = _pipeline(llm)
    res = p.run(az_segments, transcript_language="az", output_language="az")
    assert res.analysis.executiveSummary == "OK"
    assert res.metadata["repairs"] == 1
    # the repair request includes the bad output and the error
    repair_msgs = llm.calls[1][1]
    assert repair_msgs[-2].role == "assistant" and "not valid" in repair_msgs[-1].content


def test_invalid_after_repair_raises_llm_invalid_output(az_segments):
    llm = FakeLLM({"pass1_full": ["nope", "{\"keyPoints\": 5}"]})
    with pytest.raises(PermanentError) as e:
        _pipeline(llm).run(az_segments, transcript_language="az", output_language="az")
    assert e.value.code == ErrorCode.LLM_INVALID_OUTPUT
