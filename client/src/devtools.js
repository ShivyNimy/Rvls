// ============================================================
// FRAGLINE — developer diagnostics overlay
// Only available to accounts the server authorises (admin flag).
// Shows: frame pacing, renderer stats, network diagnostics,
// animation state, player state. Toggled with F3.
// ============================================================

export class DevTools {
  constructor({ renderer, settings }) {
    this.renderer = renderer;
    this.settings = settings;
    this.authorized = false;
    this.visible = false;
    this.frames = 0;
    this.acc = 0;
    this.fps = 0;
    this.frameMs = 0;
    this.worstMs = 0;
    this.netStats = { sent: 0, recv: 0, lastSentAt: 0, snapshotHz: 0, snapshots: 0, snapAcc: 0 };
    this.el = null;
    this.build();
    addEventListener('keydown', (e) => {
      if (e.code === 'F3' || (e.code === 'Backquote' && e.shiftKey)) {
        if (!this.authorized) return; // silent for normal players
        e.preventDefault();
        this.toggle();
      }
    });
  }

  build() {
    const el = document.createElement('div');
    el.id = 'dev-overlay';
    el.className = 'hidden';
    document.body.appendChild(el);
    this.el = el;
  }

  setAuthorized(flag) {
    this.authorized = !!flag;
    if (!this.authorized) this.hide();
  }

  toggle() { this.visible ? this.hide() : this.show(); }
  show() { if (!this.authorized) return; this.visible = true; this.el.classList.remove('hidden'); }
  hide() { this.visible = false; this.el.classList.add('hidden'); }

  // called by the network layer
  countSent() { this.netStats.sent++; this.netStats.lastSentAt = performance.now(); }
  countRecv() { this.netStats.recv++; }
  countSnapshot() { this.netStats.snapshots++; }

  update(dt, ctx = {}) {
    this.frames++;
    this.acc += dt;
    this.frameMs = dt * 1000;
    if (this.frameMs > this.worstMs) this.worstMs = this.frameMs;
    if (this.acc >= 0.5) {
      this.fps = Math.round(this.frames / this.acc);
      this.netStats.snapshotHz = Math.round(this.netStats.snapshots / this.acc);
      this.frames = 0; this.acc = 0;
      this.netStats.snapshots = 0;
    }
    if (!this.visible) return;

    const info = this.renderer.info;
    const anim = ctx.animator;
    const player = ctx.player;
    const lines = [
      `FRAGLINE DEV  —  F3 to hide`,
      `fps ${this.fps}   frame ${this.frameMs.toFixed(1)}ms  worst ${this.worstMs.toFixed(0)}ms`,
      `calls ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(1)}k  geo ${info.memory.geometries}  tex ${info.memory.textures}`,
      `net  tx ${this.netStats.sent}  rx ${this.netStats.recv}  snaps ${this.netStats.snapshotHz}/s`,
    ];
    if (player) {
      lines.push(
        `pos ${player.pos.x.toFixed(1)} ${player.pos.y.toFixed(1)} ${player.pos.z.toFixed(1)}`,
        `vel ${player.vel.x.toFixed(1)} ${player.vel.y.toFixed(1)} ${player.vel.z.toFixed(1)}  grounded ${player.grounded}`,
        `state ${player.state}  ads ${player.ads.toFixed(2)}  sprint ${!!player.sprinting}  crouch ${!!player.crouching}`,
      );
    }
    if (anim) {
      lines.push(
        `anim ${anim.current()}  t ${anim.stateTime.toFixed(2)}s  blend ${(anim.blendTime / anim.blendDur).toFixed(2)}  recoil ${anim.recoil.toFixed(2)}`,
      );
    }
    if (ctx.extra) lines.push(ctx.extra);
    this.el.textContent = lines.join('\n');
    this.worstMs *= 0.98; // decay so old spikes fade
  }
}
