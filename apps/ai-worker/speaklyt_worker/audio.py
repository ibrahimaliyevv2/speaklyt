"""Audio handling: safe path resolution, PyAV decoding and silence-aware chunking.

No ffmpeg CLI is needed: PyAV (a faster-whisper dependency) bundles the
FFmpeg libraries and decodes mp3 / wav / m4a(aac) / webm(opus).
"""

from __future__ import annotations

import gc
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path, PurePosixPath, PureWindowsPath

import numpy as np

from speaklyt_worker.errors import ErrorCode, JobCancelled, MeetingGone, PermanentError, ShutdownRequested

SAMPLE_RATE = 16_000


def resolve_audio_path(storage_root: Path | str, relative_key: str | None) -> Path:
    """Resolve a storage key (``<workspaceId>/<meetingId>.m4a``) under the storage root.

    Rejects absolute paths, drive letters, ``..`` components, NUL bytes and
    anything that resolves (e.g. via symlinks) outside the root. Raises
    PermanentError(AUDIO_MISSING) for invalid keys or missing files; the
    internal detail never includes the absolute path of the storage root.
    """
    if not relative_key or "\x00" in relative_key:
        raise PermanentError("audio_file_path is empty or contains NUL", ErrorCode.AUDIO_MISSING)
    key = relative_key.replace("\\", "/")
    posix = PurePosixPath(key)
    if (
        posix.is_absolute()
        or PureWindowsPath(relative_key).drive
        or PureWindowsPath(relative_key).is_absolute()
        or any(part in ("..", "") for part in key.split("/"))
    ):
        raise PermanentError(f"rejected unsafe audio key {relative_key!r}", ErrorCode.AUDIO_MISSING)

    root = Path(storage_root).resolve()
    candidate = (root / Path(*posix.parts)).resolve()
    if not candidate.is_relative_to(root):
        raise PermanentError(f"audio key {relative_key!r} escapes storage root", ErrorCode.AUDIO_MISSING)
    if not candidate.is_file():
        raise PermanentError(f"audio file for key {relative_key!r} not found", ErrorCode.AUDIO_MISSING)
    return candidate


def decode_audio(
    path: Path | str,
    sample_rate: int = SAMPLE_RATE,
    on_progress: Callable[[float], None] | None = None,
) -> np.ndarray:
    """Decode any FFmpeg-readable file to mono float32 PCM at ``sample_rate``.

    ``on_progress`` receives 0..1 based on the decoded presentation time when
    the container reports a duration (coarse but real).
    """
    import av  # local import: keeps unit tests that don't decode light

    try:
        container = av.open(str(path), mode="r")
    except Exception as exc:  # av.error.* subclasses vary across versions
        raise PermanentError(f"cannot open audio container: {exc}", ErrorCode.AUDIO_DECODE_FAILED) from exc

    chunks: list[np.ndarray] = []
    try:
        if not container.streams.audio:
            raise PermanentError("file has no audio stream", ErrorCode.AUDIO_DECODE_FAILED)
        stream = container.streams.audio[0]
        total = None
        if container.duration:
            total = container.duration / 1_000_000  # microseconds (av.time_base)
        resampler = av.AudioResampler(format="flt", layout="mono", rate=sample_rate)
        last_report = -1.0
        for frame in container.decode(stream):
            for out in resampler.resample(frame):
                chunks.append(out.to_ndarray().reshape(-1).copy())
            if on_progress and total and frame.time is not None:
                frac = min(1.0, max(0.0, frame.time / total))
                if frac - last_report >= 0.02:
                    last_report = frac
                    on_progress(frac)
        for out in resampler.resample(None):  # flush
            chunks.append(out.to_ndarray().reshape(-1).copy())
    except (PermanentError, JobCancelled, MeetingGone, ShutdownRequested):
        raise  # control flow from on_progress (cancel / deletion / shutdown) must not become a decode error
    except Exception as exc:
        raise PermanentError(f"audio decode failed: {exc}", ErrorCode.AUDIO_DECODE_FAILED) from exc
    finally:
        container.close()

    if not chunks:
        raise PermanentError("decoded audio is empty", ErrorCode.AUDIO_EMPTY)
    audio = np.concatenate(chunks).astype(np.float32, copy=False)
    del chunks
    gc.collect()
    if on_progress:
        on_progress(1.0)
    return audio


def is_silent(audio: np.ndarray, threshold_dbfs: float = -60.0) -> bool:
    """True when the whole signal is (near) digital silence."""
    if audio.size == 0:
        return True
    peak = float(np.max(np.abs(audio)))
    return peak <= 10 ** (threshold_dbfs / 20)


@dataclass(frozen=True)
class AudioChunk:
    index: int
    start_sample: int
    end_sample: int

    @property
    def start_seconds(self) -> float:
        return self.start_sample / SAMPLE_RATE

    @property
    def end_seconds(self) -> float:
        return self.end_sample / SAMPLE_RATE


def _frame_energy(audio: np.ndarray, frame: int) -> np.ndarray:
    n = audio.size // frame
    if n == 0:
        return np.zeros(0, dtype=np.float64)
    frames = audio[: n * frame].astype(np.float64).reshape(n, frame)
    return np.mean(frames * frames, axis=1)


def plan_chunks(
    audio: np.ndarray,
    chunk_seconds: float,
    *,
    sample_rate: int = SAMPLE_RATE,
    search_window_seconds: float = 10.0,
    frame_seconds: float = 0.05,
    smooth_seconds: float = 0.5,
) -> list[AudioChunk]:
    """Split long audio into ~``chunk_seconds`` pieces, cutting at the quietest
    point within ±``search_window_seconds`` of each nominal boundary so that
    words are not split. Short audio (≤ chunk length + window) is one chunk.
    """
    total = int(audio.size)
    chunk = int(chunk_seconds * sample_rate)
    window = int(search_window_seconds * sample_rate)
    if chunk <= 0 or total <= chunk + window:
        return [AudioChunk(0, 0, total)]

    frame = max(1, int(frame_seconds * sample_rate))
    energy = _frame_energy(audio, frame)
    k = max(1, round(smooth_seconds / frame_seconds))
    smoothed = np.convolve(energy, np.ones(k) / k, mode="same") if energy.size >= k else energy

    chunks: list[AudioChunk] = []
    start = 0
    while total - start > chunk + window:
        target = start + chunk
        lo = max(start + chunk // 2, target - window)  # never produce tiny chunks
        hi = min(total - 1, target + window)
        f_lo, f_hi = lo // frame, max(lo // frame + 1, hi // frame)
        region = smoothed[f_lo:f_hi]
        if region.size == 0:
            cut = target
        else:
            # Quietest frame; ties resolved toward the nominal boundary.
            min_val = region.min()
            candidates = np.flatnonzero(region <= min_val * 1.0001 + 1e-12) + f_lo
            centers = candidates * frame + frame // 2
            cut = int(centers[np.argmin(np.abs(centers - target))])
        chunks.append(AudioChunk(len(chunks), start, cut))
        start = cut
    chunks.append(AudioChunk(len(chunks), start, total))
    return chunks
