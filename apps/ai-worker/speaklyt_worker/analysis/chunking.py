"""Transcript chunking for map-reduce analysis, plus merge/dedupe helpers."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any, TypeVar

from speaklyt_worker.analysis.grounding import normalize_text

CHARS_PER_TOKEN = 3.5  # conservative across en/az/tr/ru for Qwen-family tokenizers
PROMPT_OVERHEAD_TOKENS = 1500  # system prompt + instructions + JSON schema
OUTPUT_RESERVE_TOKENS = 2048  # room for the JSON answer


def estimate_tokens(text: str) -> int:
    return int(len(text) / CHARS_PER_TOKEN) + 1


def chunk_token_budget(num_ctx: int) -> int:
    return max(512, num_ctx - PROMPT_OVERHEAD_TOKENS - OUTPUT_RESERVE_TOKENS)


def format_timestamp(seconds: float) -> str:
    s = int(seconds)
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{h:d}:{m:02d}:{sec:02d}" if h else f"{m:02d}:{sec:02d}"


def format_segment(seg: dict[str, Any]) -> str:
    return f"[{format_timestamp(float(seg.get('start', 0)))}] {str(seg.get('text', '')).strip()}"


@dataclass(frozen=True)
class TranscriptChunk:
    index: int
    first_segment: int
    last_segment: int
    text: str


def chunk_transcript(segments: list[dict[str, Any]], token_budget: int) -> list[TranscriptChunk]:
    """Group consecutive segments (rendered as ``[mm:ss] text`` lines) into
    chunks of at most ``token_budget`` estimated tokens. A single oversized
    segment becomes its own chunk (it is never split mid-sentence)."""
    chunks: list[TranscriptChunk] = []
    lines: list[str] = []
    first = 0
    used = 0
    for i, seg in enumerate(segments):
        line = format_segment(seg)
        cost = estimate_tokens(line) + 1
        if lines and used + cost > token_budget:
            chunks.append(TranscriptChunk(len(chunks), first, i - 1, "\n".join(lines)))
            lines, used, first = [], 0, i
        lines.append(line)
        used += cost
    if lines:
        chunks.append(TranscriptChunk(len(chunks), first, len(segments) - 1, "\n".join(lines)))
    return chunks


T = TypeVar("T")


def _similar(a: str, b: str, threshold: float) -> bool:
    if not a or not b:
        return False
    if a == b or (len(a) > 20 and (a in b or b in a)):
        return True
    return SequenceMatcher(None, a, b, autojunk=False).ratio() >= threshold


def dedupe(
    items: Iterable[T],
    key: Callable[[T], str],
    *,
    evidence: Callable[[T], str | None] | None = None,
    threshold: float = 0.85,
) -> list[T]:
    """Keep the first of near-duplicate items. Two items are duplicates when
    their normalized ``key`` texts are ≥ ``threshold`` similar, or when they
    cite the same evidence and their keys are still similar (≥ 0.8) —
    so two different tasks quoted from one sentence both survive.
    Order is preserved."""
    kept: list[T] = []
    kept_keys: list[str] = []
    kept_ev: list[str] = []
    for item in items:
        k = normalize_text(key(item) or "")
        ev = normalize_text(evidence(item) or "") if evidence else ""
        duplicate = False
        for other_k, other_ev in zip(kept_keys, kept_ev, strict=True):
            if _similar(k, other_k, threshold) or (ev and ev == other_ev and _similar(k, other_k, 0.8)):
                duplicate = True
                break
        if duplicate:
            continue
        kept.append(item)
        kept_keys.append(k)
        kept_ev.append(ev)
    return kept
