import json
import os
import time
import urllib.request
from pathlib import Path

import pytest
from fakes import FakeRepository, FakeSttProvider

from speaklyt_worker.config import (
    Settings,
    find_repo_root,
    load_dotenv_file,
    normalize_database_url,
    resolve_storage_path,
)
from speaklyt_worker.eval.metrics import cer, edit_distance, normalize_for_wer, score, wer
from speaklyt_worker.health import WorkerState, start_health_server
from speaklyt_worker.housekeeping import run_housekeeping
from speaklyt_worker.llm.base import LLMStatus

# ── eval metrics ─────────────────────────────────────────────────────────────


def test_edit_distance():
    assert edit_distance("kitten", "sitting") == 3
    assert edit_distance([], ["a"]) == 1
    assert edit_distance(["a", "b", "c"], ["a", "c"]) == 1


def test_wer_cer_with_azerbaijani_normalization():
    ref = "İLHAM Bakıda yaşayır."
    assert normalize_for_wer(ref, "az") == "ilham bakıda yaşayır"
    assert normalize_for_wer("BAKI", "az") == "bakı"  # Turkic I → ı
    assert normalize_for_wer("BAKI", "en") == "baki"
    assert wer(ref, "ilham bakıda yaşayır", "az") == 0.0
    assert wer(ref, "ilham bakida yaşayır", "az") == pytest.approx(1 / 3)  # ı vs i is an error
    assert cer(ref, "ilham bakida yaşayır", "az") == pytest.approx(1 / len("ilham bakıda yaşayır"))
    assert normalize_for_wer("Azərbaycan'ın", "az") == "azərbaycanın"
    c = score("a b c d", "a x c", "en")
    assert (c.word_errors, c.ref_words) == (2, 4)


# ── config ───────────────────────────────────────────────────────────────────


def test_database_url_strips_prisma_params():
    assert normalize_database_url("postgresql://u:p@h:5432/db?schema=public") == "postgresql://u:p@h:5432/db"
    assert (normalize_database_url("postgresql://u:p@h/db?schema=x&sslmode=require")
            == "postgresql://u:p@h/db?sslmode=require")


def test_settings_from_env(monkeypatch):
    for k in list(os.environ):
        if k.startswith(("STT_", "OLLAMA_", "WORKER_")):
            monkeypatch.delenv(k)
    monkeypatch.setenv("STT_INITIAL_PROMPT_AZ", "Salam.")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://ollama:11434/")
    s = Settings.from_env(load_dotenv=False)
    assert s.ollama_model == "qwen3:4b" and s.ollama_num_ctx == 8192
    assert s.stt_model == "large-v3-turbo" and s.stt_chunk_seconds == 1200 and s.stt_beam_size == 5
    assert s.worker_port == 8001 and s.worker_host == "127.0.0.1" and s.poll_interval == 3.0
    assert s.stale_after == 600
    assert s.stt_initial_prompts == {"az": "Salam."}
    assert s.ollama_base_url == "http://ollama:11434"


def test_dotenv_loader_never_overrides(tmp_path):
    f = tmp_path / ".env"
    lines = ["# c", "export A=1", 'B="two words"', "C=keep # comment", "D='q'", "BAD LINE", "E=x"]
    f.write_text(chr(10).join(lines), encoding="utf-8")
    env = {"E": "real"}
    assert load_dotenv_file(f, env) == 4
    assert env == {"A": "1", "B": "two words", "C": "keep", "D": "q", "E": "real"}
    assert load_dotenv_file(tmp_path / "missing.env", env) == 0


def test_storage_path_relative_to_repo_root(tmp_path):
    root = find_repo_root()
    assert root is not None and (root / "apps" / "ai-worker").is_dir()
    assert resolve_storage_path("./storage/audio", root) == (root / "storage" / "audio").resolve()
    absolute = tmp_path / "audio"
    assert resolve_storage_path(str(absolute), root) == absolute
    assert resolve_storage_path("rel", None) == Path("rel")


# ── housekeeping ─────────────────────────────────────────────────────────────


def test_housekeeping_deletes_expired_meetings_and_tmp(settings):
    root = settings.audio_storage_path
    (root / "ws1").mkdir(parents=True)
    (root / "ws1" / "old.m4a").write_bytes(b"x")
    (root / "tmp").mkdir()
    stale = root / "tmp" / "a.part"
    fresh = root / "tmp" / "b.part"
    stale.write_bytes(b"x")
    fresh.write_bytes(b"x")
    old = time.time() - 2 * 86400
    os.utime(stale, (old, old))
    repo = FakeRepository()
    repo.add_meeting("old", audio="ws1/old.m4a")
    repo.add_meeting("evil", audio="../outside.m4a")
    repo.expired = [("old", "ws1/old.m4a"), ("evil", "../outside.m4a")]
    repo.sessions_expired = 4
    report = run_housekeeping(repo, root)
    assert report.ran and report.meetings_deleted == 2 and report.audio_files_deleted == 1
    assert report.sessions_deleted == 4 and report.tmp_files_deleted == 1
    assert not (root / "ws1" / "old.m4a").exists() and fresh.exists() and not stale.exists()
    assert not repo.lock_held


def test_housekeeping_skips_without_lock(settings):
    repo = FakeRepository()
    repo.lock_held = True
    assert run_housekeeping(repo, settings.audio_storage_path).ran is False


# ── health ───────────────────────────────────────────────────────────────────


class _LLM:
    def __init__(self, ok):
        self.ok = ok

    def status(self):
        return LLMStatus(self.ok, self.ok)


@pytest.mark.parametrize("ok", [True, False])
def test_health_endpoint(settings, ok):
    stt = FakeSttProvider()
    stt.get(settings.stt_model)
    state = WorkerState(settings, stt, _LLM(ok))
    state.current_job_id = "job-1"
    server = start_health_server(state, "127.0.0.1", 0)
    try:
        port = server.server_address[1]
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5) as resp:
            body = json.loads(resp.read())
    finally:
        server.shutdown()
    assert body["status"] == ("ok" if ok else "degraded")
    assert body["workerId"] == "test-worker" and body["currentJobId"] == "job-1"
    assert body["stt"]["loaded"] is True and body["stt"]["model"] == settings.stt_model
    assert body["llm"]["model"] == "qwen3:4b" and body["llm"]["reachable"] is ok
