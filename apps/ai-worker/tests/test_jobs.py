import copy
import threading

import pytest
from conftest import tone, write_wav
from fakes import FakeLLM, FakeRepository, FakeSttProvider
from test_pipeline import PASS1, PASS2

from speaklyt_worker.errors import ErrorCode, PermanentError, TransientError
from speaklyt_worker.jobs.context import JobContext
from speaklyt_worker.jobs.runner import backoff_seconds, run_job


@pytest.fixture
def repo():
    r = FakeRepository()
    r.add_meeting()
    return r


def ctx_for(repo, settings, job, stt=None, llm=None, **kw):
    return JobContext(repo=repo, settings=settings, job=job, stt=stt or FakeSttProvider(detected="az"),
                      llm=llm, min_write_interval=0, min_cancel_check_interval=0, **kw)


@pytest.fixture
def audio_file(settings):
    return write_wav(settings.audio_storage_path / "ws1" / "m1.wav", tone(3.0))


def test_transcription_then_chained_analysis(repo, settings, audio_file):
    job = repo.add_job("TRANSCRIPTION", {"language": "auto", "analyze": True, "summaryLanguage": "en"})
    assert run_job(ctx_for(repo, settings, job)) == "COMPLETED"

    m = repo.meetings["m1"]
    assert repo.jobs[job.id]["status"] == "COMPLETED"
    assert (m["status"], m["processing_stage"], m["processing_progress"]) == ("PROCESSING", "ANALYZING", 0)
    assert m["detected_language"] == "az" and m["audio_duration"] == pytest.approx(3.0, abs=0.01)
    t = repo.transcripts["m1"]
    assert t["language"] == "az" and t["segments"][0]["speaker"] is None
    assert [s["id"] for s in t["segments"]] == list(range(len(t["segments"])))
    stages = [s for s, _ in repo.progress_log]
    assert stages.index("PREPARING_AUDIO") < stages.index("TRANSCRIBING")
    assert ("TRANSCRIBING", 100) in repo.progress_log
    assert audio_file.exists()

    # the chained ANALYSIS job
    (analysis_id,) = repo.notifications
    a_row = repo.jobs[analysis_id]
    assert a_row["payload"] == {"summaryLanguage": "en", "chained": True}
    a_job = repo.add_job("ANALYSIS", a_row["payload"])
    repo.transcripts["m1"]["segments"] = copy.deepcopy(__import__("conftest").AZ_SEGMENTS)
    llm = FakeLLM({"pass1_full": copy.deepcopy(PASS1), "pass2_full": copy.deepcopy(PASS2)})
    assert run_job(ctx_for(repo, settings, a_job, llm=llm)) == "COMPLETED"
    assert (m["status"], m["processing_stage"], m["processing_progress"]) == ("COMPLETED", "COMPLETED", 100)
    stored = repo.analyses["m1"]
    assert stored["outputLanguage"] == "en"
    assert stored["objections_column"] == stored["salesInsights"]["objections"]
    assert len(repo.action_items) == 3 and all(i["source"] == "AI" for i in repo.action_items)
    assert "in English" in llm.calls[0][1][0].content
    assert ("GENERATING_INSIGHTS", 100) in repo.progress_log


def test_transcription_without_analysis_completes_meeting(repo, settings, audio_file):
    job = repo.add_job("TRANSCRIPTION", {"language": "en", "analyze": False, "summaryLanguage": "same"})
    assert run_job(ctx_for(repo, settings, job)) == "COMPLETED"
    m = repo.meetings["m1"]
    assert (m["status"], m["processing_stage"], m["processing_progress"]) == ("COMPLETED", "COMPLETED", 100)
    assert m["processed_at"] and repo.notifications == []


def test_delete_audio_after_processing(settings, audio_file):
    repo = FakeRepository()
    repo.add_meeting(delete_audio=True)
    job = repo.add_job("TRANSCRIPTION", {"language": "en", "analyze": False})
    run_job(ctx_for(repo, settings, job))
    assert not audio_file.exists()
    assert repo.meetings["m1"]["audio_file_path"] is None


def test_reanalysis_keeps_user_modified_items(repo, settings):
    repo.transcripts["m1"] = {"full_text": "", "language": "az",
                              "segments": copy.deepcopy(__import__("conftest").AZ_SEGMENTS)}
    repo.action_items = [
        {"meeting_id": "m1", "title": "Old AI item", "source": "AI", "user_modified": False},
        {"meeting_id": "m1", "title": "pilotu başlatmaq", "source": "AI", "user_modified": True},
        {"meeting_id": "m1", "title": "Manual", "source": "MANUAL", "user_modified": False},
    ]
    job = repo.add_job("ANALYSIS", {"summaryLanguage": "same"})
    llm = FakeLLM({"pass1_full": copy.deepcopy(PASS1), "pass2_full": copy.deepcopy(PASS2)})
    run_job(ctx_for(repo, settings, job, llm=llm))
    titles = [i["title"] for i in repo.action_items]
    assert "Old AI item" not in titles
    assert "pilotu başlatmaq" in titles and "Manual" in titles
    assert "Pilotu başlatmaq" not in titles  # same title as user-modified item → skipped
    assert repo.analyses["m1"]["outputLanguage"] == "az"


def test_missing_audio_fails_permanently(repo, settings):
    job = repo.add_job("TRANSCRIPTION", {"language": "auto", "analyze": True})
    assert run_job(ctx_for(repo, settings, job)) == "FAILED"
    j, m = repo.jobs[job.id], repo.meetings["m1"]
    assert j["error_code"] == m["error_code"] == "AUDIO_MISSING"
    assert m["status"] == "FAILED" and m["error_message"].startswith("The audio file could not be found")
    assert "Traceback" in j["error_detail"]


def test_path_traversal_key_is_rejected(settings, tmp_path):
    repo = FakeRepository()
    repo.add_meeting(audio="../../etc/passwd")
    job = repo.add_job("TRANSCRIPTION", {"language": "auto"})
    assert run_job(ctx_for(repo, settings, job)) == "FAILED"
    assert repo.meetings["m1"]["error_code"] == "AUDIO_MISSING"


def test_silent_audio_is_audio_empty(repo, settings):
    write_wav(settings.audio_storage_path / "ws1" / "m1.wav", tone(2.0, amp=0.0))
    job = repo.add_job("TRANSCRIPTION", {"language": "en"})
    run_job(ctx_for(repo, settings, job))
    assert repo.meetings["m1"]["error_code"] == "AUDIO_EMPTY"


def test_cancel_during_transcription(repo, settings, audio_file):
    job = repo.add_job("TRANSCRIPTION", {"language": "en", "analyze": True})
    stt = FakeSttProvider(on_segment=lambda: repo.jobs[job.id].update(cancel_requested=True))
    assert run_job(ctx_for(repo, settings, job, stt=stt)) == "CANCELLED"
    m = repo.meetings["m1"]
    assert repo.jobs[job.id]["status"] == "CANCELLED"
    assert m["status"] == "CANCELLED" and m["processing_stage"] is None
    assert "m1" not in repo.transcripts  # partial output discarded


def test_cancel_during_decode_is_not_a_decode_error(repo, settings, audio_file):
    job = repo.add_job("TRANSCRIPTION", {"language": "en"})
    repo.jobs[job.id]["cancel_requested"] = True
    assert run_job(ctx_for(repo, settings, job)) == "CANCELLED"
    assert repo.meetings["m1"]["error_code"] is None


def test_meeting_deleted_mid_job_stops_quietly(repo, settings, audio_file):
    job = repo.add_job("TRANSCRIPTION", {"language": "en"})

    def delete():
        repo.meetings.pop("m1", None)
        repo.jobs.pop(job.id, None)

    stt = FakeSttProvider(on_segment=delete)
    assert run_job(ctx_for(repo, settings, job, stt=stt)) == "GONE"
    assert repo.meetings == {} and repo.transcripts == {}


def test_llm_unreachable_retries_with_backoff(repo, settings):
    repo.transcripts["m1"] = {"full_text": "x", "language": "en",
                              "segments": [{"id": 0, "start": 0, "end": 1, "text": "hello there", "speaker": None}]}
    job = repo.add_job("ANALYSIS", {"summaryLanguage": "same", "chained": True}, attempts=2)
    llm = FakeLLM(ready_error=TransientError("refused", ErrorCode.LLM_UNAVAILABLE))
    assert run_job(ctx_for(repo, settings, job, llm=llm)) == "PENDING"
    assert repo.jobs[job.id]["run_after_delay"] == 60  # 30 s * 2^(2-1)
    m = repo.meetings["m1"]
    assert (m["status"], m["processing_stage"]) == ("PROCESSING", "ANALYZING")  # chained: no flicker


def test_transient_on_last_attempt_fails_with_transcript_note(repo, settings):
    repo.transcripts["m1"] = {"full_text": "x", "language": "en",
                              "segments": [{"id": 0, "start": 0, "end": 1, "text": "hello there", "speaker": None}]}
    job = repo.add_job("ANALYSIS", {"summaryLanguage": "same"}, attempts=3, max_attempts=3)
    llm = FakeLLM(ready_error=TransientError("refused", ErrorCode.LLM_UNAVAILABLE))
    assert run_job(ctx_for(repo, settings, job, llm=llm)) == "FAILED"
    m = repo.meetings["m1"]
    assert m["error_code"] == "LLM_UNAVAILABLE"
    assert "transcript is available" in m["error_message"]


def test_non_chained_retry_puts_meeting_back_to_queued(repo, settings):
    repo.transcripts["m1"] = {"full_text": "x", "language": "en",
                              "segments": [{"id": 0, "start": 0, "end": 1, "text": "hello there", "speaker": None}]}
    job = repo.add_job("ANALYSIS", {"summaryLanguage": "same"}, attempts=1)
    llm = FakeLLM(ready_error=TransientError("refused", ErrorCode.LLM_UNAVAILABLE))
    run_job(ctx_for(repo, settings, job, llm=llm))
    m = repo.meetings["m1"]
    assert (m["status"], m["processing_stage"], m["processing_progress"]) == ("QUEUED", "QUEUED", 0)


def test_model_missing_fails_immediately(repo, settings):
    repo.transcripts["m1"] = {"full_text": "x", "language": "en",
                              "segments": [{"id": 0, "start": 0, "end": 1, "text": "hello there", "speaker": None}]}
    job = repo.add_job("ANALYSIS", {"summaryLanguage": "same"}, attempts=1)
    err = PermanentError("missing", ErrorCode.LLM_MODEL_MISSING, message="Run `ollama pull qwen3:4b`.")
    assert run_job(ctx_for(repo, settings, job, llm=FakeLLM(ready_error=err))) == "FAILED"
    m = repo.meetings["m1"]
    assert m["error_code"] == "LLM_MODEL_MISSING" and "ollama pull qwen3:4b" in m["error_message"]


def test_shutdown_hands_job_back(repo, settings, audio_file):
    job = repo.add_job("TRANSCRIPTION", {"language": "en"}, attempts=1)
    stop = threading.Event()
    stt = FakeSttProvider(on_segment=stop.set)
    assert run_job(ctx_for(repo, settings, job, stt=stt, shutdown=stop)) == "RELEASED"
    assert repo.jobs[job.id]["status"] == "PENDING" and repo.jobs[job.id]["attempts"] == 0


def test_unexpected_exception_is_internal(repo, settings, audio_file):
    class Broken(FakeRepository):
        pass

    job = repo.add_job("TRANSCRIPTION", {"language": "en"})
    repo.set_audio_duration = lambda *a: (_ for _ in ()).throw(ValueError("boom"))
    assert run_job(ctx_for(repo, settings, job)) == "FAILED"
    assert repo.meetings["m1"]["error_code"] == "INTERNAL"


def test_progress_is_throttled(repo, settings):
    job = repo.add_job("TRANSCRIPTION", {})
    now = {"t": 0.0}
    ctx = JobContext(repo=repo, settings=settings, job=job, min_write_interval=2.0, min_cancel_check_interval=0,
                     clock=lambda: now["t"])
    ctx.report("TRANSCRIBING", 1)
    for p in range(2, 50):
        now["t"] += 0.1
        ctx.report("TRANSCRIBING", p)
    assert len(repo.progress_log) == 3  # t=0, t≈2.0, t≈4.0
    ctx.report("ANALYZING", 0)  # stage change always written
    assert repo.progress_log[-1] == ("ANALYZING", 0)


def test_backoff():
    assert [backoff_seconds(30, a) for a in (1, 2, 3)] == [30, 60, 120]
