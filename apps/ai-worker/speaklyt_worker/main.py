"""Worker entry point: ``python -m speaklyt_worker``.

Main loop: stale recovery → housekeeping (hourly) → claim → run → repeat;
sleeps on LISTEN/NOTIFY with a poll fallback when the queue is empty.
"""

from __future__ import annotations

import logging
import signal
import sys
import threading
import time

import psycopg

from speaklyt_worker import __version__
from speaklyt_worker.config import Settings
from speaklyt_worker.db import Repository
from speaklyt_worker.errors import ErrorCode, user_message
from speaklyt_worker.health import WorkerState, start_health_server
from speaklyt_worker.housekeeping import run_housekeeping
from speaklyt_worker.jobs.context import JobContext
from speaklyt_worker.jobs.runner import run_job
from speaklyt_worker.llm.ollama import OllamaLLM
from speaklyt_worker.queue import CancelState, Heartbeat, JobNotifier

log = logging.getLogger("speaklyt_worker")


class Worker:
    def __init__(self, settings: Settings):
        from speaklyt_worker.stt.faster_whisper_stt import FasterWhisperProvider

        self.settings = settings
        self.stop = threading.Event()
        self.stt = FasterWhisperProvider(settings)
        self.llm = OllamaLLM(
            settings.ollama_base_url,
            settings.ollama_model,
            num_ctx=settings.ollama_num_ctx,
            temperature=settings.ollama_temperature,
            timeout=settings.ollama_timeout,
            keep_alive=settings.ollama_keep_alive,
        )
        self.state = WorkerState(settings, self.stt, self.llm)
        self.repo: Repository | None = None
        self._last_housekeeping = 0.0

    def _repo(self) -> Repository:
        if self.repo is None or self.repo.closed:
            self.repo = Repository.connect(self.settings.database_url)
        return self.repo

    def run(self) -> None:
        s = self.settings
        start_health_server(self.state, s.worker_host, s.worker_port)
        notifier = JobNotifier(s.database_url, self.stop)
        notifier.start()
        log.info("worker %s v%s started (stt=%s az=%s device=%s/%s, llm=%s @ %s)", s.worker_id, __version__,
                 s.stt_model, s.stt_model_az, self.stt.device, self.stt.compute_type, s.ollama_model,
                 s.ollama_base_url)
        try:
            encoding = self._repo().server_encoding()
            if encoding.upper() not in ("UTF8", "UTF-8"):
                log.error("database server_encoding is %s, not UTF8: Azerbaijani/Russian text (ə, ı, кириллица) "
                          "cannot be stored. Recreate the database with ENCODING 'UTF8'.", encoding)
        except psycopg.OperationalError:
            pass  # handled by the loop below
        backoff = 1.0
        while not self.stop.is_set():
            try:
                repo = self._repo()
                for stale in repo.recover_stale(s.stale_after, user_message(ErrorCode.PROCESSING_TIMEOUT)):
                    log.warning("stale job %s (meeting %s) → %s", stale.job_id, stale.meeting_id, stale.status)
                if time.monotonic() - self._last_housekeeping >= s.housekeeping_interval:
                    self._last_housekeeping = time.monotonic()
                    run_housekeeping(repo, s.audio_storage_path)
                job = repo.claim_job(s.worker_id)
                backoff = 1.0
                if job is None:
                    notifier.wait(s.poll_interval)
                    continue
                self._execute(repo, job)
            except psycopg.OperationalError as exc:
                log.warning("database unavailable (%s); retrying in %.0fs", exc, backoff)
                if self.repo is not None:
                    self.repo.close()
                self.repo = None
                self.stop.wait(backoff)
                backoff = min(backoff * 2, 60.0)
        log.info("worker stopped")

    def _execute(self, repo: Repository, job) -> None:
        log.info("claimed job %s (%s, meeting %s, attempt %d/%d)", job.id, job.job_type, job.meeting_id,
                 job.attempts, job.max_attempts)
        self.state.current_job_id = job.id
        cancel_state = CancelState()
        ctx = JobContext(repo=repo, settings=self.settings, job=job, stt=self.stt, llm=self.llm,
                         cancel_state=cancel_state, shutdown=self.stop)
        started = time.monotonic()
        try:
            with Heartbeat(lambda: Repository.connect(self.settings.database_url), job.id,
                           self.settings.heartbeat_interval, cancel_state):
                status = run_job(ctx)
        finally:
            self.state.current_job_id = None
        log.info("job %s finished: %s in %.1fs", job.id, status, time.monotonic() - started)


def main(argv: list[str] | None = None) -> None:
    settings = Settings.from_env()
    logging.basicConfig(
        level=getattr(logging, settings.log_level, logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        stream=sys.stdout,
    )
    if not settings.database_url:
        log.error("DATABASE_URL is not set")
        sys.exit(2)
    worker = Worker(settings)

    def _stop(signum, _frame):
        log.info("signal %s received; finishing up (current job will be handed back)", signum)
        worker.stop.set()

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)
    worker.run()


if __name__ == "__main__":
    main()
