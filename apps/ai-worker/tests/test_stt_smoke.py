"""Real STT smoke test (slow; downloads ~75 MB model + a few MB of FLEURS audio).

    uv run pytest -m slow -s

Uses faster-whisper `tiny` on CPU/int8 (override with SMOKE_STT_MODEL), so the
accuracy bar is deliberately low: it proves the decode → VAD → whisper →
segments path works end to end, not that the model is good.
"""

from __future__ import annotations

import dataclasses
import json
import os
from pathlib import Path

import pytest

from speaklyt_worker.audio import decode_audio
from speaklyt_worker.config import Settings
from speaklyt_worker.eval.metrics import score

pytestmark = pytest.mark.slow

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "eval" / "data"
# A pre-downloaded CT2 directory (e.g. fetched with curl on a slow link) wins over the hub name.
_LOCAL_TINY = ROOT / "models" / "faster-whisper-tiny"
MODEL = os.environ.get("SMOKE_STT_MODEL") or (
    str(_LOCAL_TINY) if (_LOCAL_TINY / "model.bin").is_file() else "tiny"
)


def _sample(lang_cfg: str, folder: str, count: int) -> list[dict]:
    from speaklyt_worker.eval.fleurs import fetch_fleurs_sample

    manifest = DATA / folder / "manifest.jsonl"
    if not manifest.exists():
        try:
            fetch_fleurs_sample(lang_cfg, count, DATA / folder)
        except Exception as exc:  # offline
            pytest.skip(f"cannot download FLEURS sample: {exc}")
    items = [json.loads(line) for line in manifest.read_text(encoding="utf-8").splitlines() if line.strip()]
    return [dict(i, path=manifest.parent / i["audio"]) for i in items[:count]]


@pytest.fixture(scope="module")
def provider():
    from speaklyt_worker.stt.faster_whisper_stt import FasterWhisperProvider

    settings = Settings(stt_model=MODEL, stt_device="cpu", stt_model_dir=str(ROOT / "models"))
    return settings, FasterWhisperProvider(settings)


def _run(settings, provider, item, language):
    from speaklyt_worker.stt.transcriber import transcribe_audio

    audio = decode_audio(item["path"])
    progress: list[float] = []
    res = transcribe_audio(audio, requested_language=language, settings=settings, provider=provider,
                           on_progress=progress.append)
    counts = score(item["reference"], res.full_text, item["language"])
    print(f"\n[{MODEL}] {item['audio']} ({audio.size / 16000:.1f}s, lang={res.language}, "
          f"RTF={res.metadata['realTimeFactor']}) WER={counts.wer:.3f} CER={counts.cer:.3f}"
          f"\n  REF: {item['reference']}\n  HYP: {res.full_text}")
    return res, counts, progress


def test_english_clip_transcribes(provider):
    settings, prov = provider
    item = _sample("en_us", "fleurs_en", 1)[0]
    res, counts, progress = _run(settings, prov, item, "auto")
    assert res.language == "en"
    assert res.segments and all(s["speaker"] is None for s in res.segments)
    assert progress and progress[-1] == pytest.approx(100)
    assert counts.wer < 0.5  # tiny is weak, but must clearly recognise English speech


def test_azerbaijani_clip_runs(provider):
    """Runs the az path with forced language; quality with `tiny` is expected to be poor
    and is only reported, not asserted."""
    settings, prov = provider
    item = _sample("az_az", "fleurs_az", 1)[0]
    settings = dataclasses.replace(settings, stt_initial_prompts={})
    res, counts, _ = _run(settings, prov, item, "az")
    assert res.language == "az"
    assert res.full_text.strip()
    assert counts.cer < 1.5
