// ============================================================
// FRAGLINE — in-game HUD
// Dynamic crosshair, hitmarkers, tactical sniper scope, kill feed,
// health, ammo, reload progress, scoreboard, damage & match banners.
// ============================================================

export class HUD {
  constructor(settings) {
    this.settings = settings;
    this.el = {
      crosshair: document.getElementById('crosshair'),
      scope: document.getElementById('sniper-scope'),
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
      reloadFill: document.getElementById('reload-fill'),
      scoreboard: document.getElementById('scoreboard'),
      respawn: document.getElementById('respawn-overlay'),
      banner: document.getElementById('match-banner'),
    };
    this.hitT = 0;
    this.vigT = 0;
    this.reloadActive = false;
    this.reloadDuration = 0;
    this.reloadElapsed = 0;
    this.spreadOffset = 0;
    this.scopeAlpha = 0;
    this._bars = [];
    this.buildCrosshair();
  }

  buildCrosshair() {
    const s = this.settings.chSize, g = this.settings.chGap, c = this.settings.chColor;
    const mk = (cls, w, h, x, y) => `<div class="ch ${cls}" style="width:${w}px;height:${h}px;left:${x}px;top:${y}px;background:${c}"></div>`;
    this.el.crosshair.innerHTML =
      mk('ch-t', 2, s, -1, -g - s) +
      mk('ch-b', 2, s, -1, g) +
      mk('ch-l', s, 2, -g - s, -1) +
      mk('ch-r', s, 2, g, -1) +
      `<div class="ch" style="width:2px;height:2px;left:-1px;top:-1px;background:${c}"></div>`;
    this._bars = [
      this.el.crosshair.querySelector('.ch-t'),
      this.el.crosshair.querySelector('.ch-b'),
      this.el.crosshair.querySelector('.ch-l'),
      this.el.crosshair.querySelector('.ch-r'),
    ];
  }

  setSpread(extraPx = 0) {
    this.spreadOffset = extraPx;
    if (!this._bars.length || !this._bars[0]) return;
    const s = this.settings.chSize;
    const g = Math.max(0, this.settings.chGap + extraPx);
    this._bars[0].style.top = `${-g - s}px`;
    this._bars[1].style.top = `${g}px`;
    this._bars[2].style.left = `${-g - s}px`;
    this._bars[3].style.left = `${g}px`;
  }

  setScope(alpha = 0) {
    this.scopeAlpha = Math.max(0, Math.min(1, alpha));
    if (this.el.scope) this.el.scope.style.opacity = this.scopeAlpha.toFixed(3);
    if (this.el.crosshair) this.el.crosshair.style.opacity = this.scopeAlpha > 0.35 ? 0 : 1;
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
    const low = mag !== Infinity && maxMag > 0 && mag <= Math.max(1, Math.ceil(maxMag * 0.25));
    this.el.ammoMag.classList.toggle('low', low);
    this.el.slots.innerHTML = slots.map(s =>
      `<span class="slot-chip ${s.slot === activeSlot ? 'active' : ''}">${s.label}: ${s.name}</span>`).join('');
  }
  setReloading(on, durationSec = 0) {
    this.reloadActive = !!on;
    this.reloadDuration = durationSec || 0;
    this.reloadElapsed = 0;
    this.el.reload.classList.toggle('hidden', !on);
    if (this.el.reloadFill) this.el.reloadFill.style.width = on ? '0%' : '0%';
  }
  setRespawn(on) { this.el.respawn.classList.toggle('hidden', !on); }

  setScoreboard(visible, players = [], yourId = null, modeLabel = '') {
    const el = this.el.scoreboard;
    if (!el) return;
    el.classList.toggle('hidden', !visible);
    if (!visible) return;
    const sorted = [...players].sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths));
    el.innerHTML = `<h3>${modeLabel || 'SCOREBOARD'}</h3>
      <table>
        <thead><tr><th>Player</th><th>Team</th><th>K</th><th>D</th><th>Weapon</th></tr></thead>
        <tbody>${sorted.map(p => `<tr class="${p.id === yourId ? 'me' : ''}">
          <td>${p.name}${p.isBot ? ' [bot]' : ''}</td>
          <td>${p.team}</td>
          <td>${p.kills}</td>
          <td>${p.deaths}</td>
          <td>${(p.weapon || '').toUpperCase()}</td>
        </tr>`).join('')}</tbody>
      </table>`;
  }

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
    if (this.reloadActive && this.reloadDuration > 0 && this.el.reloadFill) {
      this.reloadElapsed += dt;
      const pct = Math.min(100, (this.reloadElapsed / this.reloadDuration) * 100);
      this.el.reloadFill.style.width = `${pct.toFixed(1)}%`;
    }
  }
}
