"""All SQL the worker runs, in one place (psycopg 3, raw SQL).

Tables/columns are the snake_case names mapped in apps/web/prisma/schema.prisma.
Enum columns are Postgres enums, so literals are cast explicitly
(``'RUNNING'::job_status``). Every UPDATE sets ``updated_at = now()`` because
Prisma's ``@updatedAt`` is client-side only. Inserted ids are uuid4 hex.
"""

from __future__ import annotations

import contextlib
import logging
import uuid
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from speaklyt_worker.errors import MeetingGone

log = logging.getLogger(__name__)

NOTIFY_CHANNEL = "speaklyt_jobs"


_I_FOLD = str.maketrans({"İ": "i", "I": "i", "ı": "i"})


def _fold_title(title: str) -> str:
    # Fold every dotted/dotless I variant to "i" so "Install", "install", "İlham", "ilham" compare equal.
    return " ".join(title.translate(_I_FOLD).casefold().split())


def new_id() -> str:
    return uuid.uuid4().hex


@dataclass(frozen=True)
class Job:
    id: str
    meeting_id: str
    job_type: str  # TRANSCRIPTION | ANALYSIS
    payload: dict[str, Any]
    attempts: int
    max_attempts: int

    @property
    def is_chained_analysis(self) -> bool:
        return self.job_type == "ANALYSIS" and bool(self.payload.get("chained"))


@dataclass(frozen=True)
class Meeting:
    id: str
    workspace_id: str
    user_id: str
    audio_file_path: str | None
    language: str
    summary_language: str


@dataclass(frozen=True)
class StoredTranscript:
    meeting_id: str
    full_text: str
    segments: list[dict[str, Any]]
    language: str


@dataclass(frozen=True)
class StaleJob:
    job_id: str
    meeting_id: str
    status: str  # PENDING (requeued) | FAILED (attempts exhausted)


@dataclass(frozen=True)
class TranscriptionOutcome:
    analysis_job_id: str | None
    audio_to_delete: str | None  # storage key to remove after commit


class Repository:
    """Thin repository over one autocommit connection. Not thread-safe by
    design: each thread (main loop, heartbeat, listener) uses its own."""

    def __init__(self, conn: psycopg.Connection):
        self.conn = conn

    @classmethod
    def connect(cls, dsn: str) -> Repository:
        conn = psycopg.connect(dsn, autocommit=True, row_factory=dict_row, application_name="speaklyt-worker",
                               client_encoding="UTF8")
        return cls(conn)

    def server_encoding(self) -> str:
        row = self.conn.execute("SHOW server_encoding").fetchone()
        return str(row["server_encoding"]) if row else "?"

    def close(self) -> None:
        with contextlib.suppress(Exception):
            self.conn.close()

    @property
    def closed(self) -> bool:
        return self.conn.closed

    # ── queue ────────────────────────────────────────────────────────────────

    def claim_job(self, worker_id: str) -> Job | None:
        """Claim the oldest runnable job. Returns None when the queue is empty.
        If the job's meeting has vanished, the job is cancelled and None is
        returned (the caller simply tries again)."""
        with self.conn.transaction():
            row = self.conn.execute(
                """
                WITH next AS (
                  SELECT id FROM processing_jobs
                  WHERE status = 'PENDING'::job_status AND run_after <= now()
                  ORDER BY created_at
                  FOR UPDATE SKIP LOCKED
                  LIMIT 1
                )
                UPDATE processing_jobs j
                SET status = 'RUNNING'::job_status, attempts = j.attempts + 1, worker_id = %(worker_id)s,
                    started_at = now(), heartbeat_at = now(), progress = 0, completed_at = NULL,
                    error_code = NULL, error_message = NULL, error_detail = NULL, updated_at = now()
                FROM next WHERE j.id = next.id
                RETURNING j.id, j.meeting_id, j.job_type::text AS job_type, j.payload, j.attempts, j.max_attempts
                """,
                {"worker_id": worker_id},
            ).fetchone()
            if row is None:
                return None
            updated = self.conn.execute(
                """
                UPDATE meetings SET status = 'PROCESSING'::meeting_status, error_code = NULL,
                       error_message = NULL, updated_at = now()
                WHERE id = %s
                """,
                (row["meeting_id"],),
            ).rowcount
            if updated == 0:
                self.conn.execute(
                    """UPDATE processing_jobs SET status = 'CANCELLED'::job_status, completed_at = now(),
                       updated_at = now() WHERE id = %s""",
                    (row["id"],),
                )
                return None
        payload = row["payload"] if isinstance(row["payload"], dict) else {}
        return Job(row["id"], row["meeting_id"], row["job_type"], payload, row["attempts"], row["max_attempts"])

    def heartbeat(self, job_id: str) -> bool | None:
        """Returns cancel_requested, or None if the job is gone / no longer RUNNING."""
        row = self.conn.execute(
            """
            UPDATE processing_jobs SET heartbeat_at = now(), updated_at = now()
            WHERE id = %s AND status = 'RUNNING'::job_status
            RETURNING cancel_requested
            """,
            (job_id,),
        ).fetchone()
        return None if row is None else bool(row["cancel_requested"])

    def cancel_state(self, job_id: str) -> bool | None:
        """Read-only variant of heartbeat(): cancel flag, or None if the job is gone."""
        row = self.conn.execute(
            "SELECT cancel_requested, status::text AS status FROM processing_jobs WHERE id = %s", (job_id,)
        ).fetchone()
        if row is None or row["status"] != "RUNNING":
            return None
        return bool(row["cancel_requested"])

    def recover_stale(self, stale_after_seconds: int, timeout_message: str) -> list[StaleJob]:
        with self.conn.transaction():
            rows = self.conn.execute(
                """
                WITH stale AS (
                  SELECT id, meeting_id, attempts < max_attempts AS can_retry FROM processing_jobs
                  WHERE status = 'RUNNING'::job_status
                    AND COALESCE(heartbeat_at, started_at, updated_at) < now() - make_interval(secs => %(s)s)
                  FOR UPDATE SKIP LOCKED
                )
                UPDATE processing_jobs j SET
                  status = CASE WHEN s.can_retry THEN 'PENDING'::job_status ELSE 'FAILED'::job_status END,
                  worker_id = NULL, run_after = now(),
                  error_code = CASE WHEN s.can_retry THEN NULL ELSE 'PROCESSING_TIMEOUT' END,
                  error_message = CASE WHEN s.can_retry THEN NULL ELSE %(msg)s END,
                  error_detail = CASE WHEN s.can_retry THEN NULL
                                 ELSE 'heartbeat older than ' || %(s)s || ' s; attempts exhausted' END,
                  completed_at = CASE WHEN s.can_retry THEN NULL ELSE now() END,
                  updated_at = now()
                FROM stale s WHERE j.id = s.id
                RETURNING j.id, j.meeting_id, j.status::text AS status
                """,
                {"s": stale_after_seconds, "msg": timeout_message},
            ).fetchall()
            out = []
            for r in rows:
                if r["status"] == "PENDING":
                    self._meeting_queued(r["meeting_id"])
                else:
                    self.conn.execute(
                        """
                        UPDATE meetings SET status = 'FAILED'::meeting_status, error_code = 'PROCESSING_TIMEOUT',
                               error_message = %s, updated_at = now()
                        WHERE id = %s
                        """,
                        (timeout_message, r["meeting_id"]),
                    )
                out.append(StaleJob(r["id"], r["meeting_id"], r["status"]))
            return out

    def _meeting_queued(self, meeting_id: str) -> None:
        self.conn.execute(
            """
            UPDATE meetings SET status = 'QUEUED'::meeting_status, processing_stage = 'QUEUED'::processing_stage,
                   processing_progress = 0, updated_at = now()
            WHERE id = %s
            """,
            (meeting_id,),
        )

    # ── reads ────────────────────────────────────────────────────────────────

    def get_meeting(self, meeting_id: str) -> Meeting | None:
        row = self.conn.execute(
            """
            SELECT id, workspace_id, user_id, audio_file_path, language, summary_language
            FROM meetings WHERE id = %s
            """,
            (meeting_id,),
        ).fetchone()
        if row is None:
            return None
        return Meeting(row["id"], row["workspace_id"], row["user_id"], row["audio_file_path"], row["language"],
                       row["summary_language"])

    def get_transcript(self, meeting_id: str) -> StoredTranscript | None:
        row = self.conn.execute(
            "SELECT meeting_id, full_text, segments, language FROM transcripts WHERE meeting_id = %s",
            (meeting_id,),
        ).fetchone()
        if row is None:
            return None
        segments = row["segments"] if isinstance(row["segments"], list) else []
        return StoredTranscript(row["meeting_id"], row["full_text"], segments, row["language"])

    # ── progress ─────────────────────────────────────────────────────────────

    def update_progress(self, job_id: str, meeting_id: str, stage: str, progress: int) -> bool:
        """Writes job + meeting progress. Returns False if the meeting is gone."""
        with self.conn.transaction():
            self.conn.execute(
                """
                UPDATE processing_jobs SET stage = %s::processing_stage, progress = %s, updated_at = now()
                WHERE id = %s
                """,
                (stage, progress, job_id),
            )
            n = self.conn.execute(
                """
                UPDATE meetings SET status = 'PROCESSING'::meeting_status, processing_stage = %s::processing_stage,
                       processing_progress = %s, updated_at = now()
                WHERE id = %s
                """,
                (stage, progress, meeting_id),
            ).rowcount
        return n > 0

    def set_audio_duration(self, meeting_id: str, seconds: float) -> bool:
        return self.conn.execute(
            "UPDATE meetings SET audio_duration = %s, updated_at = now() WHERE id = %s", (seconds, meeting_id)
        ).rowcount > 0

    # ── job outcomes ─────────────────────────────────────────────────────────

    def _complete_job_row(self, job_id: str) -> None:
        self.conn.execute(
            """
            UPDATE processing_jobs SET status = 'COMPLETED'::job_status, stage = 'COMPLETED'::processing_stage,
                   progress = 100, completed_at = now(), error_code = NULL, error_message = NULL,
                   error_detail = NULL, updated_at = now()
            WHERE id = %s
            """,
            (job_id,),
        )

    def _meeting_completed(self, meeting_id: str) -> int:
        return self.conn.execute(
            """
            UPDATE meetings SET status = 'COMPLETED'::meeting_status, processing_stage = 'COMPLETED'::processing_stage,
                   processing_progress = 100, processed_at = now(), error_code = NULL, error_message = NULL,
                   updated_at = now()
            WHERE id = %s
            """,
            (meeting_id,),
        ).rowcount

    def complete_transcription(
        self,
        job: Job,
        *,
        full_text: str,
        segments: list[dict[str, Any]],
        language: str,
        metadata: dict[str, Any],
        duration: float,
        analyze: bool,
        summary_language: str,
    ) -> TranscriptionOutcome:
        try:
            with self.conn.transaction():
                meeting = self.conn.execute(
                    """
                    SELECT m.audio_file_path, u.delete_audio_after_processing AS delete_audio
                    FROM meetings m JOIN users u ON u.id = m.user_id
                    WHERE m.id = %s FOR UPDATE OF m
                    """,
                    (job.meeting_id,),
                ).fetchone()
                if meeting is None:
                    raise MeetingGone(job.meeting_id)
                self.conn.execute(
                    """
                    INSERT INTO transcripts (id, meeting_id, full_text, segments, language, processing_metadata,
                                             created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, now(), now())
                    ON CONFLICT (meeting_id) DO UPDATE SET
                      full_text = EXCLUDED.full_text, segments = EXCLUDED.segments, language = EXCLUDED.language,
                      processing_metadata = EXCLUDED.processing_metadata, updated_at = now()
                    """,
                    (new_id(), job.meeting_id, full_text, Jsonb(segments), language, Jsonb(metadata)),
                )
                delete_key = meeting["audio_file_path"] if meeting["delete_audio"] else None
                self.conn.execute(
                    """
                    UPDATE meetings SET detected_language = %s, audio_duration = %s,
                           audio_file_path = CASE WHEN %s THEN NULL ELSE audio_file_path END,
                           updated_at = now()
                    WHERE id = %s
                    """,
                    (language, duration, bool(delete_key), job.meeting_id),
                )
                self._complete_job_row(job.id)
                analysis_id = None
                if analyze:
                    analysis_id = new_id()
                    self.conn.execute(
                        """
                        INSERT INTO processing_jobs (id, meeting_id, job_type, status, payload, stage, created_at,
                                                     updated_at, run_after)
                        VALUES (%s, %s, 'ANALYSIS'::job_type, 'PENDING'::job_status, %s,
                                'ANALYZING'::processing_stage, now(), now(), now())
                        """,
                        (analysis_id, job.meeting_id, Jsonb({"summaryLanguage": summary_language, "chained": True})),
                    )
                    self.conn.execute(
                        """
                        UPDATE meetings SET status = 'PROCESSING'::meeting_status,
                               processing_stage = 'ANALYZING'::processing_stage, processing_progress = 0,
                               updated_at = now()
                        WHERE id = %s
                        """,
                        (job.meeting_id,),
                    )
                    self.conn.execute("SELECT pg_notify(%s, %s)", (NOTIFY_CHANNEL, analysis_id))
                else:
                    self._meeting_completed(job.meeting_id)
        except psycopg.errors.ForeignKeyViolation as exc:
            raise MeetingGone(job.meeting_id) from exc
        return TranscriptionOutcome(analysis_id, delete_key)

    def complete_analysis(
        self,
        job: Job,
        *,
        workspace_id: str,
        analysis: dict[str, Any],
        metadata: dict[str, Any],
    ) -> int:
        """Store the analysis and replace AI action items. Returns the number of
        action items inserted."""
        a = analysis
        sales = a.get("salesInsights")
        objections = (sales or {}).get("objections") or []
        inserted = 0
        try:
            with self.conn.transaction():
                if self.conn.execute("SELECT 1 FROM meetings WHERE id = %s FOR UPDATE", (job.meeting_id,)).fetchone() is None:
                    raise MeetingGone(job.meeting_id)
                self.conn.execute(
                    """
                    INSERT INTO meeting_analyses (id, meeting_id, output_language, executive_summary, detailed_summary,
                      key_points, decisions, sentiment, objections, sales_insights, follow_up_suggestions,
                      generation_metadata, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now(), now())
                    ON CONFLICT (meeting_id) DO UPDATE SET
                      output_language = EXCLUDED.output_language, executive_summary = EXCLUDED.executive_summary,
                      detailed_summary = EXCLUDED.detailed_summary, key_points = EXCLUDED.key_points,
                      decisions = EXCLUDED.decisions, sentiment = EXCLUDED.sentiment,
                      objections = EXCLUDED.objections, sales_insights = EXCLUDED.sales_insights,
                      follow_up_suggestions = EXCLUDED.follow_up_suggestions,
                      generation_metadata = EXCLUDED.generation_metadata, updated_at = now()
                    """,
                    (
                        new_id(), job.meeting_id, a["outputLanguage"], a.get("executiveSummary"),
                        Jsonb(a.get("detailedSummary") or []), Jsonb(a.get("keyPoints") or []),
                        Jsonb(a.get("decisions") or []),
                        Jsonb(a["sentiment"]) if a.get("sentiment") is not None else None,
                        Jsonb(objections),
                        Jsonb(sales) if sales is not None else None,
                        Jsonb(a.get("followUpSuggestions") or []), Jsonb(metadata),
                    ),
                )
                self.conn.execute(
                    """
                    DELETE FROM action_items
                    WHERE meeting_id = %s AND source = 'AI'::action_item_source AND user_modified = false
                    """,
                    (job.meeting_id,),
                )
                # Case-fold in Python (Unicode-aware), not with SQL lower() whose
                # behaviour on İ/ı/Cyrillic depends on the database locale.
                kept = {
                    _fold_title(r["t"])
                    for r in self.conn.execute(
                        """
                        SELECT title AS t FROM action_items
                        WHERE meeting_id = %s AND (user_modified = true OR source = 'MANUAL'::action_item_source)
                        """,
                        (job.meeting_id,),
                    ).fetchall()
                }
                for item in a.get("actionItems") or []:
                    if _fold_title(item["title"]) in kept:
                        continue
                    self.conn.execute(
                        """
                        INSERT INTO action_items (id, meeting_id, workspace_id, title, description, assignee,
                          due_date, due_date_text, status, source, evidence, evidence_timestamp, user_modified,
                          created_at, updated_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s::date, %s, 'OPEN'::action_item_status,
                                'AI'::action_item_source, %s, %s, false, now(), now())
                        """,
                        (
                            new_id(), job.meeting_id, workspace_id, item["title"], item.get("description"),
                            item.get("assignee"), item.get("dueDate"), item.get("dueDateText"),
                            item["evidence"], item.get("timestamp"),
                        ),
                    )
                    inserted += 1
                self._complete_job_row(job.id)
                self._meeting_completed(job.meeting_id)
        except psycopg.errors.ForeignKeyViolation as exc:
            raise MeetingGone(job.meeting_id) from exc
        return inserted

    def fail_job(self, job: Job, *, code: str, message: str, detail: str) -> None:
        with self.conn.transaction():
            self.conn.execute(
                """
                UPDATE processing_jobs SET status = 'FAILED'::job_status, error_code = %s, error_message = %s,
                       error_detail = %s, completed_at = now(), updated_at = now()
                WHERE id = %s
                """,
                (code, message, detail[:20000], job.id),
            )
            self.conn.execute(
                """
                UPDATE meetings SET status = 'FAILED'::meeting_status, error_code = %s, error_message = %s,
                       updated_at = now()
                WHERE id = %s
                """,
                (code, message, job.meeting_id),
            )

    def retry_job(self, job: Job, *, delay_seconds: int, code: str, message: str, detail: str) -> None:
        """Transient failure: back to PENDING with run_after = now() + delay."""
        with self.conn.transaction():
            self.conn.execute(
                """
                UPDATE processing_jobs SET status = 'PENDING'::job_status, worker_id = NULL, progress = 0,
                       run_after = now() + make_interval(secs => %s), error_code = %s, error_message = %s,
                       error_detail = %s, updated_at = now()
                WHERE id = %s
                """,
                (delay_seconds, code, message, detail[:20000], job.id),
            )
            self._requeue_meeting(job)

    def release_job(self, job: Job) -> None:
        """Worker shutdown mid-job: hand the job back without consuming an attempt."""
        with self.conn.transaction():
            self.conn.execute(
                """
                UPDATE processing_jobs SET status = 'PENDING'::job_status, worker_id = NULL, progress = 0,
                       attempts = GREATEST(attempts - 1, 0), run_after = now(), updated_at = now()
                WHERE id = %s AND status = 'RUNNING'::job_status
                """,
                (job.id,),
            )
            self._requeue_meeting(job)

    def _requeue_meeting(self, job: Job) -> None:
        if job.is_chained_analysis:
            # Chained ANALYSIS keeps the meeting PROCESSING/ANALYZING/0 (no UI flicker).
            self.conn.execute(
                """
                UPDATE meetings SET status = 'PROCESSING'::meeting_status,
                       processing_stage = 'ANALYZING'::processing_stage, processing_progress = 0, updated_at = now()
                WHERE id = %s
                """,
                (job.meeting_id,),
            )
        else:
            self._meeting_queued(job.meeting_id)

    def cancel_job(self, job: Job) -> None:
        with self.conn.transaction():
            self.conn.execute(
                """
                UPDATE processing_jobs SET status = 'CANCELLED'::job_status, completed_at = now(), updated_at = now()
                WHERE id = %s
                """,
                (job.id,),
            )
            self.conn.execute(
                """
                UPDATE meetings SET status = 'CANCELLED'::meeting_status, processing_stage = NULL, updated_at = now()
                WHERE id = %s
                """,
                (job.meeting_id,),
            )

    # ── housekeeping ─────────────────────────────────────────────────────────

    def try_housekeeping_lock(self) -> bool:
        """Session-level advisory lock so only one worker runs housekeeping."""
        row = self.conn.execute("SELECT pg_try_advisory_lock(hashtext('speaklyt_housekeeping')) AS ok").fetchone()
        return bool(row and row["ok"])

    def release_housekeeping_lock(self) -> None:
        self.conn.execute("SELECT pg_advisory_unlock(hashtext('speaklyt_housekeeping'))")

    def expired_meetings(self, limit: int = 500) -> list[tuple[str, str | None]]:
        rows = self.conn.execute(
            """
            SELECT m.id, m.audio_file_path FROM meetings m JOIN users u ON u.id = m.user_id
            WHERE u.retention_days IS NOT NULL
              AND m.created_at < now() - make_interval(days => u.retention_days)
              AND m.status NOT IN ('QUEUED'::meeting_status, 'PROCESSING'::meeting_status)
            ORDER BY m.created_at
            LIMIT %s
            """,
            (limit,),
        ).fetchall()
        return [(r["id"], r["audio_file_path"]) for r in rows]

    def delete_meeting(self, meeting_id: str) -> None:
        self.conn.execute("DELETE FROM meetings WHERE id = %s", (meeting_id,))

    def delete_expired_sessions(self) -> int:
        return self.conn.execute("DELETE FROM sessions WHERE expires_at < now()").rowcount
