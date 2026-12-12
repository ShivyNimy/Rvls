// ============================================================
// FRAGLINE — update awareness
// Checks the server's /api/version and tells the player when a newer
// build exists. Never interrupts an active match: a match in progress
// only records the pending update and shows it on the results screen.
// ============================================================

import { APP_VERSION } from '../../shared/app-info.js';

export function compareVersions(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

export class UpdateChecker {
  constructor({ el, getInMatch, onAvailable }) {
    this.el = el;                 // { banner, text, notes, dismiss, reload }
    this.getInMatch = getInMatch; // () => bool
    this.onAvailable = onAvailable;
    this.available = null;
    this.dismissed = false;
    this.checkedAt = 0;
  }

  async check(force = false) {
    if (!force && Date.now() - this.checkedAt < 30 * 60 * 1000) return this.available;
    this.checkedAt = Date.now();
    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      if (!res.ok) return this.available;
      const info = await res.json();
      const remote = info?.version;
      if (!remote) return this.available;
      if (compareVersions(remote, APP_VERSION) > 0) {
        this.available = {
          version: remote,
          notes: info.notes || [],
          channel: info.channel || 'stable',
          minClient: info.minClient,
        };
        this.render();
        this.onAvailable?.(this.available);
      } else {
        this.available = null;
        this.el.banner?.classList.add('hidden');
      }
      return this.available;
    } catch {
      // offline is not an error worth interrupting the player for
      return this.available;
    }
  }

  render() {
    const a = this.available;
    if (!a || !this.el.banner) return;
    const inMatch = this.getInMatch?.() === true;
    // defer the visual prompt until the match ends
    if (inMatch || this.dismissed) return;
    const latest = a.notes?.[0];
    if (this.el.text) this.el.text.textContent = `Version ${a.version} is available (you have ${APP_VERSION}).`;
    if (this.el.notes) this.el.notes.textContent = latest?.highlights?.slice(0, 3).join(' · ') || '';
    this.el.banner.classList.remove('hidden');
  }

  // call when a match ends so a deferred prompt can appear
  refreshAfterMatch() {
    this.dismissed = false;
    this.render();
  }

  hide() {
    this.dismissed = true;
    this.el.banner?.classList.add('hidden');
  }

  get releaseNotesUrl() {
    return this.available ? `#release-${this.available.version}` : null;
  }
}
