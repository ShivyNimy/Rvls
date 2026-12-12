// ============================================================
// FRAGLINE — application lifecycle
// Suspend/resume, audio interruptions, orientation changes and
// network drops. On mobile the OS can pause or kill us at any time,
// so every transition is explicit and reversible.
// ============================================================

export class Lifecycle {
  constructor({ audio, net, onPause, onResume, onOrientation, onNetworkChange }) {
    this.audio = audio;
    this.net = net;
    this.onPause = onPause;
    this.onResume = onResume;
    this.onOrientation = onOrientation;
    this.onNetworkChange = onNetworkChange;
    this.paused = false;
    this.pauseReason = null;
    this.hiddenAt = 0;
    this.bind();
  }

  bind() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.suspend('hidden');
      else this.resume('visible');
    });

    // Desktop shells and some mobile OSes blur without hiding
    window.addEventListener('blur', () => this.suspend('blur'));
    window.addEventListener('focus', () => this.resume('focus'));

    // pagehide is the reliable mobile background signal
    window.addEventListener('pagehide', () => this.suspend('pagehide'));
    window.addEventListener('pageshow', () => this.resume('pageshow'));

    window.addEventListener('online', () => {
      this.onNetworkChange?.('online');
      if (this.net && !this.net.connected) this.net.reconnectNow();
    });
    window.addEventListener('offline', () => this.onNetworkChange?.('offline'));

    const orientation = () => {
      const portrait = window.innerHeight > window.innerWidth;
      document.documentElement.dataset.orientation = portrait ? 'portrait' : 'landscape';
      this.onOrientation?.(portrait ? 'portrait' : 'landscape');
    };
    window.addEventListener('orientationchange', () => setTimeout(orientation, 180));
    window.addEventListener('resize', orientation, { passive: true });

    // audio interruptions (phone call, another app taking the session)
    const ctx = this.audio?.ctx;
    if (ctx) {
      ctx.addEventListener?.('statechange', () => {
        if (ctx.state === 'suspended') this.suspend('audio');
        else if (ctx.state === 'running' && this.paused && this.pauseReason === 'audio') this.resume('audio');
      });
    }

    // Native shells (iOS AppDelegate, Android host) forward OS-level moments
    // that a WebView does not surface on its own.
    window.addEventListener('fragline-native-suspend', () => this.suspend('native'));
    window.addEventListener('fragline-native-resume', () => this.resume('native'));
    window.addEventListener('fragline-audio-interrupt', () => {
      this.audio?.suspend?.();
      this.suspend('audio-interrupt');
    });
    window.addEventListener('fragline-audio-resume', () => {
      if (this.pauseReason === 'audio-interrupt') this.resume('audio-resume');
      else if (this.audio?.ctx?.state === 'suspended') this.audio?.resume?.();
    });

    // first gesture unlocks audio on mobile browsers
    const unlock = () => {
      this.audio?.init?.();
      if (this.audio?.ctx?.state === 'suspended') this.audio.ctx.resume();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  suspend(reason) {
    if (this.paused) return;
    this.paused = true;
    this.pauseReason = reason;
    this.hiddenAt = performance.now();
    this.audio?.suspend?.();
    this.onPause?.(reason);
  }

  resume(reason) {
    if (!this.paused) return;
    this.paused = false;
    this.pauseReason = null;
    this.audio?.resume?.();
    // a long background stay usually means the socket died
    const away = performance.now() - this.hiddenAt;
    if (this.net && !this.net.connected) this.net.reconnectNow();
    this.onResume?.(reason, away);
  }
}
