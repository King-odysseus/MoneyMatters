"""Builds the Windows installer: desktop/release/MoneyMatters-Setup-1.0.0.exe.

Run with the project's virtual environment on Windows:

    .venv\\Scripts\\python desktop\\build.py

It builds the screens, stages a self-contained copy of the server and a small
Python next to the installer (both under desktop/build/, which is only ever
deleted as that one folder), and then lets electron-builder wrap them into
the setup .exe. The staged server holds code only: no database, no backups,
no .env, no secret key and no backup_folder.txt.
"""
import platform
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
DESKTOP = ROOT / "desktop"
BUILD = DESKTOP / "build"
SERVER = BUILD / "server"
PYDIR = BUILD / "python"
SITE = PYDIR / "Lib" / "site-packages"
REQ = ROOT / "requirements.txt"

# The only code the installed app needs. Everything else in the project (the
# dev server config, tests, node_modules, the virtual environment) stays out.
ALLOWED = ["config", "accounts", "ledger", "static", "manage.py", "start.py"]
ALLOWED_DIST = "frontend/dist"


def run(cmd, cwd):
    print(" ".join(str(part) for part in cmd))
    subprocess.run([str(part) for part in cmd], cwd=cwd, check=True)


def build_frontend():
    npm = shutil.which("npm")
    if npm is None:
        raise SystemExit("npm was not found. Install Node.js first.")
    run([npm, "run", "build"], FRONTEND)


def fresh_build_dir():
    # Only this staging folder is ever removed; the project itself is untouched.
    if BUILD.exists():
        shutil.rmtree(BUILD)
    BUILD.mkdir(parents=True)


def fetch_embedded_python():
    version = platform.python_version()
    name = f"python-{version}-embed-amd64.zip"
    url = f"https://www.python.org/ftp/python/{version}/{name}"
    archive = BUILD / name
    print(f"Downloading {url}")
    urllib.request.urlretrieve(url, archive)
    PYDIR.mkdir(parents=True)
    with zipfile.ZipFile(archive) as bundle:
        bundle.extractall(PYDIR)
    archive.unlink()


def install_requirements():
    run(
        [
            sys.executable, "-m", "pip", "install",
            "--target", SITE,
            "--only-binary=:all:",
            "-r", REQ,
        ],
        ROOT,
    )


def fix_pth():
    # The embeddable Python reads python3XY._pth instead of searching for
    # packages, so the site-packages folder and the staged server must be
    # named there for "python start.py" to find anything.
    pth = next(iter(sorted(PYDIR.glob("python*._pth"))), None)
    if pth is None:
        raise SystemExit(f"No python*._pth file in {PYDIR}")
    lines = pth.read_text(encoding="utf-8").splitlines()
    for extra in ("Lib/site-packages", "../server"):
        if extra not in lines:
            lines.append(extra)
    pth.write_text("\n".join(lines) + "\n", encoding="utf-8")


def copy_tree_clean(source, target):
    """Copy a folder, leaving out caches and test files."""
    target.mkdir(parents=True, exist_ok=True)
    for entry in source.iterdir():
        dest = target / entry.name
        if entry.is_dir():
            if entry.name == "__pycache__":
                continue
            copy_tree_clean(entry, dest)
        else:
            if entry.suffix == ".pyc":
                continue
            if entry.name.startswith("tests") and entry.suffix == ".py":
                continue
            shutil.copy2(entry, dest)


def stage_server():
    SERVER.mkdir(parents=True)
    for name in ALLOWED:
        source = ROOT / name
        if source.is_dir():
            copy_tree_clean(source, SERVER / name)
        else:
            shutil.copy2(source, SERVER / name)
    # dist ships whole, minus the caches.
    copy_tree_clean(FRONTEND / "dist", SERVER / "frontend" / "dist")

    # Guard: the installer must never carry a database, a backup, a .env or
    # any secret. Fail loudly rather than ship personal data.
    for path in SERVER.rglob("*"):
        lowered = path.name.lower()
        if path.is_file() and (
            lowered.endswith(".sqlite3")
            or lowered == ".env"
            or "secret" in lowered
            or lowered == "backup_folder.txt"
            or lowered == "ai_settings.json"
        ):
            raise SystemExit(f"Refusing to build: {path} must not be shipped.")
    leftovers = list(SERVER.rglob("*.sqlite3"))
    if leftovers:
        raise SystemExit(f"Refusing to build, databases in the staged server: {leftovers}")


def package():
    npm = shutil.which("npm")
    if npm is None:
        raise SystemExit("npm was not found. Install Node.js first.")
    run([npm, "run", "dist"], DESKTOP)
    release = DESKTOP / "release"
    exes = sorted(release.glob("MoneyMatters-Setup-*.exe"))
    if not exes:
        raise SystemExit("electron-builder finished but produced no setup exe in "
                         f"{release}")
    print(f"\nSetup built: {exes[-1]}")


def main():
    if platform.system() != "Windows":
        raise SystemExit("This script builds the Windows installer; run it on Windows.")
    if not REQ.is_file():
        raise SystemExit(f"{REQ} is missing.")
    build_frontend()
    fresh_build_dir()
    fetch_embedded_python()
    install_requirements()
    fix_pth()
    stage_server()
    package()


if __name__ == "__main__":
    main()