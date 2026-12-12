// ============================================================
// FRAGLINE — unified input
// Keyboard/mouse, touchscreen and gamepad all feed one state object,
// so the player controller and combat code never care which device
// produced the input. The active scheme is detected and can be
// overridden in settings.
// ============================================================

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class InputManager {
  constructor({ keybinds, settings, canvas, onAction = () => {}, onLook = () => {}, onSchemeChange = () => {} }) {
    this.keybinds = keybinds;
    this.settings = settings;
    this.canvas = canvas;
    this.onAction = onAction;
    this.onLook = onLook;
    this.onSchemeChange = onSchemeChange;

    // per-source state
    this.kbm = { keys: new Set(), fire: false, ads: false, lookDX: 0, lookDY: 0, locked: false };
    this.touch = {
      move: { x: 0, z: 0 }, lookDX: 0, lookDY: 0,
      fire: false, ads: false, jump: false, crouch: false, sprint: false,
      enabled: false,
    };
    this.pad = {
      move: { x: 0, z: 0 }, fire: false, ads: false, jump: false, crouch: false,
      sprint: false, lookX: 0, lookY: 0, connected: false, index: -1, lastButtons: [],
    };

    // merged state (read by the game)
    this.move = { x: 0, z: 0 };
    this.fire = false;
    this.ads = false;
    this.held = { jump: false, crouch: false, sprint: false };
    this.scheme = 'kbm';
    this.enabled = true;          // gameplay capture; menus still allow typing
    this.lastInputAt = { kbm: 0, touch: 0, pad: 0 };

    this.bindDom();
  }

  // ---------------- lifecycle ----------------
  bindDom() {
    const active = () => this.enabled !== false;

    // Typing in a text field is never a game input. Without this guard the
    // bindings ate the keystrokes: "r" fired reload and called preventDefault,
    // so no username containing r, 1-3 or a space could be typed at all.
    const isTextField = (e) => {
      const t = e.target;
      if (!t || t.nodeType !== 1) return false;
      const tag = t.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
    };

    this._onKeyDown = (e) => {
      if (!active()) return;
      if (isTextField(e)) { this.kbm.keys.clear(); return; }
      if (e.repeat) { this.kbm.keys.add(e.code); return; }
      this.kbm.keys.add(e.code);
      this.note('kbm');
      const action = this.actionFor(e.code);
      if (action) {
        // let the game decide whether the action is legal right now
        this.onAction(action, true);
        // only swallow the browser default while the mouse is captured, i.e.
        // an actual match — never on menus, forms or overlays
        if (this.kbm.locked && ['reload', 'inspect', 'slot1', 'slot2', 'slot3', 'jump', 'crouch'].includes(action)) e.preventDefault();
      }
    };
    this._onKeyUp = (e) => {
      this.kbm.keys.delete(e.code);
      if (isTextField(e)) return;
      const action = this.actionFor(e.code);
      if (action) this.onAction(action, false);
    };
    // focusing a field must also stop the player that was already moving
    this._onFocusIn = (e) => {
      const t = e.target;
      if (t && t.nodeType === 1 && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
        for (const code of [...this.kbm.keys]) {
          const action = this.actionFor(code);
          if (action) this.onAction(action, false);
        }
        this.kbm.keys.clear();
        this.kbm.fire = false;
      }
    };
    document.addEventListener('focusin', this._onFocusIn);
    this._onBlur = () => { this.kbm.keys.clear(); this.kbm.fire = false; this.kbm.ads = false; };

    document.addEventListener('keydown', this._onKeyDown);
    document.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);

    // ---- mouse ----
    this._onMouseMove = (e) => {
      if (!active()) return;
      if (!this.kbm.locked) return;
      this.kbm.lookDX += e.movementX || 0;
      this.kbm.lookDY += e.movementY || 0;
      this.note('kbm');
    };
    this._onMouseDown = (e) => {
      if (!active()) return;
      if (!this.kbm.locked && this.scheme !== 'kbm') return;
      if (e.button === 0) { this.kbm.fire = true; this.note('kbm'); }
      if (e.button === 2) { this.kbm.ads = true; this.note('kbm'); }
    };
    this._onMouseUp = (e) => {
      if (e.button === 0) this.kbm.fire = false;
      if (e.button === 2) this.kbm.ads = false;
    };
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('mousedown', this._onMouseDown);
    document.addEventListener('mouseup', this._onMouseUp);
    document.addEventListener('contextmenu', (e) => { if (this.kbm.locked) e.preventDefault(); });

    this._onLockChange = () => {
      this.kbm.locked = document.pointerLockElement === this.canvas;
      if (this.kbm.locked) this.note('kbm', true);
      if (!this.kbm.locked) { this.kbm.fire = false; this.kbm.ads = false; }
    };
    document.addEventListener('pointerlockchange', this._onLockChange);

    // gamepad hot-plug
    window.addEventListener('gamepadconnected', (e) => {
      this.pad.connected = true;
      this.pad.index = e.gamepad.index;
      this.note('pad', true);
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.pad.connected = false;
      this.pad.move = { x: 0, z: 0 };
      this.pad.fire = false; this.pad.ads = false;
    });
  }

  dispose() {
    document.removeEventListener('keydown', this._onKeyDown);
    document.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('mousemove', this._onMouseMove);
    document.removeEventListener('mousedown', this._onMouseDown);
    document.removeEventListener('mouseup', this._onMouseUp);
    document.removeEventListener('pointerlockchange', this._onLockChange);
  }

  actionFor(code) {
    for (const [action, key] of Object.entries(this.keybinds)) if (key === code) return action;
    return null;
  }

  // record which device was used most recently so we can adapt UI
  note(source, force = false) {
    this.lastInputAt[source] = performance.now();
    if (this.lockedScheme) return;
    if (!force && this.scheme === source) return;
    if (!force) {
      // require the device to actually be used, not just present
      if (source === 'pad' && !this.pad.connected) return;
      if (source === 'touch' && !this.touch.enabled) return;
    }
    const next = source === 'pad' ? 'gamepad' : source;
    if (next !== this.scheme) {
      this.scheme = next;
      this.onSchemeChange(next);
    }
  }

  setScheme(scheme, lock = false) {
    if (scheme === 'auto') { this.lockedScheme = false; return; }
    this.scheme = scheme;
    this.lockedScheme = lock;
    this.onSchemeChange(scheme);
  }

  // ---------------- gamepad polling ----------------
  // Bindings are arrays of button indexes so they can be remapped.
  pollGamepad() {
    if (typeof navigator.getGamepads !== 'function') return;
    const pads = navigator.getGamepads();
    let pad = null;
    for (const p of pads) { if (p && p.connected) { pad = p; break; } }
    if (!pad) {
      if (this.pad.fire || this.pad.ads || this.pad.move.x || this.pad.move.z) {
        this.pad.move = { x: 0, z: 0 }; this.pad.fire = false; this.pad.ads = false;
        this.pad.jump = false; this.pad.crouch = false; this.pad.sprint = false;
      }
      return;
    }
    this.pad.connected = true;
    this.pad.index = pad.index;
    const b = (i) => !!(pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.5));
    const bv = (i) => (pad.buttons[i] ? (pad.buttons[i].value || (pad.buttons[i].pressed ? 1 : 0)) : 0);
    const map = this.settings.padMap || {};
    const dz = this.settings.padDeadzone ?? 0.18;

    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
    const dead = (v) => (Math.abs(v) < dz ? 0 : (v - Math.sign(v) * dz) / (1 - dz));

    const stick = { x: dead(ax), z: -dead(ay) };   // push up = forward
    const lookStick = { x: dead(rx), y: dead(ry) };

    const anyInput = stick.x || stick.z || lookStick.x || lookStick.y ||
      b(0) || b(1) || b(2) || b(3) || bv(6) > 0.15 || bv(7) > 0.15;
    if (anyInput) this.note('pad');

    this.pad.move = stick;
    this.pad.lookX = lookStick.x;
    this.pad.lookY = lookStick.y;

    // defaults: RT fire, LT aim, A jump, B crouch/slide, X reload, Y swap,
    // LB sprint, D-pad weapon slots
    const fireBtn = map.fire ?? 7;      // right trigger
    const adsBtn = map.ads ?? 6;        // left trigger
    const fire = bv(fireBtn) > 0.35;
    const ads = bv(adsBtn) > 0.35;
    const jump = b(map.jump ?? 0);
    const crouch = b(map.crouch ?? 1);
    const sprint = b(map.sprint ?? 4) || Math.hypot(stick.x, stick.z) > 0.92;
    const reload = b(map.reload ?? 2);
    const swap = b(map.swap ?? 3);

    // edge-triggered actions
    if (reload && !this.pad.lastReload) this.onAction('reload', true);
    if (swap && !this.pad.lastSwap) this.onAction('swap', true);
    if (jump && !this.pad.lastJump) this.onAction('jump', true);
    this.pad.lastReload = reload;
    this.pad.lastSwap = swap;
    this.pad.lastJump = jump;

    this.pad.fire = fire;
    this.pad.ads = ads;
    this.pad.jump = jump;
    this.pad.crouch = crouch;
    this.pad.sprint = sprint;
  }

  // ---------------- merge ----------------
  update(dt) {
    this.pollGamepad();

    // movement
    let mx = 0, mz = 0;
    const k = this.keybinds;
    if (this.kbm.keys.has(k.forward)) mz += 1;
    if (this.kbm.keys.has(k.back)) mz -= 1;
    if (this.kbm.keys.has(k.right)) mx += 1;
    if (this.kbm.keys.has(k.left)) mx -= 1;
    if (this.touch.move.x || this.touch.move.z) { mx += this.touch.move.x; mz += this.touch.move.z; }
    if (this.pad.move.x || this.pad.move.z) { mx += this.pad.move.x; mz += this.pad.move.z; }
    this.move.x = clamp(mx, -1, 1);
    this.move.z = clamp(mz, -1, 1);

    // buttons
    this.fire = this.kbm.fire || this.touch.fire || this.pad.fire;
    this.ads = this.kbm.ads || this.touch.ads || this.pad.ads;
    this.held.jump = this.kbm.keys.has(k.jump) || this.touch.jump || this.pad.jump;
    this.held.crouch = this.kbm.keys.has(k.crouch) || this.touch.crouch || this.pad.crouch;
    this.held.sprint = this.kbm.keys.has(k.sprint) || this.touch.sprint || this.pad.sprint;

    // look: mouse deltas arrive as events; touch/gamepad are rate-based
    const padLookSpeed = (this.settings.padSens ?? 2.6) * (this.ads ? (this.settings.adsSens ?? 1) : 1);
    let lx = this.kbm.lookDX + this.touch.lookDX + this.pad.lookX * padLookSpeed * dt * 60;
    let ly = this.kbm.lookDY + this.touch.lookDY + this.pad.lookY * padLookSpeed * dt * 60;
    this.kbm.lookDX = 0; this.kbm.lookDY = 0;
    this.touch.lookDX = 0; this.touch.lookDY = 0;
    if (lx || ly) this.onLook(lx, ly);

    return this;
  }

  // apply merged state onto the player controller
  applyTo(player) {
    if (!player) return;
    const analog = (this.move.x || this.move.z) ? { x: this.move.x, z: this.move.z } : null;
    player.analogMove = analog;
    player.virtual = player.virtual || {};
    player.virtual.jump = this.held.jump;
    player.virtual.crouch = this.held.crouch;
    player.virtual.sprint = this.held.sprint;
    player.adsHeld = this.ads;
  }

  releaseAll() {
    this.kbm.fire = false; this.kbm.ads = false;
    this.touch.fire = false; this.touch.ads = false;
    this.touch.move = { x: 0, z: 0 };
    this.kbm.keys.clear();
  }
}
