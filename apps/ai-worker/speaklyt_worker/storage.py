"""Audio file deletion helpers (retention / delete-after-processing)."""

from __future__ import annotations

import logging
import time
from pathlib import Path

from speaklyt_worker.audio import resolve_audio_path
from speaklyt_worker.errors import PermanentError

log = logging.getLogger(__name__)


def delete_audio_file(storage_root: Path, key: str | None) -> bool:
    """Delete a stored audio file by storage key. Unsafe keys and missing
    files are ignored (logged). Returns True if a file was removed."""
    if not key:
        return False
    try:
        path = resolve_audio_path(storage_root, key)
    except PermanentError as exc:
        log.info("audio not deleted: %s", exc.detail)
        return False
    try:
        path.unlink()
        return True
    except OSError as exc:
        log.warning("could not delete audio %s: %s", key, exc)
        return False


def clean_tmp_uploads(storage_root: Path, max_age_seconds: int = 24 * 3600, now: float | None = None) -> int:
    """Remove ``<root>/tmp/*.part`` older than ``max_age_seconds``."""
    tmp = Path(storage_root) / "tmp"
    if not tmp.is_dir():
        return 0
    cutoff = (now if now is not None else time.time()) - max_age_seconds
    removed = 0
    for f in tmp.glob("*.part"):
        try:
            if f.is_file() and not f.is_symlink() and f.stat().st_mtime < cutoff:
                f.unlink()
                removed += 1
        except OSError as exc:
            log.warning("could not remove tmp upload %s: %s", f.name, exc)
    return removed
