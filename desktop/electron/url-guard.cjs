// ============================================================
// FRAGLINE — Electron shell URL guard (CommonJS on purpose)
//
// The application shell may only ever load a LOCAL game server URL. This is
// the single allow-list, shared by the shell and unit-tested directly with
// plain `node` — no Electron runtime required.
// ============================================================
'use strict';

/**
 * Is `raw` a URL this application shell is allowed to load?
 * Loopback HTTP(S) only: the launcher hands us http://127.0.0.1:<port>/… and
 * nothing else may ever reach BrowserWindow.loadURL().
 */
function isTrustedAppUrl(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return false;
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const h = u.hostname;
  // 0.0.0.0 appears when a server binds all interfaces; WHATWG keeps IPv6
  // brackets in .hostname, so both spellings are accepted.
  return h === '127.0.0.1' || h === 'localhost' || h === '0.0.0.0' || h === '::1' || h === '[::1]';
}

/** Parse `--url=<value>` out of an argv slice (electron main.cjs style). */
function parseWindowArgs(argv) {
  const out = { url: '' };
  for (const a of Array.isArray(argv) ? argv : []) {
    if (typeof a !== 'string') continue;
    if (a.startsWith('--url=')) out.url = a.slice('--url='.length);
    else if (a === '--self') out.url = ''; // explicit standalone mode
  }
  return out;
}

module.exports = { isTrustedAppUrl, parseWindowArgs };
