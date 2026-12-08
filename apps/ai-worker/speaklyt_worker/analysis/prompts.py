"""Prompt builders for the two LLM passes (map / reduce / single-call variants).

Instructions are written in English (small instruction-tuned models follow
English instructions most reliably); the *output* language is stated
explicitly and evidence quotes must stay in the transcript's language.
"""

from __future__ import annotations

import json

from speaklyt_worker.llm.base import ChatMessage

PROMPT_VERSION = "2026-11-21.1"

LANGUAGE_NAMES = {
    "az": "Azerbaijani (Azərbaycan dili, Latin alphabet)",
    "en": "English",
    "tr": "Turkish (Türkçe)",
    "ru": "Russian (русский язык)",
}

LANGUAGE_NOTES = {
    "az": (
        "Write correct Azerbaijani in the Latin alphabet with the letters ə, ğ, ı, ö, ü, ş, ç. "
        "Do not switch to Turkish spelling or vocabulary (e.g. write 'görüş', 'müştəri', 'qiymət')."
    ),
    "tr": "Write natural Turkish with correct letters (ç, ğ, ı, İ, ö, ş, ü).",
    "ru": "Write natural Russian in Cyrillic.",
    "en": "Write clear, plain English.",
}


def language_name(code: str) -> str:
    return LANGUAGE_NAMES.get(code, code)


def resolve_output_language(summary_language: str | None, transcript_language: str) -> str:
    if not summary_language or summary_language == "same":
        return transcript_language
    return summary_language


def _rules(output_language: str, transcript_language: str) -> str:
    out = language_name(output_language)
    src = language_name(transcript_language)
    return f"""You analyse business meeting transcripts produced by speech recognition.

STRICT RULES
1. Use ONLY information stated in the transcript. Never invent names, numbers, dates, prices, owners, deadlines or commitments.
2. If something is not present, return null or an empty list []. Empty results are correct and expected.
3. Every "evidence" value must be an EXACT, VERBATIM quote copied from the transcript (5-30 consecutive words), in the transcript's original language ({src}). Never translate, paraphrase, shorten with "..." or combine quotes. Do not include the [mm:ss] timestamps.
4. Write every other text field (summaries, titles, descriptions, headings, notes) in {out}. {LANGUAGE_NOTES.get(output_language, "")}
5. Keep personal names, company names, product names and technical terms exactly as spoken (do not translate or "correct" Azerbaijani, Turkish or Russian names).
6. The transcript may contain speech-recognition errors and has no speaker labels. Do not guess who said something.
7. "assignee" is set only when the evidence explicitly names the person responsible; otherwise null. Pronouns like "we", "I", "biz", "mən", "мы" are not assignees.
8. "dueDateText" is the deadline phrase as spoken (e.g. "next Friday"). "dueDate" (YYYY-MM-DD) only when an absolute calendar date is explicitly stated; otherwise null. Never compute dates from relative phrases.
9. Return only JSON that matches the provided schema."""


def _transcript_block(text: str) -> str:
    return f"TRANSCRIPT (lines are [mm:ss] text):\n<<<\n{text}\n>>>"


def pass1_full(transcript: str, *, output_language: str, transcript_language: str) -> list[ChatMessage]:
    task = """TASK: Analyse the whole meeting.
- executiveSummary: 2-4 sentences: purpose, outcome, next steps. null if the transcript has no meaningful content.
- detailedSummary: 2-6 sections in meeting order, each {heading, content}; content 2-5 sentences.
- keyPoints: the most important points (max 10), each with a supporting evidence quote (or null).
- decisions: only decisions that were explicitly agreed (not proposals or opinions), with context and evidence.
- actionItems: concrete tasks someone committed to or was asked to do, with title (imperative, short), description, assignee, dueDateText, dueDate, evidence."""
    return [
        ChatMessage("system", _rules(output_language, transcript_language)),
        ChatMessage("user", f"{task}\n\n{_transcript_block(transcript)}"),
    ]


def pass1_extract(transcript_chunk: str, *, index: int, total: int, output_language: str,
                  transcript_language: str) -> list[ChatMessage]:
    task = f"""TASK: This is part {index + 1} of {total} of a long meeting. Extract from THIS PART only:
- notes: 3-8 short factual notes about what was discussed (topics, facts, numbers, outcomes), in meeting order.
- keyPoints: important points (max 6) with evidence quote (or null).
- decisions: explicitly agreed decisions with context and evidence.
- actionItems: concrete tasks with title, description, assignee, dueDateText, dueDate, evidence."""
    return [
        ChatMessage("system", _rules(output_language, transcript_language)),
        ChatMessage("user", f"{task}\n\n{_transcript_block(transcript_chunk)}"),
    ]


def pass1_reduce(chunk_notes: list[list[str]], *, output_language: str, transcript_language: str,
                 decisions: list[str], action_items: list[str]) -> list[ChatMessage]:
    parts = []
    for i, notes in enumerate(chunk_notes):
        bullet = "\n".join(f"- {n}" for n in notes) or "- (nothing notable)"
        parts.append(f"PART {i + 1}:\n{bullet}")
    extra = ""
    if decisions:
        extra += "\nDECISIONS ALREADY EXTRACTED:\n" + "\n".join(f"- {d}" for d in decisions)
    if action_items:
        extra += "\nACTION ITEMS ALREADY EXTRACTED:\n" + "\n".join(f"- {a}" for a in action_items)
    task = """TASK: Below are notes taken from consecutive parts of ONE meeting. Write the final summary.
- executiveSummary: 2-4 sentences covering purpose, outcome and next steps of the whole meeting. null if there is no meaningful content.
- detailedSummary: 3-8 sections in meeting order, each {heading, content}; content 2-5 sentences.
Use only facts present in the notes."""
    return [
        ChatMessage("system", _rules(output_language, transcript_language)),
        ChatMessage("user", f"{task}\n\nNOTES:\n" + "\n\n".join(parts) + extra),
    ]


_PASS2_DEFINITIONS = """Definitions:
- sentiment.overall: positive | neutral | negative | mixed; score from -1 (very negative) to 1 (very positive); summary 1-3 sentences about the tone and atmosphere.
- shifts: notable changes in tone, each with a short description and an evidence quote where the shift happens.
- A sales conversation is one where a product/service is being sold, bought, priced or negotiated with a (potential) customer.
- objections: customer concerns or pushback about the offer, with how it was answered (response, or null) and whether it was resolved (true/false/null if unclear).
- pricingConcerns: concerns about price, budget, discounts or payment terms.
- unansweredQuestions: questions raised in the meeting that were not answered.
- purchaseIntent.level: low | medium | high | unclear, based only on what the customer said."""


def pass2_full(transcript: str, *, output_language: str, transcript_language: str) -> list[ChatMessage]:
    task = f"""TASK: Assess tone and commercial signals of the whole meeting.
{_PASS2_DEFINITIONS}
- isSalesConversation: true/false. If false, set purchaseIntent null and return [] for objections, pricingConcerns, followUpOpportunities (unansweredQuestions may still be filled).
- followUpOpportunities (sales only): opportunities to move the deal forward, with rationale.
- followUpSuggestions: 0-5 suggested next steps for the meeting owner. These are AI SUGGESTIONS, not facts: base them on the transcript and give a rationale."""
    return [
        ChatMessage("system", _rules(output_language, transcript_language)),
        ChatMessage("user", f"{task}\n\n{_transcript_block(transcript)}"),
    ]


def pass2_extract(transcript_chunk: str, *, index: int, total: int, output_language: str,
                  transcript_language: str) -> list[ChatMessage]:
    task = f"""TASK: This is part {index + 1} of {total} of a long meeting. From THIS PART only extract:
{_PASS2_DEFINITIONS}
- toneNotes: 1-4 short notes about tone/atmosphere.
- salesSignals: true if this part contains sales/negotiation content.
- purchaseIntentEvidence: verbatim quotes (max 3) that show the customer's buying interest or reluctance."""
    return [
        ChatMessage("system", _rules(output_language, transcript_language)),
        ChatMessage("user", f"{task}\n\n{_transcript_block(transcript_chunk)}"),
    ]


def pass2_reduce(summary: dict, *, output_language: str, transcript_language: str) -> list[ChatMessage]:
    task = f"""TASK: Below are insights extracted from consecutive parts of ONE meeting (as JSON). Produce the final assessment.
{_PASS2_DEFINITIONS}
- isSalesConversation: true only if the insights show sales/negotiation content.
- purchaseIntent: null if not a sales conversation; evidence must be one of the provided quotes or null.
- followUpOpportunities (sales only) and followUpSuggestions (0-5 AI suggestions with rationale)."""
    return [
        ChatMessage("system", _rules(output_language, transcript_language)),
        ChatMessage("user", f"{task}\n\nINSIGHTS:\n{json.dumps(summary, ensure_ascii=False, indent=1)}"),
    ]


def repair_messages(original: list[ChatMessage], bad_output: str, error: str) -> list[ChatMessage]:
    return [
        *original,
        ChatMessage("assistant", bad_output[:6000]),
        ChatMessage(
            "user",
            "Your previous answer was not valid for the required JSON schema. Error:\n"
            f"{error[:1500]}\n\nReturn the corrected JSON object only, following all rules above.",
        ),
    ]
