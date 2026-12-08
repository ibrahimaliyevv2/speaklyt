from speaklyt_worker.analysis.grounding import (
    TranscriptIndex,
    assignee_supported,
    mentions_absolute_date,
    normalize_text,
)


def test_normalize_turkic_i_and_punctuation():
    assert normalize_text("İLHAM, Bakı!") == normalize_text("ilham bakı")
    assert normalize_text("BAKI") == normalize_text("Bakı")
    assert normalize_text("  Hello,\n  WORLD... ") == "hello world"
    assert normalize_text("Müştəri «razıdır»") == "müştəri razidir"  # ı folded to i for matching
    # Azerbaijani letters are preserved (not stripped to ASCII)
    assert "ə" in normalize_text("Qiymət")


def test_exact_match_returns_verbatim_quote_and_timestamp(az_segments):
    idx = TranscriptIndex(az_segments)
    m = idx.find("ilham muqavilenin")  # ASCII-only: should NOT match exactly (ü/ə differ)...
    assert m is None or m.score < 1.0
    m = idx.find("İLHAM müqavilənin layihəsini cümə gününə qədər göndərəcək")
    assert m is not None and m.score == 1.0
    assert m.timestamp == 16.0
    assert m.quote == "İlham müqavilənin layihəsini cümə gününə qədər göndərəcək."


def test_match_across_segment_boundary_uses_first_segment(az_segments):
    idx = TranscriptIndex(az_segments)
    m = idx.find("endirim mümkündürmü? Biz razılaşdıq ki")
    assert m is not None
    assert m.timestamp == 5.0
    assert m.quote.startswith("endirim")


def test_fuzzy_match_tolerates_small_differences(az_segments):
    idx = TranscriptIndex(az_segments)
    # one letter wrong + missing comma: still the same quote
    m = idx.find("Qiymət bizim büdce üçün bir az bahadır endirim mümkündürmü")
    assert m is not None
    assert m.score >= 0.9
    assert m.timestamp == 5.0


def test_unsupported_evidence_is_rejected(az_segments):
    idx = TranscriptIndex(az_segments)
    assert idx.find("Müştəri müqaviləni bu gün imzaladı və ödəniş etdi") is None
    assert idx.find("") is None
    assert idx.find(None) is None
    assert idx.find("Salam") is None  # too short to be meaningful evidence


def test_russian_and_english_matching():
    segs = [
        {"id": 0, "start": 3.0, "end": 6.0, "text": "Мы отправим договор до пятницы.", "speaker": None},
        {"id": 1, "start": 6.0, "end": 9.0, "text": "OK, I'll send the deck tomorrow.", "speaker": None},
    ]
    idx = TranscriptIndex(segs)
    assert idx.find("мы ОТПРАВИМ договор до пятницы").timestamp == 3.0
    assert idx.find("I'll send the deck tomorrow").timestamp == 6.0


def test_assignee_must_be_named_in_evidence():
    ev = "İlham müqavilənin layihəsini cümə gününə qədər göndərəcək."
    assert assignee_supported("İlham", ev)
    assert assignee_supported("ilham", ev)
    assert not assignee_supported("Rəşad", ev)
    assert not assignee_supported("biz", "Biz göndərəcəyik")
    assert not assignee_supported("We", "We will send it")
    # inflected forms (dative "İlhama") count as a mention
    assert assignee_supported("İlham", "Bunu İlhama tapşırdıq")
    assert assignee_supported("Иван", "Ивану нужно отправить договор")


def test_absolute_date_detection():
    assert mentions_absolute_date("martın 15-də")
    assert mentions_absolute_date("by March 3rd")
    assert mentions_absolute_date(None, "до 15 марта")
    assert mentions_absolute_date("15 mayıs")
    assert not mentions_absolute_date("next Friday")
    assert not mentions_absolute_date("gələn həftə")
    assert not mentions_absolute_date("maybe later")
    assert not mentions_absolute_date("marketing plan")
