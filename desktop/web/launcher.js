// ============================================================
// FRAGLINE — launcher UI
// Everything here is real: live status from /api/health, version from
// /api/version, cached-file repair, settings reset, install prompt.
// No placeholder buttons.
// ============================================================

const $ = (id) => document.getElementById(id);
const USER_KEY = 'fragline-last-user';
const SERVER_KEY = 'fragline-server';

const state = {
  version: null,
  notes: [],
  healthOk: false,
  installEvent: null,
};

// ---------------- helpers ----------------
function orDash(v, suffix = '') {
  return v === null || v === undefined || v === '' ? '—' : String(v) + suffix;
}

function fmtUptime(sec) {
  if (!Number.isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function guessPlatform() {
  const ua = navigator.userAgent;
  const touch = navigator.maxTouchPoints || 0;
  if (/Android/i.test(ua)) return touch > 1 ? 'Android tablet' : 'Android phone';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'iPad';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Win/i.test(ua)) return 'Windows';
  if (/Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Unknown';
}

function webglInfo() {
  try {
    const c = document.createElement('canvas');
    const gl2 = c.getContext('webgl2');
    if (gl2) {
      const dbg = gl2.getExtension('WEBGL_debug_renderer_info');
      const name = dbg ? gl2.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'WebGL 2';
      return { ok: true, label: `WebGL 2 · ${String(name).slice(0, 42)}` };
    }
    const gl1 = c.getContext('webgl');
    if (gl1) return { ok: true, label: 'WebGL 1 (reduced quality)' };
    return { ok: false, label: 'unavailable', bad: true };
  } catch {
    return { ok: false, label: 'blocked', bad: true };
  }
}

function displayMode() {
  if (window.matchMedia('(display-mode: fullscreen)').matches) return 'installed (fullscreen)';
  if (window.matchMedia('(display-mode: standalone)').matches) return 'installed (standalone)';
  if (window.matchMedia('(display-mode: window-controls-overlay)').matches) return 'installed (window)';
  if (window.matchMedia('(display-mode: minimal-ui)').matches) return 'installed (minimal)';
  return 'browser tab';
}

// ---------------- diagnostics ----------------
function renderDiagnostics() {
  const gl = webglInfo();
  $('d-platform').textContent = guessPlatform();
  $('d-webgl').textContent = gl.label;
  $('d-webgl').className = gl.ok ? 'good' : 'bad';
  $('d-cores').textContent = orDash(navigator.hardwareConcurrency);
  const mem = navigator.deviceMemory;
  $('d-mem').textContent = mem ? `${mem} GB` : 'not reported';
  const dpr = window.devicePixelRatio || 1;
  $('d-size').textContent = `${window.innerWidth}×${window.innerHeight} @${dpr.toFixed(2)}x`;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const fine = window.matchMedia('(pointer: fine)').matches;
  $('d-input').textContent = [coarse && 'touch', fine && 'pointer', 'keyboard'].filter(Boolean).join(' + ');
  $('d-touch').textContent = String(navigator.maxTouchPoints || 0);
  $('d-sw').textContent = 'serviceWorker' in navigator
    ? (navigator.serviceWorker.controller ? 'active' : 'registered, idle')
    : 'unsupported';
  $('l-display').textContent = displayMode();

  const notes = [];
  if (!gl.ok) notes.push('This browser reports no WebGL — the game cannot start here.');
  if (window.innerWidth < 480) notes.push('Very narrow window: the game will use the compact phone layout.');
  if (!('ontouchstart' in window) && coarse) notes.push('Coarse pointer without touch events — touch controls may not respond.');
  const note = $('l-compat-note');
  note.textContent = notes.join(' ');
  note.className = notes.length ? 'hint warn' : 'hint';
  note.hidden = notes.length === 0;

  // a device that cannot render should not be offered "Launch"
  if (!gl.ok) {
    state.webglOk = false;
    $('l-play-hint').textContent = 'WebGL unavailable — nothing to launch.';
    $('l-play-hint').className = 'hint warn';
  } else {
    state.webglOk = true;
  }
}

// ---------------- release notes ----------------
function renderNotes() {
  const list = $('l-notes');
  list.textContent = '';
  if (!state.notes.length) {
    const li = document.createElement('li');
    li.textContent = 'No release notes published for this build.';
    list.appendChild(li);
    return;
  }
  let shown = 0;
  for (const entry of state.notes) {
    if (shown >= 8) break;
    const head = document.createElement('li');
    head.className = 'note-head';
    head.textContent = `${entry.version || '?'}${entry.date ? ` · ${entry.date}` : ''}`;
    list.appendChild(head);
    shown++;
    for (const h of (entry.highlights || []).slice(0, 3)) {
      if (shown >= 8) break;
      const li = document.createElement('li');
      li.className = 'note-item';
      li.textContent = h;
      list.appendChild(li);
      shown++;
    }
  }
}

// ---------------- server status ----------------
async function loadStatus({ silent = false } = {}) {
  const dot = $('l-health-dot');
  if (!silent) {
    $('l-health').textContent = 'checking…';
    dot.className = 'dot';
  }
  try {
    const [verRes, healthRes] = await Promise.all([
      fetch('/api/version', { cache: 'no-store' }),
      fetch('/api/health', { cache: 'no-store' }),
    ]);
    if (!verRes.ok || !healthRes.ok) throw new Error(`HTTP ${verRes.status}/${healthRes.status}`);
    const info = await verRes.json();
    const health = await healthRes.json();
    const cfg = await fetch('/api/config', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));

    state.version = info.version || null;
    // /api/version publishes [{ version, date, highlights[] }]
    state.notes = Array.isArray(info.notes) ? info.notes : [];
    state.healthOk = !!health.ok;

    $('l-version').textContent = orDash(info.version);
    $('l-protocol').textContent = orDash(info.protocol);
    $('l-channel').textContent = info.channel || 'stable';
    $('l-build').textContent = `build ${info.updatedAt || info.version || '—'}`;
    $('l-health').textContent = health.ok ? 'online' : 'degraded';
    $('l-health').className = health.ok ? 'good' : 'warn';
    dot.className = health.ok ? 'dot ok' : 'dot bad';
    $('l-uptime').textContent = fmtUptime(health.uptime);
    $('l-rooms').textContent = orDash(health.rooms);
    $('l-clients').textContent = orDash(health.clients);
    $('l-maps').textContent = cfg.maps ? `${cfg.maps.length}` : '—';
    $('l-modes').textContent = cfg.modes ? `${cfg.modes.length}` : '—';

    renderNotes();

    enablePlay();
  } catch (err) {
    $('l-health').textContent = 'unreachable';
    $('l-health').className = 'bad';
    dot.className = 'dot bad';
    $('l-play-hint').textContent = `Cannot reach the local server (${err.message}). Restart the launcher.`;
    $('l-play-hint').className = 'hint warn';
    $('l-play').disabled = true;
  }
}

// ---------------- play ----------------
function validName(name) {
  return /^[A-Za-z0-9_.-]{3,16}$/.test(name);
}

function enablePlay() {
  const btn = $('l-play');
  const name = $('l-user').value.trim();
  const ok = validName(name) && state.healthOk && state.webglOk;
  btn.disabled = !ok;
  if (!state.webglOk || !state.healthOk) return;
  if (!name) {
    $('l-play-hint').textContent = 'Enter an operator name to launch.';
    $('l-play-hint').className = 'hint warn';
  } else if (!validName(name)) {
    $('l-play-hint').textContent = '3–16 characters, letters/numbers/._- only.';
    $('l-play-hint').className = 'hint warn';
  } else {
    $('l-play-hint').textContent = `Ready — signed in as ${name}.`;
    $('l-play-hint').className = 'hint';
  }
}

function launch() {
  const name = $('l-user').value.trim();
  if (!validName(name)) return;
  const server = $('l-server').value.trim();
  try {
    localStorage.setItem(USER_KEY, name);
    if (server) localStorage.setItem(SERVER_KEY, server);
    else localStorage.removeItem(SERVER_KEY);
  } catch { /* storage may be blocked; the query parameter still carries state */ }

  const url = new URL('/', location.origin);
  url.searchParams.set('nav', 'play');
  if (server) url.searchParams.set('server', server);
  location.assign(url.pathname + url.search);
}

// ---------------- maintenance ----------------
async function clearCaches() {
  const btn = $('l-clear-cache');
  btn.disabled = true;
  const msg = $('l-maintenance-msg');
  try {
    let removed = 0;
    if (window.caches) {
      const keys = await caches.keys();
      for (const k of keys) {
        if (await caches.delete(k)) removed++;
      }
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const r of regs) await r.unregister();
    }
    msg.textContent = `Cleared ${removed} cached bundle${removed === 1 ? '' : 's'} and unregistered the service worker. Reload to fetch fresh files.`;
    msg.className = 'hint';
  } catch (err) {
    msg.textContent = `Clear failed: ${err.message}`;
    msg.className = 'hint warn';
  } finally {
    btn.disabled = false;
  }
}

function resetSettings() {
  const msg = $('l-maintenance-msg');
  const ok = window.confirm(
    'Reset graphics, audio, control and touch-layout settings to defaults?\n\nAccount, level, currency and inventory are stored on the server and are not affected.',
  );
  if (!ok) return;
  const keys = ['fragline-settings', 'fragline-keybinds', 'fragline-touch-layout', 'fragline-install-dismissed'];
  let cleared = 0;
  for (const k of keys) {
    try {
      if (localStorage.getItem(k) !== null) {
        localStorage.removeItem(k);
        cleared++;
      }
    } catch { /* ignore */ }
  }
  msg.textContent = `Reset ${cleared} local setting group${cleared === 1 ? '' : 's'}. The game will rebuild defaults on next launch.`;
  msg.className = 'hint';
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch (err) {
    const msg = $('l-maintenance-msg');
    msg.textContent = `Fullscreen refused: ${err.message}`;
    msg.className = 'hint warn';
  }
}

// ---------------- install ----------------
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.installEvent = e;
  $('l-install').hidden = false;
});

window.addEventListener('appinstalled', () => {
  state.installEvent = null;
  $('l-install').hidden = true;
});

async function installApp() {
  const ev = state.installEvent;
  if (!ev) return;
  ev.prompt();
  const choice = await ev.userChoice.catch(() => null);
  $('l-install').hidden = true;
  state.installEvent = null;
  if (choice && choice.outcome === 'accepted') {
    $('l-maintenance-msg').textContent = 'Installed. Launch FRAGLINE from your app list or home screen.';
  }
}

// ---------------- wiring ----------------
function init() {
  try {
    $('l-user').value = localStorage.getItem(USER_KEY) || '';
    $('l-server').value = localStorage.getItem(SERVER_KEY) || '';
  } catch { /* ignore */ }
  $('l-server').placeholder = location.protocol === 'https:' || location.protocol === 'wss:'
    ? `wss://${location.host}  (blank = this server)`
    : `ws://${location.host}  (blank = this server)`;

  $('l-user').addEventListener('input', enablePlay);
  $('l-user').addEventListener('keydown', (e) => { if (e.key === 'Enter') launch(); });
  $('l-server').addEventListener('keydown', (e) => { if (e.key === 'Enter') launch(); });
  $('l-play').addEventListener('click', launch);
  $('l-install').addEventListener('click', installApp);
  $('l-recheck').addEventListener('click', () => loadStatus());
  $('l-clear-cache').addEventListener('click', clearCaches);
  $('l-clear-settings').addEventListener('click', resetSettings);
  $('l-full').addEventListener('click', toggleFullscreen);

  renderDiagnostics();
  loadStatus();

  window.addEventListener('resize', () => {
    $('d-size').textContent = `${window.innerWidth}×${window.innerHeight} @${(window.devicePixelRatio || 1).toFixed(2)}x`;
    $('l-display').textContent = displayMode();
  });

  // keep status fresh while the launcher sits open
  setInterval(() => {
    if (document.visibilityState === 'visible') loadStatus({ silent: true });
  }, 30000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }

  // N key jumps to the play button for keyboard users
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && document.activeElement === document.body) launch();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
