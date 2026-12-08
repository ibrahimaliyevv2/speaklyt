"""WER / CER with language-aware normalization (no external dependencies).

Normalization (applied to both reference and hypothesis):
- Unicode NFC; Turkic-aware lowercasing for az/tr (I→ı, İ→i — unlike
  ``str.lower`` which maps I→i and İ→i̇), plain ``casefold`` otherwise;
- punctuation and symbols removed (apostrophes too: "Azərbaycan'ın" → "azərbaycanın"),
  whitespace collapsed.
Diacritics are kept: ə≠e, ı≠i, ş≠s are real errors for Azerbaijani.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass

_TURKIC = {"az", "tr"}


def turkic_lower(text: str) -> str:
    return text.replace("I", "ı").replace("İ", "i").lower()


def normalize_for_wer(text: str, language: str | None = None) -> str:
    text = unicodedata.normalize("NFC", text)
    text = turkic_lower(text) if (language or "")[:2] in _TURKIC else text.casefold()
    text = unicodedata.normalize("NFC", text)
    out = []
    for ch in text:
        cat = unicodedata.category(ch)
        if cat[0] in ("P", "S"):
            out.append("" if ch in "'’ʼ`´" else " ")
        elif cat[0] in ("Z", "C"):
            out.append(" ")
        else:
            out.append(ch)
    return re.sub(r"\s+", " ", "".join(out)).strip()


def edit_distance(ref: Sequence, hyp: Sequence) -> int:
    """Levenshtein distance (substitution = insertion = deletion = 1), O(n·m) time, O(m) memory."""
    if len(ref) < len(hyp):
        ref, hyp = hyp, ref
    prev = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        cur = [i] + [0] * len(hyp)
        for j, h in enumerate(hyp, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r != h))
        prev = cur
    return prev[-1]


@dataclass
class ErrorCounts:
    word_errors: int = 0
    ref_words: int = 0
    char_errors: int = 0
    ref_chars: int = 0

    def add(self, other: ErrorCounts) -> None:
        self.word_errors += other.word_errors
        self.ref_words += other.ref_words
        self.char_errors += other.char_errors
        self.ref_chars += other.ref_chars

    @property
    def wer(self) -> float:
        return self.word_errors / self.ref_words if self.ref_words else 0.0

    @property
    def cer(self) -> float:
        return self.char_errors / self.ref_chars if self.ref_chars else 0.0


def score(reference: str, hypothesis: str, language: str | None = None) -> ErrorCounts:
    ref = normalize_for_wer(reference, language)
    hyp = normalize_for_wer(hypothesis, language)
    rw, hw = ref.split(), hyp.split()
    return ErrorCounts(
        word_errors=edit_distance(rw, hw),
        ref_words=len(rw),
        char_errors=edit_distance(ref, hyp),
        ref_chars=len(ref),
    )


def wer(reference: str, hypothesis: str, language: str | None = None) -> float:
    return score(reference, hypothesis, language).wer


def cer(reference: str, hypothesis: str, language: str | None = None) -> float:
    return score(reference, hypothesis, language).cer
