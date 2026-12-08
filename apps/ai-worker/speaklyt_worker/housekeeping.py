"""Hourly housekeeping: retention, expired sessions, stale temp uploads.

Guarded by a Postgres advisory lock so only one worker does it at a time.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

from speaklyt_worker.storage import clean_tmp_uploads, delete_audio_file

log = logging.getLogger(__name__)


@dataclass
class HousekeepingReport:
    ran: bool
    meetings_deleted: int = 0
    audio_files_deleted: int = 0
    sessions_deleted: int = 0
    tmp_files_deleted: int = 0


def run_housekeeping(repo, storage_root: Path, batch: int = 500) -> HousekeepingReport:
    if not repo.try_housekeeping_lock():
        return HousekeepingReport(ran=False)
    report = HousekeepingReport(ran=True)
    try:
        while True:
            expired = repo.expired_meetings(limit=batch)
            for meeting_id, audio_key in expired:
                if delete_audio_file(storage_root, audio_key):
                    report.audio_files_deleted += 1
                repo.delete_meeting(meeting_id)  # cascades to transcript/analysis/items/jobs
                report.meetings_deleted += 1
            if len(expired) < batch:
                break
        report.sessions_deleted = repo.delete_expired_sessions()
        report.tmp_files_deleted = clean_tmp_uploads(storage_root)
    finally:
        repo.release_housekeeping_lock()
    if report.meetings_deleted or report.sessions_deleted or report.tmp_files_deleted:
        log.info("housekeeping: %s", report)
    return report
