"""A dated copy of the database once a day, so a mistake can be undone."""
import logging
import sqlite3
import threading
from datetime import datetime, timezone as dt_timezone
from pathlib import Path

from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)
KEEP = 14
PATTERN = "auto-*.sqlite3"
# Two first requests of the day must not write the same file at once.
_lock = threading.Lock()


def daily_backup():
    """Make today's copy unless it exists, and drop all but the newest KEEP."""
    database = settings.DATABASES["default"]
    source_path = Path(database["NAME"])
    if database["ENGINE"] != "django.db.backends.sqlite3" or not source_path.is_file():
        return
    folder = Path(settings.BACKUP_DIR)
    target = folder / f"auto-{timezone.localdate().isoformat()}.sqlite3"
    if target.exists():
        return
    folder.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".partial")
    # sqlite's backup API gives a consistent copy while the app is writing; the
    # rename means a half-finished file is never mistaken for a backup.
    source = sqlite3.connect(source_path)
    try:
        copy = sqlite3.connect(partial)
        try:
            source.backup(copy)
        finally:
            copy.close()
    finally:
        source.close()
    partial.replace(target)
    for old in sorted(folder.glob(PATTERN))[:-KEEP]:
        old.unlink()


def list_backups():
    """[{name, size, created}], newest first."""
    rows = []
    for path in sorted(Path(settings.BACKUP_DIR).glob(PATTERN), reverse=True):
        info = path.stat()
        rows.append({
            "name": path.name, "size": info.st_size,
            "created": datetime.fromtimestamp(info.st_mtime, dt_timezone.utc).isoformat(),
        })
    return rows


class DailyBackupMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if settings.BACKUPS_ENABLED and request.path.startswith("/api/"):
            try:
                with _lock:
                    daily_backup()
            except (OSError, sqlite3.Error):
                # A failed backup must not take the app down; it is retried on
                # the next request.
                logger.exception("The daily database backup failed.")
        return self.get_response(request)
