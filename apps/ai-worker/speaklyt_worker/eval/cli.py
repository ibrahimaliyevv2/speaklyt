"""STT evaluation CLI: WER / CER / real-time factor for one or more models.

    python -m speaklyt_worker.eval --manifest eval/data/fleurs_az/manifest.jsonl \
        --model tiny --model hasan0v/whisper-turbo-az-ct2 --out eval/results

Manifest: JSONL lines ``{"audio": "<path, relative to the manifest>",
"reference": "<text>", "language": "az"}``. Uses the same decode and
transcription settings as the worker (VAD, beam size, anti-hallucination
options); ``--language auto`` exercises language detection instead.
"""

from __future__ import annotations

import argparse
import dataclasses
import datetime as dt
import json
import platform
import time
from pathlib import Path
from typing import Any

from speaklyt_worker.audio import SAMPLE_RATE, decode_audio
from speaklyt_worker.config import Settings
from speaklyt_worker.eval.metrics import ErrorCounts, normalize_for_wer, score


def load_manifest(path: Path) -> list[dict[str, Any]]:
    items = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            item = json.loads(line)
            audio = Path(item["audio"])
            item["audio_path"] = audio if audio.is_absolute() else (path.parent / audio)
            items.append(item)
    return items


def evaluate_model(model: str, items: list[dict[str, Any]], settings: Settings, language_mode: str,
                   limit: int | None = None) -> dict[str, Any]:
    from speaklyt_worker.stt.faster_whisper_stt import FasterWhisperProvider
    from speaklyt_worker.stt.transcriber import transcribe_audio

    cfg = dataclasses.replace(settings, stt_model=model, stt_model_az=None)
    provider = FasterWhisperProvider(cfg)
    t_load = time.monotonic()
    provider.get(model)
    load_seconds = time.monotonic() - t_load

    totals = ErrorCounts()
    audio_seconds = proc_seconds = 0.0
    rows = []
    lang_correct = 0
    for item in items[:limit] if limit else items:
        audio = decode_audio(item["audio_path"])
        lang = item.get("language") or "auto"
        t0 = time.monotonic()
        result = transcribe_audio(audio, requested_language="auto" if language_mode == "auto" else lang,
                                  settings=cfg, provider=provider)
        elapsed = time.monotonic() - t0
        counts = score(item["reference"], result.full_text, lang)
        totals.add(counts)
        dur = audio.size / SAMPLE_RATE
        audio_seconds += dur
        proc_seconds += elapsed
        lang_correct += int(result.language == lang)
        rows.append({
            "audio": str(item["audio"]),
            "durationSeconds": round(dur, 2),
            "processingSeconds": round(elapsed, 2),
            "detectedLanguage": result.language,
            "wer": round(counts.wer, 4),
            "cer": round(counts.cer, 4),
            "reference": normalize_for_wer(item["reference"], lang),
            "hypothesis": normalize_for_wer(result.full_text, lang),
            "rawHypothesis": result.full_text,
        })
        print(f"  [{model}] {Path(str(item['audio'])).name}: WER {counts.wer:.3f} CER {counts.cer:.3f} "
              f"RTF {elapsed / dur:.2f}")
    return {
        "model": model,
        "device": provider.device,
        "computeType": provider.compute_type,
        "languageMode": language_mode,
        "clips": len(rows),
        "audioSeconds": round(audio_seconds, 1),
        "processingSeconds": round(proc_seconds, 1),
        "modelLoadSeconds": round(load_seconds, 1),
        "rtf": round(proc_seconds / audio_seconds, 3) if audio_seconds else None,
        "wer": round(totals.wer, 4),
        "cer": round(totals.cer, 4),
        "languageAccuracy": round(lang_correct / len(rows), 3) if rows else None,
        "items": rows,
    }


def to_markdown(report: dict[str, Any]) -> str:
    lines = [
        f"# STT evaluation — {report['createdAt']}",
        "",
        f"Manifest: `{report['manifest']}` · host: {report['host']} · beam {report['beamSize']} · "
        f"VAD {report['vad']} · language mode: {report['languageMode']}",
        "",
        "| Model | Device/compute | Clips | Audio (s) | WER | CER | RTF | Lang acc. | Load (s) |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for r in report["results"]:
        lines.append(
            f"| `{r['model']}` | {r['device']}/{r['computeType']} | {r['clips']} | {r['audioSeconds']} | "
            f"{r['wer'] * 100:.1f}% | {r['cer'] * 100:.1f}% | {r['rtf']} | {r['languageAccuracy']} | "
            f"{r['modelLoadSeconds']} |"
        )
    lines += ["", "WER/CER are corpus-level (total edits / total reference words or chars) after "
              "normalization (lowercase with Turkic I/ı rules, punctuation removed). RTF = processing / audio "
              "time (lower is faster)."]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--manifest", type=Path, required=True)
    p.add_argument("--model", action="append", required=True,
                   help="faster-whisper model name, HF CT2 repo id or local CT2 dir (repeatable)")
    p.add_argument("--language", choices=["manifest", "auto"], default="manifest",
                   help="use the manifest language (default) or auto-detect")
    p.add_argument("--limit", type=int, default=None)
    p.add_argument("--out", type=Path, default=Path("eval/results"))
    a = p.parse_args(argv)

    settings = Settings.from_env()
    items = load_manifest(a.manifest)
    results = [evaluate_model(m, items, settings, a.language, a.limit) for m in a.model]
    report = {
        "createdAt": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "manifest": str(a.manifest),
        "host": f"{platform.processor() or platform.machine()} ({platform.system()})",
        "beamSize": settings.stt_beam_size,
        "vad": settings.stt_vad,
        "languageMode": a.language,
        "results": results,
    }
    a.out.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    (a.out / f"eval-{stamp}.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    (a.out / f"eval-{stamp}.md").write_text(to_markdown(report), encoding="utf-8")
    print(to_markdown(report))
    print(f"written to {a.out}/eval-{stamp}.json|.md")


if __name__ == "__main__":
    main()
