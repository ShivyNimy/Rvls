// ============================================================
// FRAGLINE — Animation Engine (highest-priority system)
// Centralized state machine for weapon view-model animation:
// priorities, blending, interruption, event sync, recoil,
// procedural bob/sway/breathing layers. Every weapon gets its
// own timing/pose personality via shared/weapons.js `anim`.
// ============================================================
import * as THREE from 'three';

const EASE = {
  smooth: t => t * t * (3 - 2 * t),
  out: t => 1 - Math.pow(1 - t, 3),
  inOut: t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
  snap: t => 1 - Math.pow(1 - t, 5),
};

// Keyframe track: keys = [{t, p:[x,y,z], r:[x,y,z], e}] sampled with easing.
function sampleTrack(keys, t) {
  if (t <= keys[0].t) return { p: keys[0].p, r: keys[0].r };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t >= a.t && t <= b.t) {
      const local = (t - a.t) / Math.max(1e-6, b.t - a.t);
      const e = (EASE[a.e || 'smooth'] || EASE.smooth)(local);
      return {
        p: [a.p[0] + (b.p[0] - a.p[0]) * e, a.p[1] + (b.p[1] - a.p[1]) * e, a.p[2] + (b.p[2] - a.p[2]) * e],
        r: [a.r[0] + (b.r[0] - a.r[0]) * e, a.r[1] + (b.r[1] - a.r[1]) * e, a.r[2] + (b.r[2] - a.r[2]) * e],
      };
    }
  }
  const last = keys[keys.length - 1];
  return { p: last.p, r: last.r };
}

// State definitions. dur() reads weapon anim params for personality.
const STATES = {
  idle:     { priority: 0, dur: () => Infinity },
  adsIdle:  { priority: 1, dur: () => Infinity },
  sprint:   { priority: 2, dur: () => Infinity },
  inspect:  { priority: 3, dur: a => a.inspect },
  equip:    { priority: 4, dur: a => a.equip },
  unequip:  { priority: 4, dur: a => a.unequip },
  shoot:    { priority: 5, dur: () => 0.12 },
  melee:    { priority: 6, dur: () => 0.45 },
  reload:   { priority: 8, dur: a => a.reload },
};

// Resting hip presentation: a few degrees of yaw toward screen centre, a
// touch of pitch and roll. Overridable per weapon with `anim.hipRot`.
const DEFAULT_HIP_ROT = [0.02, 0.075, 0.045];
export function hipRotation(anim) {
  const r = anim && anim.hipRot;
  return Array.isArray(r) && r.length === 3 ? r : DEFAULT_HIP_ROT;
}

export class Animator {
  constructor(rig, onEvent) {
    this.rig = rig; // THREE.Group (weapon view model root)
    this.onEvent = onEvent || (() => {});
    this.state = 'idle';
    this.stateTime = 0;
    this.weapon = null; // weapon config
    this.anim = null;   // weapon anim params
    // current rendered pose
    this.pose = { p: new THREE.Vector3(0.22, -0.24, -0.5), r: new THREE.Euler(0, 0, 0) };
    // blend from previous pose
    this.blendFrom = null; this.blendTime = 0; this.blendDur = 0.12;
    this.recoil = 0; this.recoilVel = 0; // impulse recovery
    this.bobPhase = 0; this.bobAmp = 0;
    this.swayX = 0; this.swayY = 0;
    this.breath = 0;
    this.adsBlend = 0; // 0 hip, 1 ads
    this.eventsFired = new Set();
    this.inspectQueued = false;
  }

  setWeapon(weapon) {
    this.weapon = weapon;
    this.anim = weapon.anim;
    this.state = 'idle'; this.stateTime = 0;
    this.adsBlend = 0;
    this.pose.p.set(...this.anim.hipPos);
    this.pose.r.set(...hipRotation(this.anim));
  }

  // Request a state. Returns false if a higher-priority state blocks it.
  play(name, { force = false } = {}) {
    const def = STATES[name];
    if (!def) return false;
    const cur = STATES[this.state];
    if (!force && def.priority < cur.priority && this.stateTime < (cur.dur(this.anim || {}) || 0)) return false;
    if (name === this.state && this.stateTime < 0.05) return false;
    // capture current pose for blending
    this.blendFrom = { p: this.pose.p.clone(), r: this.pose.r.clone() };
    this.blendTime = 0;
    // short blends for fast states, longer for heavy ones (per weapon feel)
    this.blendDur = name === 'shoot' ? 0.03
      : name === 'melee' ? 0.06
      : name === 'reload' ? 0.16
      : name === 'equip' || name === 'unequip' ? 0.14
      : 0.12;
    this.state = name;
    this.stateTime = 0;
    this.eventsFired.clear();
    return true;
  }

  isBusy() {
    const def = STATES[this.state];
    return def.priority >= 4 && this.stateTime < def.dur(this.anim);
  }
  current() { return this.state; }

  addRecoil(amount) {
    this.recoilVel += amount * 6;
    this.recoil = Math.min(1, this.recoil + amount);
  }

  // Build pose for a state at time t. Returns {p:[x,y,z], r:[x,y,z]}.
  poseFor(name, t, ctx) {
    const a = this.anim;
    const hip = a.hipPos, ads = a.adsPos;
    const base = (pos) => ({ p: pos, r: [0, 0, 0] });
    switch (name) {
      case 'idle': case 'adsIdle': {
        const k = ctx.ads; // 0..1
        // Straight-back at rest looks like a prop hanging in the corner; a
        // small yaw/pitch presents the receiver's side and reads as held.
        const hr = hipRotation(a);
        return {
          p: [hip[0] + (ads[0] - hip[0]) * k, hip[1] + (ads[1] - hip[1]) * k, hip[2] + (ads[2] - hip[2]) * k],
          r: [hr[0] * (1 - k), hr[1] * (1 - k), hr[2] * (1 - k)],
        };
      }
      case 'sprint': {
        const s = a.sprintRot;
        return { p: [hip[0] - 0.06, hip[1] - 0.05, hip[2] + 0.05], r: [s[0], s[1], s[2]] };
      }
      case 'equip': {
        const d = a.equip;
        return sampleTrack([
          { t: 0, p: [hip[0] + 0.15, hip[1] - 0.35, hip[2] + 0.1], r: [-0.9, 0.3, 0], e: 'out' },
          { t: 0.6, p: [hip[0], hip[1] - 0.06, hip[2]], r: [-0.15, 0.05, 0], e: 'inOut' },
          { t: 1, p: hip, r: [0, 0, 0] },
        ], t / d);
      }
      case 'unequip': {
        const d = a.unequip;
        return sampleTrack([
          { t: 0, p: hip, r: [0, 0, 0], e: 'inOut' },
          { t: 1, p: [hip[0] + 0.15, hip[1] - 0.35, hip[2] + 0.1], r: [-0.9, 0.3, 0] },
        ], t / d);
      }
      case 'shoot': {
        // quick kick back + up, then settle (recoil impulse handles most)
        const k = Math.min(1, t / 0.12);
        return { p: [hip[0], hip[1] + a.recoilKick * (1 - k) * 0.4, hip[2] + a.recoilKick * (1 - k)], r: [a.recoilRot * (1 - k), 0, 0] };
      }
      case 'melee': {
        return sampleTrack([
          { t: 0, p: [hip[0] - 0.1, hip[1] + 0.05, hip[2]], r: [0.2, -0.4, 0.3], e: 'snap' },
          { t: 0.35, p: [hip[0] - 0.35, hip[1] + 0.15, hip[2] - 0.25], r: [0.6, -1.2, 0.8], e: 'out' },
          { t: 1, p: hip, r: [0, 0, 0] },
        ], t / 0.45);
      }
      case 'reload': {
        const d = a.reload;
        const tilt = [0.55, -0.25, 0.15];
        return sampleTrack([
          { t: 0, p: hip, r: [0, 0, 0], e: 'inOut' },
          { t: 0.18, p: [hip[0] - 0.04, hip[1] - 0.12, hip[2] + 0.03], r: tilt, e: 'inOut' },
          { t: 0.45, p: [hip[0] - 0.02, hip[1] - 0.16, hip[2] + 0.02], r: [0.7, -0.1, 0.2], e: 'inOut' },
          { t: 0.7, p: [hip[0] - 0.04, hip[1] - 0.12, hip[2] + 0.03], r: tilt, e: 'inOut' },
          { t: 0.88, p: [hip[0], hip[1] - 0.04, hip[2]], r: [0.15, 0, 0], e: 'out' },
          { t: 1, p: hip, r: [0, 0, 0] },
        ], t / d);
      }
      case 'inspect': {
        const d = a.inspect;
        const ir = a.inspectRot;
        return sampleTrack([
          { t: 0, p: hip, r: [0, 0, 0], e: 'inOut' },
          { t: 0.2, p: [hip[0] - 0.08, hip[1] + 0.02, hip[2] + 0.08], r: [ir[0], ir[1], ir[2]], e: 'inOut' },
          { t: 0.5, p: [hip[0] - 0.08, hip[1] + 0.02, hip[2] + 0.08], r: [ir[0] * 0.6, ir[1] * 1.4, ir[2] * 0.6], e: 'inOut' },
          { t: 0.8, p: [hip[0] - 0.08, hip[1] + 0.02, hip[2] + 0.08], r: [ir[0], ir[1], ir[2]], e: 'inOut' },
          { t: 1, p: hip, r: [0, 0, 0] },
        ], t / d);
      }
      default: return base(hip);
    }
  }

  fireEvents(name, t, dur) {
    const fire = (key, at, ev) => { if (t >= at && !this.eventsFired.has(key)) { this.eventsFired.add(key); this.onEvent(ev); } };
    if (name === 'reload') {
      fire('rs', 0.02, 'reloadStart');
      fire('re', dur * 0.88, 'reloadEnd');
    } else if (name === 'equip') fire('eq', 0.05, 'equip');
    else if (name === 'inspect') fire('in', 0.1, 'inspect');
    else if (name === 'melee') fire('ml', 0.16, 'meleeHit');
  }

  // Split long frames into sub-steps: a hitching frame then eases through the
  // pose instead of teleporting the weapon, which is what makes motion read as
  // smooth even when the frame rate dips.
  update(dt, ctx) {
    if (!this.anim) return;
    if (dt > 1 / 45) {
      const steps = Math.min(4, Math.ceil(dt / (1 / 90)));
      const step = dt / steps;
      for (let i = 0; i < steps; i++) this.step(step, ctx);
      return;
    }
    this.step(dt, ctx);
  }

  step(dt, ctx) {
    if (!this.anim) return;
    this.stateTime += dt;
    const def = STATES[this.state];
    const dur = def.dur(this.anim);

    // auto-return from timed states
    if (this.stateTime >= dur && isFinite(dur)) {
      this.play(ctx.ads > 0.5 ? 'adsIdle' : 'idle', { force: true });
    }
    // locomotion states override idle-ish states
    if (this.state === 'idle' || this.state === 'adsIdle') {
      if (ctx.sprinting && ctx.ads < 0.3) this.play('sprint');
      else if (ctx.ads > 0.5 && this.state === 'idle') this.play('adsIdle');
      else if (ctx.ads <= 0.5 && this.state === 'adsIdle') this.play('idle');
    }
    // locomotion states transition freely among themselves
    if (this.state === 'sprint' && (!ctx.sprinting || ctx.ads > 0.3)) {
      this.play(ctx.ads > 0.5 ? 'adsIdle' : 'idle', { force: true });
    }

    this.fireEvents(this.state, this.stateTime, dur);

    // ---- base pose ----
    let target = this.poseFor(this.state, this.stateTime, ctx);

    // ---- blending from previous pose ----
    if (this.blendFrom && this.blendTime < this.blendDur) {
      this.blendTime += dt;
      const k = EASE.out(Math.min(1, this.blendTime / this.blendDur));
      target = {
        p: [
          this.blendFrom.p.x + (target.p[0] - this.blendFrom.p.x) * k,
          this.blendFrom.p.y + (target.p[1] - this.blendFrom.p.y) * k,
          this.blendFrom.p.z + (target.p[2] - this.blendFrom.p.z) * k,
        ],
        r: [
          this.blendFrom.r.x + (target.r[0] - this.blendFrom.r.x) * k,
          this.blendFrom.r.y + (target.r[1] - this.blendFrom.r.y) * k,
          this.blendFrom.r.z + (target.r[2] - this.blendFrom.r.z) * k,
        ],
      };
    } else this.blendFrom = null;

    // ---- movement layers: bob, sway, breathing ----
    const speedNorm = Math.min(1, ctx.speed / 8);
    const targetBob = ctx.grounded ? speedNorm * (ctx.sprinting ? 1.4 : 1) : 0;
    this.bobAmp = THREE.MathUtils.damp(this.bobAmp, targetBob, 8, dt);
    this.bobPhase += dt * (4 + speedNorm * 7) * (this.bobAmp > 0.05 ? 1 : 0);
    const bobY = Math.sin(this.bobPhase * 2) * 0.012 * this.bobAmp * this.anim.bobAmp;
    const bobX = Math.cos(this.bobPhase) * 0.009 * this.bobAmp * this.anim.bobAmp;
    const bobR = Math.sin(this.bobPhase) * 0.012 * this.bobAmp;

    // mouse sway (lag behind look)
    this.swayX = THREE.MathUtils.damp(this.swayX, ctx.mouseDX * 0.0016 * this.anim.swayAmp, 10, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, ctx.mouseDY * 0.0016 * this.anim.swayAmp, 10, dt);

    // breathing when idle/ADS
    this.breath += dt * 1.6;
    const breathAmp = (this.state === 'idle' || this.state === 'adsIdle') ? (1 - speedNorm) : 0;
    const breathY = Math.sin(this.breath) * 0.0022 * breathAmp;
    const breathR = Math.sin(this.breath * 0.5) * 0.004 * breathAmp;

    // ---- recoil impulse recovery ----
    this.recoilVel += (-this.recoil * 14 - this.recoilVel * 9) * dt;
    this.recoil = Math.max(0, this.recoil + this.recoilVel * dt);
    const recP = this.recoil * this.anim.recoilKick * 1.6;
    const recR = this.recoil * this.anim.recoilRot * 1.6;

    // ---- compose final pose ----
    const adsK = ctx.ads;
    const p = new THREE.Vector3(
      target.p[0] + bobX + this.swayX,
      target.p[1] + bobY + breathY + recP,
      target.p[2]
    );
    const r = new THREE.Euler(
      target.r[0] + bobR + breathR + recR + this.swayY * 0.6,
      target.r[1] + this.swayX * 1.4,
      target.r[2] + this.swayX * 0.8
    );
    // smooth toward composed pose (extra stability)
    const k = 1 - Math.exp(-28 * dt);
    this.pose.p.lerp(p, k);
    this.pose.r.x = THREE.MathUtils.lerp(this.pose.r.x, r.x, k);
    this.pose.r.y = THREE.MathUtils.lerp(this.pose.r.y, r.y, k);
    this.pose.r.z = THREE.MathUtils.lerp(this.pose.r.z, r.z, k);

    this.rig.position.copy(this.pose.p);
    this.rig.rotation.copy(this.pose.r);
    this.adsBlend = adsK;
  }
}
