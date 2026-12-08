import itertools

import numpy as np
import pytest
from conftest import tone, write_wav

from speaklyt_worker.audio import SAMPLE_RATE, decode_audio, is_silent, plan_chunks, resolve_audio_path
from speaklyt_worker.errors import ErrorCode, PermanentError

SR = SAMPLE_RATE


def speechlike(seconds: float, seed: int = 0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    env = 0.5 + 0.5 * np.sin(np.arange(n) / SR * 2 * np.pi * 3)  # syllable-ish modulation
    return (rng.normal(0, 0.2, n) * env).astype(np.float32)


def with_gaps(total_s: float, gaps: list[tuple[float, float]]) -> np.ndarray:
    audio = speechlike(total_s)
    for a, b in gaps:
        audio[int(a * SR) : int(b * SR)] = 0.0
    return audio


def test_short_audio_is_single_chunk():
    audio = speechlike(30)
    chunks = plan_chunks(audio, 60)
    assert len(chunks) == 1
    assert (chunks[0].start_sample, chunks[0].end_sample) == (0, audio.size)


def test_cuts_land_in_silence_near_boundary():
    # boundary 1 near 60 s; boundary 2 near (first cut + 60 s) ≈ 115 s; silences at 55.0-55.8 s, 118-119 s
    audio = with_gaps(170, [(55.0, 55.8), (118.0, 119.0)])
    chunks = plan_chunks(audio, 60, search_window_seconds=10)
    cuts = [c.end_seconds for c in chunks[:-1]]
    assert len(chunks) == 3
    assert 55.0 <= cuts[0] <= 55.8
    assert 118.0 <= cuts[1] <= 119.0
    # contiguous and complete coverage
    assert chunks[0].start_sample == 0 and chunks[-1].end_sample == audio.size
    for a, b in itertools.pairwise(chunks):
        assert a.end_sample == b.start_sample


def test_no_silence_still_cuts_at_quietest_point_within_window():
    audio = speechlike(200)
    audio[int(64 * SR) : int(64.3 * SR)] *= 0.05  # quiet dip, not silence
    chunks = plan_chunks(audio, 60, search_window_seconds=10)
    assert 63.9 <= chunks[0].end_seconds <= 64.4


def test_silence_outside_window_is_ignored():
    audio = with_gaps(130, [(20.0, 22.0)])
    chunks = plan_chunks(audio, 60, search_window_seconds=5)
    assert 55.0 <= chunks[0].end_seconds <= 65.0


def test_is_silent():
    assert is_silent(np.zeros(16000, dtype=np.float32))
    assert not is_silent(tone(1.0))


def test_decode_wav_with_pyav(tmp_path):
    src = tone(2.0, sr=8000)  # different rate → must be resampled to 16 kHz
    path = write_wav(tmp_path / "a.wav", src, sr=8000)
    progress = []
    audio = decode_audio(path, on_progress=progress.append)
    assert audio.dtype == np.float32
    assert abs(audio.size / SR - 2.0) < 0.05
    assert progress[-1] == 1.0


def test_decode_garbage_fails_cleanly(tmp_path):
    bad = tmp_path / "bad.m4a"
    bad.write_bytes(b"not audio at all" * 100)
    with pytest.raises(PermanentError) as e:
        decode_audio(bad)
    assert e.value.code == ErrorCode.AUDIO_DECODE_FAILED


# ── path traversal ───────────────────────────────────────────────────────────


@pytest.fixture
def storage(tmp_path):
    root = tmp_path / "storage"
    (root / "ws1").mkdir(parents=True)
    (root / "ws1" / "m1.wav").write_bytes(b"x")
    (tmp_path / "secret.txt").write_text("secret")
    return root


def test_resolves_valid_key(storage):
    p = resolve_audio_path(storage, "ws1/m1.wav")
    assert p.read_bytes() == b"x"
    assert resolve_audio_path(storage, "ws1\\m1.wav") == p


@pytest.mark.parametrize(
    "key",
    [
        "../secret.txt",
        "ws1/../../secret.txt",
        "/etc/passwd",
        "C:\\Windows\\win.ini",
        "C:secret.txt",
        "\\\\server\\share\\x.wav",
        "ws1//m1.wav",
        "ws1/m1.wav\x00.txt",
        "",
        None,
    ],
)
def test_rejects_unsafe_keys(storage, key):
    with pytest.raises(PermanentError) as e:
        resolve_audio_path(storage, key)
    assert e.value.code == ErrorCode.AUDIO_MISSING


def test_missing_file(storage):
    with pytest.raises(PermanentError) as e:
        resolve_audio_path(storage, "ws1/nope.wav")
    assert e.value.code == ErrorCode.AUDIO_MISSING
    assert str(storage) not in e.value.user_message
