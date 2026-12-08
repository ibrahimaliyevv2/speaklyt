import dataclasses

import numpy as np
import pytest
from fakes import FakeSttProvider

from speaklyt_worker.errors import ErrorCode, JobCancelled, PermanentError
from speaklyt_worker.stt.base import SttSegment
from speaklyt_worker.stt.transcriber import offset_segments, transcribe_audio

SR = 16000


def test_offset_segments_sequential_ids_and_absolute_times():
    segs = [SttSegment(0.5, 2.0, " hello ", -0.1, 0.0), SttSegment(2.0, 3.0, "   "),
            SttSegment(3.0, 4.25, "world", None, None)]
    out = offset_segments(segs, 1200.0, first_id=7)
    assert [s["id"] for s in out] == [7, 8]  # blank segment dropped, ids stay contiguous
    assert out[0] == {"id": 7, "start": 1200.5, "end": 1202.0, "text": "hello", "speaker": None,
                      "avgLogprob": -0.1, "noSpeechProb": 0.0}
    assert out[1]["start"] == 1203.0 and out[1]["end"] == 1204.25
    assert "avgLogprob" not in out[1]


def _audio(seconds):
    rng = np.random.default_rng(1)
    return rng.normal(0, 0.1, int(seconds * SR)).astype(np.float32)


def test_long_audio_chunked_offsets_and_progress(settings):
    s = dataclasses.replace(settings, stt_chunk_seconds=60)
    provider = FakeSttProvider(detected="en")
    progress = []
    res = transcribe_audio(_audio(150), requested_language="en", settings=s, provider=provider,
                           on_progress=progress.append)
    stt = provider.models["base-model"]
    assert len(stt.calls) == 3  # 150 s / 60 s chunks
    ids = [x["id"] for x in res.segments]
    assert ids == list(range(len(ids)))
    starts = [x["start"] for x in res.segments]
    assert starts == sorted(starts)
    assert res.segments[-1]["end"] == pytest.approx(150, abs=0.01)
    assert res.segments[3]["start"] == pytest.approx(res.metadata["chunks"][1]["start"], abs=0.01)
    assert progress == sorted(progress) and progress[-1] == pytest.approx(100)
    assert all(x["speaker"] is None for x in res.segments)
    assert res.language == "en" and res.metadata["model"] == "base-model"


def test_auto_detect_az_switches_to_az_model(settings):
    s = dataclasses.replace(settings, stt_model_az="az-model", stt_initial_prompts={"az": "Salam."})
    provider = FakeSttProvider(detected="az")
    res = transcribe_audio(_audio(10), requested_language="auto", settings=s, provider=provider)
    assert res.language == "az"
    assert res.model == "az-model"
    assert provider.models["az-model"].calls[0][1].initial_prompt == "Salam."
    assert provider.models["base-model"].calls == []  # only used for detection
    assert res.metadata["languageProbability"] == pytest.approx(0.93)


def test_explicit_az_does_not_load_default_model(settings):
    s = dataclasses.replace(settings, stt_model_az="az-model")
    provider = FakeSttProvider()
    res = transcribe_audio(_audio(5), requested_language="az", settings=s, provider=provider)
    assert res.model == "az-model"
    assert "base-model" not in provider.models


def test_az_without_az_model_uses_default(settings):
    provider = FakeSttProvider(detected="az")
    res = transcribe_audio(_audio(5), requested_language="auto", settings=settings, provider=provider)
    assert res.model == "base-model" and res.language == "az"


def test_cancel_between_segments(settings):
    provider = FakeSttProvider(detected="en")
    calls = {"n": 0}

    def check():
        calls["n"] += 1
        if calls["n"] >= 3:
            raise JobCancelled()

    with pytest.raises(JobCancelled):
        transcribe_audio(_audio(10), requested_language="en", settings=settings, provider=provider,
                         check_cancel=check)


def test_engine_crash_maps_to_stt_failed(settings):
    class Boom(FakeSttProvider):
        def get(self, model_name):
            raise RuntimeError("CUDA out of memory")

    with pytest.raises(PermanentError) as e:
        transcribe_audio(_audio(5), requested_language="en", settings=settings, provider=Boom())
    assert e.value.code == ErrorCode.STT_FAILED
