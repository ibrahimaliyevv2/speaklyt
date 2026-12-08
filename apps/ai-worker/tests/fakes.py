"""In-memory fakes for the repository, STT provider and LLM."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from speaklyt_worker.db import Job, Meeting, StoredTranscript, TranscriptionOutcome, new_id
from speaklyt_worker.errors import MeetingGone
from speaklyt_worker.llm.base import ChatMessage, LLMStatus
from speaklyt_worker.stt.base import LanguageDetection, SttSegment, TranscribeOptions

# ── repository ───────────────────────────────────────────────────────────────


@dataclass
class FakeRepository:
    meetings: dict[str, dict[str, Any]] = field(default_factory=dict)
    jobs: dict[str, dict[str, Any]] = field(default_factory=dict)
    users: dict[str, dict[str, Any]] = field(default_factory=dict)
    transcripts: dict[str, dict[str, Any]] = field(default_factory=dict)
    analyses: dict[str, dict[str, Any]] = field(default_factory=dict)
    action_items: list[dict[str, Any]] = field(default_factory=list)
    notifications: list[str] = field(default_factory=list)
    progress_log: list[tuple[str, int]] = field(default_factory=list)
    sessions_expired: int = 0
    lock_held: bool = False

    # fixtures
    def add_meeting(self, meeting_id="m1", *, audio="ws1/m1.wav", language="auto", summary_language="same",
                    delete_audio=False, user_id="u1") -> None:
        self.users.setdefault(user_id, {"delete_audio_after_processing": delete_audio})
        self.meetings[meeting_id] = {
            "id": meeting_id, "workspace_id": "ws1", "user_id": user_id, "audio_file_path": audio,
            "language": language, "summary_language": summary_language, "status": "QUEUED",
            "processing_stage": "QUEUED", "processing_progress": 0, "error_code": None, "error_message": None,
            "audio_duration": None, "detected_language": None, "processed_at": None,
        }

    def add_job(self, job_type: str, payload: dict, meeting_id="m1", *, attempts=1, max_attempts=3) -> Job:
        job_id = new_id()
        self.jobs[job_id] = {"id": job_id, "meeting_id": meeting_id, "job_type": job_type, "payload": payload,
                             "status": "RUNNING", "attempts": attempts, "max_attempts": max_attempts,
                             "cancel_requested": False, "progress": 0, "stage": None, "error_code": None,
                             "error_message": None, "error_detail": None, "run_after_delay": 0}
        return Job(job_id, meeting_id, job_type, payload, attempts, max_attempts)

    # Repository API
    def get_meeting(self, meeting_id):
        m = self.meetings.get(meeting_id)
        if not m:
            return None
        return Meeting(m["id"], m["workspace_id"], m["user_id"], m["audio_file_path"], m["language"],
                       m["summary_language"])

    def get_transcript(self, meeting_id):
        t = self.transcripts.get(meeting_id)
        return StoredTranscript(meeting_id, t["full_text"], t["segments"], t["language"]) if t else None

    def update_progress(self, job_id, meeting_id, stage, progress):
        if job_id in self.jobs:
            self.jobs[job_id].update(stage=stage, progress=progress)
        m = self.meetings.get(meeting_id)
        if not m:
            return False
        m.update(status="PROCESSING", processing_stage=stage, processing_progress=progress)
        self.progress_log.append((stage, progress))
        return True

    def set_audio_duration(self, meeting_id, seconds):
        if meeting_id not in self.meetings:
            return False
        self.meetings[meeting_id]["audio_duration"] = seconds
        return True

    def cancel_state(self, job_id):
        j = self.jobs.get(job_id)
        if j is None or j["status"] != "RUNNING":
            return None
        return j["cancel_requested"]

    def complete_transcription(self, job, *, full_text, segments, language, metadata, duration, analyze,
                               summary_language):
        m = self.meetings.get(job.meeting_id)
        if m is None:
            raise MeetingGone(job.meeting_id)
        self.transcripts[job.meeting_id] = {"full_text": full_text, "segments": json.loads(json.dumps(segments)),
                                            "language": language, "metadata": metadata}
        delete_key = m["audio_file_path"] if self.users[m["user_id"]]["delete_audio_after_processing"] else None
        m.update(detected_language=language, audio_duration=duration)
        if delete_key:
            m["audio_file_path"] = None
        self.jobs[job.id].update(status="COMPLETED", progress=100, stage="COMPLETED")
        analysis_id = None
        if analyze:
            analysis_id = new_id()
            self.jobs[analysis_id] = {"id": analysis_id, "meeting_id": job.meeting_id, "job_type": "ANALYSIS",
                                      "payload": {"summaryLanguage": summary_language, "chained": True},
                                      "status": "PENDING", "attempts": 0, "max_attempts": 3,
                                      "cancel_requested": False, "progress": 0, "stage": "ANALYZING"}
            self.notifications.append(analysis_id)
            m.update(status="PROCESSING", processing_stage="ANALYZING", processing_progress=0)
        else:
            m.update(status="COMPLETED", processing_stage="COMPLETED", processing_progress=100, processed_at="now")
        return TranscriptionOutcome(analysis_id, delete_key)

    def complete_analysis(self, job, *, workspace_id, analysis, metadata):
        m = self.meetings.get(job.meeting_id)
        if m is None:
            raise MeetingGone(job.meeting_id)
        sales = analysis.get("salesInsights")
        self.analyses[job.meeting_id] = {**analysis, "objections_column": (sales or {}).get("objections") or [],
                                         "metadata": metadata}
        self.action_items = [a for a in self.action_items
                             if not (a["meeting_id"] == job.meeting_id and a["source"] == "AI"
                                     and not a["user_modified"])]
        kept = {a["title"].lower() for a in self.action_items
                if a["meeting_id"] == job.meeting_id and (a["user_modified"] or a["source"] == "MANUAL")}
        n = 0
        for item in analysis["actionItems"]:
            if item["title"].lower() in kept:
                continue
            self.action_items.append({**item, "meeting_id": job.meeting_id, "workspace_id": workspace_id,
                                      "source": "AI", "user_modified": False})
            n += 1
        self.jobs[job.id].update(status="COMPLETED", progress=100)
        m.update(status="COMPLETED", processing_stage="COMPLETED", processing_progress=100, processed_at="now",
                 error_code=None, error_message=None)
        return n

    def fail_job(self, job, *, code, message, detail):
        self.jobs[job.id].update(status="FAILED", error_code=code, error_message=message, error_detail=detail)
        if job.meeting_id in self.meetings:
            self.meetings[job.meeting_id].update(status="FAILED", error_code=code, error_message=message)

    def retry_job(self, job, *, delay_seconds, code, message, detail):
        self.jobs[job.id].update(status="PENDING", run_after_delay=delay_seconds, error_code=code)
        m = self.meetings[job.meeting_id]
        if job.is_chained_analysis:
            m.update(status="PROCESSING", processing_stage="ANALYZING", processing_progress=0)
        else:
            m.update(status="QUEUED", processing_stage="QUEUED", processing_progress=0)

    def release_job(self, job):
        self.jobs[job.id].update(status="PENDING", attempts=self.jobs[job.id]["attempts"] - 1)
        self.meetings[job.meeting_id].update(status="QUEUED", processing_stage="QUEUED", processing_progress=0)

    def cancel_job(self, job):
        self.jobs[job.id]["status"] = "CANCELLED"
        self.meetings[job.meeting_id].update(status="CANCELLED", processing_stage=None)

    # housekeeping
    expired: list[tuple[str, str | None]] = field(default_factory=list)

    def try_housekeeping_lock(self):
        if self.lock_held:
            return False
        self.lock_held = True
        return True

    def release_housekeeping_lock(self):
        self.lock_held = False

    def expired_meetings(self, limit=500):
        out, self.expired = self.expired[:limit], self.expired[limit:]
        return out

    def delete_meeting(self, meeting_id):
        self.meetings.pop(meeting_id, None)

    def delete_expired_sessions(self):
        return self.sessions_expired


# ── STT ──────────────────────────────────────────────────────────────────────


class FakeSTT:
    def __init__(self, name: str, detected: str = "en", segments_per_chunk: int = 3,
                 on_segment: Callable[[], None] | None = None):
        self.name = name
        self.device = "cpu"
        self.compute_type = "int8"
        self.detected = detected
        self.segments_per_chunk = segments_per_chunk
        self.calls: list[tuple[int, TranscribeOptions]] = []
        self.on_segment = on_segment

    def detect_language(self, audio: np.ndarray) -> LanguageDetection:
        return LanguageDetection(self.detected, 0.93)

    def transcribe(self, audio: np.ndarray, options: TranscribeOptions) -> Iterator[SttSegment]:
        self.calls.append((audio.size, options))
        dur = audio.size / 16000
        step = dur / self.segments_per_chunk
        for i in range(self.segments_per_chunk):
            if self.on_segment:
                self.on_segment()
            yield SttSegment(i * step, (i + 1) * step, f" {self.name} words {len(self.calls)}.{i} ", -0.2, 0.01)


class FakeSttProvider:
    def __init__(self, detected: str = "en", **kw):
        self.models: dict[str, FakeSTT] = {}
        self.detected = detected
        self.kw = kw
        self.device = "cpu"
        self.compute_type = "int8"

    def get(self, model_name: str) -> FakeSTT:
        if model_name not in self.models:
            self.models[model_name] = FakeSTT(model_name, self.detected, **self.kw)
        return self.models[model_name]

    def loaded_models(self) -> list[str]:
        return list(self.models)


# ── LLM ──────────────────────────────────────────────────────────────────────


class FakeLLM:
    """Routes on the JSON schema's top-level properties to canned answers."""

    model = "fake:1b"

    def __init__(self, responses: dict[str, Any] | None = None, *, ready_error: Exception | None = None):
        self.responses = responses or {}
        self.ready_error = ready_error
        self.calls: list[tuple[str, list[ChatMessage]]] = []

    @staticmethod
    def kind(schema: dict) -> str:
        props = set(schema.get("properties", {}))
        if {"executiveSummary", "keyPoints"} <= props:
            return "pass1_full"
        if "notes" in props:
            return "pass1_extract"
        if "executiveSummary" in props:
            return "pass1_reduce"
        if "toneNotes" in props:
            return "pass2_extract"
        if {"isSalesConversation", "objections"} <= props:
            return "pass2_full"
        if "isSalesConversation" in props:
            return "pass2_reduce"
        raise AssertionError(f"unknown schema {props}")

    def ensure_ready(self) -> None:
        if self.ready_error:
            raise self.ready_error

    def status(self) -> LLMStatus:
        return LLMStatus(True, True)

    def chat_json(self, messages: list[ChatMessage], schema: dict) -> str:
        kind = self.kind(schema)
        self.calls.append((kind, messages))
        value = self.responses[kind]
        if callable(value):
            value = value(messages)
        if isinstance(value, list):  # sequence of answers for repeated calls
            value = value.pop(0)
        return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
