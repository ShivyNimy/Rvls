#!/usr/bin/env node
// ============================================================
// FRAGLINE — desktop launcher
// Starts the authoritative server in-process, then opens a dedicated
// app-mode window (own browser profile, no tabs / URL bar / bookmarks)
// pointed at the launcher screen.
//
// There is no Electron runtime here: an Electron build needs to download
// a ~100 MB binary that this build environment cannot reach. The launcher
// therefore uses the Chromium "app window" protocol, which every packaged
// build ships as a dependency and which gives a real chrome-free window.
//
//   node desktop/launcher.mjs [options]
//   --port <n>        TCP port for the local server (default 3000, env FRAGLINE_PORT)
//   --host <addr>     bind address (default 0.0.0.0, env FRAGLINE_HOST)
//   --remote <url>    use an existing server instead of starting one locally
//   --no-window       start the server and print the URL without opening a window
//   --dev             enable developer accounts (FRAGLINE_DEV_USERS=dev)
//   --verbose         log every launcher step
//   --version         print version and exit
//   --help            show this help
// ============================================================
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, appendFileSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME, APP_VERSION } from '../shared/app-info.js';
// server/app.js is imported dynamically: player data location is read from
// the environment when server/db.js loads, so the env must be set first.

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

// ---------------- paths (XDG on Linux, ~/Library on macOS, %APPDATA% on Windows) ----------------
function baseDirs() {
  const home = homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming');
    const local = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    return { config: join(appData, 'FRAGLINE'), state: join(local, 'FRAGLINE', 'logs'), data: join(local, 'FRAGLINE') };
  }
  if (process.platform === 'darwin') {
    return {
      config: join(home, 'Library', 'Application Support', 'FRAGLINE'),
      state: join(home, 'Library', 'Logs', 'FRAGLINE'),
      data: join(home, 'Library', 'Application Support', 'FRAGLINE'),
    };
  }
  return {
    config: join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'fragline'),
    state: join(process.env.XDG_STATE_HOME || join(home, '.local', 'state'), 'fragline'),
    data: join(process.env.XDG_DATA_HOME || join(home, '.local', 'share'), 'fragline'),
  };
}
const DIRS = baseDirs();
const CONFIG_FILE = join(DIRS.config, 'launcher.json');
const LOG_FILE = join(DIRS.state, 'launcher.log');
const LOCK_FILE = join(process.env.XDG_RUNTIME_DIR || DIRS.state, 'fragline.lock');

// ---------------- logging ----------------
let verbose = false;
function ensureDir(p) { try { mkdirSync(p, { recursive: true }); } catch { /* exists */ } }
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  if (verbose) console.log(line);
  try {
    ensureDir(DIRS.state);
    appendFileSync(LOG_FILE, line + '\n');
  } catch { /* logging must never break startup */ }
}
function info(msg) { console.log(msg); log(msg); }
function warn(msg) { console.warn(msg); log('WARN ' + msg); }
function fail(msg, code = 1) { console.error(msg); log('ERROR ' + msg); process.exit(code); }

// ---------------- args ----------------
function parseArgs(argv) {
  const out = { port: Number(process.env.FRAGLINE_PORT || 0) || 3000, host: process.env.FRAGLINE_HOST || '0.0.0.0', remote: '', window: true, dev: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) fail(`missing value for ${a}`);
      return v;
    };
    switch (a) {
      case '--help': case '-h':
        console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8')
          .split('\n')
          .filter((l) => l.startsWith('//'))
          .map((l) => l.replace(/^\/\/ ?/, ''))
          .join('\n'));
        process.exit(0);
        break;
      case '--version': case '-v':
        console.log(`${APP_NAME} launcher ${APP_VERSION} (node ${process.version}, ${process.platform}/${process.arch})`);
        process.exit(0);
        break;
      case '--port': out.port = Number(next()); if (!Number.isFinite(out.port) || out.port < 0) fail('invalid --port'); break;
      case '--host': out.host = next(); break;
      case '--remote': out.remote = next(); break;
      case '--no-window': out.window = false; break;
      case '--dev': out.dev = true; break;
      case '--verbose': verbose = true; break;
      default:
        if (a.startsWith('-')) fail(`unknown option ${a} (try --help)`);
    }
  }
  return out;
}

// ---------------- config persistence ----------------
function readConfig() {
  try { return JSON.parse(readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}
function writeConfig(patch) {
  const merged = { ...readConfig(), ...patch, updatedAt: new Date().toISOString() };
  try {
    ensureDir(DIRS.config);
    writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2));
  } catch (e) { warn(`could not save launcher config: ${e.message}`); }
  return merged;
}

// ---------------- single instance ----------------
// The lock records the pid AND the URL it serves. A recycled pid must never
// block a launch, so the lock only counts as live when the recorded process
// actually looks like this launcher and/or answers /api/version.
function pidAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0 || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function looksLikeLauncher(pid) {
  // Linux: /proc gives the real command line, which defeats pid reuse.
  try {
    const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return cmd.includes('launcher.mjs');
  } catch {
    return true; // no /proc (macOS, Windows): fall back to the health probe
  }
}

function readLock() {
  try {
    const raw = readFileSync(LOCK_FILE, 'utf8').trim();
    if (!raw) return null;
    if (raw.startsWith('{')) return JSON.parse(raw);
    return { pid: Number(raw), url: '', started: 0 }; // legacy plain-pid lock
  } catch {
    return null;
  }
}

function writeLock(patch = {}) {
  ensureDir(dirname(LOCK_FILE));
  const rec = { pid: process.pid, started: Date.now(), url: '', version: APP_VERSION, ...patch };
  try { writeFileSync(LOCK_FILE, JSON.stringify(rec)); } catch (e) { warn(`could not write launcher lock: ${e.message}`); }
  return rec;
}

function releaseLock() {
  try {
    const rec = readLock();
    if (rec && rec.pid === process.pid) unlinkSync(LOCK_FILE);
  } catch { /* already gone */ }
}

async function checkExistingInstance() {
  const rec = readLock();
  if (!rec) return null;
  if (!pidAlive(rec.pid) || !looksLikeLauncher(rec.pid)) {
    warn(`clearing stale launcher lock (pid ${rec.pid || 'unknown'})`);
    try { unlinkSync(LOCK_FILE); } catch { /* gone */ }
    return null;
  }
  // alive: wait briefly for a launcher that is still booting, then confirm
  let url = rec.url;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (url) {
      const info = await probe(url, 1200);
      if (info) return { ...rec, url, info };
    }
    await new Promise((r) => setTimeout(r, 400));
    const fresh = readLock();
    if (!fresh || fresh.pid !== rec.pid) return null; // it exited or handed over
    url = fresh.url;
  }
  // process is alive but never came up: treat as a hung instance
  if (Date.now() - (rec.started || 0) > 60000) {
    warn(`launcher pid ${rec.pid} is not answering after a minute; taking over`);
    try { unlinkSync(LOCK_FILE); } catch { /* gone */ }
    return null;
  }
  warn(`launcher pid ${rec.pid} is starting up; not starting a second server`);
  return { ...rec, url: '', info: null };
}

// ---------------- HTTP probe ----------------
async function probe(base, timeoutMs = 1500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(new URL('/api/version', base), { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForServer(base, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const v = await probe(base);
    if (v) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

// ---------------- window host discovery ----------------
const APP_HOSTS = {
  linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'vivaldi-stable', 'opera'],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Vivaldi.app/Contents/MacOS/Vivaldi',
  ],
  win32: [
    join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe'),
    join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
    join(process.env['LOCALAPPDATA'] || '', 'Google/Chrome/Application/chrome.exe'),
    join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
    join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Microsoft/Edge/Application/msedge.exe'),
    join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'BraveSoftware/Brave-Browser/Application/brave.exe'),
  ],
};

function whichSync(cmd) {
  const paths = (process.env.PATH || '').split(process.platform === 'win32' ? ';' : ':');
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of paths) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = join(dir, cmd + ext);
      try { if (existsSync(full)) return full; } catch { /* permission */ }
    }
  }
  return null;
}

function findWindowHost() {
  const candidates = APP_HOSTS[process.platform] || APP_HOSTS.linux;
  for (const c of candidates) {
    if (c.includes('/') || c.includes('\\')) {
      if (existsSync(c)) return c;
    } else {
      const found = whichSync(c);
      if (found) return found;
    }
  }
  return null;
}

// ---------------- player data location ----------------
// A system-wide install is root-owned and read-only for the player, so the
// database lives in the user data directory. An existing in-repo database is
// copied over once, so upgrading never loses accounts or progression.
function prepareDataDir() {
  if (process.env.FRAGLINE_DATA_DIR) {
    ensureDir(process.env.FRAGLINE_DATA_DIR);
    return process.env.FRAGLINE_DATA_DIR;
  }
  const target = join(DIRS.data, 'data');
  ensureDir(target);
  const legacy = join(ROOT, 'server', 'data', 'db.json');
  const dest = join(target, 'db.json');
  if (!existsSync(dest) && existsSync(legacy)) {
    try {
      copyFileSync(legacy, dest);
      info(`migrated existing player database to ${dest}`);
    } catch (e) { warn(`could not migrate the player database: ${e.message}`); }
  }
  process.env.FRAGLINE_DATA_DIR = target;
  log(`player data: ${target}`);
  return target;
}

function openDefaultBrowser(url) {
  const [cmd, args] = process.platform === 'darwin'
    ? ['open', [url]]
    : process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

// ---------------- main ----------------
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  ensureDir(DIRS.state);
  ensureDir(DIRS.config);
  info(`${APP_NAME} launcher ${APP_VERSION} · ${process.platform}/${process.arch} · node ${process.version}`);
  log(`args ${JSON.stringify({ ...opts, remote: opts.remote || undefined })}`);

  const existing = await checkExistingInstance();
  let server = null;
  let baseUrl = '';
  let versionInfo = null;
  let ownsServer = false;

  const dataDir = prepareDataDir();
  const { startServer } = await import('../server/app.js');

  if (existing) {
    // another launcher owns the server: point a window at it and exit
    if (!existing.url) {
      info('another launcher is already starting the server; try again in a moment.');
      process.exit(0);
    }
    info(`${APP_NAME} is already running at ${existing.url} (pid ${existing.pid})`);
    const url = `${existing.url}/launch`;
    if (opts.window) {
      const host = findWindowHost();
      if (host) {
        spawn(host, [`--app=${url}`, '--window-size=1600,900', `--user-data-dir=${join(DIRS.data, 'window-profile')}`, '--no-first-run'], { stdio: 'ignore', detached: true }).unref();
      } else openDefaultBrowser(url);
    } else {
      info(`launcher screen: ${url}`);
    }
    process.exit(0);
  }

  if (opts.remote) {
    // remote mode: never start a local server, never cache anything
    baseUrl = new URL(opts.remote).origin;
    info(`remote mode → ${baseUrl}`);
    versionInfo = await probe(baseUrl, 5000);
    if (!versionInfo) fail(`no FRAGLINE server answered at ${baseUrl}/api/version`);
  } else {
    // if the requested port is already serving FRAGLINE, reuse it instead of failing
    const probeUrl = `http://127.0.0.1:${opts.port}`;
    const existing = opts.port ? await probe(probeUrl) : null;
    if (existing) {
      info(`a FRAGLINE server is already listening on port ${opts.port} — attaching to it`);
      baseUrl = probeUrl;
      versionInfo = existing;
    } else {
      try {
        server = await startServer({ port: opts.port, host: opts.host, devUsers: opts.dev ? ['dev'] : [] });
      } catch (e) {
        warn(`could not bind port ${opts.port} (${e.message}); falling back to an OS-assigned port`);
        server = await startServer({ port: 0, host: opts.host, devUsers: opts.dev ? ['dev'] : [] });
      }
      ownsServer = true;
      baseUrl = server.url.replace(/\/$/, '');
      versionInfo = await waitForServer(baseUrl);
      if (!versionInfo) {
        await server.stop().catch(() => {});
        fail('local server started but did not answer /api/version');
      }
      info(`server listening on ${baseUrl} (${versionInfo.version}, protocol ${versionInfo.protocol})`);
      writeConfig({ lastPort: server.port, lastUrl: baseUrl, version: APP_VERSION });
    }
  }

  writeLock({ url: baseUrl, version: APP_VERSION, mode: opts.remote ? 'remote' : 'local' });

  if (versionInfo.version !== APP_VERSION) {
    warn(`server reports ${versionInfo.version} but this launcher is ${APP_VERSION}`);
  }
  if (versionInfo.protocol !== undefined && versionInfo.protocol !== 1) {
    warn(`protocol ${versionInfo.protocol} differs from the launcher's (1) — the game may refuse to connect`);
  }

  const launchUrl = `${baseUrl}/launch`;
  const gameUrl = `${baseUrl}/`;

  if (!opts.window) {
    info(`launcher screen: ${launchUrl}`);
    info(`game client:    ${gameUrl}`);
    info('running without a window — press Ctrl+C to stop');
  } else {
    const host = findWindowHost();
    if (!host) {
      warn('no Chromium-family browser found; opening the default browser instead (window will have browser chrome)');
      if (!openDefaultBrowser(launchUrl)) warn(`could not open a browser — open ${launchUrl} manually`);
    } else {
      const profileDir = join(DIRS.data, 'window-profile');
      ensureDir(profileDir);
      const args = [
        `--app=${launchUrl}`,
        '--window-size=1600,900',
        '--window-position=60,40',
        '--class=FRAGLINE',
        '--name=FRAGLINE',
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-features=Translate,MediaRouter',
        '--disable-background-timer-throttling',
        '--autoplay-policy=no-user-gesture-required',
      ];
      info(`opening app window via ${host}`);
      log(`spawn ${host} ${args.join(' ')}`);
      const child = spawn(host, args, { stdio: 'ignore' });
      let exitedEarly = false;
      child.on('exit', async (code) => {
        exitedEarly = true;
        log(`window process exited (code ${code})`);
        if (code !== 0 && code !== null) {
          warn(`window host exited with code ${code}; trying the default browser`);
          openDefaultBrowser(launchUrl);
          return;
        }
        // closing the app window ends the session: stop the server we own
        await shutdown(code ?? 0);
      });
      child.on('error', (e) => {
        warn(`failed to start ${host}: ${e.message}`);
        openDefaultBrowser(launchUrl);
      });
      setTimeout(() => { if (!exitedEarly) info('window open — close it to quit'); }, 2500);
    }
  }

  // ---------------- shutdown ----------------
  let shuttingDown = false;
  async function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    log('shutting down');
    if (server && ownsServer) {
      try { await server.stop(); info('server stopped'); } catch (e) { warn(`server stop failed: ${e.message}`); }
    }
    releaseLock();
    process.exit(code);
  }
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => { info(`received ${sig}`); shutdown(0); });
  }
  process.on('SIGUSR2', () => { info('another launch was requested; window already open'); });

  // keep the process alive while the server runs with --no-window
  if (ownsServer && !opts.window) {
    setInterval(() => {
      log(`alive: clients=${server ? 'serving' : 'n/a'}`);
    }, 300000).unref();
  }
}

main().catch((e) => {
  // a top-level failure must leave a readable log entry and a non-zero exit
  console.error(`launcher failed: ${e.stack || e.message}`);
  log(`FATAL ${e.stack || e.message}`);
  process.exit(1);
});
