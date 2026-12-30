"""Starts MoneyMatters and helps look after it.

    python start.py                  start the app and open it in the browser
    python start.py phone            also let phones on the home network use it
    python start.py desktop          start the app for the desktop window, no browser
    python start.py backup-folder    choose where the second backup copy goes
    python start.py reset-password   set a new password for one account
"""
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FRONTEND = ROOT / "frontend"
PORT = int(os.environ.get("MONEYMATTERS_PORT") or 8000)
URL = f"http://127.0.0.1:{PORT}/"
# Same folder config/settings.py uses: the installed app keeps its writable
# files there, the project folder otherwise.
DATA_DIR = Path(os.environ.get("MONEYMATTERS_DATA_DIR") or ROOT)


def manage(*args):
    subprocess.run([sys.executable, str(ROOT / "manage.py"), *args], cwd=ROOT, check=True)


def is_running():
    with socket.socket() as probe:
        probe.settimeout(0.5)
        return probe.connect_ex(("127.0.0.1", PORT)) == 0


def needs_build():
    built = FRONTEND / "dist" / "index.html"
    if not built.exists():
        return True
    # An installed copy ships only the built screens: without the sources
    # there is nothing to build and nothing to compare against.
    if not (FRONTEND / "src").exists():
        return False
    sources = [FRONTEND / "index.html", FRONTEND / "package.json", FRONTEND / "vite.config.js",
               *(FRONTEND / "src").rglob("*")]
    return max(p.stat().st_mtime for p in sources if p.is_file()) > built.stat().st_mtime


def build():
    npm = shutil.which("npm")
    if npm is None or not (FRONTEND / "node_modules").is_dir():
        raise SystemExit("The screens need building. Install Node.js, then run "
                         "'npm install' in the frontend folder.")
    print("Preparing the screens. This happens after an update.")
    subprocess.run([npm, "run", "build"], cwd=FRONTEND, check=True)


def network_address():
    """The address other devices on the home network use for this computer."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            # Sends nothing; it only asks which network card would be used.
            probe.connect(("192.0.2.1", 80))
        except OSError:
            raise SystemExit("This computer is not on a network.")
        return probe.getsockname()[0]


def open_when_ready():
    for _ in range(120):
        if is_running():
            webbrowser.open(URL)
            return
        time.sleep(0.5)


def serve(phone=False, open_browser=True):
    # "desktop" starts the same server but never opens a browser: the
    # Electron window loads the page itself once the port accepts.
    if is_running():
        if open_browser:
            if phone:
                print("MoneyMatters is already running. Close its window, then try again.")
            else:
                webbrowser.open(URL)
        return
    asked_in_settings = (DATA_DIR / "phone_access.txt").is_file()
    if needs_build():
        build()
    manage("migrate", "--noinput", "--verbosity", "0")

    bind = "127.0.0.1"
    os.environ.pop("MONEYMATTERS_PHONE_URL", None)
    address = None
    if phone or asked_in_settings:
        try:
            address = network_address()
        except SystemExit as problem:
            # Being offline must not stop the app opening on this computer.
            if phone:
                raise
            print(problem)
    if address:
        bind = "0.0.0.0"
        os.environ["MONEYMATTERS_ALLOWED_HOSTS"] = address
        os.environ["MONEYMATTERS_PHONE_URL"] = f"http://{address}:{PORT}/"
        print(f"\nOn your phone, join the same Wi-Fi and open: http://{address}:{PORT}/")
        print("The connection is not encrypted, so use this on your home network only.\n")

    print("MoneyMatters is running. Close this window to stop it.")
    if open_browser:
        threading.Thread(target=open_when_ready, daemon=True).start()
    manage("runserver", f"{bind}:{PORT}", "--noreload")


def choose_backup_folder():
    setting = DATA_DIR / "backup_folder.txt"
    if setting.exists():
        print(f"Second copies now go to: {setting.read_text(encoding='utf-8').strip()}")
    print("Type a folder on a USB drive or in a cloud-synced folder, such as E:\\ .")
    print("The copy holds all your figures, so choose somewhere only you can open.")
    answer = input("Folder (leave empty to change nothing): ").strip().strip('"')
    if not answer:
        return
    folder = Path(answer).expanduser()
    if not folder.is_absolute() or not folder.is_dir():
        raise SystemExit("That folder does not exist. Nothing changed.")
    setting.write_text(str(folder), encoding="utf-8")
    print("Saved. A copy is made there the next time the app is used.")


def reset_password():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    sys.path.insert(0, str(ROOT))
    import django
    django.setup()
    from django.contrib.auth import get_user_model

    email = input("Email you sign in with: ").strip()
    user = get_user_model().objects.filter(email__iexact=email, is_active=True).first()
    if user is None:
        raise SystemExit("No account uses that email.")
    print("The password stays hidden while you type.")
    manage("changepassword", user.get_username())


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else "run"
    actions = {
        "run": lambda: serve(phone=False),
        "phone": lambda: serve(phone=True),
        "desktop": lambda: serve(phone=False, open_browser=False),
        "backup-folder": choose_backup_folder,
        "reset-password": reset_password,
    }
    if command not in actions:
        raise SystemExit(__doc__)
    try:
        actions[command]()
    except KeyboardInterrupt:
        pass
    except subprocess.CalledProcessError:
        raise SystemExit("Something went wrong. The message above says what.")


if __name__ == "__main__":
    main()
