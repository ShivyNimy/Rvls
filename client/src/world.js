// ============================================================
// FRAGLINE — world rendering: maps, characters, effects
// Character rigs are articulated low-poly humanoids with
// procedural locomotion/aim/death animation.
// ============================================================
import * as THREE from 'three';

// ---------------- map building ----------------
export function buildWorld(scene, map, settings) {
  const group = new THREE.Group();
  scene.background = new THREE.Color(map.sky);
  scene.fog = new THREE.Fog(map.fog[0], map.fog[1], map.fog[2]);

  const hemi = new THREE.HemisphereLight(map.ambient, 0x1a1a1a, map.ambientIntensity);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(map.sun.color, map.sun.intensity);
  sun.position.set(...map.sun.pos);
  sun.castShadow = settings.shadows;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -80; sun.shadow.camera.right = 80;
  sun.shadow.camera.top = 80; sun.shadow.camera.bottom = -80;
  group.add(sun);
  group.add(sun.target);

  // ground
  const groundMat = new THREE.MeshStandardMaterial({ color: map.ground, roughness: 0.95, metalness: 0 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(map.bounds * 2 + 40, map.bounds * 2 + 40), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  // ground detail grid
  const grid = new THREE.GridHelper(map.bounds * 2, 28, map.groundDetail, map.groundDetail);
  grid.position.y = 0.02;
  grid.material.transparent = true; grid.material.opacity = 0.35;
  group.add(grid);

  // boxes
  const matCache = new Map();
  const getMat = (color, tag) => {
    const key = color + tag;
    if (!matCache.has(key)) {
      const rough = tag === 'metal' || tag === 'container' ? 0.5 : 0.85;
      const metal = tag === 'metal' || tag === 'container' ? 0.5 : 0.05;
      matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
    }
    return matCache.get(key);
  };
  for (const b of map.boxes) {
    const geo = new THREE.BoxGeometry(b.w, b.h, b.d);
    const mesh = new THREE.Mesh(geo, getMat(b.c, b.t));
    mesh.position.set(b.x, b.y + b.h / 2, b.z);
    mesh.castShadow = settings.shadows;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  scene.add(group);
  return { group, sun };
}

// ---------------- character rig ----------------
export class CharacterRig {
  constructor(avatarColor, accentColor, team) {
    this.group = new THREE.Group();
    this.team = team;      // used for friendly/enemy name colouring
    this.target = null;    // latest server snapshot for this player
    this.walkPhase = Math.random() * 10;
    this.dead = false;
    this.deathT = 0;
    const bodyMat = new THREE.MeshStandardMaterial({ color: avatarColor, roughness: 0.7 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.6 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.8 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.6 });

    const mk = (w, h, d, m, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      return mesh;
    };
    // torso
    this.torso = mk(0.5, 0.62, 0.28, bodyMat, 0, 1.15, 0);
    this.group.add(this.torso);
    // team stripe
    this.group.add(mk(0.52, 0.1, 0.3, accentMat, 0, 1.32, 0));
    // head
    this.head = mk(0.26, 0.28, 0.26, skinMat, 0, 1.62, 0);
    this.group.add(this.head);
    this.group.add(mk(0.28, 0.08, 0.28, darkMat, 0, 1.78, 0)); // helmet
    // arms (pivot at shoulder)
    this.armL = new THREE.Group(); this.armL.position.set(-0.32, 1.42, 0);
    this.armL.add(mk(0.13, 0.55, 0.13, bodyMat, 0, -0.24, 0));
    this.armR = new THREE.Group(); this.armR.position.set(0.32, 1.42, 0);
    this.armR.add(mk(0.13, 0.55, 0.13, bodyMat, 0, -0.24, 0));
    // gun in right hand
    this.gun = mk(0.05, 0.07, 0.5, darkMat, 0, -0.5, -0.2);
    this.armR.add(this.gun);
    this.group.add(this.armL, this.armR);
    // legs (pivot at hip)
    this.legL = new THREE.Group(); this.legL.position.set(-0.14, 0.85, 0);
    this.legL.add(mk(0.17, 0.8, 0.17, darkMat, 0, -0.4, 0));
    this.legR = new THREE.Group(); this.legR.position.set(0.14, 0.85, 0);
    this.legR.add(mk(0.17, 0.8, 0.17, darkMat, 0, -0.4, 0));
    this.group.add(this.legL, this.legR);
    // name sprite
    this.nameSprite = null;
    this.group.visible = true;
  }

  setName(name, color) {
    this.nameText = name;
    this.nameColor = color;
    if (this.nameSprite) { this.group.remove(this.nameSprite); this.nameSprite.material.map.dispose(); }
    const c = document.createElement('canvas'); c.width = 256; c.height = 48;
    const ctx = c.getContext('2d');
    ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 4;
    ctx.strokeText(name, 128, 34); ctx.fillText(name, 128, 34);
    const tex = new THREE.CanvasTexture(c);
    this.nameSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    this.nameSprite.scale.set(1.6, 0.3, 1);
    this.nameSprite.position.y = 2.15;
    this.group.add(this.nameSprite);
  }

  update(dt, state) {
    // state: { pos, yaw, pitch, vel, alive, ads, crouch }
    this.group.position.set(state.pos.x, state.pos.y, state.pos.z);
    if (!state.alive) {
      this.dead = true;
      this.deathT = Math.min(1, this.deathT + dt * 2.2);
      const k = this.deathT * this.deathT;
      this.group.rotation.x = -k * Math.PI / 2;
      this.group.position.y = state.pos.y + k * 0.25;
      return;
    }
    if (this.dead) { this.dead = false; this.deathT = 0; this.group.rotation.x = 0; }
    this.group.rotation.y = state.yaw;
    const speed = Math.hypot(state.vel.x, state.vel.z);
    const speedNorm = Math.min(1, speed / 7);
    this.walkPhase += dt * (4 + speedNorm * 8);
    const swing = Math.sin(this.walkPhase) * 0.55 * speedNorm;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.7;
    // right arm aims forward (pitch)
    this.armR.rotation.x = -Math.PI / 2 + state.pitch * 0.8;
    this.armR.rotation.z = 0.15;
    // crouch pose
    const crouchK = state.crouch ? 1 : 0;
    this.group.scale.y = 1 - crouchK * 0.28;
    this.torso.rotation.x = crouchK * 0.25;
    // airborne pose
    if (state.pos.y > 0.1) {
      this.legL.rotation.x = 0.4; this.legR.rotation.x = -0.3;
    }
  }
}

// ---------------- effects ----------------
export class Effects {
  constructor(scene, settings) {
    this.scene = scene;
    this.enabled = settings.particles !== false;
    this.quality = 1; // 0 = off, 0.5/0.8/1 = particle density factor
    this.tracers = [];
    this.particles = [];
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 });
    this.particleMat = new THREE.PointsMaterial({ color: 0xffb060, size: 0.07, transparent: true, opacity: 1 });
  }
  setQuality(q) {
    this.quality = Math.max(0, Math.min(1, q));
    this.enabled = this.quality > 0;
  }
  tracer(from, to) {
    if (!this.enabled) return;
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const line = new THREE.Line(geo, this.tracerMat.clone());
    this.scene.add(line);
    this.tracers.push({ line, life: 0.07 });
  }
  impact(pos, color = 0xffb060) {
    if (!this.enabled) return;
    const n = Math.max(2, Math.round(10 * this.quality));
    const positions = new Float32Array(n * 3);
    const vels = [];
    for (let i = 0; i < n; i++) {
      positions[i * 3] = pos.x; positions[i * 3 + 1] = pos.y; positions[i * 3 + 2] = pos.z;
      vels.push(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = this.particleMat.clone(); mat.color.set(color);
    const pts = new THREE.Points(geo, mat);
    this.scene.add(pts);
    this.particles.push({ pts, vels, life: 0.45 });
  }
  update(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      t.line.material.opacity = Math.max(0, t.life / 0.07) * 0.9;
      if (t.life <= 0) { this.scene.remove(t.line); t.line.geometry.dispose(); t.line.material.dispose(); this.tracers.splice(i, 1); }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      const pos = p.pts.geometry.attributes.position;
      for (let j = 0; j < p.vels.length; j++) {
        p.vels[j].y -= 9 * dt;
        pos.array[j * 3] += p.vels[j].x * dt;
        pos.array[j * 3 + 1] += p.vels[j].y * dt;
        pos.array[j * 3 + 2] += p.vels[j].z * dt;
      }
      pos.needsUpdate = true;
      p.pts.material.opacity = Math.max(0, p.life / 0.45);
      if (p.life <= 0) { this.scene.remove(p.pts); p.pts.geometry.dispose(); p.pts.material.dispose(); this.particles.splice(i, 1); }
    }
  }
}
