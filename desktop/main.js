// The desktop window: starts the local Django server through start.py and
// shows the app inside it. Nothing is bundled; everything runs from the
// project folder with the existing virtual environment.
const { app, BrowserWindow, dialog, shell } = require("electron");
const { spawn, spawnSync } = require("child_process");
const net = require("net");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PYTHON =
  process.platform === "win32"
    ? path.join(ROOT, ".venv", "Scripts", "python.exe")
    : path.join(ROOT, ".venv", "bin", "python");
const PORT = Number(process.env.MONEYMATTERS_PORT || 8000);
const APP_URL = `http://127.0.0.1:${PORT}/`;

// The first start can build the frontend, which takes a while.
const SERVER_TIMEOUT_MS = 180 * 1000;
const TAIL_LINES = 20;

let win = null;
let child = null;
let tail = []; // last lines of the server's output, shown if it fails
let stopping = false;

// One window only: a second launch focuses the one that is already open.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

function portIsUp() {
  return new Promise((resolve) => {
    const probe = net.connect({ host: "127.0.0.1", port: PORT });
    const done = (up) => {
      probe.destroy();
      resolve(up);
    };
    probe.setTimeout(1000, () => done(false));
    probe.on("connect", () => done(true));
    probe.on("error", () => done(false));
  });
}

function fail(message) {
  if (stopping) return; // closing the app ends the server, which is not an error
  stopping = true;
  const lines = tail.length ? `\n\nLast output from the server:\n${tail.join("\n")}` : "";
  dialog.showErrorBox("MoneyMatters", `${message}${lines}`);
  app.quit();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 850,
    title: "MoneyMatters",
    autoHideMenuBar: true,
    icon: path.join(ROOT, "frontend", "public", "icon-512.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const showPlaceholder = () =>
    win.loadURL(
      "data:text/html," +
        encodeURIComponent(
          "<html><body style=\"font-family:sans-serif;padding:3rem;color:#444\">" +
            "<h2>Starting MoneyMatters...</h2>" +
            "<p>The first start can take a minute while the screens are prepared.</p>" +
            "</body></html>"
        )
    );
  showPlaceholder();

  // Stay on the app's own origin; only http/https links leave for the browser.
  win.webContents.on("will-navigate", (event, url) => {
    if (url !== APP_URL && !url.startsWith(APP_URL)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });

  win.on("closed", () => {
    win = null;
  });
}

function killChildTree() {
  // start.py runs manage.py as its own child, so the whole tree must go.
  if (child === null || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    } else {
      process.kill(-child.pid); // the group kill needs the child to lead its group
    }
  } catch (err) {
    // Already gone is fine; anything else has nowhere to go at shutdown.
  }
}

async function startServer() {
  createWindow();
  if (await portIsUp()) {
    // MoneyMatters is already running; use it and leave it running on quit.
    win?.loadURL(APP_URL).catch(() => {});
    return;
  }

  child = spawn(
    PYTHON,
    ["-u", "start.py", "desktop"],
    {
      cwd: ROOT,
      windowsHide: true,
      detached: process.platform !== "win32",
    }
  );

  // Both streams must be read: Django logs to stderr, and an unread pipe stalls it.
  const keepTail = (chunk) => {
    tail = tail.concat(String(chunk).split(/\r?\n/).filter((line) => line.trim())).slice(-TAIL_LINES);
  };
  child.stdout.on("data", keepTail);
  child.stderr.on("data", keepTail);

  child.on("error", (err) => fail(`The server could not be started: ${err.message}`));
  child.on("exit", (code) => {
    if (code === 0) {
      // start.py found the server already running and left it alone: load it.
      if (win) win.loadURL(APP_URL).catch(() => {});
      return;
    }
    if (win) fail(`The server stopped with an error.`);
  });

  const deadline = Date.now() + SERVER_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await portIsUp()) {
      if (win) win.loadURL(APP_URL).catch(() => {});
      return;
    }
    // Stop early if the server process gave up instead of waiting out the clock.
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (win) fail("The server did not start within three minutes.");
}

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return; // the first copy is handling it
  if (!require("fs").existsSync(PYTHON)) {
    dialog.showErrorBox(
      "MoneyMatters",
      "The Python environment is missing from the project folder.\n" +
        `Expected it at:\n${PYTHON}`
    );
    app.quit();
    return;
  }
  startServer();
});

// Closing the last window ends the app on every platform, server included.
app.on("window-all-closed", () => {
  app.quit();
});

app.on("before-quit", () => {
  stopping = true;
  killChildTree();
});
