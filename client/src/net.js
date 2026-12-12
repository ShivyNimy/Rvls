// ============================================================
// FRAGLINE — network client (WebSocket)
// Thin event-emitter wrapper. All game messages flow through here.
// ============================================================

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
    this.connected = false;
    this.profile = null;
    this.challenges = null;
    this.achievements = null;
    this.hooks = { sent: null, recv: null }; // diagnostics hooks
  }
  connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${proto}//${location.host}`);
    this.ws.onopen = () => { this.connected = true; this.emit('connected'); };
    this.ws.onclose = () => { this.connected = false; this.emit('disconnected'); };
    this.ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'authOk') this.profile = msg.profile;
      if (msg.t === 'profile') this.profile = msg.profile;
      if (msg.challenges) this.challenges = msg.challenges;
      if (msg.achievements) this.achievements = msg.achievements;
      if (this.hooks.recv) this.hooks.recv(msg);
      this.emit(msg.t, msg);
    };
  }
  send(obj) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(obj));
      if (this.hooks.sent) this.hooks.sent(obj);
    }
  }
  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
  }
  emit(event, data) {
    const list = this.handlers.get(event);
    if (list) for (const fn of list) fn(data);
  }
}
