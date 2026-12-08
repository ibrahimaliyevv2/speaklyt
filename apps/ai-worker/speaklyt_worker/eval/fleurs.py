"""Fetch a small sample of Google FLEURS (CC-BY-4.0) without the full archive.

FLEURS stores each split as ``data/<lang>/audio/<split>.tar.gz`` (az_az test:
~592 MB) plus a TSV with transcripts. We stream the tar.gz over HTTP and stop
after N files, so only a few MB are downloaded.

    python -m speaklyt_worker.eval.fleurs --lang az_az --count 10 --out eval/data/fleurs_az

TSV columns (no header): id, file name, raw transcription, normalized
transcription, character-spaced transcription, num_samples, gender.
"""

from __future__ import annotations

import argparse
import json
import tarfile
from pathlib import Path

import httpx

BASE = "https://huggingface.co/datasets/google/fleurs/resolve/main/data"
ISO = {"az_az": "az", "en_us": "en", "tr_tr": "tr", "ru_ru": "ru"}


def _read_tsv(text: str) -> dict[str, dict[str, str]]:
    rows: dict[str, dict[str, str]] = {}
    for line in text.splitlines():
        cols = line.split("\t")
        if len(cols) < 4:
            continue
        rows[cols[1]] = {"id": cols[0], "raw": cols[2], "normalized": cols[3]}
    return rows


class _StreamReader:
    """File-like wrapper over an httpx byte stream for tarfile's stream mode."""

    def __init__(self, iterator):
        self._it = iterator
        self._buf = b""
        self.bytes_read = 0

    def read(self, n: int = -1) -> bytes:
        while n < 0 or len(self._buf) < n:
            try:
                chunk = next(self._it)
            except StopIteration:
                break
            self.bytes_read += len(chunk)
            self._buf += chunk
        if n < 0:
            data, self._buf = self._buf, b""
        else:
            data, self._buf = self._buf[:n], self._buf[n:]
        return data


def fetch_fleurs_sample(lang: str, count: int, out_dir: Path, split: str = "test",
                        max_seconds: float | None = 20.0) -> Path:
    """Download ``count`` clips (optionally ≤ ``max_seconds`` long) and write
    ``manifest.jsonl``. Returns the manifest path. Existing files are reused."""
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = out_dir / "manifest.jsonl"
    with httpx.Client(follow_redirects=True, timeout=httpx.Timeout(60.0, connect=15.0)) as client:
        tsv = client.get(f"{BASE}/{lang}/{split}.tsv")
        tsv.raise_for_status()
        refs = _read_tsv(tsv.text)
        entries = []
        with client.stream("GET", f"{BASE}/{lang}/audio/{split}.tar.gz") as resp:
            resp.raise_for_status()
            reader = _StreamReader(resp.iter_bytes(64 * 1024))
            with tarfile.open(fileobj=reader, mode="r|gz") as tar:
                for member in tar:
                    if not member.isfile() or not member.name.endswith(".wav"):
                        continue
                    name = Path(member.name).name
                    ref = refs.get(name)
                    if ref is None:
                        continue
                    if max_seconds and member.size > max_seconds * 32000 + 44:  # 16 kHz 16-bit mono
                        continue
                    target = out_dir / name
                    f = tar.extractfile(member)
                    if f is None:
                        continue
                    target.write_bytes(f.read())
                    entries.append({"audio": name, "reference": ref["raw"], "language": ISO.get(lang, lang[:2]),
                                    "source": f"google/fleurs {lang} {split} id={ref['id']} (CC-BY-4.0)"})
                    if len(entries) >= count:
                        break
            print(f"downloaded ~{reader.bytes_read / 1e6:.1f} MB compressed for {len(entries)} clips")
    with manifest.open("w", encoding="utf-8") as fh:
        for e in entries:
            fh.write(json.dumps(e, ensure_ascii=False) + "\n")
    return manifest


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--lang", default="az_az", help="FLEURS config, e.g. az_az, en_us, tr_tr, ru_ru")
    p.add_argument("--count", type=int, default=10)
    p.add_argument("--split", default="test")
    p.add_argument("--max-seconds", type=float, default=20.0)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args(argv)
    path = fetch_fleurs_sample(a.lang, a.count, a.out, a.split, a.max_seconds)
    print(f"manifest: {path}")


if __name__ == "__main__":
    main()
