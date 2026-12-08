"""Repository integration test against a real, migrated Postgres.

Runs only when SPEAKLYT_TEST_DATABASE_URL is set (e.g. the dev DB after
`pnpm db:deploy`). It creates its own user/workspace/meeting rows with random
ids and deletes them afterwards (cascade from the user row).

    SPEAKLYT_TEST_DATABASE_URL=postgresql://speaklyt:speaklyt@localhost:5433/speaklyt uv run pytest tests/test_db_integration.py -v
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

from speaklyt_worker.config import normalize_database_url

DSN = os.environ.get("SPEAKLYT_TEST_DATABASE_URL")
pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not DSN, reason="SPEAKLYT_TEST_DATABASE_URL not set"),
]


@pytest.fixture
def repo():
    from speaklyt_worker.db import Repository

    r = Repository.connect(normalize_database_url(DSN))
    yield r
    r.close()


@pytest.fixture
def world(repo):
    """user + workspace + meeting; cleaned up afterwards."""
    uid, wid, mid = (f"test-{uuid.uuid4().hex[:12]}" for _ in range(3))
    c = repo.conn
    c.execute("INSERT INTO users (id, name, email, password_hash, delete_audio_after_processing, retention_days) "
              "VALUES (%s, 'Worker Test', %s, 'x', true, 1)", (uid, f"{uid}@test.local"))
    c.execute("INSERT INTO workspaces (id, name, owner_id) VALUES (%s, 'WS', %s)", (wid, uid))
    c.execute(
        "INSERT INTO meetings (id, workspace_id, user_id, title, original_file_name, audio_file_path, "
        "audio_mime_type, file_size, language, summary_language) "
        "VALUES (%s, %s, %s, 'T', 'a.wav', %s, 'audio/wav', 1, 'auto', 'same')",
        (mid, wid, uid, f"{wid}/{mid}.wav"),
    )
    yield {"user": uid, "workspace": wid, "meeting": mid}
    c.execute("DELETE FROM users WHERE id = %s", (uid,))


def _enqueue(repo, meeting_id, job_type="TRANSCRIPTION", payload=None, attempts=0):
    jid = uuid.uuid4().hex
    repo.conn.execute(
        "INSERT INTO processing_jobs (id, meeting_id, job_type, status, payload, attempts, run_after, created_at) "
        "VALUES (%s, %s, %s::job_type, 'PENDING', %s::jsonb, %s, now() - interval '1 hour', "
        "now() - interval '10 years')",
        (jid, meeting_id, job_type, json.dumps(payload or {}), attempts),
    )
    return jid


def _row(repo, table, id_):
    return repo.conn.execute(f"SELECT * FROM {table} WHERE id = %s", (id_,)).fetchone()


def test_full_job_lifecycle(repo, world):
    mid = world["meeting"]
    jid = _enqueue(repo, mid, payload={"language": "auto", "analyze": True, "summaryLanguage": "en"})

    job = repo.claim_job("it-worker")
    assert job is not None and job.id == jid and job.attempts == 1  # oldest created_at wins
    assert repo.get_meeting(mid).audio_file_path.endswith(".wav")
    assert _row(repo, "meetings", mid)["status"] == "PROCESSING"
    assert repo.heartbeat(jid) is False

    assert repo.update_progress(jid, mid, "TRANSCRIBING", 42)
    m = _row(repo, "meetings", mid)
    assert (m["processing_stage"], m["processing_progress"]) == ("TRANSCRIBING", 42)

    segs = [{"id": 0, "start": 0.0, "end": 2.0, "text": "Salam dünya, İlham sabah göndərəcək.", "speaker": None}]
    out = repo.complete_transcription(job, full_text=segs[0]["text"], segments=segs, language="az",
                                      metadata={"model": "tiny"}, duration=2.0, analyze=True, summary_language="en")
    assert out.analysis_job_id and out.audio_to_delete == f"{world['workspace']}/{mid}.wav"
    m = _row(repo, "meetings", mid)
    assert (m["status"], m["processing_stage"], m["detected_language"], m["audio_file_path"]) == \
        ("PROCESSING", "ANALYZING", "az", None)
    assert _row(repo, "processing_jobs", jid)["status"] == "COMPLETED"
    t = repo.get_transcript(mid)
    assert t.segments == segs and t.language == "az"

    # make our chained job the oldest so a shared dev DB's other PENDING jobs aren't claimed
    repo.conn.execute("UPDATE processing_jobs SET created_at = now() - interval '10 years' WHERE id = %s",
                      (out.analysis_job_id,))
    a_job = repo.claim_job("it-worker")
    assert a_job.id == out.analysis_job_id and a_job.job_type == "ANALYSIS" and a_job.is_chained_analysis
    analysis = {
        "outputLanguage": "en", "executiveSummary": "S", "detailedSummary": [], "keyPoints": [],
        "decisions": [], "sentiment": None, "objections": [], "salesInsights": None, "followUpSuggestions": [],
        "actionItems": [{"title": "Send it", "description": None, "assignee": "İlham", "dueDateText": "sabah",
                         "dueDate": "2027-01-15", "evidence": "İlham sabah göndərəcək.", "timestamp": 0.0}],
    }
    assert repo.complete_analysis(a_job, workspace_id=world["workspace"], analysis=analysis,
                                  metadata={"model": "fake"}) == 1
    assert repo.complete_analysis(a_job, workspace_id=world["workspace"], analysis=analysis,
                                  metadata={"model": "fake"}) == 1  # re-run replaces AI items
    items = repo.conn.execute("SELECT * FROM action_items WHERE meeting_id = %s", (mid,)).fetchall()
    assert len(items) == 1 and items[0]["source"] == "AI" and str(items[0]["due_date"]).startswith("2027-01-15")
    m = _row(repo, "meetings", mid)
    assert (m["status"], m["processing_stage"], m["processing_progress"]) == ("COMPLETED", "COMPLETED", 100)
    a = repo.conn.execute("SELECT * FROM meeting_analyses WHERE meeting_id = %s", (mid,)).fetchone()
    assert a["objections"] == [] and a["sales_insights"] is None and a["output_language"] == "en"


def test_fail_retry_cancel_and_stale(repo, world):
    mid = world["meeting"]
    jid = _enqueue(repo, mid)
    job = repo.claim_job("it-worker")
    assert job.id == jid
    repo.retry_job(job, delay_seconds=30, code="LLM_UNAVAILABLE", message="m", detail="d")
    j = _row(repo, "processing_jobs", jid)
    assert j["status"] == "PENDING" and j["worker_id"] is None
    assert _row(repo, "meetings", mid)["status"] == "QUEUED"

    repo.conn.execute("UPDATE processing_jobs SET run_after = now() WHERE id = %s", (jid,))
    job = repo.claim_job("it-worker")
    repo.fail_job(job, code="AUDIO_MISSING", message="The audio file could not be found.", detail="tb")
    m = _row(repo, "meetings", mid)
    assert (m["status"], m["error_code"]) == ("FAILED", "AUDIO_MISSING")

    jid2 = _enqueue(repo, mid)
    job2 = repo.claim_job("it-worker")
    assert job2.id == jid2
    m = _row(repo, "meetings", mid)
    assert m["error_code"] is None and m["error_message"] is None  # cleared on claim
    repo.conn.execute("UPDATE processing_jobs SET cancel_requested = true WHERE id = %s", (jid2,))
    assert repo.heartbeat(jid2) is True
    repo.cancel_job(job2)
    m = _row(repo, "meetings", mid)
    assert m["status"] == "CANCELLED" and m["processing_stage"] is None

    jid3 = _enqueue(repo, mid, attempts=2)
    job3 = repo.claim_job("it-worker")
    assert job3.id == jid3 and job3.attempts == 3
    repo.conn.execute("UPDATE processing_jobs SET heartbeat_at = now() - interval '1 hour' WHERE id = %s", (jid3,))
    stale = repo.recover_stale(600, "Processing took too long.")
    assert any(s.job_id == jid3 and s.status == "FAILED" for s in stale)
    m = _row(repo, "meetings", mid)
    assert (m["status"], m["error_code"]) == ("FAILED", "PROCESSING_TIMEOUT")


def test_meeting_deleted_while_running(repo, world):
    from speaklyt_worker.errors import MeetingGone

    mid = world["meeting"]
    _enqueue(repo, mid)
    job = repo.claim_job("it-worker")
    repo.conn.execute("DELETE FROM meetings WHERE id = %s", (mid,))
    assert repo.heartbeat(job.id) is None
    assert repo.update_progress(job.id, mid, "TRANSCRIBING", 10) is False
    with pytest.raises(MeetingGone):
        repo.complete_transcription(job, full_text="x", segments=[], language="en", metadata={}, duration=1,
                                    analyze=False, summary_language="same")


def test_housekeeping_queries(repo, world):
    repo.conn.execute("UPDATE meetings SET status = 'COMPLETED', created_at = now() - interval '3 days' "
                      "WHERE id = %s", (world["meeting"],))
    assert repo.try_housekeeping_lock()
    try:
        expired = dict(repo.expired_meetings())
        assert world["meeting"] in expired
        repo.delete_meeting(world["meeting"])
        assert repo.get_meeting(world["meeting"]) is None
        assert repo.delete_expired_sessions() >= 0
    finally:
        repo.release_housekeeping_lock()
