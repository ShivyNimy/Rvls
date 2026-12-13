// ============================================================
// FRAGLINE — player controller + first-person camera
// Movement states: idle/walk/run/sprint/jump/fall/land/crouch/
// slide/strafe. Camera: FOV per state, bob, lean, landing dip,
// recoil kick, ADS zoom, coyote time, jump buffer, smooth step-up
// and smooth crouch eye-height interpolation.
// ============================================================
import * as THREE from 'three';
import { PLAYER, collide, tryStepUp, hasHeadroom, clamp, damp } from '../../shared/physics.js';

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
    this.adsZoom = 1.35;
    this.weaponScoped = false;
    this.landDip = 0;
    this.bobPhase = 0;
    this.bobEnabled = true;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.keys = new Set();
    // analog move vector (touch stick / gamepad), camera-relative, z=forward.
    this.analogMove = null;
    // held virtual buttons from touch/gamepad (OR-ed with keybinds)
    this.virtual = { jump: false, crouch: false, sprint: false };
    this.mouseDX = 0; this.mouseDY = 0;
    this.lastMouseDX = 0; this.lastMouseDY = 0;
    this.fov = settings.fov;
    this.state = 'idle';
    this.onLand = null; this.onStep = null; this.onJump = null; this.onSlide = null;
    this.stepAcc = 0;
    this.wasGrounded = true;
    this.fallSpeed = 0;

    // Smooth camera & responsiveness extras
    this.eyeHeight = PLAYER.eye;
    this.stepSmooth = 0;
    this.coyoteTimer = 0;
    this.jumpBuffer = 0;
    this.prevJumpHeld = false;
  }

  reset(pos, yaw) {
    this.pos.set(pos.x, pos.y, pos.z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
    this.grounded = true;
    this.wasGrounded = true;
    this.crouching = false; this.sliding = false; this.slideTimer = 0;
    this.ads = 0;
    this.eyeHeight = PLAYER.eye;
    this.stepSmooth = 0;
    this.landDip = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.coyoteTimer = 0;
    this.jumpBuffer = 0;
    this.mouseDX = 0; this.mouseDY = 0;
    this.lastMouseDX = 0; this.lastMouseDY = 0;
  }

  key(code) { return this.keys.has(code); }
  bind(action) { return this.key(this.keybinds[action]); }

  look(dx, dy) {
    const zoomFactor = this.weaponScoped && this.ads > 0.35
      ? (1 / (1 + ((this.adsZoom || 2) - 1) * this.ads * 0.85))
      : 1;
    const adsFactor = this.ads > 0.3 ? (this.settings.adsSens ?? 1) * zoomFactor : 1;
    const sens = (this.settings.sens ?? 1) * 0.0022 * adsFactor;
    this.yaw -= dx * sens;
    this.pitch -= dy * sens * (this.settings.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -1.48, 1.48);
    this.mouseDX += dx; this.mouseDY += dy;
  }

  update(dt, boxes, weaponSpeedMult = 1) {
    dt = Math.min(dt, 0.05);

    // Snapshot per-frame mouse delta before zeroing so weapon sway reads real look input
    this.lastMouseDX = this.mouseDX;
    this.lastMouseDY = this.mouseDY;

    // --- merged movement axes (keyboard is digital, touch/gamepad analog) ---
    let fz = (this.bind('forward') ? 1 : 0) - (this.bind('back') ? 1 : 0);
    let rx = (this.bind('right') ? 1 : 0) - (this.bind('left') ? 1 : 0);
    if (this.analogMove) {
      fz += this.analogMove.z;
      rx += this.analogMove.x;
    }
    fz = clamp(fz, -1, 1); rx = clamp(rx, -1, 1);
    const fwd = fz > 0.15;
    const wantCrouch = this.bind('crouch') || this.virtual.crouch;
    const wantSprint = (this.bind('sprint') || this.virtual.sprint) && fwd && !this.adsHeld && !this.crouching;

    // --- slide trigger: crouch while sprinting ---
    if (wantCrouch && this.sprinting && this.grounded && !this.sliding) {
      this.sliding = true; this.slideTimer = 0.72;
      if (this.onSlide) this.onSlide();
    }
    if (this.sliding) {
      this.slideTimer -= dt;
      if (this.slideTimer <= 0 || !wantCrouch || Math.hypot(this.vel.x, this.vel.z) < 3.4) {
        this.sliding = false;
      }
    }

    // Crouch state with overhead clearance guard
    if (wantCrouch && !this.sliding) {
      this.crouching = true;
    } else if (this.crouching && !wantCrouch) {
      this.crouching = !hasHeadroom(this.pos, boxes, PLAYER.radius, PLAYER.height);
    } else if (!wantCrouch) {
      this.crouching = false;
    }
    this.sprinting = wantSprint && !this.sliding && !this.crouching;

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
    const accel = this.grounded ? 14.5 : 3.6;
    const targetVX = wx * maxSpeed, targetVZ = wz * maxSpeed;
    if (this.sliding) {
      this.vel.x = damp(this.vel.x, targetVX * 0.45, 1.35, dt);
      this.vel.z = damp(this.vel.z, targetVZ * 0.45, 1.35, dt);
    } else {
      this.vel.x = damp(this.vel.x, targetVX, accel, dt);
      this.vel.z = damp(this.vel.z, targetVZ, accel, dt);
    }

    // --- coyote time + jump buffer ---
    if (this.grounded) this.coyoteTimer = 0.11;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    const jumpHeld = this.bind('jump') || this.virtual.jump;
    if (jumpHeld && !this.prevJumpHeld) this.jumpBuffer = 0.12;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.prevJumpHeld = jumpHeld;

    if ((jumpHeld || this.jumpBuffer > 0) && this.coyoteTimer > 0 && (!this.crouching || this.sliding)) {
      this.vel.y = PLAYER.jumpVel;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBuffer = 0;
      if (this.sliding) { this.sliding = false; this.crouching = false; }
      if (this.onJump) this.onJump();
    }

    // --- gravity ---
    this.vel.y -= PLAYER.gravity * dt;
    this.vel.y = Math.max(this.vel.y, -30);
    this.fallSpeed = this.vel.y;

    // --- integrate + step-up + collide with tangential velocity clipping ---
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const activeH = (this.crouching || this.sliding) ? PLAYER.crouchHeight : PLAYER.height;
    const stepped = tryStepUp(this.pos, this.vel, boxes, 0.55, PLAYER.radius, activeH);
    if (stepped > 0) this.stepSmooth -= stepped;
    this.stepSmooth = damp(this.stepSmooth, 0, 22, dt);

    this.pos.y += this.vel.y * dt;
    const wasGrounded = this.grounded;
    this.grounded = collide(this.pos, boxes, PLAYER.radius, activeH, this.vel);
    if (this.grounded) {
      if (!wasGrounded && this.fallSpeed < -5.5) {
        this.landDip = Math.min(0.32, -this.fallSpeed * 0.018);
        if (this.onLand) this.onLand(-this.fallSpeed);
      }
      if (this.vel.y < 0) this.vel.y = 0;
    }

    // --- footsteps ---
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && !this.sliding && hSpeed > 1.5) {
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

    // --- smooth crouch eyeHeight & ADS blend ---
    const targetEye = (this.crouching || this.sliding) ? PLAYER.crouchEye : PLAYER.eye;
    this.eyeHeight = damp(this.eyeHeight, targetEye, 16, dt);

    const adsTarget = (this.adsHeld && !this.sprinting && !this.sliding) ? 1 : 0;
    const adsRate = this.weaponScoped ? 12 : 15;
    this.ads = damp(this.ads, adsTarget, adsRate, dt);

    // --- camera ---
    this.updateCamera(dt, hSpeed);
    this.mouseDX = 0; this.mouseDY = 0;
  }

  updateCamera(dt, hSpeed) {
    let targetFov = this.settings.fov;
    if (this.sprinting) targetFov += 5;
    if (this.sliding) targetFov += 8.5;
    targetFov -= this.ads * (this.settings.fov - this.settings.fov / (this.adsZoom || 1.3));
    this.fov = damp(this.fov, targetFov, 13, dt);
    this.camera.fov = horizontalToVerticalFov(this.fov, this.camera.aspect || 16 / 9);
    this.camera.updateProjectionMatrix();

    // bob (damped strongly while ADS / scoped)
    const speedNorm = Math.min(1, hSpeed / 8);
    if (this.grounded && !this.sliding && hSpeed > 0.5) this.bobPhase += dt * (6 + speedNorm * 6);
    const bobAmp = (this.bobEnabled && this.grounded && !this.sliding)
      ? speedNorm * (this.crouching ? 0.35 : 1) * (1 - this.ads * 0.78)
      : 0;
    const bobY = Math.sin(this.bobPhase * 2) * 0.028 * bobAmp;
    const bobX = Math.cos(this.bobPhase) * 0.02 * bobAmp;

    this.landDip = damp(this.landDip, 0, 10, dt);
    this.recoilPitch = damp(this.recoilPitch, 0, 11, dt);
    this.recoilYaw = damp(this.recoilYaw, 0, 12, dt);

    // strafe + slide tilt
    const localX = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
    const lean = clamp((this.sliding ? -0.045 : -localX * 0.0055) * (1 - this.ads * 0.85), -0.055, 0.055);

    const eye = new THREE.Vector3(
      this.pos.x + bobX * Math.cos(this.yaw),
      this.pos.y + this.eyeHeight + this.stepSmooth + bobY - this.landDip,
      this.pos.z - bobX * Math.sin(this.yaw),
    );
    this.camera.position.copy(eye);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + this.recoilYaw;
    this.camera.rotation.x = this.pitch + this.recoilPitch;
    this.camera.rotation.z = lean;
  }

  addRecoilKick(amount, yawAmount = 0) {
    this.recoilPitch += amount * 0.012;
    this.recoilYaw += yawAmount;
  }

  eyePos() {
    return new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
  }
  aimDir() {
    const p = this.pitch + this.recoilPitch * 0.5;
    const y = this.yaw + this.recoilYaw * 0.5;
    return new THREE.Vector3(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
  }
  speed2D() { return Math.hypot(this.vel.x, this.vel.z); }
}
