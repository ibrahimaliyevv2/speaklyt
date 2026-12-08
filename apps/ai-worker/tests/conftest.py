from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).parent))

from speaklyt_worker.config import Settings

AZ_SEGMENTS = [
    {"id": 0, "start": 0.0, "end": 5.0, "text": "Salam, bu gün yeni CRM sisteminin qiyməti haqqında danışacağıq.",
     "speaker": None},
    {"id": 1, "start": 5.0, "end": 10.0, "text": "Qiymət bizim büdcə üçün bir az bahadır, endirim mümkündürmü?",
     "speaker": None},
    {"id": 2, "start": 10.0, "end": 16.0, "text": "Biz razılaşdıq ki, pilot layihəni martın 15-də başladaq.",
     "speaker": None},
    {"id": 3, "start": 16.0, "end": 22.0, "text": "İlham müqavilənin layihəsini cümə gününə qədər göndərəcək.",
     "speaker": None},
    {"id": 4, "start": 22.0, "end": 28.0,
     "text": "Texniki dəstək saatları barədə sualınıza sonra cavab verəcəyik.", "speaker": None},
]


@pytest.fixture
def az_segments():
    return [dict(s) for s in AZ_SEGMENTS]


@pytest.fixture
def settings(tmp_path):
    return Settings(database_url="", audio_storage_path=tmp_path / "audio", worker_id="test-worker",
                    stt_model="base-model", stt_chunk_seconds=1200)


def write_wav(path: Path, audio: np.ndarray, sr: int = 16000) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())
    return path


def tone(seconds: float, sr: int = 16000, freq: float = 220.0, amp: float = 0.3) -> np.ndarray:
    t = np.arange(int(seconds * sr)) / sr
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)
