"""A dated copy of the database once a day, so a mistake can be undone."""
import logging
import shutil
import sqlite3
import threading
from datetime import datetime, timezone as dt_timezone
from pathlib import Path

from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)
KEEP = 14
# Beyond the daily copies, the first copy of each of this many months is kept,
# so a mistake noticed late can still be undone.
KEEP_MONTHS = 12
RECEIPTS = "receipts"
PATTERN = "auto-*.sqlite3"
SUBFOLDER = "MoneyMatters backups"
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
    if not target.exists():
        _write_copy(source_path, target)
        mirror_receipts()
    # Checked every time, so a drive plugged in later still gets today's copy.
    try:
        _second_copy(target)
    except OSError:
        logger.exception("The second backup copy could not be written.")


def _write_copy(source_path, target):
    folder = target.parent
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
    _prune(folder)


def safety_copy(reason):
    """A dated copy of the whole database, kept apart from the daily ones, made
    before something that cannot be undone. Returns its file name, or None
    when backups are switched off (as under tests)."""
    database = settings.DATABASES["default"]
    if not settings.BACKUPS_ENABLED or database["ENGINE"] != "django.db.backends.sqlite3":
        return None
    stamp = timezone.localtime().strftime("%Y-%m-%d-%H%M%S")
    target = Path(settings.BACKUP_DIR) / f"{reason}-{stamp}.sqlite3"
    # The daily-copy writer is reused for its consistent copy and atomic rename;
    # its pruning only touches the daily files, so this copy is kept.
    _write_copy(Path(database["NAME"]), target)
    return target.name


def _prune(folder):
    copies = sorted(folder.glob(PATTERN))
    first_of_month = {}
    for copy in copies:
        # "auto-YYYY-MM-DD": the month is characters 5 to 12.
        first_of_month.setdefault(copy.stem[5:12], copy)
    keep = set(copies[-KEEP:]) | set(sorted(first_of_month.values())[-KEEP_MONTHS:])
    for old in copies:
        if old not in keep:
            old.unlink()


def _copy_missing(source, target):
    """Copy the files `target` does not have yet. Nothing is ever removed, so a
    receipt deleted by mistake is still in the backup."""
    if not source.is_dir():
        return
    target.mkdir(parents=True, exist_ok=True)
    for file in source.iterdir():
        copy = target / file.name
        if file.is_file() and not copy.exists():
            partial = copy.with_name(copy.name + ".partial")
            shutil.copyfile(file, partial)
            partial.replace(copy)


def mirror_receipts():
    """Receipt photos live outside the database, so they are backed up beside it."""
    if not settings.BACKUPS_ENABLED:
        return
    saved = Path(settings.BACKUP_DIR) / RECEIPTS
    try:
        _copy_missing(Path(settings.MEDIA_ROOT) / RECEIPTS, saved)
        chosen = second_folder()
        if chosen is not None and chosen.is_dir():
            _copy_missing(saved, chosen / SUBFOLDER / RECEIPTS)
    except OSError:
        logger.exception("The receipts could not be backed up.")


def restore_receipts():
    """Put back any receipt the restored records may point at."""
    try:
        _copy_missing(Path(settings.BACKUP_DIR) / RECEIPTS, Path(settings.MEDIA_ROOT) / RECEIPTS)
    except OSError:
        logger.exception("The receipts could not be restored.")


def second_folder():
    """The folder chosen for the second copy (see start.py), or None."""
    setting = settings.BACKUP_FOLDER_FILE
    if setting is None or not Path(setting).is_file():
        return None
    text = Path(setting).read_text(encoding="utf-8").strip()
    return Path(text) if text else None


def _second_copy(source):
    chosen = second_folder()
    # A missing folder usually means an unplugged drive: never recreate it.
    if chosen is None or not chosen.is_dir():
        return
    folder = chosen / SUBFOLDER
    folder.mkdir(exist_ok=True)
    target = folder / source.name
    if target.exists():
        return
    partial = target.with_suffix(".partial")
    shutil.copyfile(source, partial)
    partial.replace(target)
    _prune(folder)


def second_copy_status():
    chosen = second_folder()
    connected = chosen is not None and chosen.is_dir()
    names = sorted(p.name for p in (chosen / SUBFOLDER).glob(PATTERN)) if connected else []
    return {"folder": str(chosen) if chosen else None, "connected": connected,
            "latest": names[-1] if names else None}


def list_backups():
    """[{name, kind, size, created}], newest first. kind is "daily" for the
    automatic copies and "safety" for those made before a reset or restore."""
    paths = Path(settings.BACKUP_DIR).glob("*.sqlite3")
    # The name breaks ties, since copies made in the same second share a time.
    newest_first = sorted(paths, key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
    rows = []
    for path in newest_first:
        info = path.stat()
        rows.append({
            "name": path.name,
            "kind": "daily" if path.match(PATTERN) else "safety",
            "size": info.st_size,
            "created": datetime.fromtimestamp(info.st_mtime, dt_timezone.utc).isoformat(),
        })
    return rows


def saved_backup_path(name):
    """The file in the backups folder with this exact name, or None. Only a
    bare file name is accepted, so a request cannot reach outside the folder."""
    if not isinstance(name, str) or not name.endswith(".sqlite3") or Path(name).name != name:
        return None
    if name in (".", "..") or "/" in name or "\\" in name:
        return None
    path = Path(settings.BACKUP_DIR) / name
    return path if path.is_file() else None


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
