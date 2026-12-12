// ============================================================
// FRAGLINE — network client (WebSocket)
// One place for transport, reconnect/backoff and connection state.
// Works identically in a browser, an installed PWA and the desktop
// launcher; the server URL can be overridden for remote play.
// ============================================================

export function defaultServerUrl() {
  if (typeof window === 'undefined') return 'ws://127.0.0.1:3000';
  // desktop shell injects a config object
  const injected = window.fraglineConfig?.serverUrl;
  if (injected) return injected;
  // explicit override from the URL or saved preference
  const params = new URLSearchParams(location.search);
  const fromQuery = params.get('server');
  if (fromQuery) {
    try { localStorage.setItem('fragline-server', fromQuery); } catch {}
    return normalizeServer(fromQuery);
  }
  try {
    const saved = localStorage.getItem('fragline-server');
    if (saved) return normalizeServer(saved);
  } catch {}
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}

export function normalizeServer(value) {
  const v = String(value || '').trim();
  if (!v) return defaultServerUrl();
  if (/^wss?:\/\//i.test(v)) return v;
  if (/^https?:\/\//i.test(v)) return v.replace(/^http/i, 'ws');
  return `ws://${v}`;
}

export class Net {
  constructor({ url = null } = {}) {
    this.url = url || defaultServerUrl();
    this.ws = null;
    this.handlers = new Map();
    this.connected = false;
    this.profile = null;
    this.challenges = null;
    this.achievements = null;
    this.hooks = { sent: null, recv: null }; // diagnostics hooks
    this.attempts = 0;
    this.maxAttempts = 6;
    this.reconnectTimer = null;
    this.manualClose = false;
    this.state = 'idle'; // idle | connecting | open | reconnecting | failed | closed
    this.lastError = null;
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
    return () => this.off(event, fn);
  }
  off(event, fn) {
    const list = this.handlers.get(event);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  emit(event, data) {
    const list = this.handlers.get(event);
    if (list) for (const fn of [...list]) {
      try { fn(data); } catch (err) { console.error(`[net] handler for "${event}" failed:`, err); }
    }
  }

  setServer(url) {
    this.url = normalizeServer(url);
    try { localStorage.setItem('fragline-server', this.url); } catch {}
    return this.url;
  }

  connect() {
    this.manualClose = false;
    this.openSocket();
  }

  openSocket() {
    this.state = this.attempts > 0 ? 'reconnecting' : 'connecting';
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      this.lastError = err;
      this.emit('connectFailed', { message: err.message, url: this.url });
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.attempts = 0;
      this.state = 'open';
      this.emit('connected', { url: this.url });
      this.emit('reconnected', { url: this.url });
    };

    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'authOk') this.profile = msg.profile;
      if (msg.t === 'profile') this.profile = msg.profile;
      if (msg.challenges) this.challenges = msg.challenges;
      if (msg.achievements) this.achievements = msg.achievements;
      if (this.hooks.recv) this.hooks.recv(msg);
      this.emit(msg.t, msg);
    };

    ws.onerror = () => { /* onclose carries the useful information */ };

    ws.onclose = (ev) => {
      const wasConnected = this.connected;
      this.connected = false;
      if (this.manualClose) {
        this.state = 'closed';
        this.emit('closed', { code: ev.code, reason: ev.reason });
        return;
      }
      if (!wasConnected && this.attempts === 0) {
        // never reached the server at all
        this.state = 'failed';
        this.emit('connectFailed', { message: `Could not reach ${this.url}`, url: this.url });
        return;
      }
      this.emit('disconnected', { code: ev.code, reason: ev.reason });
      this.scheduleReconnect();
    };
  }

  scheduleReconnect() {
    if (this.manualClose) return;
    if (this.attempts >= this.maxAttempts) {
      this.state = 'failed';
      this.emit('reconnectFailed', { attempts: this.attempts, url: this.url });
      return;
    }
    this.attempts++;
    const delay = Math.min(8000, 500 * 2 ** (this.attempts - 1));
    this.state = 'reconnecting';
    this.emit('reconnecting', { attempt: this.attempts, max: this.maxAttempts, delay, url: this.url });
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.openSocket(), delay);
  }

  reconnectNow() {
    clearTimeout(this.reconnectTimer);
    this.attempts = 0;
    this.openSocket();
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(JSON.stringify(obj));
        if (this.hooks.sent) this.hooks.sent(obj);
      } catch (err) {
        console.warn('[net] send failed', err.message);
      }
      return true;
    }
    return false;
  }

  close() {
    this.manualClose = true;
    clearTimeout(this.reconnectTimer);
    try { this.ws?.close(); } catch {}
  }
}
