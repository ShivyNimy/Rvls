// ============================================================
// FRAGLINE — in-game HUD
// Crosshair, hitmarkers, kill feed, health, ammo, score,
// damage feedback, respawn + match banners.
// ============================================================

export class HUD {
  constructor(settings) {
    this.settings = settings;
    this.el = {
      crosshair: document.getElementById('crosshair'),
      hitmarker: document.getElementById('hitmarker'),
      scoreA: document.getElementById('score-a'),
      scoreB: document.getElementById('score-b'),
      timer: document.getElementById('hud-timer'),
      mode: document.getElementById('hud-mode'),
      killfeed: document.getElementById('killfeed'),
      hpNum: document.getElementById('hp-num'),
      hpFill: document.getElementById('hp-fill'),
      state: document.getElementById('hud-state'),
      weapon: document.getElementById('hud-weapon'),
      ammoMag: document.getElementById('ammo-mag'),
      ammoReserve: document.getElementById('ammo-reserve'),
      slots: document.getElementById('hud-slots'),
      vignette: document.getElementById('damage-vignette'),
      reload: document.getElementById('reload-indicator'),
      respawn: document.getElementById('respawn-overlay'),
      banner: document.getElementById('match-banner'),
    };
    this.hitT = 0;
    this.vigT = 0;
    this.buildCrosshair();
  }

  buildCrosshair() {
    const s = this.settings.chSize, g = this.settings.chGap, c = this.settings.chColor;
    const mk = (w, h, x, y) => `<div class="ch" style="width:${w}px;height:${h}px;left:${x}px;top:${y}px;background:${c}"></div>`;
    this.el.crosshair.innerHTML =
      mk(2, s, -1, -g - s) + mk(2, s, -1, g) + mk(s, 2, -g - s, -1) + mk(s, 2, g, -1) +
      `<div class="ch" style="width:2px;height:2px;left:-1px;top:-1px;background:${c}"></div>`;
  }

  setScore(a, b, ffa) {
    this.el.scoreA.textContent = a;
    this.el.scoreB.textContent = ffa ? '' : b;
  }
  setTimer(sec) {
    const m = Math.floor(sec / 60), s = sec % 60;
    this.el.timer.textContent = `${m}:${s.toString().padStart(2, '0')}`;
  }
  setMode(name) { this.el.mode.textContent = name; }
  setHp(hp) {
    this.el.hpNum.textContent = Math.ceil(hp);
    this.el.hpFill.style.width = `${Math.max(0, hp)}%`;
    this.el.hpFill.style.background = hp > 50 ? 'var(--good)' : hp > 25 ? '#ffa502' : 'var(--danger)';
  }
  setState(state) { this.el.state.textContent = state; }
  setWeapon(name, mag, reserve, slots, activeSlot, maxMag = 0) {
    this.el.weapon.textContent = name;
    this.el.ammoMag.textContent = mag === Infinity ? '∞' : mag;
    this.el.ammoReserve.textContent = reserve === Infinity ? '' : reserve;
    // low-ammo state drives the pulsing colour in style.css
    const low = mag !== Infinity && maxMag > 0 && mag <= Math.max(1, Math.ceil(maxMag * 0.25));
    this.el.ammoMag.classList.toggle('low', low);
    this.el.slots.innerHTML = slots.map(s =>
      `<span class="slot-chip ${s.slot === activeSlot ? 'active' : ''}">${s.label}: ${s.name}</span>`).join('');
  }
  setReloading(on) { this.el.reload.classList.toggle('hidden', !on); }
  setRespawn(on) { this.el.respawn.classList.toggle('hidden', !on); }

  hitmarker(kill) {
    this.hitT = 0.18;
    this.el.hitmarker.classList.toggle('kill', !!kill);
    this.el.hitmarker.style.opacity = 1;
  }
  damageFlash() {
    if (document.body.dataset.vignette === '0') return;
    this.vigT = 0.35;
    this.el.vignette.style.opacity = 1;
  }
  killfeed(killer, victim, weapon, headshot) {
    if (document.body.dataset.killfeed === '0') return;
    const div = document.createElement('div');
    div.className = 'kill-entry';
    div.innerHTML = `<span class="k">${killer}</span> ${headshot ? '🎯' : '▸'} ${weapon} ▸ <span class="v">${victim}</span>`;
    this.el.killfeed.prepend(div);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.lastChild.remove();
    setTimeout(() => div.remove(), 4500);
  }
  banner(text, color = '#fff', ms = 2200) {
    this.el.banner.textContent = text;
    this.el.banner.style.color = color;
    this.el.banner.classList.remove('hidden');
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => this.el.banner.classList.add('hidden'), ms);
  }
  update(dt) {
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.el.hitmarker.style.opacity = 0; }
    if (this.vigT > 0) { this.vigT -= dt; this.el.vignette.style.opacity = Math.max(0, this.vigT / 0.35); }
  }
}
