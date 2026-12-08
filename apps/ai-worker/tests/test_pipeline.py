import copy
import itertools

from fakes import FakeLLM

from speaklyt_worker.analysis.chunking import chunk_transcript, dedupe, estimate_tokens
from speaklyt_worker.analysis.pipeline import AnalysisPipeline
from speaklyt_worker.analysis.schema import LlmActionItem

PASS1 = {
    "executiveSummary": "Görüşdə CRM sisteminin qiyməti və pilot layihə müzakirə olundu.",
    "detailedSummary": [{"heading": "Qiymət", "content": "Müştəri qiyməti baha hesab edir."},
                        {"heading": "Boş", "content": "  "}],
    "keyPoints": [
        {"point": "Qiymət büdcə üçün bahadır", "evidence": "Qiymət bizim büdcə üçün bir az bahadır"},
        {"point": "Uydurma fakt", "evidence": "Bu cümlə transkriptdə yoxdur və olmayıb"},
    ],
    "decisions": [
        {"decision": "Pilot martın 15-də başlayır", "context": None,
         "evidence": "Biz razılaşdıq ki, pilot layihəni martın 15-də başladaq."},
        {"decision": "Müqavilə imzalandı", "context": None, "evidence": "müqavilə dünən imzalandı"},
    ],
    "actionItems": [
        {"title": "Müqavilə layihəsini göndərmək", "description": None, "assignee": "İlham",
         "dueDateText": "cümə gününə qədər", "dueDate": "2026-11-27",
         "evidence": "İlham müqavilənin layihəsini cümə gününə qədər göndərəcək"},
        {"title": "Texniki dəstək sualına cavab vermək", "description": None, "assignee": "Rəşad",
         "dueDateText": None, "dueDate": None,
         "evidence": "Texniki dəstək saatları barədə sualınıza sonra cavab verəcəyik"},
        {"title": "Pilotu başlatmaq", "description": None, "assignee": None, "dueDateText": "martın 15-də",
         "dueDate": "2027-03-15", "evidence": "pilot layihəni martın 15-də başladaq"},
        {"title": "Uydurma tapşırıq", "description": None, "assignee": None, "dueDateText": None,
         "dueDate": None, "evidence": "hesabatı sabah göndərin zəhmət olmasa"},
    ],
}

PASS2 = {
    "sentiment": {"overall": "mixed", "score": 3.0, "summary": "Maraqlı, amma qiymətə görə ehtiyatlı."},
    "shifts": [{"description": "Qiymət müzakirəsində gərginlik", "evidence": "bir az bahadır, endirim mümkündürmü"}],
    "isSalesConversation": True,
    "purchaseIntent": {"level": "medium", "evidence": "pilot layihəni martın 15-də başladaq"},
    "objections": [{"objection": "Qiymət yüksəkdir", "response": None, "resolved": None,
                    "evidence": "Qiymət bizim büdcə üçün bir az bahadır"}],
    "pricingConcerns": [{"concern": "Endirim istəyi", "evidence": "endirim mümkündürmü"},
                        {"concern": "Uydurma", "evidence": "ödəniş şərtləri qəbuledilməzdir bizim üçün"}],
    "unansweredQuestions": [{"question": "Texniki dəstək saatları",
                             "evidence": "Texniki dəstək saatları barədə sualınıza sonra cavab verəcəyik"}],
    "followUpOpportunities": [{"opportunity": "Endirim təklifi hazırlamaq", "rationale": None}],
    "followUpSuggestions": [{"suggestion": "Endirimli qiymət təklifi göndərin", "rationale": "Qiymət etirazı"}],
}


def test_single_chunk_grounding(az_segments):
    llm = FakeLLM({"pass1_full": copy.deepcopy(PASS1), "pass2_full": copy.deepcopy(PASS2)})
    stages = []
    res = AnalysisPipeline(llm, num_ctx=8192, on_progress=lambda s, p: stages.append((s, p))).run(
        az_segments, transcript_language="az", output_language="az")
    a = res.analysis

    assert [k for k, _ in llm.calls] == ["pass1_full", "pass2_full"]
    assert len(a.detailedSummary) == 1  # blank section dropped
    # key points: unsupported evidence → null, point kept
    assert a.keyPoints[0].timestamp == 5.0 and a.keyPoints[0].evidence
    assert a.keyPoints[1].evidence is None and a.keyPoints[1].timestamp is None
    # decisions: unsupported dropped
    assert [d.decision for d in a.decisions] == ["Pilot martın 15-də başlayır"]
    assert a.decisions[0].timestamp == 10.0
    # action items
    titles = [x.title for x in a.actionItems]
    assert titles == ["Müqavilə layihəsini göndərmək", "Texniki dəstək sualına cavab vermək", "Pilotu başlatmaq"]
    send, support, pilot = a.actionItems
    assert send.assignee == "İlham" and send.timestamp == 16.0
    assert send.dueDate is None  # "cümə" is relative → no absolute date
    assert send.evidence == "İlham müqavilənin layihəsini cümə gününə qədər göndərəcək."
    assert support.assignee is None  # Rəşad not named in evidence
    assert pilot.dueDate == "2027-03-15"  # "martın 15-də" is an absolute date
    # pass 2
    assert a.sentiment.score == 1.0  # clamped
    assert a.sentiment.shifts[0].timestamp == 5.0
    assert a.salesInsights is not None
    assert [c.concern for c in a.salesInsights.pricingConcerns] == ["Endirim istəyi"]
    assert a.objections == a.salesInsights.objections and len(a.objections) == 1
    assert a.salesInsights.purchaseIntent.evidence is not None
    assert a.salesInsights.unansweredQuestions[0].timestamp == 22.0
    assert res.metadata["droppedUngrounded"] == {"keyPointEvidence": 1, "decisions": 1, "actionItems": 1,
                                                 "assignees": 1, "dueDates": 1, "pricingConcerns": 1}
    assert ("ANALYZING", 100) in stages and stages[-1] == ("GENERATING_INSIGHTS", 100)


def test_non_sales_meeting_has_null_sales_insights(az_segments):
    p2 = dict(copy.deepcopy(PASS2), isSalesConversation=False)
    llm = FakeLLM({"pass1_full": copy.deepcopy(PASS1), "pass2_full": p2})
    a = AnalysisPipeline(llm, num_ctx=8192).run(az_segments, transcript_language="az", output_language="en").analysis
    assert a.salesInsights is None and a.objections == []
    assert a.outputLanguage == "en"


def test_empty_transcript_skips_llm():
    llm = FakeLLM({})
    res = AnalysisPipeline(llm, num_ctx=8192).run([], transcript_language="en", output_language="en")
    assert llm.calls == [] and res.analysis.executiveSummary is None


def _long_segments(n=60):
    return [{"id": i, "start": i * 10.0, "end": i * 10.0 + 9, "speaker": None,
             "text": f"Segment {i}: we discussed topic number {i} in considerable detail with the whole team."}
            for i in range(n)]


def test_chunk_transcript_respects_budget():
    segs = _long_segments()
    chunks = chunk_transcript(segs, token_budget=300)
    assert len(chunks) > 1
    assert chunks[0].first_segment == 0 and chunks[-1].last_segment == len(segs) - 1
    for a, b in itertools.pairwise(chunks):
        assert b.first_segment == a.last_segment + 1
    assert all(estimate_tokens(c.text) <= 300 + 20 for c in chunks)
    assert chunks[0].text.startswith("[00:00] Segment 0")


def test_map_reduce_merges_and_dedupes():
    segs = _long_segments()
    dup_quote = "we discussed topic number 3 in considerable detail"

    def extract(messages):
        return {
            "notes": ["note"],
            "keyPoints": [{"point": "Topic three matters", "evidence": dup_quote}],
            "decisions": [{"decision": "Adopt topic 3", "context": None, "evidence": dup_quote}],
            "actionItems": [{"title": "Follow up on topic 3", "evidence": dup_quote},
                            {"title": "Follow-up on topic 3!", "evidence": dup_quote}],
        }

    def extract2(messages):
        return {"toneNotes": ["calm"], "shifts": [], "salesSignals": False, "objections": [],
                "pricingConcerns": [], "unansweredQuestions": [], "purchaseIntentEvidence": []}

    llm = FakeLLM({
        "pass1_extract": extract,
        "pass1_reduce": {"executiveSummary": "Summary", "detailedSummary": [{"heading": "A", "content": "B"}]},
        "pass2_extract": extract2,
        "pass2_reduce": {"sentiment": {"overall": "neutral", "score": 0, "summary": "calm"},
                         "isSalesConversation": False, "purchaseIntent": None, "followUpOpportunities": [],
                         "followUpSuggestions": []},
    })
    p = AnalysisPipeline(llm, num_ctx=2048 + 1500 + 400)  # tiny budget → several chunks
    res = p.run(segs, transcript_language="en", output_language="en")
    kinds = [k for k, _ in llm.calls]
    n = res.metadata["chunks"]
    assert n > 1
    assert kinds == ["pass1_extract"] * n + ["pass1_reduce"] + ["pass2_extract"] * n + ["pass2_reduce"]
    a = res.analysis
    assert len(a.keyPoints) == 1 and len(a.decisions) == 1 and len(a.actionItems) == 1
    assert a.actionItems[0].timestamp == 30.0
    # reduce prompt received the merged, deduped decisions/actions
    reduce_prompt = llm.calls[n][1][-1].content
    assert reduce_prompt.count("Adopt topic 3") == 1
    assert a.sentiment.overall == "neutral" and a.salesInsights is None


def test_dedupe_keeps_distinct_tasks_from_same_quote():
    q = "Ali will send the contract and the invoice"
    items = [LlmActionItem(title="Send the contract", evidence=q),
             LlmActionItem(title="Send the invoice", evidence=q),
             LlmActionItem(title="send the contract.", evidence="other")]
    out = dedupe(items, key=lambda a: a.title, evidence=lambda a: a.evidence)
    assert [a.title for a in out] == ["Send the contract", "Send the invoice"]
