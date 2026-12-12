// ============================================================
// FRAGLINE — startup sequence
// Real, ordered initialisation with progress reporting and honest
// failure states. A failed step never leaves the player on an
// infinite spinner: every step either resolves, retries, or offers
// an explicit recovery action.
// ============================================================

import { capabilities, applyPlatformClasses, detectInputScheme } from './platform.js';
import { resolvePreset, DynamicResolution, PRESETS } from './graphics.js';

export const BOOT_STEPS = [
  { id: 'display', label: 'Preparing display', weight: 1 },
  { id: 'graphics', label: 'Detecting graphics hardware', weight: 1 },
  { id: 'data', label: 'Loading game data', weight: 2 },
  { id: 'audio', label: 'Initialising audio', weight: 1 },
  { id: 'network', label: 'Connecting to game services', weight: 3 },
  { id: 'account', label: 'Restoring account', weight: 2 },
  { id: 'ready', label: 'Ready', weight: 1 },
];

export class BootSequence {
  constructor({ net, settings, el, onReady, onFatal, connectTimeout = 12000 }) {
    this.net = net;
    this.settings = settings;
    this.el = el;                 // { screen, bar, label, detail, error, retry, serverInput, serverRow }
    this.onReady = onReady;
    this.onFatal = onFatal;
    this.connectTimeout = connectTimeout;
    this.caps = null;
    this.stepIndex = 0;
    this.totalWeight = BOOT_STEPS.reduce((a, s) => a + s.weight, 0);
    this.doneWeight = 0;
    this.failed = false;
  }

  setProgress(label, detail = '', ratio = null) {
    if (this.el.label) this.el.label.textContent = label;
    if (this.el.detail) this.el.detail.textContent = detail;
    const pct = ratio !== null ? ratio : Math.min(1, this.doneWeight / this.totalWeight);
    if (this.el.bar) this.el.bar.style.width = `${Math.round(pct * 100)}%`;
    const pctLabel = this.el.pct;
    if (pctLabel) pctLabel.textContent = `${Math.round(pct * 100)}%`;
  }

  completeStep(id, detail = '') {
    const step = BOOT_STEPS.find(s => s.id === id);
    if (step) this.doneWeight += step.weight;
    this.setProgress(detail || BOOT_STEPS[Math.min(this.stepIndex, BOOT_STEPS.length - 1)].label, '');
  }

  showError(title, message, { retry = true, serverField = false } = {}) {
    this.failed = true;
    if (this.el.error) {
      this.el.error.classList.remove('hidden');
      this.el.error.querySelector('[data-role="title"]').textContent = title;
      this.el.error.querySelector('[data-role="message"]').textContent = message;
      this.el.retry?.classList.toggle('hidden', !retry);
      this.el.serverRow?.classList.toggle('hidden', !serverField);
    }
    if (this.el.detail) this.el.detail.textContent = '';
    if (this.el.label) this.el.label.textContent = 'Could not start';
  }

  async run() {
    try {
      // 1. display / platform
      this.setProgress('Preparing display');
      this.caps = applyPlatformClasses(capabilities());
      const scheme = detectInputScheme(this.caps, this.settings);
      this.settings.lastScheme = scheme;
      document.documentElement.dataset.scheme = scheme;
      this.completeStep('display', `Detected ${this.caps.platform} · ${this.caps.formFactor}`);

      // 2. graphics hardware
      this.setProgress('Detecting graphics hardware');
      const { key, preset, auto } = resolvePreset(this.settings, this.caps);
      this.resolvedGraphics = { key, preset, auto };
      document.documentElement.dataset.quality = key;
      this.completeStep('graphics', auto ? `Auto-selected ${preset.label}` : `${preset.label} preset`);

      // 3. game data sanity (maps + weapons must be present and valid)
      this.setProgress('Loading game data');
      const [{ MAP_LIST }, { WEAPONS }] = await Promise.all([
        import('../../shared/maps.js'),
        import('../../shared/weapons.js'),
      ]);
      if (!MAP_LIST?.length) throw new Error('map data missing');
      if (!Object.keys(WEAPONS || {}).length) throw new Error('weapon data missing');
      this.completeStep('data', `${MAP_LIST.length} maps · ${Object.keys(WEAPONS).length} weapons`);

      // 4. audio (mobile browsers need a gesture; failure is not fatal)
      this.setProgress('Initialising audio');
      this.audioReady = await this.tryAudio();
      this.completeStep('audio', this.audioReady ? 'Audio ready' : 'Audio starts on first tap');

      // 5. network
      this.setProgress('Connecting to game services');
      await this.connect();
      this.completeStep('network', 'Connected');

      // 6. account (restored token/profile cache)
      this.setProgress('Restoring account');
      const restored = this.restoreAccountHint();
      this.completeStep('account', restored ? `Welcome back, ${restored}` : 'Ready to sign in');

      // 7. ready
      this.setProgress('Ready', '', 1);
      this.el.bar?.parentElement?.classList.add('complete');
      await new Promise(r => setTimeout(r, 220));
      this.onReady({ caps: this.caps, graphics: this.resolvedGraphics });
    } catch (err) {
      this.failFromError(err);
    }
  }

  async tryAudio() {
    try {
      const { AudioEngine } = await import('./audio.js');
      const engine = new AudioEngine();
      // Do not create a context without a gesture on touch devices
      const mobile = this.caps?.mobile;
      if (mobile) return false;
      engine.init();
      this.audio = engine;
      return !!engine.ctx;
    } catch {
      return false;
    }
  }

  restoreAccountHint() {
    try {
      const last = localStorage.getItem('fragline-last-user');
      return last ? String(last) : null;
    } catch { return null; }
  }

  connect() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(Object.assign(new Error('Connection timed out'), { code: 'TIMEOUT' }));
      }, this.connectTimeout);

      const cleanup = () => {
        clearTimeout(timer);
        this.net.off?.('connected', onOpen);
        this.net.off?.('connectFailed', onFail);
      };
      const onOpen = () => {
        if (settled) return;
        settled = true; cleanup(); resolve();
      };
      const onFail = (err) => {
        if (settled) return;
        settled = true; cleanup();
        reject(Object.assign(new Error(err?.message || 'Could not reach the game server'), { code: 'CONNECT' }));
      };
      this.net.on('connected', onOpen);
      this.net.on('connectFailed', onFail);
      try { this.net.connect(); } catch (e) { onFail(e); }
    });
  }

  failFromError(err) {
    const code = err?.code;
    if (code === 'CONNECT' || code === 'TIMEOUT') {
      this.showError(
        'Cannot reach the game server',
        'Check your connection, or point the app at a different server address.',
        { retry: true, serverField: true },
      );
    } else {
      this.showError('Startup failed', err?.message || 'Unknown error', { retry: true });
    }
    this.onFatal?.(err);
  }

  async retry() {
    this.failed = false;
    this.doneWeight = 0;
    this.el.error?.classList.add('hidden');
    await this.run();
  }
}
