"""Evidence grounding: verify that quotes produced by the LLM really occur in
the transcript, and locate them in time.

Matching is case-, punctuation- and whitespace-insensitive and Unicode-aware.
Turkic dotted/dotless I is folded (İ, I, ı, i → i) because Python's
``casefold`` maps ``İ`` to ``i̇`` and ``I`` to ``i`` (never to ``ı``), which
would otherwise make "İlham"/"ilham" or "BAKI"/"Bakı" mismatch.
"""

from __future__ import annotations

import bisect
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

FUZZY_THRESHOLD = 0.9
MIN_EVIDENCE_TOKENS = 2

_I_FOLD = str.maketrans({"İ": "i", "I": "i", "ı": "i"})


def normalize_text(text: str) -> str:
    """Lowercase, fold Turkic I, drop punctuation/symbols, collapse whitespace."""
    text = unicodedata.normalize("NFC", text).translate(_I_FOLD).casefold()
    text = unicodedata.normalize("NFKC", text)
    out = []
    for ch in text:
        cat = unicodedata.category(ch)
        if cat == "Mn":  # stray combining marks (e.g. U+0307 from i̇)
            continue
        if cat[0] in ("P", "S", "Z", "C"):
            out.append(" ")
        else:
            out.append(ch)
    return re.sub(r"\s+", " ", "".join(out)).strip()


def tokenize(text: str) -> list[str]:
    norm = normalize_text(text)
    return norm.split(" ") if norm else []


@dataclass(frozen=True)
class EvidenceMatch:
    score: float
    segment_index: int
    timestamp: float
    quote: str  # verbatim transcript words covering the match


class TranscriptIndex:
    """Normalized token stream of the transcript, mapped back to original
    words and segments."""

    def __init__(self, segments: list[dict[str, Any]]):
        self.segments = segments
        self.tokens: list[str] = []
        self.token_word: list[int] = []  # token -> index into self.words
        self.words: list[str] = []
        self.word_segment: list[int] = []
        for seg_idx, seg in enumerate(segments):
            for word in str(seg.get("text", "")).split():
                w_idx = len(self.words)
                self.words.append(word)
                self.word_segment.append(seg_idx)
                for tok in tokenize(word):
                    self.tokens.append(tok)
                    self.token_word.append(w_idx)
        self.positions: dict[str, list[int]] = {}
        for i, tok in enumerate(self.tokens):
            self.positions.setdefault(tok, []).append(i)
        self._joined = " " + " ".join(self.tokens) + " "
        # char offset of each token in _joined, for exact substring lookups
        self._char_starts: list[int] = []
        pos = 1
        for tok in self.tokens:
            self._char_starts.append(pos)
            pos += len(tok) + 1

    def _span_to_match(self, start_tok: int, end_tok: int, score: float) -> EvidenceMatch:
        w0, w1 = self.token_word[start_tok], self.token_word[end_tok - 1]
        seg_idx = self.word_segment[w0]
        seg = self.segments[seg_idx]
        return EvidenceMatch(
            score=score,
            segment_index=seg_idx,
            timestamp=float(seg.get("start", 0.0)),
            quote=" ".join(self.words[w0 : w1 + 1]),
        )

    def find(self, evidence: str | None, threshold: float = FUZZY_THRESHOLD) -> EvidenceMatch | None:
        if not evidence:
            return None
        ev = tokenize(evidence)
        if len(ev) < MIN_EVIDENCE_TOKENS or not self.tokens:
            return None
        n = len(ev)

        # 1) exact normalized substring on token boundaries
        needle = " " + " ".join(ev) + " "
        at = self._joined.find(needle)
        if at >= 0:
            start_tok = bisect.bisect_left(self._char_starts, at + 1)
            return self._span_to_match(start_tok, start_tok + n, 1.0)

        # 2) fuzzy: vote for alignment starts using shared tokens, then score
        votes: Counter[int] = Counter()
        for offset, tok in enumerate(ev):
            for p in self.positions.get(tok, ()):
                start = p - offset
                if -n < start < len(self.tokens):
                    votes[start] += 1
        if not votes:
            return None
        best: tuple[float, int, int] | None = None
        ev_str = " ".join(ev)
        for start, count in votes.most_common(25):
            if count < max(1, n // 3):
                break
            for length in {n - 1, n, n + 1, n + 2}:
                s, e = max(0, start), min(len(self.tokens), start + length)
                if e - s <= 0:
                    continue
                window = " ".join(self.tokens[s:e])
                score = SequenceMatcher(None, ev_str, window, autojunk=False).ratio()
                if best is None or score > best[0]:
                    best = (score, s, e)
        if best and best[0] >= threshold:
            return self._span_to_match(best[1], best[2], round(best[0], 4))
        return None


# ── assignee / due date guards ───────────────────────────────────────────────

_PRONOUNS = {
    # en
    "i", "me", "we", "us", "you", "he", "she", "they", "them", "someone", "everyone", "team", "all",
    # az / tr (after I-folding)
    "men", "mən", "biz", "sen", "sən", "siz", "o", "onlar", "hami", "herkes", "komanda", "ekip",
    "ben", "kimse", "kimsə", "bizim", "sizin",
    # ru
    "я", "мы", "ты", "вы", "он", "она", "они", "все", "команда", "кто-то",
}


def assignee_supported(assignee: str | None, evidence: str) -> bool:
    """An assignee is kept only if the evidence names them (pronouns don't count).
    Allows inflected forms (Azerbaijani/Turkish/Russian suffixes): an evidence
    token starting with a name token of ≥3 letters counts as a mention."""
    if not assignee:
        return False
    name_tokens = [t for t in tokenize(assignee) if t not in _PRONOUNS and len(t) >= 2]
    if not name_tokens:
        return False
    ev_tokens = tokenize(evidence)
    for nt in name_tokens:
        for et in ev_tokens:
            if et == nt or (len(nt) >= 3 and et.startswith(nt)):
                return True
    return False


# Month stems matched as prefixes (to allow inflection: "martda", "марта")
_MONTH_STEMS = (
    "january february march april june july august september october november december "
    "yanvar fevral mart aprel iyun iyul avqust sentyabr oktyabr noyabr dekabr "
    "ocak şubat nisan mayıs haziran temmuz ağustos eylül ekim kasım aralık "
    "январ феврал март апрел июн июл август сентябр октябр ноябр декабр"
)
# Short forms matched exactly ("may" would otherwise match "maybe").
_MONTH_EXACT = "jan feb mar apr may jun jul aug sep sept oct nov dec mayda maya май мая мае"
_STEM_TOKENS = tuple(normalize_text(m) for m in _MONTH_STEMS.split())
_EXACT_TOKENS = {normalize_text(m) for m in _MONTH_EXACT.split()}


def mentions_absolute_date(*texts: str | None) -> bool:
    """True if the phrase contains a day/year number or a month name
    ("15 March", "2025-03-15", "15 martda", "до 15 марта") — i.e. something an
    absolute date could have been derived from, unlike "next Friday"."""
    for text in texts:
        if not text:
            continue
        if re.search(r"\d", text):
            return True
        for tok in tokenize(text):
            if tok in _EXACT_TOKENS or tok.startswith(_STEM_TOKENS):
                return True
    return False
