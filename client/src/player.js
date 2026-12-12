// ============================================================
// FRAGLINE — player controller + first-person camera
// Movement states: idle/walk/run/sprint/jump/fall/land/crouch/
// slide/strafe. Camera: FOV per state, bob, lean, landing dip,
// recoil kick, ADS zoom. Frame-rate independent (dt-based).
// ============================================================
import * as THREE from 'three';
import { PLAYER, collide, tryStepUp, clamp, damp } from '../../shared/physics.js';

// Horizontal field of view (the number in the settings menu) -> three.js
// vertical field of view for a given aspect ratio.
export function horizontalToVerticalFov(hFovDeg, aspect) {
  const h = (hFovDeg * Math.PI) / 180;
  return (2 * Math.atan(Math.tan(h / 2) / Math.max(0.2, aspect)) * 180) / Math.PI;
}

export class PlayerController {
  constructor(camera, settings, keybinds) {
    this.camera = camera;
    this.settings = settings; // {sens, adsSens, fov, invertY}
    this.keybinds = keybinds; // {forward:'KeyW', ...}
    this.pos = new THREE.Vector3(0, 0, 0); // feet
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.grounded = true;
    this.crouching = false;
    this.sliding = false;
    this.slideTimer = 0;
    this.sprinting = false;
    this.ads = 0; // 0..1 blend
    this.adsHeld = false;
    this.landDip = 0;
    this.bobPhase = 0;
    this.bobEnabled = true;
    this.recoilPitch = 0;
    this.keys = new Set();
    // analog move vector (touch stick / gamepad), camera-relative, z=forward.
    // null means "no analog device is pushing" so keyboard stays the source.
    this.analogMove = null;
    // held virtual buttons from touch/gamepad (OR-ed with keybinds)
    this.virtual = { jump: false, crouch: false, sprint: false };
    this.mouseDX = 0; this.mouseDY = 0;
    this.fov = settings.fov;
    this.state = 'idle';
    this.onLand = null; this.onStep = null; this.onJump = null; this.onSlide = null;
    this.stepAcc = 0;
    this.wasGrounded = true;
    this.fallSpeed = 0;
  }

  reset(pos, yaw) {
    this.pos.set(pos.x, pos.y, pos.z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
    this.crouching = false; this.sliding = false; this.ads = 0;
  }

  key(code) { return this.keys.has(code); }
  bind(action) { return this.key(this.keybinds[action]); }

  look(dx, dy) {
    const sens = this.settings.sens * 0.0022 * (this.ads > 0.3 ? this.settings.adsSens : 1);
    this.yaw -= dx * sens;
    this.pitch -= dy * sens * (this.settings.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -1.45, 1.45);
    this.mouseDX = dx; this.mouseDY = dy;
  }

  update(dt, boxes, weaponSpeedMult = 1) {
    // --- merged movement axes (keyboard is digital, touch/gamepad analog) ---
    let fz = (this.bind('forward') ? 1 : 0) - (this.bind('back') ? 1 : 0);
    let rx = (this.bind('right') ? 1 : 0) - (this.bind('left') ? 1 : 0);
    if (this.analogMove) {
      fz += this.analogMove.z;
      rx += this.analogMove.x;
    }
    fz = clamp(fz, -1, 1); rx = clamp(rx, -1, 1);
    const fwd = fz > 0.15;
    const wantSprint = (this.bind('sprint') || this.virtual.sprint) && fwd && !this.adsHeld && !this.crouching;
    const wantCrouch = this.bind('crouch') || this.virtual.crouch;

    // --- slide trigger: crouch while sprinting ---
    if (wantCrouch && this.sprinting && this.grounded && !this.sliding) {
      this.sliding = true; this.slideTimer = 0.7;
      if (this.onSlide) this.onSlide();
    }
    if (this.sliding) {
      this.slideTimer -= dt;
      if (this.slideTimer <= 0 || !wantCrouch) this.sliding = false;
    }

    this.crouching = wantCrouch && !this.sliding;
    this.sprinting = wantSprint && !this.sliding;

    // --- speed selection ---
    let maxSpeed = PLAYER.walkSpeed;
    if (this.sliding) maxSpeed = PLAYER.slideSpeed;
    else if (this.crouching) maxSpeed = PLAYER.crouchSpeed;
    else if (this.sprinting) maxSpeed = PLAYER.sprintSpeed;
    else if (this.ads > 0.4) maxSpeed = PLAYER.adsSpeed;
    maxSpeed *= weaponSpeedMult;

    // --- wish direction (camera-relative) ---
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = (-sin) * fz + cos * rx;
    let wz = (-cos) * fz - sin * rx;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }

    // --- acceleration (ground vs air) ---
    const accel = this.grounded ? 14 : 3.2;
    const targetVX = wx * maxSpeed, targetVZ = wz * maxSpeed;
    if (this.sliding) {
      // preserve slide momentum, steer slightly
      this.vel.x = damp(this.vel.x, targetVX * 0.4, 1.2, dt);
      this.vel.z = damp(this.vel.z, targetVZ * 0.4, 1.2, dt);
    } else {
      this.vel.x = damp(this.vel.x, targetVX, accel, dt);
      this.vel.z = damp(this.vel.z, targetVZ, accel, dt);
    }

    // --- jump ---
    if ((this.bind('jump') || this.virtual.jump) && this.grounded && !this.crouching) {
      this.vel.y = PLAYER.jumpVel;
      this.grounded = false;
      if (this.onJump) this.onJump();
    }

    // --- gravity ---
    this.vel.y -= PLAYER.gravity * dt;
    this.vel.y = Math.max(this.vel.y, -30);
    this.fallSpeed = this.vel.y;

    // --- integrate + collide ---
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    tryStepUp(this.pos, this.vel, boxes);
    this.pos.y += this.vel.y * dt;
    const wasGrounded = this.grounded;
    this.grounded = collide(this.pos, boxes, PLAYER.radius, this.crouching || this.sliding ? PLAYER.crouchHeight : PLAYER.height);
    if (this.grounded && this.vel.y < 0) {
      if (!wasGrounded && this.fallSpeed < -6) {
        this.landDip = Math.min(0.35, -this.fallSpeed * 0.02);
        if (this.onLand) this.onLand(-this.fallSpeed);
      }
      this.vel.y = 0;
    }
    if (!this.grounded && wasGrounded && this.vel.y <= 0) this.grounded = false;

    // --- footsteps ---
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && hSpeed > 1.5) {
      this.stepAcc += hSpeed * dt;
      const stride = this.sprinting ? 3.4 : 2.4;
      if (this.stepAcc > stride) { this.stepAcc = 0; if (this.onStep) this.onStep(this.sprinting); }
    }

    // --- movement state ---
    if (!this.grounded) this.state = this.vel.y > 0 ? 'jump' : 'fall';
    else if (this.sliding) this.state = 'slide';
    else if (this.crouching) this.state = 'crouch';
    else if (hSpeed < 0.4) this.state = 'idle';
    else if (this.sprinting) this.state = 'sprint';
    else if (hSpeed > 4.5) this.state = 'run';
    else this.state = 'walk';

    // --- ADS blend ---
    const adsTarget = (this.adsHeld && !this.sprinting && !this.sliding) ? 1 : 0;
    this.ads = damp(this.ads, adsTarget, 12, dt);

    // --- camera ---
    this.updateCamera(dt, hSpeed);
    this.mouseDX = 0; this.mouseDY = 0;
  }

  updateCamera(dt, hSpeed) {
    // FOV: base + sprint kick - ADS zoom + slide kick. The setting is a
    // *horizontal* field of view (what players mean by "90 FOV"); three.js
    // wants it vertical, so convert through the aspect ratio. Feeding 90
    // straight in produced a 90° vertical / ~121° horizontal fisheye.
    let targetFov = this.settings.fov;
    if (this.sprinting) targetFov += 6;
    if (this.sliding) targetFov += 10;
    targetFov -= this.ads * (this.settings.fov - this.settings.fov / this.adsZoom);
    this.fov = damp(this.fov, targetFov, 10, dt);
    this.camera.fov = horizontalToVerticalFov(this.fov, this.camera.aspect || 16 / 9);
    this.camera.updateProjectionMatrix();

    // bob
    const speedNorm = Math.min(1, hSpeed / 8);
    if (this.grounded && hSpeed > 0.5) this.bobPhase += dt * (6 + speedNorm * 6);
    const bobAmp = (this.bobEnabled && this.grounded) ? speedNorm * (this.crouching ? 0.3 : 1) : 0;
    const bobY = Math.sin(this.bobPhase * 2) * 0.028 * bobAmp;
    const bobX = Math.cos(this.bobPhase) * 0.02 * bobAmp;

    // landing dip recovery
    this.landDip = damp(this.landDip, 0, 7, dt);

    // recoil pitch recovery
    this.recoilPitch = damp(this.recoilPitch, 0, 9, dt);

    // strafe lean
    const localX = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
    const lean = clamp(-localX * 0.006, -0.05, 0.05);

    const eyeH = this.crouching || this.sliding ? PLAYER.crouchEye : PLAYER.eye;
    const eye = new THREE.Vector3(
      this.pos.x + bobX * Math.cos(this.yaw),
      this.pos.y + eyeH + bobY - this.landDip,
      this.pos.z - bobX * Math.sin(this.yaw)
    );
    this.camera.position.copy(eye);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch + this.recoilPitch;
    this.camera.rotation.z = lean;
  }

  addRecoilKick(amount) { this.recoilPitch += amount * 0.012; }

  eyePos() { return new THREE.Vector3(this.pos.x, this.pos.y + (this.crouching || this.sliding ? PLAYER.crouchEye : PLAYER.eye), this.pos.z); }
  aimDir() {
    return new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }
  speed2D() { return Math.hypot(this.vel.x, this.vel.z); }
}
