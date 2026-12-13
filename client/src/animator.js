// ============================================================
// FRAGLINE — Animation Engine (highest-priority system)
// Centralized state machine for weapon view-model animation:
// priorities, blending, interruption, event sync, recoil,
// bolt/pump cycling, per-category reloads, procedural bob/sway/
// breathing/strafe/airborne layers.
// ============================================================
import * as THREE from 'three';

const EASE = {
  smooth: (t) => t * t * (3 - 2 * t),
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
  snap: (t) => 1 - Math.pow(1 - t, 5),
  back: (t) => { const c = 1.3; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const add3 = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

// Keyframe track: keys = [{t, p:[x,y,z], r:[x,y,z], e}] sampled with easing.
function sampleTrack(keys, t) {
  t = Math.max(0, Math.min(1, t));
  if (t <= keys[0].t) return { p: keys[0].p, r: keys[0].r };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b.t) {
      const span = Math.max(1e-5, b.t - a.t);
      const u = Math.max(0, Math.min(1, (t - a.t) / span));
      const e = (EASE[a.e || 'smooth'] || EASE.smooth)(u);
      return {
        p: lerp3(a.p, b.p, e),
        r: lerp3(a.r, b.r, e),
      };
    }
  }
  const last = keys[keys.length - 1];
  return { p: last.p, r: last.r };
}

export function hipRotation(a) {
  if (!a) return [0.028, 0.2, 0.048];
  if (Array.isArray(a.hipRot)) return a.hipRot;
  const x = a.hipPos?.[0] ?? 0.22;
  const yaw = 0.05 + (x - 0.16) * 0.28;
  return [0.03, Math.max(0.05, Math.min(0.24, yaw)), 0.06];
}

// State priorities: higher number wins unless current state has finished.
const STATES = {
  idle:    { priority: 0, dur: () => Infinity },
  adsIdle: { priority: 1, dur: () => Infinity },
  sprint:  { priority: 2, dur: () => Infinity },
  shoot:   { priority: 3, dur: (a) => a.boltAction ? 0.82 : a.pumpAction ? 0.56 : 0.14 },
  melee:   { priority: 4, dur: () => 0.44 },
  inspect: { priority: 3, dur: (a) => a.inspect },
  reload:  { priority: 6, dur: (a) => a.reload },
  equip:   { priority: 7, dur: (a) => a.equip },
  unequip: { priority: 8, dur: (a) => a.unequip },
};

export class Animator {
  constructor(rig, onEvent = () => {}) {
    this.rig = rig;
    this.onEvent = onEvent;
    this.weapon = null;
    this.anim = null;
    this.state = 'idle';
    this.stateTime = 0;
    this.pose = { p: new THREE.Vector3(0.22, -0.24, -0.5), r: new THREE.Euler(0, 0, 0) };
    this.blendFrom = null;
    this.blendTime = 0;
    this.blendDur = 0.12;
    this.recoil = 0;
    this.recoilVel = 0;
    this.bobPhase = 0;
    this.bobAmp = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.swayRoll = 0;
    this.strafeRoll = 0;
    this.airDip = 0;
    this.breath = 0;
    this.adsBlend = 0;
    this.eventsFired = new Set();
    this.inspectQueued = false;
  }

  setWeapon(weapon) {
    this.weapon = weapon;
    this.anim = weapon.anim;
    this.state = 'idle';
    this.stateTime = 0;
    this.adsBlend = 0;
    this.blendFrom = null;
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
    this.blendFrom = { p: this.pose.p.clone(), r: this.pose.r.clone() };
    this.blendTime = 0;
    this.blendDur = name === 'shoot' ? 0.03
      : name === 'melee' ? 0.05
      : name === 'reload' ? 0.14
      : name === 'equip' || name === 'unequip' ? 0.12
      : 0.11;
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
    const hr = hipRotation(a);
    const kAds = Math.max(0, Math.min(1, ctx.ads || 0));

    switch (name) {
      case 'idle': case 'adsIdle': {
        return {
          p: lerp3(hip, ads, kAds),
          r: lerp3(hr, [0, 0, 0], kAds),
        };
      }
      case 'sprint': {
        const s = a.sprintRot || [0.48, 0.35, 0.16];
        return {
          p: [hip[0] - 0.07, hip[1] - 0.05, hip[2] + 0.04],
          r: add3(hr, s, 1),
        };
      }
      case 'equip': {
        const d = Math.max(0.05, a.equip);
        return sampleTrack([
          { t: 0,    p: [hip[0] + 0.06, hip[1] - 0.32, hip[2] + 0.08], r: add3(hr, [-0.55, 0.2, 0.22], 1), e: 'out' },
          { t: 0.65, p: [hip[0], hip[1] + 0.015, hip[2] - 0.012], r: add3(hr, [0.06, -0.02, -0.02], 1), e: 'back' },
          { t: 1,    p: hip, r: hr },
        ], t / d);
      }
      case 'unequip': {
        const d = Math.max(0.05, a.unequip);
        return sampleTrack([
          { t: 0, p: hip, r: hr, e: 'inOut' },
          { t: 1, p: [hip[0] + 0.06, hip[1] - 0.32, hip[2] + 0.08], r: add3(hr, [-0.55, 0.2, 0.22], 1) },
        ], t / d);
      }
      case 'shoot': {
        const basePos = lerp3(hip, ads, kAds);
        const baseRot = lerp3(hr, [0, 0, 0], kAds);
        const adsScale = 1 - kAds * 0.42;
        if (a.boltAction) {
          return sampleTrack([
            { t: 0,    p: basePos, r: baseRot, e: 'out' },
            { t: 0.11, p: add3(basePos, [0, 0.015 * adsScale, a.recoilKick * 0.9], 1), r: add3(baseRot, [a.recoilRot * 1.2 * adsScale, 0, 0.03], 1), e: 'inOut' },
            { t: 0.26, p: lerp3(basePos, hip, 0.72), r: add3(hr, [-0.14, 0.26, -0.32], 1), e: 'smooth' },
            { t: 0.46, p: add3(hip, [0.015, -0.015, 0.03], 1), r: add3(hr, [-0.10, 0.34, -0.38], 1), e: 'out' },
            { t: 0.66, p: add3(hip, [0.005, -0.008, -0.01], 1), r: add3(hr, [-0.14, 0.22, -0.24], 1), e: 'inOut' },
            { t: 1,    p: basePos, r: baseRot },
          ], t / 0.82);
        }
        if (a.pumpAction) {
          return sampleTrack([
            { t: 0,    p: basePos, r: baseRot, e: 'out' },
            { t: 0.14, p: add3(basePos, [0, 0.016 * adsScale, a.recoilKick], 1), r: add3(baseRot, [a.recoilRot * adsScale, 0, 0.02], 1), e: 'inOut' },
            { t: 0.40, p: add3(basePos, [0.018, -0.02, 0.05], 1), r: add3(baseRot, [0.18, 0.14, -0.18], 1), e: 'out' },
            { t: 0.65, p: add3(basePos, [0.008, -0.02, 0.01], 1), r: add3(baseRot, [0.06, 0.08, -0.10], 1), e: 'inOut' },
            { t: 1,    p: basePos, r: baseRot },
          ], t / 0.56);
        }
        const k = Math.min(1, t / 0.14);
        const kickFade = Math.sin(k * Math.PI);
        return {
          p: [basePos[0], basePos[1] + a.recoilKick * kickFade * 0.35 * adsScale, basePos[2] + a.recoilKick * kickFade * 0.85 * adsScale],
          r: [baseRot[0] + a.recoilRot * kickFade * adsScale, baseRot[1], baseRot[2]],
        };
      }
      case 'melee': {
        return sampleTrack([
          { t: 0,    p: hip, r: hr, e: 'out' },
          { t: 0.16, p: add3(hip, [0.08, 0.05, 0.06], 1), r: add3(hr, [0.24, -0.45, -0.32], 1), e: 'snap' },
          { t: 0.42, p: add3(hip, [-0.26, -0.03, -0.22], 1), r: add3(hr, [-0.62, 0.92, 0.68], 1), e: 'out' },
          { t: 0.72, p: add3(hip, [-0.12, -0.07, -0.08], 1), r: add3(hr, [-0.28, 0.42, 0.25], 1), e: 'inOut' },
          { t: 1,    p: hip, r: hr },
        ], t / 0.44);
      }
      case 'reload': {
        const d = Math.max(0.2, a.reload);
        const style = a.reloadStyle || 'rifle';
        if (style === 'shotgun') {
          return sampleTrack([
            { t: 0,    p: hip, r: hr, e: 'out' },
            { t: 0.14, p: add3(hip, [0.03, -0.04, 0.03], 1), r: add3(hr, [-0.15, 0.24, -0.55], 1), e: 'back' },
            { t: 0.32, p: add3(hip, [0.02, -0.02, 0.02], 1), r: add3(hr, [-0.10, 0.20, -0.52], 1), e: 'smooth' },
            { t: 0.50, p: add3(hip, [0.03, -0.045, 0.03], 1), r: add3(hr, [-0.18, 0.25, -0.58], 1), e: 'back' },
            { t: 0.70, p: add3(hip, [0.02, -0.02, 0.02], 1), r: add3(hr, [-0.10, 0.20, -0.52], 1), e: 'smooth' },
            { t: 0.86, p: add3(hip, [0.005, 0.012, -0.02], 1), r: add3(hr, [0.06, 0.04, -0.08], 1), e: 'out' },
            { t: 1,    p: hip, r: hr },
          ], t / d);
        }
        if (style === 'revolver') {
          return sampleTrack([
            { t: 0,    p: hip, r: hr, e: 'out' },
            { t: 0.18, p: add3(hip, [0.04, -0.03, 0.04], 1), r: add3(hr, [0.18, -0.25, 0.72], 1), e: 'smooth' },
            { t: 0.42, p: add3(hip, [0.05, -0.07, 0.05], 1), r: add3(hr, [0.40, -0.28, 0.78], 1), e: 'back' },
            { t: 0.72, p: add3(hip, [0.02, -0.04, 0.02], 1), r: add3(hr, [-0.18, -0.14, 0.50], 1), e: 'out' },
            { t: 0.88, p: add3(hip, [-0.01, 0.012, -0.015], 1), r: add3(hr, [0.04, 0.05, -0.18], 1), e: 'inOut' },
            { t: 1,    p: hip, r: hr },
          ], t / d);
        }
        if (style === 'lmg') {
          return sampleTrack([
            { t: 0,    p: hip, r: hr, e: 'out' },
            { t: 0.16, p: add3(hip, [-0.02, -0.04, 0.02], 1), r: add3(hr, [-0.18, 0.20, -0.24], 1), e: 'smooth' },
            { t: 0.45, p: add3(hip, [-0.03, -0.12, 0.05], 1), r: add3(hr, [-0.34, 0.30, -0.32], 1), e: 'back' },
            { t: 0.75, p: add3(hip, [-0.015, -0.05, 0.02], 1), r: add3(hr, [-0.12, 0.15, -0.15], 1), e: 'out' },
            { t: 0.90, p: add3(hip, [0.01, 0.01, -0.02], 1), r: add3(hr, [0.06, 0.03, -0.06], 1), e: 'inOut' },
            { t: 1,    p: hip, r: hr },
          ], t / d);
        }
        return sampleTrack([
          { t: 0,    p: hip, r: hr, e: 'inOut' },
          { t: 0.16, p: add3(hip, [-0.03, -0.06, 0.03], 1), r: add3(hr, [-0.26, 0.24, -0.32], 1), e: 'inOut' },
          { t: 0.44, p: add3(hip, [-0.04, -0.13, 0.05], 1), r: add3(hr, [-0.35, 0.30, -0.42], 1), e: 'back' },
          { t: 0.70, p: add3(hip, [-0.02, -0.07, 0.02], 1), r: add3(hr, [-0.18, 0.18, -0.22], 1), e: 'out' },
          { t: 0.86, p: add3(hip, [0.012, 0.006, -0.015], 1), r: add3(hr, [0.06, -0.04, 0.08], 1), e: 'inOut' },
          { t: 1,    p: hip, r: hr },
        ], t / d);
      }
      case 'inspect': {
        const d = Math.max(0.2, a.inspect);
        const ir = a.inspectRot || [0.4, -0.9, 0.2];
        if (this.weapon?.id === 'talon') {
          return sampleTrack([
            { t: 0,    p: hip, r: hr, e: 'out' },
            { t: 0.22, p: add3(hip, [-0.06, 0.04, 0.04], 1), r: add3(hr, [0.2, -0.5, 1.4], 1), e: 'smooth' },
            { t: 0.50, p: add3(hip, [-0.09, 0.06, 0.05], 1), r: add3(hr, [0.35, -1.6, 3.6], 1), e: 'inOut' },
            { t: 0.80, p: add3(hip, [-0.05, 0.03, 0.02], 1), r: add3(hr, [0.22, -0.7, 0.3], 1), e: 'inOut' },
            { t: 1,    p: hip, r: hr },
          ], t / d);
        }
        return sampleTrack([
          { t: 0,    p: hip, r: hr, e: 'inOut' },
          { t: 0.22, p: add3(hip, [-0.08, 0.03, 0.06], 1), r: add3(hr, ir, 1), e: 'inOut' },
          { t: 0.55, p: add3(hip, [-0.09, 0.04, 0.07], 1), r: add3(hr, [ir[0] * 0.5, ir[1] * 1.15, -ir[2] * 0.8], 1), e: 'inOut' },
          { t: 0.82, p: add3(hip, [-0.05, 0.02, 0.03], 1), r: add3(hr, [ir[0] * 0.35, ir[1] * 0.5, 0], 1), e: 'inOut' },
          { t: 1,    p: hip, r: hr },
        ], t / d);
      }
      default: return { p: hip, r: hr };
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
    if (this.state === 'idle' || this.state === 'adsIdle') {
      if (ctx.sprinting && ctx.ads < 0.3) this.play('sprint');
      else if (ctx.ads > 0.5 && this.state === 'idle') this.play('adsIdle');
      else if (ctx.ads <= 0.5 && this.state === 'adsIdle') this.play('idle');
    }
    if (this.state === 'sprint' && (!ctx.sprinting || ctx.ads > 0.3)) {
      this.play(ctx.ads > 0.5 ? 'adsIdle' : 'idle', { force: true });
    }

    this.fireEvents(this.state, this.stateTime, dur);

    let target = this.poseFor(this.state, this.stateTime, ctx);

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

    // ---- movement layers: bob, look sway, strafe roll, airborne dip, breathing ----
    const speedNorm = Math.min(1, (ctx.speed || 0) / 8);
    const adsDamp = 1 - (ctx.ads || 0) * 0.78;
    const targetBob = ctx.grounded ? speedNorm * (ctx.sprinting ? 1.35 : 1) * adsDamp : 0;
    this.bobAmp = THREE.MathUtils.damp(this.bobAmp, targetBob, 10, dt);
    this.bobPhase += dt * (4 + speedNorm * 7) * (this.bobAmp > 0.04 ? 1 : 0);
    const bobY = Math.sin(this.bobPhase * 2) * 0.011 * this.bobAmp * (this.anim.bobAmp ?? 1);
    const bobX = Math.cos(this.bobPhase) * 0.008 * this.bobAmp * (this.anim.bobAmp ?? 1);
    const bobR = Math.sin(this.bobPhase) * 0.010 * this.bobAmp;

    const mdx = Math.max(-45, Math.min(45, ctx.mouseDX || 0));
    const mdy = Math.max(-45, Math.min(45, ctx.mouseDY || 0));
    const swayK = (this.anim.swayAmp ?? 1) * adsDamp;
    this.swayX = THREE.MathUtils.damp(this.swayX, -mdx * 0.0007 * swayK, 12, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, mdy * 0.0007 * swayK, 12, dt);
    this.swayRoll = THREE.MathUtils.damp(this.swayRoll, -mdx * 0.0012 * swayK, 12, dt);

    const targetStrafe = (ctx.strafe || 0) * -0.025 * adsDamp;
    const targetAir = ctx.grounded ? 0 : Math.max(-0.025, Math.min(0.025, -(ctx.velY || 0) * 0.0028)) * adsDamp;
    this.strafeRoll = THREE.MathUtils.damp(this.strafeRoll, targetStrafe, 12, dt);
    this.airDip = THREE.MathUtils.damp(this.airDip, targetAir, 12, dt);

    this.breath += dt * 1.75;
    const breathAmp = (this.state === 'idle' || this.state === 'adsIdle') ? (1 - speedNorm * 0.7) * (1 - (ctx.ads || 0) * 0.55) : 0;
    const breathY = Math.sin(this.breath) * 0.0018 * breathAmp;
    const breathR = Math.sin(this.breath * 0.5) * 0.003 * breathAmp;

    // ---- recoil impulse recovery ----
    this.recoilVel += (-this.recoil * 15 - this.recoilVel * 9.5) * dt;
    this.recoil = Math.max(0, this.recoil + this.recoilVel * dt);
    const recAdsScale = 1 - (ctx.ads || 0) * 0.35;
    const recP = this.recoil * this.anim.recoilKick * 1.4 * recAdsScale;
    const recR = this.recoil * this.anim.recoilRot * 1.4 * recAdsScale;

    const p = new THREE.Vector3(
      target.p[0] + bobX + this.swayX,
      target.p[1] + bobY + breathY + recP * 0.55 + this.airDip + this.swayY * 0.5,
      target.p[2] + recP * 0.7,
    );
    const r = new THREE.Euler(
      target.r[0] + bobR + breathR + recR + this.swayY * 0.9,
      target.r[1] + this.swayX * 1.6,
      target.r[2] + this.swayRoll + this.strafeRoll,
    );

    const k = 1 - Math.exp(-30 * dt);
    this.pose.p.lerp(p, k);
    this.pose.r.x = THREE.MathUtils.lerp(this.pose.r.x, r.x, k);
    this.pose.r.y = THREE.MathUtils.lerp(this.pose.r.y, r.y, k);
    this.pose.r.z = THREE.MathUtils.lerp(this.pose.r.z, r.z, k);

    this.rig.position.copy(this.pose.p);
    this.rig.rotation.copy(this.pose.r);
    this.adsBlend = ctx.ads || 0;
  }
}
