// ============================================================
// FRAGLINE — touch controls
// Virtual stick on the left, look-drag on the right, and buttons that
// the player can drag, resize and hide. The layout is saved locally and
// to the account so phones and tablets can differ.
// ============================================================

export const DEFAULT_LAYOUT = {
  // position is the centre in fractions of the viewport
  stick:      { x: 0.14, y: 0.74, size: 1.0, visible: true },
  look:       { x: 0.5, y: 0.5, size: 1.0, visible: true },  // look area (not drawn)
  fire:       { x: 0.86, y: 0.74, size: 1.0, visible: true },
  ads:        { x: 0.72, y: 0.58, size: 0.9, visible: true },
  jump:       { x: 0.90, y: 0.50, size: 0.85, visible: true },
  crouch:     { x: 0.78, y: 0.86, size: 0.85, visible: true },
  sprint:     { x: 0.20, y: 0.90, size: 0.75, visible: true },
  reload:     { x: 0.64, y: 0.88, size: 0.8, visible: true },
  swap:       { x: 0.94, y: 0.62, size: 0.75, visible: true },
};

const BUTTONS = {
  fire:   { label: 'FIRE' },
  ads:    { label: 'AIM' },
  jump:   { label: 'JUMP' },
  crouch: { label: 'CROUCH' },
  sprint: { label: 'SPRINT' },
  reload: { label: 'RELOAD' },
  swap:   { label: 'SWAP' },
};

export class TouchControls {
  constructor({ input, settings, onAction, storageKey = 'fragline-touch-layout' }) {
    this.input = input;
    this.settings = settings;
    this.onAction = onAction;
    this.storageKey = storageKey;
    this.layout = this.loadLayout();
    this.root = null;
    this.editing = false;
    this.enabled = false;
    this.stickPointer = null;
    this.lookPointer = null;
    this.pointerStart = new Map();
    this.build();
  }

  loadLayout() {
    const base = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
      if (saved && typeof saved === 'object') {
        for (const [k, v] of Object.entries(saved)) {
          if (!base[k]) continue;
          base[k] = { ...base[k], ...v };
          base[k].x = Math.min(0.95, Math.max(0.05, v.x ?? base[k].x));
          base[k].y = Math.min(0.95, Math.max(0.05, v.y ?? base[k].y));
          base[k].size = Math.min(2, Math.max(0.6, v.size ?? base[k].size));
        }
      }
    } catch { /* corrupt layout: fall back to defaults */ }
    return base;
  }

  saveLayout() {
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.layout)); } catch { /* private mode */ }
  }

  resetLayout() {
    this.layout = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
    this.saveLayout();
    this.render();
  }

  build() {
    const root = document.createElement('div');
    root.id = 'touch-controls';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="tc-look"></div>
      <div id="tc-stick" class="tc-stick"><div id="tc-stick-knob"></div></div>
      <div id="tc-buttons"></div>
      <div id="tc-edit-bar" class="hidden">
        <span>Drag buttons to move · pinch a button to resize</span>
        <button id="tc-size-down" class="btn small">A−</button>
        <button id="tc-size-up" class="btn small">A+</button>
        <button id="tc-reset" class="btn small">Reset</button>
        <button id="tc-done" class="btn small primary">Done</button>
      </div>`;
    document.getElementById('screen-game')?.appendChild(root) || document.body.appendChild(root);
    this.root = root;
    this.lookArea = root.querySelector('#tc-look');
    this.stick = root.querySelector('#tc-stick');
    this.knob = root.querySelector('#tc-stick-knob');
    this.buttonsWrap = root.querySelector('#tc-buttons');

    // ---------- look drag (right side of the screen) ----------
    this.lookArea.addEventListener('pointerdown', (e) => {
      if (this.editing) return;
      if (this.lookPointer !== null) return;
      this.lookPointer = e.pointerId;
      this.lookArea.setPointerCapture?.(e.pointerId);
      this.lookStart = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    });
    this.lookArea.addEventListener('pointermove', (e) => {
      if (this.editing || this.lookPointer !== e.pointerId) return;
      const sens = (this.settings.touchSens ?? 1) * 1.6;
      this.input.touch.lookDX += (e.clientX - this.lookStart.x) * sens;
      this.input.touch.lookDY += (e.clientY - this.lookStart.y) * sens;
      this.input.note('touch');
      this.lookStart = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    });
    const endLook = (e) => {
      if (this.lookPointer === e.pointerId) { this.lookPointer = null; this.lookStart = null; }
    };
    this.lookArea.addEventListener('pointerup', endLook);
    this.lookArea.addEventListener('pointercancel', endLook);

    // ---------- movement stick ----------
    this.stick.addEventListener('pointerdown', (e) => {
      if (this.editing) return;
      this.stickPointer = e.pointerId;
      this.stick.setPointerCapture?.(e.pointerId);
      this.updateStick(e);
      e.preventDefault();
    });
    this.stick.addEventListener('pointermove', (e) => {
      if (this.editing || this.stickPointer !== e.pointerId) return;
      this.updateStick(e);
      e.preventDefault();
    });
    const endStick = (e) => {
      if (this.stickPointer !== e.pointerId) return;
      this.stickPointer = null;
      this.input.touch.move = { x: 0, z: 0 };
      this.knob.style.transform = 'translate(-50%, -50%)';
    };
    this.stick.addEventListener('pointerup', endStick);
    this.stick.addEventListener('pointercancel', endStick);

    // ---------- editor buttons ----------
    root.querySelector('#tc-done').onclick = () => this.setEditing(false);
    root.querySelector('#tc-reset').onclick = () => this.resetLayout();
    root.querySelector('#tc-size-up').onclick = () => this.scaleSelected(0.1);
    root.querySelector('#tc-size-down').onclick = () => this.scaleSelected(-0.1);

    this.render();
  }

  updateStick(e) {
    const rect = this.stick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx, dy = e.clientY - cy;
    const radius = rect.width / 2;
    const len = Math.hypot(dx, dy);
    const clamped = Math.min(len, radius);
    const nx = len > 0 ? (dx / len) * (clamped / radius) : 0;
    const ny = len > 0 ? (dy / len) * (clamped / radius) : 0;
    // deadzone so a resting thumb does not drift
    const dz = 0.15;
    const applyDz = (v) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
    this.input.touch.move = { x: applyDz(nx), z: applyDz(-ny) };
    this.input.note('touch');
    this.knob.style.transform = `translate(calc(-50% + ${nx * radius * 0.55}px), calc(-50% + ${ny * radius * 0.55}px))`;
  }

  render() {
    const L = this.layout;
    this.stick.style.left = `${L.stick.x * 100}%`;
    this.stick.style.top = `${L.stick.y * 100}%`;
    this.stick.style.setProperty('--tc-scale', L.stick.size);
    this.stick.classList.toggle('hidden', !L.stick.visible);

    this.buttonsWrap.innerHTML = '';
    for (const [id, meta] of Object.entries(BUTTONS)) {
      const cfg = L[id];
      if (!cfg || !cfg.visible) continue;
      const btn = document.createElement('button');
      btn.className = `tc-btn tc-${id}`;
      btn.dataset.tc = id;
      btn.textContent = meta.label;
      btn.style.left = `${cfg.x * 100}%`;
      btn.style.top = `${cfg.y * 100}%`;
      btn.style.setProperty('--tc-scale', cfg.size);
      this.bindButton(btn, id);
      this.buttonsWrap.appendChild(btn);
    }
  }

  bindButton(btn, id) {
    const hold = ['fire', 'ads', 'jump', 'crouch', 'sprint'].includes(id);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add('active');
      if (this.editing) { this.selectForEditing(btn, id); return; }
      this.input.note('touch');
      switch (id) {
        case 'fire': this.input.touch.fire = true; break;
        case 'ads': this.input.touch.ads = true; break;
        case 'jump': this.input.touch.jump = true; this.onAction('jump', true); break;
        case 'crouch': this.input.touch.crouch = true; break;
        case 'sprint': this.input.touch.sprint = true; break;
        case 'reload': this.onAction('reload', true); break;
        case 'swap': this.onAction('swap', true); break;
      }
    });
    const release = (e) => {
      btn.classList.remove('active');
      if (this.editing) return;
      switch (id) {
        case 'fire': this.input.touch.fire = false; break;
        case 'ads': this.input.touch.ads = false; break;
        case 'jump': this.input.touch.jump = false; this.onAction('jump', false); break;
        case 'crouch': this.input.touch.crouch = false; break;
        case 'sprint': this.input.touch.sprint = false; break;
      }
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', (e) => { if (hold) release(e); });
  }

  // ---------------- layout editing ----------------
  setEditing(on) {
    this.editing = on;
    this.root.classList.toggle('editing', on);
    this.root.querySelector('#tc-edit-bar').classList.toggle('hidden', !on);
    if (on) this.applyEditorDrag();
  }

  applyEditorDrag() {
    for (const btn of this.buttonsWrap.querySelectorAll('.tc-btn')) {
      let start = null;
      btn.addEventListener('pointerdown', (e) => {
        if (!this.editing) return;
        start = { x: e.clientX, y: e.clientY, lx: this.layout[btn.dataset.tc].x, ly: this.layout[btn.dataset.tc].y };
        btn.setPointerCapture?.(e.pointerId);
      });
      btn.addEventListener('pointermove', (e) => {
        if (!this.editing || !start) return;
        const id = btn.dataset.tc;
        const nx = start.lx + (e.clientX - start.x) / window.innerWidth;
        const ny = start.ly + (e.clientY - start.y) / window.innerHeight;
        this.layout[id].x = Math.min(0.95, Math.max(0.05, nx));
        this.layout[id].y = Math.min(0.95, Math.max(0.05, ny));
        btn.style.left = `${this.layout[id].x * 100}%`;
        btn.style.top = `${this.layout[id].y * 100}%`;
      });
      const end = () => { if (start) { start = null; this.saveLayout(); } };
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', end);
    }
  }

  selectForEditing(btn, id) {
    this.buttonsWrap.querySelectorAll('.tc-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    this.selected = id;
  }

  scaleSelected(delta) {
    const id = this.selected;
    if (!id || !this.layout[id]) return;
    this.layout[id].size = Math.min(2, Math.max(0.6, this.layout[id].size + delta));
    this.saveLayout();
    const btn = this.buttonsWrap.querySelector(`[data-tc="${id}"]`);
    if (btn) btn.style.setProperty('--tc-scale', this.layout[id].size);
  }

  // ---------------- visibility ----------------
  setEnabled(on) {
    this.enabled = on;
    this.input.touch.enabled = on;
    this.root.classList.toggle('hidden', !on);
    if (!on) {
      this.input.touch.fire = false;
      this.input.touch.ads = false;
      this.input.touch.move = { x: 0, z: 0 };
      this.input.touch.jump = false;
      this.input.touch.crouch = false;
      this.input.touch.sprint = false;
    }
  }

  showEditor() { this.setEnabled(true); this.setEditing(true); }
}
