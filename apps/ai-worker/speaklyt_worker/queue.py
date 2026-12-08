"""Queue plumbing: LISTEN/NOTIFY wake-ups and the heartbeat thread.

Claiming and stale recovery SQL live in db.py; this module owns the threads.
NOTIFY is only a wake-up hint — the poll fallback guarantees progress even if
a notification is lost (e.g. listener reconnecting).
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable

import psycopg

from speaklyt_worker.db import NOTIFY_CHANNEL, Repository

log = logging.getLogger(__name__)


class JobNotifier:
    """Background thread that LISTENs on ``speaklyt_jobs`` and sets an event."""

    def __init__(self, dsn: str, stop: threading.Event):
        self._dsn = dsn
        self._stop = stop
        self.event = threading.Event()
        self._thread = threading.Thread(target=self._run, name="listen", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def wait(self, timeout: float) -> bool:
        woke = self.event.wait(timeout)
        self.event.clear()
        return woke

    def _run(self) -> None:
        backoff = 1.0
        while not self._stop.is_set():
            try:
                with psycopg.connect(self._dsn, autocommit=True) as conn:
                    conn.execute(f"LISTEN {NOTIFY_CHANNEL}")
                    log.info("listening on channel %s", NOTIFY_CHANNEL)
                    backoff = 1.0
                    while not self._stop.is_set():
                        for _n in conn.notifies(timeout=1.0, stop_after=1):
                            self.event.set()
            except Exception as exc:
                log.warning("LISTEN connection lost (%s); reconnecting in %.0fs", exc, backoff)
                self._stop.wait(backoff)
                backoff = min(backoff * 2, 30.0)


class CancelState:
    """Shared flag between the heartbeat thread and the job thread."""

    def __init__(self) -> None:
        self.cancel_requested = threading.Event()
        self.gone = threading.Event()


class Heartbeat:
    """Updates ``heartbeat_at`` every ``interval`` seconds on its own connection
    and records cancel requests / job disappearance into a CancelState."""

    def __init__(self, repo_factory: Callable[[], Repository], job_id: str, interval: float, state: CancelState):
        self._factory = repo_factory
        self._job_id = job_id
        self._interval = interval
        self._state = state
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name=f"heartbeat-{job_id[:8]}", daemon=True)

    def __enter__(self) -> Heartbeat:
        self._thread.start()
        return self

    def __exit__(self, *exc) -> None:
        self._stop.set()
        self._thread.join(timeout=5)

    def _run(self) -> None:
        repo: Repository | None = None
        while not self._stop.wait(self._interval):
            try:
                if repo is None or repo.closed:
                    repo = self._factory()
                result = repo.heartbeat(self._job_id)
                if result is None:
                    self._state.gone.set()
                elif result:
                    self._state.cancel_requested.set()
            except Exception as exc:  # keep beating; stale recovery is the backstop
                log.warning("heartbeat failed: %s", exc)
                if repo is not None:
                    repo.close()
                repo = None
                time.sleep(1)
        if repo is not None:
            repo.close()
