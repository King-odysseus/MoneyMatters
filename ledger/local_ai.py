"""The AI model that runs inside the app: a llama.cpp server on this computer.

The engine ships with the installed app (desktop/build.py). The model is too
big for an installer, so an admin downloads it once into the data folder. The
engine listens on this computer only, with a key made up for each run. It is stopped
after a spell without questions, to give the memory back, and it ends when the
MoneyMatters server ends.
"""
import hashlib
import logging
import os
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from django.conf import settings

logger = logging.getLogger(__name__)

# What people see. The weights are Qwen3.5 4B, fetched from the address below.
MODEL_NAME = "Zuri - Local AI"
MODEL_FILE = "zuri-local-ai.gguf"
UPSTREAM_FILE = "Qwen3.5-4B-Q4_K_M.gguf"
# Pinned to one revision and checked against its hash, so what runs is what was tried.
MODEL_URL = ("https://huggingface.co/lmstudio-community/Qwen3.5-4B-GGUF/resolve/"
             f"f9f88ac3e234be915e23811a6d28ea287bdb927e/{UPSTREAM_FILE}")
MODEL_SIZE = 2707513696
MODEL_SHA256 = "25082a7dd3776cc3c741c6347d3bd04523f05796607b3fbc32fa3a25dfa1418c"

# Room for the household's figures, the recent chat and an attached file.
CONTEXT = 16384
# Reading the model off a slow disk the first time takes a while.
LOAD_SECONDS = 180
# Long enough to cover a pause between questions in one sitting.
IDLE_SECONDS = 10 * 60
SPARE_BYTES = 500 * 1024 * 1024
CHUNK = 1024 * 1024


class LocalAiError(Exception):
    """The message is shown to the person."""


def engine_path():
    """The llama-server program, or None where this copy of the app has none."""
    name = "llama-server.exe" if os.name == "nt" else "llama-server"
    base = Path(settings.BASE_DIR)
    folders = [os.environ.get("MONEYMATTERS_ENGINE_DIR"),
               base / "desktop" / "build" / "llama",  # run from the project
               base.parent / "llama"]                 # the installed app
    for folder in folders:
        if folder and (Path(folder) / name).is_file():
            return Path(folder) / name
    return None


def model_path():
    folder = Path(settings.DATA_DIR) / "models"
    # Earlier builds saved the file under its upstream name; carry it over, finished
    # or part way, so nobody downloads it twice.
    for suffix in ("", ".part"):
        old, new = folder / (UPSTREAM_FILE + suffix), folder / (MODEL_FILE + suffix)
        if old.is_file() and not new.exists():
            try:
                old.replace(new)
            except OSError:
                logger.warning("The model file could not be renamed", exc_info=True)
    return folder / MODEL_FILE


def _part_path():
    return model_path().with_name(MODEL_FILE + ".part")


def downloaded():
    try:
        return model_path().stat().st_size == MODEL_SIZE
    except OSError:
        return False


# Download ------------------------------------------------------------------

_download = {"state": "idle", "error": ""}
_download_lock = threading.Lock()
_cancel = threading.Event()


def status():
    try:
        done = MODEL_SIZE if downloaded() else _part_path().stat().st_size
    except OSError:
        done = 0
    return {"available": engine_path() is not None, "downloaded": downloaded(),
            "name": MODEL_NAME, "size": MODEL_SIZE, "done": done,
            "state": _download["state"], "error": _download["error"]}


def start_download(on_ready):
    """Fetch the model in the background; `on_ready` runs once it is in place."""
    if engine_path() is None:
        raise LocalAiError("This copy of MoneyMatters does not include the AI engine. "
                           "Use the installed app.")
    with _download_lock:
        if _download["state"] in ("downloading", "checking"):
            return
        if downloaded():
            on_ready()  # before answering, so the screen sees it in use
            _download.update(state="idle", error="")
            return
        folder = model_path().parent
        folder.mkdir(parents=True, exist_ok=True)
        have = _part_path().stat().st_size if _part_path().is_file() else 0
        if shutil.disk_usage(folder).free < MODEL_SIZE - have + SPARE_BYTES:
            raise LocalAiError("There is not enough free space. The model needs about 3 GB.")
        _cancel.clear()
        _download.update(state="downloading", error="")
    threading.Thread(target=_fetch, args=(on_ready,), daemon=True).start()


def cancel_download():
    """What has arrived is kept, so a later download carries on from there."""
    _cancel.set()


def _fetch(on_ready):
    try:
        _receive()
        if _cancel.is_set():
            _download.update(state="idle")
            return
        _download.update(state="checking")
        _check()
        _part_path().replace(model_path())
        on_ready()
        _download.update(state="idle")
    except LocalAiError as problem:
        _download.update(state="error", error=str(problem))
    except (OSError, ValueError):
        logger.warning("The model download failed", exc_info=True)
        _download.update(state="error", error="The download stopped. Check your internet "
                         "connection and try again; it carries on where it left off.")


def _receive():
    part = _part_path()
    have = part.stat().st_size if part.is_file() else 0
    if have >= MODEL_SIZE:
        return
    headers = {"User-Agent": "MoneyMatters"}
    if have:
        headers["Range"] = f"bytes={have}-"
    request = urllib.request.Request(MODEL_URL, headers=headers)
    with urllib.request.urlopen(request, timeout=60) as response:
        # A server that ignores the range sends the whole file again.
        with part.open("ab" if response.status == 206 else "wb") as out:
            while not _cancel.is_set():
                chunk = response.read(CHUNK)
                if not chunk:
                    break
                out.write(chunk)
    if not _cancel.is_set() and part.stat().st_size < MODEL_SIZE:
        raise OSError("The connection closed early.")


def _check():
    digest = hashlib.sha256()
    with _part_path().open("rb") as handle:
        while chunk := handle.read(CHUNK):
            digest.update(chunk)
    if digest.hexdigest() != MODEL_SHA256:
        _part_path().unlink()
        raise LocalAiError("The downloaded file was damaged and has been deleted. "
                           "Download it again.")


def remove():
    if _download["state"] in ("downloading", "checking"):
        raise LocalAiError("Pause the download first.")
    stop()
    model_path().unlink(missing_ok=True)
    _part_path().unlink(missing_ok=True)
    _download.update(state="idle", error="")


# Engine --------------------------------------------------------------------

_engine = None  # (process, address, key)
_engine_lock = threading.Lock()


def _free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def _end_with_us(process):
    """Windows keeps a child running when its parent is closed or killed. A job
    object that closes with this process takes the engine with it."""
    if sys.platform != "win32":
        import atexit
        atexit.register(process.kill)
        return
    import ctypes
    from ctypes import wintypes

    class Basic(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64),
                    ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", wintypes.DWORD),
                    ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t),
                    ("ActiveProcessLimit", wintypes.DWORD),
                    ("Affinity", ctypes.c_size_t),
                    ("PriorityClass", wintypes.DWORD),
                    ("SchedulingClass", wintypes.DWORD)]

    class Extended(ctypes.Structure):
        _fields_ = [("BasicLimitInformation", Basic),
                    ("IoInfo", ctypes.c_uint64 * 6),
                    ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t),
                    ("PeakProcessMemoryUsed", ctypes.c_size_t),
                    ("PeakJobMemoryUsed", ctypes.c_size_t)]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int,
                                               ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    # The handle is deliberately never closed: Windows closes it when we end.
    job = kernel.CreateJobObjectW(None, None)
    limits = Extended()
    limits.BasicLimitInformation.LimitFlags = 0x2000  # kill on job close
    if not (job
            and kernel.SetInformationJobObject(job, 9, ctypes.byref(limits),
                                               ctypes.sizeof(limits))
            and kernel.AssignProcessToJobObject(job, int(process._handle))):
        logger.warning("The AI engine is not tied to the server (error %s)",
                       ctypes.get_last_error())


def _healthy(address):
    try:
        # Never through a proxy: this is our own computer.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(address + "/health", timeout=2) as response:
            return response.status == 200
    except OSError:
        return False


def _launch(extra):
    port, key = _free_port(), secrets.token_urlsafe(24)
    command = [str(engine_path()), "-m", str(model_path()), "--host", "127.0.0.1",
               "--port", str(port), "-c", str(CONTEXT), "-np", "1",
               # Thinking first multiplies the wait and adds nothing here.
               "--reasoning", "off", "--no-ui", "--offline", *extra]
    log = model_path().with_name("engine.log")
    with log.open("wb") as out:
        process = subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT,
            # In the environment, not on the command line, where others could read it.
            env={**os.environ, "LLAMA_API_KEY": key},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    _end_with_us(process)
    return process, f"http://127.0.0.1:{port}", key


def _wait(process, address):
    deadline = time.monotonic() + LOAD_SECONDS
    while time.monotonic() < deadline and process.poll() is None:
        if _healthy(address):
            return True
        time.sleep(0.3)
    process.kill()
    return False


def ensure_running():
    """Start the engine if it is not running; return (OpenAI address, key)."""
    global _engine
    with _engine_lock:
        if _engine and _engine[0].poll() is None:
            return f"{_engine[1]}/v1", _engine[2]
        if engine_path() is None or not downloaded():
            raise LocalAiError(f"{MODEL_NAME} is not installed.")
        # A faulty graphics driver stops the engine, so the second try leaves it out.
        for extra in ([], ["--device", "none"]):
            started = _launch(extra)
            _engine = started  # so stop() can reach it while it loads
            if _wait(started[0], started[1]):
                return f"{started[1]}/v1", started[2]
            if _engine is None:  # stopped on purpose while loading
                break
        _engine = None
        raise LocalAiError(f"{MODEL_NAME} could not start. Closing other programs "
                           "to free memory may help.")


_use_lock = threading.Lock()
_users = 0
_idle_timer = None


def _stop_if_idle():
    # Held while stopping, so a question arriving now waits and starts a fresh engine.
    with _use_lock:
        # A timer that fired just as it was replaced must not cut the new wait short.
        if _users == 0 and threading.current_thread() is _idle_timer:
            stop()


@contextmanager
def in_use():
    """Run the engine for one question and yield (OpenAI address, key). The idle
    wait starts over when the last question in progress is done."""
    global _users, _idle_timer
    with _use_lock:
        _users += 1
        if _idle_timer:
            _idle_timer.cancel()
    try:
        yield ensure_running()
    finally:
        with _use_lock:
            _users -= 1
            if _users == 0:
                _idle_timer = threading.Timer(IDLE_SECONDS, _stop_if_idle)
                _idle_timer.daemon = True
                _idle_timer.start()


def start_in_background():
    def run():
        try:
            with in_use():
                pass
        except (LocalAiError, OSError):
            logger.warning("The AI engine did not start", exc_info=True)

    threading.Thread(target=run, daemon=True).start()


def stop():
    # No lock: a load in progress holds it, and killing the process ends that load.
    global _engine
    running, _engine = _engine, None
    if running and running[0].poll() is None:
        running[0].kill()
        running[0].wait(timeout=15)
