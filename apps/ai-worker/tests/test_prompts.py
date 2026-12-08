import pytest

from speaklyt_worker.analysis import prompts


@pytest.mark.parametrize(
    ("summary", "transcript", "expected"),
    [("same", "az", "az"), (None, "ru", "ru"), ("en", "az", "en"), ("tr", "en", "tr")],
)
def test_resolve_output_language(summary, transcript, expected):
    assert prompts.resolve_output_language(summary, transcript) == expected


def test_prompt_states_output_language_and_keeps_evidence_in_source_language():
    msgs = prompts.pass1_full("[00:00] Salam", output_language="en", transcript_language="az")
    system = msgs[0].content
    assert "in English" in system
    assert "original language (Azerbaijani" in system
    assert "Never invent" in system
    assert "null or an empty list" in system
    assert "Salam" in msgs[1].content


def test_azerbaijani_output_gets_orthography_note():
    system = prompts.pass2_full("x", output_language="az", transcript_language="az")[0].content
    assert "ə, ğ, ı, ö, ü, ş, ç" in system
    assert "Azerbaijani (Azərbaycan dili" in system


def test_russian_and_turkish_names():
    assert "Russian" in prompts.pass1_full("x", output_language="ru", transcript_language="en")[0].content
    assert "Turkish" in prompts.pass1_full("x", output_language="tr", transcript_language="en")[0].content


def test_follow_ups_are_labelled_suggestions():
    user = prompts.pass2_full("x", output_language="en", transcript_language="en")[1].content
    assert "SUGGESTIONS, not facts" in user


def test_map_prompt_mentions_part_numbers():
    user = prompts.pass1_extract("x", index=1, total=4, output_language="en", transcript_language="en")[1].content
    assert "part 2 of 4" in user
