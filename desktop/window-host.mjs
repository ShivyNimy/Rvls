// ============================================================
// FRAGLINE — window host resolution
//
// The launcher owns the server but not the pixels: somebody has to open a
// window. This module decides WHO opens it, in this order:
//
//   1. electron — a real application process: its own native window, its own
//                 dock/taskbar entry, no tabs, no address bar, single
//                 instance. Preferred whenever an Electron runtime exists.
//   2. chromium — an installed Chrome/Edge/Chromium/Brave in --app mode
//                 (chrome-free, but still somebody else's browser process).
//   3. browser  — the default browser. Last resort: the window then has
//                 browser chrome, i.e. it is a shortcut to a URL.
//
// A mode (`--window <mode>` / FRAGLINE_WINDOW) pins the ladder:
//   auto (default) | electron | chromium | browser | none
// Pinned modes are strict — if the pinned host is missing the launcher says
// so and opens nothing, instead of silently degrading.
//
// Every probe (PATH lookup, filesystem check, environment) is injectable so
// the whole ladder can be unit-tested on a machine with no browser at all.
// ============================================================
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WINDOW_MODES = ['auto', 'electron', 'chromium', 'browser', 'none'];

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));

// Chromium-family hosts for --app mode, best first. Entries with a path
// separator are checked directly; bare names are resolved on PATH.
const CHROMIUM_HOSTS = {
  linux: [
    'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'vivaldi-stable', 'opera',
  ],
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

// ---------------- default probes (overridable in tests) ----------------
export function defaultExists(p) {
  try { return existsSync(p); } catch { return false; }
}

export function defaultWhich(cmd) {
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

// ---------------- electron ----------------
// Accepts: a directory holding the binary, an Electron package root
// (node_modules/electron — `path.txt` names the binary inside dist/), or the
// binary itself.
function electronBinaryIn(dir, platform, exists) {
  if (!dir) return null;
  const pathTxt = join(dir, 'path.txt');
  if (exists(pathTxt)) {
    try {
      const name = readFileSync(pathTxt, 'utf8').trim();
      if (name) {
        const bin = join(dir, 'dist', name);
        if (exists(bin)) return bin;
      }
    } catch { /* unreadable path.txt — fall through */ }
  }
  const named = platform === 'win32' ? ['electron.exe', 'electron'] : ['electron'];
  for (const n of named) {
    const bin = join(dir, n);
    if (exists(bin)) return bin;
  }
  const inDist = join(dir, 'dist', platform === 'win32' ? 'electron.exe' : 'electron');
  if (exists(inDist)) return inDist;
  return null;
}

/**
 * Locate an Electron runtime. Order: FRAGLINE_ELECTRON (binary or package
 * directory), the project's own node_modules/electron, then PATH.
 * @returns {{command: string, source: string}|null}
 */
export function findElectron({ env = process.env, platform = process.platform, exists = defaultExists, which = defaultWhich } = {}) {
  const explicit = env.FRAGLINE_ELECTRON;
  if (explicit) {
    const bin = electronBinaryIn(explicit, platform, exists) || (exists(explicit) ? explicit : null);
    if (bin) return { command: bin, source: 'FRAGLINE_ELECTRON' };
  }
  const local = electronBinaryIn(join(APP_ROOT, 'node_modules', 'electron'), platform, exists);
  if (local) return { command: local, source: 'node_modules' };
  const onPath = which('electron');
  if (onPath) return { command: onPath, source: 'PATH' };
  return null;
}

/** Locate a Chromium-family browser for --app mode. */
export function findChromium({ platform = process.platform, exists = defaultExists, which = defaultWhich } = {}) {
  for (const c of CHROMIUM_HOSTS[platform] || CHROMIUM_HOSTS.linux) {
    if (c.includes('/') || c.includes('\\')) {
      if (exists(c)) return { command: c, source: 'known path' };
    } else {
      const found = which(c);
      if (found) return { command: found, source: 'PATH' };
    }
  }
  return null;
}

/**
 * Pick the window host for this launch.
 * @param {{mode?: string, env?: object, platform?: string,
 *          exists?: (p:string)=>boolean, which?: (c:string)=>string|null}} opts
 * @returns {{host: 'electron'|'chromium'|'browser'|'none', command: string|null,
 *            source: string, reason: string}}
 */
export function resolveWindowHost({
  mode = 'auto', env = process.env, platform = process.platform,
  exists = defaultExists, which = defaultWhich,
} = {}) {
  if (!WINDOW_MODES.includes(mode)) {
    throw new Error(`unknown window mode "${mode}" (expected ${WINDOW_MODES.join(' | ')})`);
  }
  const pinned = (host) => mode === host;
  const miss = (host, hint) => ({
    host: 'none', command: null, source: host,
    reason: `window mode "${mode}" was requested but no ${host} host is available — ${hint}`,
  });

  if (mode === 'none') {
    return { host: 'none', command: null, source: 'none', reason: 'window disabled (--no-window / FRAGLINE_WINDOW=none)' };
  }

  if (mode === 'auto' || pinned('electron')) {
    const e = findElectron({ env, platform, exists, which });
    if (e) {
      return {
        host: 'electron', command: e.command, source: e.source,
        reason: `Electron runtime found (${e.source}) — opening a native application window`,
      };
    }
    if (pinned('electron')) return miss('Electron', 'install one with: npm i -D electron');
  }

  if (mode === 'auto' || pinned('chromium')) {
    const c = findChromium({ platform, exists, which });
    if (c) {
      return {
        host: 'chromium', command: c.command, source: c.source,
        reason: `Chromium-family browser found (${c.source}) — opening an app window`,
      };
    }
    if (pinned('chromium')) return miss('Chromium-family', 'install chromium or google-chrome');
  }

  if (mode === 'auto' || pinned('browser')) {
    return {
      host: 'browser', command: null, source: 'default',
      reason: mode === 'auto'
        ? 'no Electron or Chromium host found — falling back to the default browser (window will have browser chrome)'
        : 'window mode "browser" pinned — opening the default browser',
    };
  }

  /* c8 ignore next */
  return miss('window', 'this should be unreachable'); // mode 'electron'|'chromium' handled above
}

/**
 * Build the spawn parameters for a resolved host.
 * @param {{host: string, command: string|null}} spec
 * @param {string} url  the local URL the window must open
 * @param {{root?: string, profileDir?: string, size?: string}} opts
 * @returns {{command: string, args: string[], env: Record<string,string>}}
 */
export function buildWindowArgs(spec, url, { root = APP_ROOT, profileDir, size = '1600,900' } = {}) {
  if (!spec || spec.host === 'none') throw new Error('buildWindowSpec: no window host to build args for');
  if (spec.host === 'electron') {
    const main = join(root, 'desktop', 'electron', 'main.cjs');
    // Electron keeps its own profile: never inside the Chromium one (it would
    // be locked by Chrome) and never in the user's default Chrome profile.
    const env = profileDir ? { FRAGLINE_WINDOW_PROFILE: join(profileDir, 'electron') } : {};
    return { command: spec.command, args: [main, `--url=${url}`], env };
  }
  if (spec.host === 'chromium') {
    const args = [
      `--app=${url}`,
      `--window-size=${size}`,
      '--window-position=60,40',
      '--class=FRAGLINE',
      '--name=FRAGLINE',
      `--user-data-dir=${profileDir || join(APP_ROOT, '.fragline-window-profile')}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate,MediaRouter',
      '--disable-background-timer-throttling',
      '--autoplay-policy=no-user-gesture-required',
    ];
    return { command: spec.command, args, env: {} };
  }
  throw new Error(`buildWindowSpec: host "${spec.host}" does not take spawn args (it is opened by the OS)`);
}
