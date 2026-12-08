"""Per-job context: throttled progress writes and cancellation checks."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Any

from speaklyt_worker.config import Settings
from speaklyt_worker.db import Job
from speaklyt_worker.errors import JobCancelled, MeetingGone, ShutdownRequested
from speaklyt_worker.queue import CancelState

__all__ = ["JobContext", "ShutdownRequested"]


@dataclass
class JobContext:
    repo: Any  # db.Repository or a test fake with the same methods
    settings: Settings
    job: Job
    stt: Any = None  # stt.base.SttProvider
    llm: Any = None  # llm.base.LLM
    cancel_state: CancelState = field(default_factory=CancelState)
    shutdown: threading.Event = field(default_factory=threading.Event)
    min_write_interval: float = 2.0  # docs/ARCHITECTURE.md §3.5: ≤ 1 write / 2 s per job
    min_cancel_check_interval: float = 2.0
    clock: Any = time.monotonic

    _last_stage: str | None = None
    _last_progress: int = -1
    _last_write: float = float("-inf")
    _last_cancel_check: float = float("-inf")

    def report(self, stage: str, progress: float, *, force: bool = False) -> None:
        """Write stage/progress for job + meeting. Always writes on stage
        change; otherwise at most once per ``min_write_interval`` and only
        when the integer percentage changed."""
        pct = max(0, min(100, int(progress)))
        now = self.clock()
        stage_changed = stage != self._last_stage
        throttled = pct == self._last_progress or now - self._last_write < self.min_write_interval
        if not (force or stage_changed) and throttled:
            return
        if not self.repo.update_progress(self.job.id, self.job.meeting_id, stage, pct):
            raise MeetingGone(self.job.meeting_id)
        self._last_stage, self._last_progress, self._last_write = stage, pct, now
        self.check_cancel()

    def check_cancel(self) -> None:
        """Raise JobCancelled / MeetingGone / ShutdownRequested if appropriate.
        Uses the heartbeat's flags plus a throttled direct DB read."""
        if self.shutdown.is_set():
            raise ShutdownRequested()
        if self.cancel_state.gone.is_set():
            raise MeetingGone(self.job.meeting_id)
        if self.cancel_state.cancel_requested.is_set():
            raise JobCancelled()
        now = self.clock()
        if now - self._last_cancel_check < self.min_cancel_check_interval:
            return
        self._last_cancel_check = now
        state = self.repo.cancel_state(self.job.id)
        if state is None:
            raise MeetingGone(self.job.meeting_id)
        if state:
            raise JobCancelled()
