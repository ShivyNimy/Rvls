// ============================================================
// FRAGLINE — Electron application shell
//
// This is the "real app" window host: a native application process with its
// own window, its own taskbar/dock entry and no browser chrome. It is used
// two ways:
//
//   electron main.cjs --url=http://127.0.0.1:3000/launch
//       launched BY desktop/launcher.mjs after the local server is up.
//       Closing the window exits 0 and the launcher stops the server.
//
//   electron main.cjs            (or `fragline` inside a packaged bundle)
//       standalone: boots the launcher in --no-window mode as a child
//       process, opens the game window as soon as the server answers, and
//       stops everything when the window closes.
//
// Only loopback http(s) URLs are ever loaded (see url-guard.cjs); anything
// else is refused before the app starts or is handed to the OS browser.
// ============================================================
'use strict';

const { app, BrowserWindow, shell, session } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { isTrustedAppUrl, parseWindowArgs } = require('./url-guard.cjs');

const opts = parseWindowArgs(process.argv.slice(1));
const START_URL = (opts.url || '').trim();
const STANDALONE = !START_URL;

let window_ = null;
let launcherChild = null;
let quitting = false;

// ---------------- single instance ----------------
// One application, one window: a second launch focuses the running one
// instead of opening a duplicate (the launcher's own lock stops a second
// server, this stops a second window).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => focusWindow());
  boot();
}

function focusWindow() {
  if (!window_) return;
  if (window_.isMinimized()) window_.restore();
  window_.show();
  window_.focus();
}

// ---------------- startup ----------------
function boot() {
  if (START_URL && !isTrustedAppUrl(START_URL)) {
    console.error(`FRAGLINE: refusing to open "${START_URL}" — the app shell only loads a local game server URL.`);
    app.exit(1);
    return;
  }
  // Own profile directory, chosen by the launcher so the shell never touches
  // the player's regular browser data. Must be set before ready.
  const profile = process.env.FRAGLINE_WINDOW_PROFILE;
  if (profile) {
    try {
      fs.mkdirSync(profile, { recursive: true });
      app.setPath('userData', profile);
    } catch (e) {
      console.warn(`FRAGLINE: could not use window profile ${profile}: ${e.message}`);
    }
  }

  app.whenReady().then(() => {
    restrictPermissions();
    if (STANDALONE) startEmbeddedServer();
    else createWindow(START_URL);
  }).catch((e) => {
    console.error(`FRAGLINE: window host failed to start: ${e.stack || e.message}`);
    app.exit(1);
  });
}

// The game needs pointer lock (mouse look) and fullscreen — nothing else.
function restrictPermissions() {
  try {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === 'pointerLock' || permission === 'fullscreen');
    });
  } catch { /* older Electron: default policy applies */ }
}

// ---------------- standalone mode ----------------
function startEmbeddedServer() {
  const launcher = path.join(__dirname, '..', 'launcher.mjs');
  const nodeBin = process.env.FRAGLINE_NODE || 'node';
  const args = [launcher, '--no-window'];
  if (process.env.FRAGLINE_PORT) args.push('--port', String(process.env.FRAGLINE_PORT));
  if (process.env.FRAGLINE_HOST) args.push('--host', String(process.env.FRAGLINE_HOST));
  if (process.env.FRAGLINE_DEV) args.push('--dev');

  launcherChild = spawn(nodeBin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  let buffer = '';
  const onLine = (line) => {
    process.stdout.write(`[fragline] ${line}\n`);
    const m = line.match(/launcher screen:\s*(\S+)/);
    if (!m || window_) return;
    // same allow-list as --url: the child process is ours, the URL still gets checked
    if (!isTrustedAppUrl(m[1])) {
      console.error(`FRAGLINE: refusing to open "${m[1]}" — only a local game server URL is allowed.`);
      app.exit(1);
      return;
    }
    createWindow(m[1]);
  };
  launcherChild.stdout.on('data', (chunk) => {
    buffer += String(chunk);
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      onLine(buffer.slice(0, nl).trim());
      buffer = buffer.slice(nl + 1);
    }
  });
  launcherChild.stderr.on('data', (chunk) => process.stderr.write(String(chunk)));
  launcherChild.on('error', (e) => {
    console.error(`FRAGLINE: could not start the game server (${e.message}). Node.js 20+ must be on PATH.`);
    app.exit(1);
  });
  launcherChild.on('exit', async (code, signal) => {
    launcherChild = null;
    if (quitting) return;
    if (!window_) {
      // the server never came up: surface it instead of showing a dead window
      console.error(`FRAGLINE: the game server exited before the window opened (${signal || `code ${code}`}).`);
      app.exit(code || 1);
      return;
    }
    // The launcher also exits 0 after handing us to an ALREADY running
    // instance — only close the window when the server behind it is really
    // gone.
    if (!(await serverAnswers(window_.getURL()))) app.quit();
  });
}

/** Does the local server behind this window still answer? */
async function serverAnswers(pageUrl) {
  try {
    const target = new URL(pageUrl);
    const res = await fetch(`${target.origin}/api/version`, {
      signal: AbortSignal.timeout(2000), cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

function stopEmbeddedServer() {
  if (!launcherChild) return;
  const child = launcherChild;
  launcherChild = null;
  try { child.kill('SIGTERM'); } catch { /* already gone */ }
}

// ---------------- window ----------------
function linuxIcon() {
  const icon = path.join(__dirname, '..', 'assets', 'fragline.png');
  try { return fs.existsSync(icon) ? icon : undefined; } catch { return undefined; }
}

function createWindow(url) {
  window_ = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 540,
    show: false, // revealed on ready-to-show: no white flash
    autoHideMenuBar: true,
    backgroundColor: '#05070c',
    title: 'FRAGLINE',
    icon: linuxIcon(),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  });

  window_.once('ready-to-show', () => { if (window_) window_.show(); });
  window_.on('closed', () => {
    window_ = null;
    stopEmbeddedServer();
    app.quit();
  });

  const wc = window_.webContents;
  // No popups inside the shell: links leave to the OS browser.
  wc.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/i.test(target)) shell.openExternal(target).catch(() => {});
    return { action: 'deny' };
  });
  // In-app navigation stays on the local server; anything else goes outside.
  wc.on('will-navigate', (event, target) => {
    if (!isTrustedAppUrl(target)) {
      event.preventDefault();
      if (/^https?:/i.test(target)) shell.openExternal(target).catch(() => {});
    }
  });
  wc.on('will-attach-webview', (event) => event.preventDefault());

  window_.loadURL(url).catch((e) => {
    console.error(`FRAGLINE: could not load ${url}: ${e.message}`);
    app.exit(1);
  });
}

// ---------------- lifecycle ----------------
app.on('window-all-closed', () => {
  // A game quits when its last window closes — on every platform.
  app.quit();
});

app.on('activate', () => {
  // macOS: re-open the window while the app is still running.
  if (!window_ && !quitting) {
    if (STANDALONE && !launcherChild) startEmbeddedServer();
    else if (START_URL) createWindow(START_URL);
  }
});

app.on('before-quit', () => {
  quitting = true;
  stopEmbeddedServer();
});

process.on('SIGINT', () => { quitting = true; app.quit(); });
process.on('SIGTERM', () => { quitting = true; app.quit(); });
