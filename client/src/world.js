// ============================================================
// FRAGLINE — world rendering
// Lighting: sky-derived image-based ambient (PMREM), a shadow-casting
// sun fitted around the player, hemisphere fill, and art-directed accent
// lights per map. Surfaces are procedural PBR (see materials.js) with
// baked vertex ambient occlusion.
// Characters: articulated capsule rigs with procedural locomotion,
// aim, crouch, jump and death poses, plus contact shadows.
// ============================================================
import * as THREE from 'three';
import {
  MaterialLibrary, bakeVertexAO, buildEnvironment, generateSkyEquirect,
  dataTexture, mulberry32,
} from './materials.js';

// ---------------- shared helpers ----------------
function radialAlphaTexture(size = 64, power = 2.2) {
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c) / c;
      const a = Math.max(0, 1 - d);
      const v = Math.pow(a, power);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(v * 255);
    }
  }
  return dataTexture(data, size, { srgb: false });
}

// The map palette was authored for the old flat renderer; used directly as a
// PBR albedo multiplier it crushes everything to black after tone mapping.
// Lift each colour to a workable albedo while keeping its hue.
function liftColor(hex, targetLinear = 0.36) {
  const c = new THREE.Color(hex);
  const max = Math.max(c.r, c.g, c.b);
  if (max < 1e-4) return hex;
  const k = max < targetLinear ? targetLinear / max : 1;
  c.multiplyScalar(k);
  return c.getHex();
}

function ensureUv1(geo) {
  if (geo.attributes.uv && !geo.attributes.uv1) geo.setAttribute('uv1', geo.attributes.uv);
  return geo;
}

// ---------------- map building ----------------
const TAG_RECIPE = {
  metal: 'metal',
  container: 'container',
  crate: 'crate',
  wood: 'crate',
  concrete: 'concrete',
  wall: 'wall',
  solid: 'wall',
  sand: 'sand',
  tile: 'tile',
  grate: 'grate',
};

/**
 * Build a map into the scene.
 * @returns {{group, sun, hemi, ambient, env, materials, decorateStats, dispose, followSun}}
 */
export function buildWorld(scene, map, settings = {}, renderer = null) {
  const group = new THREE.Group();
  const preset = settings.__preset || { shadowMapSize: 2048, anisotropy: 4, textures: 1 };
  const quality = preset.textures ?? 1;
  const anisotropy = Math.min(8, Math.max(1, preset.anisotropy ?? 4));

  // --- sky + image based lighting ---
  const skyOpts = {
    skyTop: map.skyTop ?? map.sky,
    horizon: map.skyHorizon ?? map.fog?.[0] ?? map.sky,
    ground: map.skyGround ?? map.ground,
    sunDir: map.sun?.pos ? new THREE.Vector3(...map.sun.pos) : new THREE.Vector3(1, 1, 0),
    sunColor: map.sun?.color ?? 0xffffff,
    haze: map.theme === 'desert' ? 0.75 : 0.45,
    width: 256,
    height: 128,
  };
  const sky = generateSkyEquirect(skyOpts);
  const skyTex = new THREE.DataTexture(sky.data, sky.width, sky.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  skyTex.mapping = THREE.EquirectangularReflectionMapping;
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.minFilter = THREE.LinearFilter;
  skyTex.magFilter = THREE.LinearFilter;
  skyTex.needsUpdate = true;

  scene.background = skyTex;
  scene.backgroundIntensity = map.skyIntensity ?? 1.15;

  // IBL: real reflections and ambient from the same sky
  const env = renderer && settings.ibl !== false ? buildEnvironment(renderer, skyOpts) : null;
  // metals need *something* to reflect; without PMREM the raw sky still works
  scene.environment = env ? env.texture : (settings.ibl === false ? null : skyTex);

  // fog matches the horizon so geometry dissolves into the sky
  const fogNear = (map.fog?.[1] ?? 40) * (map.fogScale ?? 1);
  const fogFar = (map.fog?.[2] ?? 140) * (map.fogScale ?? 1);
  if (map.fogStyle === 'exponential') {
    scene.fog = new THREE.FogExp2(map.fog?.[0] ?? map.sky, 1 / Math.max(20, fogFar * 0.55));
  } else {
    scene.fog = new THREE.Fog(map.fog?.[0] ?? map.sky, fogNear, fogFar);
  }

  const materials = new MaterialLibrary({
    quality,
    anisotropy,
    maxTextureSize: preset.textureSize ?? 256,
    envIntensity: settings.envIntensity ?? 1.35,
  });

  // --- lights ---
  const hemi = new THREE.HemisphereLight(
    map.hemiSky ?? map.sky, map.hemiGround ?? map.ground ?? 0x20242a,
    (map.ambientIntensity ?? 0.55) * 1.5 * (settings.ambientScale ?? 1),
  );
  group.add(hemi);

  const ambient = new THREE.AmbientLight(map.ambient ?? 0x404a58, (map.ambientLift ?? 0.12) * 2.2 * (settings.ambientScale ?? 1));
  group.add(ambient);

  const shadowsOn = settings.shadows !== false;
  const sun = new THREE.DirectionalLight(map.sun?.color ?? 0xffffff, (map.sun?.intensity ?? 1.6) * 1.5);
  const sunPos = new THREE.Vector3(...(map.sun?.pos ?? [40, 60, 20]));
  sun.position.copy(sunPos);
  sun.castShadow = shadowsOn;
  const shadowSize = preset.shadowMapSize ?? 1024;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  // a tight frustum around the action gives crisp contact shadows
  const half = map.shadowExtent ?? 34;
  sun.shadow.camera.left = -half;
  sun.shadow.camera.right = half;
  sun.shadow.camera.top = half;
  sun.shadow.camera.bottom = -half;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  // changing the ortho bounds needs a projection rebuild before the first frame
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.045;
  // top tiers get a softer penumbra (read from the preset), low tiers stay cheap
  sun.shadow.radius = preset.shadowRadius ?? 2.4;
  sun.target.position.set(0, 0, 0);
  group.add(sun);
  group.add(sun.target);

  // cheap bounce light from the opposite side: fills the faces the sun
  // cannot see so walls never crush to black
  const fill = new THREE.DirectionalLight(map.fillColor ?? map.hemiSky ?? 0x8fa8c8, (map.fillIntensity ?? 0.5) * (settings.ambientScale ?? 1));
  fill.position.set(-sunPos.x, Math.max(12, sunPos.y * 0.45), -sunPos.z);
  fill.castShadow = false;
  fill.target.position.set(0, 0, 0);
  group.add(fill);
  group.add(fill.target);

  // art-directed accent lights (map data): furnaces, lamps, neon
  const accentLights = [];
  const lightBudget = preset.accentLights ?? 2;
  for (const L of (map.lights || []).slice(0, Math.max(0, lightBudget))) {
    const light = L.type === 'spot'
      ? new THREE.SpotLight(L.color, L.intensity ?? 8, L.distance ?? 24, L.angle ?? Math.PI / 5, 0.45, L.decay ?? 1.6)
      : new THREE.PointLight(L.color, L.intensity ?? 8, L.distance ?? 24, L.decay ?? 1.8);
    light.position.set(...L.pos);
    if (L.type === 'spot') {
      light.target.position.set(...(L.target || [L.pos[0], 0, L.pos[2]]));
      group.add(light.target);
    }
    light.castShadow = false;   // one shadow caster keeps the frame budget
    group.add(light);
    accentLights.push({ light, base: L.intensity ?? 8, flicker: L.flicker ?? 0, phase: Math.random() * 10 });
  }

  // --- ground ---
  const groundRecipe = map.groundMaterial || (map.theme === 'desert' ? 'sand' : map.theme === 'vertical' ? 'tile' : 'asphalt');
  const groundSize = map.bounds * 2 + 60;
  // one texture tile every few metres, never a stretched single UV
  const groundRepeat = Math.max(1, Math.round(groundSize / (map.groundTile ?? 6)));
  const groundMat = materials.get(groundRecipe, { color: liftColor(map.ground, 0.3), repeat: groundRepeat, seed: 3 });
  const groundGeo = ensureUv1(new THREE.PlaneGeometry(groundSize, groundSize, 1, 1));
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = shadowsOn;
  group.add(ground);

  // subtle large-scale stains break up the tiling
  const decalMat = materials.get('asphalt', { color: 0x1c1f24, repeat: 3, seed: 9, transparent: true, opacity: 0.5, ao: false });
  decalMat.polygonOffset = true;
  decalMat.polygonOffsetFactor = -2;
  for (let i = 0; i < 6; i++) {
    const r = mulberry32(100 + i);
    const size = 8 + r() * 16;
    const stain = new THREE.Mesh(ensureUv1(new THREE.PlaneGeometry(size, size)), decalMat);
    stain.rotation.x = -Math.PI / 2;
    stain.rotation.z = r() * Math.PI;
    stain.position.set((r() - 0.5) * map.bounds * 1.6, 0.012 + i * 0.001, (r() - 0.5) * map.bounds * 1.6);
    stain.receiveShadow = false;
    group.add(stain);
  }

  // --- geometry: collision boxes become detailed architectural masses ---
  const matCache = new Map();
  const materialFor = (tag, color, extent) => {
    if (tag === 'glass') return materials.glass({ color, transmission: 0.9 });
    const recipe = TAG_RECIPE[tag] || 'wall';
    // repeat follows the largest face so texels stay square
    const repeats = Math.min(8, Math.max(1, Math.round(extent / 3)));
    const lifted = liftColor(color);
    const key = `${recipe}|${lifted}|${repeats}`;
    if (!matCache.has(key)) {
      matCache.set(key, materials.get(recipe, { color: lifted, repeat: repeats, vertexColors: true }));
    }
    return matCache.get(key);
  };

  const meshes = [];
  const boxes = map.boxes || [];
  const aoOn = settings.ambientOcclusion !== false && quality > 0.3;
  for (const b of boxes) {
    const extent = Math.max(b.w, b.h, b.d);
    const geo = ensureUv1(new THREE.BoxGeometry(b.w, b.h, b.d));
    const mat = materialFor(b.t, b.c, extent);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(b.x, b.y + b.h / 2, b.z);
    mesh.castShadow = shadowsOn;
    mesh.receiveShadow = shadowsOn;
    mesh.userData.box = b;
    group.add(mesh);
    meshes.push(mesh);
  }

  // baked ambient occlusion (real hemisphere ray test against the map AABBs)
  if (aoOn) {
    for (const mesh of meshes) {
      bakeVertexAO(mesh, boxes, {
        radius: map.aoRadius ?? 1.8,
        samples: quality > 0.7 ? 10 : 6,
        strength: 0.7,
        seed: 17,
      });
    }
  }

  // --- decoration (non-colliding detail, instanced for performance) ---
  const decorateStats = { rivets: 0, trims: 0, pipes: 0, neon: 0, lamps: 0, decals: 0 };
  const emissivePulse = [];   // { material, base, phase } — animated in update()
  if (quality > 0.25) {
    const detail = quality > 0.7 ? 1 : 0.55;
    const rivetGeo = new THREE.SphereGeometry(0.055, 6, 4);
    const rivetMat = materials.get('metal', { color: 0x8a929a, repeat: 1, vertexColors: false });
    const rivetPoints = [];
    // edges trims on big metal masses read as structural frames (instanced)
    const trimMat = materials.get('metal', { color: 0x6d757d, repeat: 1, vertexColors: false });
    const trimMatrices = [];
    for (const b of boxes) {
      const isFrame = b.t === 'metal' || b.t === 'container' || b.h >= 3;
      if (!isFrame) continue;
      if (b.w > 8 && b.d > 8) {
        // rivets along the top edge of large masses
        const step = 1.1;
        const count = Math.floor(Math.min(b.w, b.d) / step);
        for (let i = 0; i < count; i++) {
          if (Math.random() > detail) continue;
          const t = (i / count - 0.5);
          rivetPoints.push([b.x + t * b.w, b.y + b.h - 0.12, b.z - b.d / 2 - 0.05]);
          rivetPoints.push([b.x + t * b.w, b.y + b.h - 0.12, b.z + b.d / 2 + 0.05]);
        }
      }
      if (b.h >= 2.4 && Math.min(b.w, b.d) <= 3 && Math.max(b.w, b.d) >= 2) {
        // cap trim on pillars
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(b.x, b.y + b.h - 0.07, b.z),
          new THREE.Quaternion(),
          new THREE.Vector3(b.w + 0.16, 0.14, b.d + 0.16),
        );
        trimMatrices.push(m);
        decorateStats.trims++;
      }
    }
    if (rivetPoints.length) {
      const inst = new THREE.InstancedMesh(rivetGeo, rivetMat, rivetPoints.length);
      const m = new THREE.Matrix4();
      rivetPoints.forEach((p, i) => { m.makeTranslation(p[0], p[1], p[2]); inst.setMatrixAt(i, m); });
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = false;
      group.add(inst);
      decorateStats.rivets = rivetPoints.length;
    }
    if (trimMatrices.length) {
      const trimGeo = ensureUv1(new THREE.BoxGeometry(1, 1, 1));
      const trimInst = new THREE.InstancedMesh(trimGeo, trimMat, trimMatrices.length);
      trimMatrices.forEach((m, i) => trimInst.setMatrixAt(i, m));
      trimInst.instanceMatrix.needsUpdate = true;
      trimInst.castShadow = shadowsOn;
      group.add(trimInst);
    }

    // catwalk under-structure: pipes and support struts
    if (map.theme !== 'desert') {
      const pipeMat = materials.get('metal', { color: 0x525a63, repeat: 1, vertexColors: false });
      const pipeGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 8);
      for (const b of boxes) {
        if (b.h > 0.3 && b.h < 0.9 && Math.max(b.w, b.d) > 8) {
          // a catwalk slab: hang pipes beneath it
          const along = b.w > b.d ? 'x' : 'z';
          const len = along === 'x' ? b.w : b.d;
          const pipe = new THREE.Mesh(pipeGeo, pipeMat);
          pipe.scale.y = len * 0.92;
          pipe.rotation.z = along === 'x' ? Math.PI / 2 : 0;
          if (along === 'z') pipe.rotation.x = Math.PI / 2;
          pipe.position.set(b.x + (along === 'x' ? 0 : 0.5), b.y - 0.22, b.z + (along === 'x' ? 0.5 : 0));
          pipe.castShadow = false;
          group.add(pipe);
          decorateStats.pipes++;
        }
      }
    }

    // emissive neon / lamp fixtures from map data
    for (const L of (map.lights || [])) {
      if (L.fixture === false) continue;
      const color = L.color ?? 0x66d9ff;
      const intensity = L.emissiveIntensity ?? 2.4;
      const mat = materials.emissive(color, intensity);
      const neon = new THREE.Mesh(
        ensureUv1(new THREE.BoxGeometry(L.fixtureSize?.[0] ?? 1.6, L.fixtureSize?.[1] ?? 0.12, L.fixtureSize?.[2] ?? 0.12)),
        mat,
      );
      neon.position.set(L.pos[0], L.pos[1] + 0.25, L.pos[2]);
      neon.castShadow = false;
      group.add(neon);
      decorateStats.neon++;
      // one pulse entry per unique material (fixtures share cached materials)
      if (!emissivePulse.some(e => e.material === mat)) {
        emissivePulse.push({ material: mat, base: mat.emissiveIntensity, phase: Math.random() * Math.PI * 2 });
      }
    }
  }

  // --- atmosphere: floating dust motes catch the light ---
  let dust = null;
  if (quality > 0.4 && settings.particles !== false) {
    const count = Math.round(180 * quality);
    const positions = new Float32Array(count * 3);
    const r = mulberry32(5);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (r() - 0.5) * map.bounds * 1.4;
      positions[i * 3 + 1] = 0.4 + r() * 6;
      positions[i * 3 + 2] = (r() - 0.5) * map.bounds * 1.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.045,
      map: radialAlphaTexture(32, 2.6),
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: map.dustColor ?? 0xffe6c0,
      sizeAttenuation: true,
    });
    dust = new THREE.Points(geo, mat);
    dust.frustumCulled = false;
    group.add(dust);
  }

  scene.add(group);

  let t = 0;
  return {
    group,
    sun,
    fill,
    hemi,
    ambient,
    env,
    materials,
    accentLights,
    decorateStats,
    emissivePulse,
    dust,
    skyTexture: skyTex,
    /** Keep the shadow frustum centred on the player, and flicker fire lights. */
    update(dt, focus) {
      t += dt;
      if (focus && shadowsOn) {
        // move sun + target together so the light direction never changes
        sun.position.set(focus.x + sunPos.x, sunPos.y, focus.z + sunPos.z);
        sun.target.position.set(focus.x, 0, focus.z);
        sun.target.updateMatrixWorld();
        fill.position.set(focus.x - sunPos.x, Math.max(12, sunPos.y * 0.45), focus.z - sunPos.z);
        fill.target.position.set(focus.x, 0, focus.z);
        fill.target.updateMatrixWorld();
      }
      for (const a of accentLights) {
        if (!a.flicker) continue;
        const n = Math.sin(t * 11 + a.phase) * 0.5 + Math.sin(t * 23.7 + a.phase * 2) * 0.5;
        a.light.intensity = a.base * (1 + n * a.flicker);
      }
      // neon / lamp fixtures breathe slowly so the world is never static
      for (const e of emissivePulse) {
        e.material.emissiveIntensity = e.base * (0.86 + 0.14 * Math.sin(t * 1.7 + e.phase));
      }
      if (dust) {
        dust.rotation.y = t * 0.01;
        dust.position.y = Math.sin(t * 0.3) * 0.15;
      }
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && o.material !== materials.get) {
          // library materials are shared and disposed together below
        }
      });
      materials.dispose();
      env?.dispose?.();
      skyTex.dispose();
      scene.remove(group);
      if (scene.background === skyTex) scene.background = null;
      if (scene.environment === env?.texture) scene.environment = null;
    },
  };
}

// ---------------- character rig ----------------
// Articulated capsule humanoid: pelvis, chest, head, two-segment arms and
// legs. Everything is procedural — no skinned meshes, no animation files.
export class CharacterRig {
  constructor(avatarColor = 0x3a6ea5, accentColor = 0xd8d8d8, team = 'A', opts = {}) {
    this.group = new THREE.Group();
    this.team = team;
    this.isBot = opts.isBot === true;
    this.target = null;
    this.walkPhase = Math.random() * Math.PI * 2;
    this.dead = false;
    this.deathT = 0;
    this.aimPitch = 0;
    this.shootRecoil = 0;
    this.sprintBlend = 0;
    this.airBlend = 0;
    this.hit = 0;
    this.blobOpacity = opts.blobShadow === false ? 0 : 0.45;

    const suit = new THREE.MeshStandardMaterial({ color: avatarColor, roughness: 0.78, metalness: 0.08 });
    const accent = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.55, metalness: 0.15 });
    const gear = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.62, metalness: 0.35 });
    const visor = new THREE.MeshStandardMaterial({
      color: 0x0b1016, roughness: 0.18, metalness: 0.9,
      emissive: new THREE.Color(accentColor), emissiveIntensity: 0.55,
    });
    this.materials = { suit, accent, gear, visor };
    this.baseSuitColor = new THREE.Color(avatarColor);

    const capsule = (r, len, mat) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
    const boxPart = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);

    // pelvis + chest
    this.pelvis = new THREE.Group();
    this.pelvis.position.y = 0.92;
    this.pelvis.add(capsule(0.16, 0.1, suit));
    this.group.add(this.pelvis);

    this.chest = new THREE.Group();
    this.chest.position.y = 0.22;
    this.pelvis.add(this.chest);
    const chestMesh = capsule(0.19, 0.26, suit);
    chestMesh.scale.set(1.08, 1, 0.78);
    this.chest.add(chestMesh);
    // plate carrier + team stripe
    const vest = boxPart(0.34, 0.3, 0.2, gear);
    vest.position.set(0, 0.04, -0.02);
    this.chest.add(vest);
    const stripe = boxPart(0.36, 0.045, 0.21, accent);
    stripe.position.set(0, 0.14, -0.02);
    this.chest.add(stripe);
    // shoulder pads
    for (const s of [-1, 1]) {
      const pad = boxPart(0.12, 0.1, 0.18, gear);
      pad.position.set(s * 0.21, 0.16, 0);
      this.chest.add(pad);
    }
    // backpack
    const pack = boxPart(0.24, 0.26, 0.12, gear);
    pack.position.set(0, 0.03, -0.16);
    this.chest.add(pack);

    // head + visor
    this.head = new THREE.Group();
    this.head.position.y = 0.38;
    this.chest.add(this.head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), suit);
    skull.scale.set(1, 1.06, 1.02);
    this.head.add(skull);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), gear);
    helmet.position.y = 0.012;
    this.head.add(helmet);
    const visorMesh = boxPart(0.15, 0.055, 0.03, visor);
    visorMesh.position.set(0, 0.01, 0.108);
    this.head.add(visorMesh);

    // arms: shoulder -> elbow -> hand
    this.arms = {};
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? -1 : 1;
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.2, 0.15, 0);
      const upper = capsule(0.058, 0.16, suit);
      upper.position.y = -0.12;
      shoulder.add(upper);
      const elbow = new THREE.Group();
      elbow.position.y = -0.24;
      shoulder.add(elbow);
      const fore = capsule(0.052, 0.15, gear);
      fore.position.y = -0.11;
      elbow.add(fore);
      const hand = boxPart(0.075, 0.09, 0.07, gear);
      hand.position.y = -0.22;
      elbow.add(hand);
      this.chest.add(shoulder);
      this.arms[side] = { shoulder, elbow, hand };
    }

    // weapon in the right hand (silhouette matched by weapon category)
    this.gunGroup = new THREE.Group();
    this.gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, 0.42), gear);
    this.gunBody.position.set(0, -0.06, 0.16);
    this.gunGroup.add(this.gunBody);
    this.gunMag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.05), gear);
    this.gunMag.position.set(0, -0.14, 0.1);
    this.gunGroup.add(this.gunMag);
    this.arms.R.elbow.add(this.gunGroup);
    this.weaponType = '';

    // legs: hip -> knee -> foot
    this.legs = {};
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? -1 : 1;
      const hip = new THREE.Group();
      hip.position.set(s * 0.1, 0, 0);
      const thigh = capsule(0.075, 0.2, suit);
      thigh.position.y = -0.15;
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.y = -0.32;
      hip.add(knee);
      const shin = capsule(0.065, 0.2, gear);
      shin.position.y = -0.16;
      knee.add(shin);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.22), gear);
      boot.position.set(0, -0.32, 0.03);
      knee.add(boot);
      this.pelvis.add(hip);
      this.legs[side] = { hip, knee, boot };
    }

    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });

    // contact shadow: a soft blob that keeps the character grounded
    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: radialAlphaTexture(64, 1.9), transparent: true, opacity: this.blobOpacity,
        depthWrite: false, color: 0x000000,
      }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = 0.02;
    this.blob.renderOrder = 1;
    this.group.add(this.blob);

    this.nameSprite = null;
    this.group.visible = true;
  }

  setName(name, color) {
    this.nameText = name;
    this.nameColor = color;
    if (this.nameSprite) {
      this.group.remove(this.nameSprite);
      this.nameSprite.material.map?.dispose();
      this.nameSprite.material.dispose();
    }
    try {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, 16, 256, 34);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 5;
      ctx.strokeText(name, 128, 33);
      ctx.fillStyle = color;
      ctx.fillText(name, 128, 33);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.nameSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      this.nameSprite.scale.set(1.35, 0.34, 1);
      this.nameSprite.position.y = 2.3;
      this.group.add(this.nameSprite);
    } catch { /* canvas unavailable: the rig still renders */ }
  }

  setAvatarColor(color, accent) {
    this.materials.suit.color.set(color);
    if (accent !== undefined) this.materials.accent.color.set(accent);
  }

  hitFlash() { this.hit = 0.18; }

  setWeaponType(id) {
    if (this.weaponType === id) return;
    this.weaponType = id;
    if (!this.gunBody || !this.gunMag) return;
    if (id === 'longbow' || id === 'spectre') {
      this.gunBody.scale.set(1, 1, 1.55);
      this.gunBody.position.z = 0.28;
      this.gunMag.scale.set(1, 0.85, 1.1);
    } else if (id === 'warden') {
      this.gunBody.scale.set(1.35, 1.25, 1.35);
      this.gunBody.position.z = 0.24;
      this.gunMag.scale.set(2.2, 1.0, 1.8);
    } else if (id === 'p9' || id === 'hornet' || id === 'atlas') {
      this.gunBody.scale.set(0.78, 0.78, 0.55);
      this.gunBody.position.z = 0.08;
      this.gunMag.scale.set(0.8, 0.65, 0.8);
    } else if (id === 'knife' || id === 'talon') {
      this.gunBody.scale.set(0.4, 0.45, 0.48);
      this.gunBody.position.z = 0.06;
      this.gunMag.visible = false;
      return;
    } else {
      this.gunBody.scale.set(1, 1, 1);
      this.gunBody.position.z = 0.16;
      this.gunMag.scale.set(1, 1, 1);
    }
    this.gunMag.visible = true;
  }

  triggerShoot() {
    this.shootRecoil = 1;
  }

  update(dt, state) {
    const speed = Math.hypot(state.vel?.x || 0, state.vel?.z || 0);
    const speedNorm = Math.min(1, speed / 7);
    if (state.weapon) this.setWeaponType(state.weapon);

    // ---- death: topple onto the ground with a settle ----
    if (!state.alive) {
      this.dead = true;
      this.deathT = Math.min(1, this.deathT + dt * 1.9);
      const k = this.deathT * this.deathT;
      this.group.rotation.x = -k * Math.PI * 0.5;
      this.group.position.y = state.pos.y + k * 0.16;
      this.pelvis.position.y = 0.92 - k * 0.34;
      this.arms.L.shoulder.rotation.x = -k * 1.6;
      this.arms.R.shoulder.rotation.x = -k * 1.2;
      this.legs.L.hip.rotation.x = k * 0.5;
      this.legs.R.hip.rotation.x = -k * 0.3;
      if (this.nameSprite) this.nameSprite.visible = false;
      if (this.blob) this.blob.material.opacity = this.blobOpacity * (1 - k * 0.4);
      return;
    }
    if (this.dead) {
      this.dead = false; this.deathT = 0;
      this.group.rotation.x = 0;
      this.pelvis.position.y = 0.92;
      if (this.nameSprite) this.nameSprite.visible = true;
      if (this.blob) this.blob.material.opacity = this.blobOpacity;
    }

    this.group.position.set(state.pos.x, state.pos.y, state.pos.z);
    // shortest-path angular damping: instant network yaw updates used to snap
    const yawDelta = Math.atan2(
      Math.sin(state.yaw - this.group.rotation.y),
      Math.cos(state.yaw - this.group.rotation.y),
    );
    this.group.rotation.y += yawDelta * (1 - Math.exp(-16 * dt));

    // ---- gait & airborne smooth blends ----
    const moving = speedNorm > 0.05;
    this.gait = THREE.MathUtils.damp(this.gait ?? 0, moving ? 1 : 0, 10, dt);
    this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, speed > 7.2 && !state.crouch ? 1 : 0, 8, dt);
    this.airBlend = THREE.MathUtils.damp(this.airBlend, state.pos.y > 0.12 ? Math.min(1, (state.pos.y - 0.12) * 1.6 + 0.35) : 0, 14, dt);

    this.walkPhase += dt * (3.2 + speedNorm * 9) * (0.35 + this.gait * 0.65);
    const stride = Math.sin(this.walkPhase);
    const strideOff = Math.sin(this.walkPhase + Math.PI);
    const legAmp = 0.62 * speedNorm * (0.4 + this.gait * 0.6);

    const groundHipL = stride * legAmp;
    const groundHipR = strideOff * legAmp;
    const groundKneeL = Math.max(0, -stride) * 0.85 * speedNorm * this.gait;
    const groundKneeR = Math.max(0, -strideOff) * 0.85 * speedNorm * this.gait;

    const air = this.airBlend;
    this.legs.L.hip.rotation.x = THREE.MathUtils.lerp(groundHipL, -0.5, air);
    this.legs.R.hip.rotation.x = THREE.MathUtils.lerp(groundHipR, 0.35, air);
    this.legs.L.knee.rotation.x = THREE.MathUtils.lerp(groundKneeL, 0.9, air);
    this.legs.R.knee.rotation.x = THREE.MathUtils.lerp(groundKneeR, 0.35, air);
    this.legs.L.boot.rotation.x = -this.legs.L.knee.rotation.x * 0.5;
    this.legs.R.boot.rotation.x = -this.legs.R.knee.rotation.x * 0.5;

    // torso counter-rotation + sprint lean + vertical bob
    this.chest.rotation.y = Math.sin(this.walkPhase) * 0.09 * speedNorm * this.gait;
    this.pelvis.position.y = 0.92 + Math.abs(Math.cos(this.walkPhase)) * 0.03 * speedNorm * this.gait;

    // crouch shortens the legs smoothly
    const crouch = state.crouch ? 1 : 0;
    this.crouchBlend = THREE.MathUtils.damp(this.crouchBlend ?? 0, crouch, 12, dt);
    const c = this.crouchBlend;
    this.pelvis.position.y -= c * 0.3;
    this.legs.L.hip.rotation.x -= c * 0.55;
    this.legs.R.hip.rotation.x -= c * 0.55;
    this.legs.L.knee.rotation.x += c * 1.1;
    this.legs.R.knee.rotation.x += c * 1.1;
    this.chest.rotation.x = c * 0.18 + this.sprintBlend * 0.14;

    // ---- aim + smooth weapon recoil kick ----
    this.shootRecoil = THREE.MathUtils.damp(this.shootRecoil, 0, 16, dt);
    const kick = this.shootRecoil * 0.24;
    this.aimPitch = THREE.MathUtils.damp(this.aimPitch, state.pitch || 0, 14, dt);
    this.head.rotation.x = -this.aimPitch * 0.45 - kick * 0.2;
    this.chest.rotation.x += -this.aimPitch * 0.12;
    this.arms.R.shoulder.rotation.x = -1.15 + this.aimPitch * 0.75 - kick;
    this.arms.R.shoulder.rotation.z = -0.25;
    this.arms.R.elbow.rotation.x = 0.75 - kick * 0.5;
    this.arms.L.shoulder.rotation.x = -1.25 + this.aimPitch * 0.8 - kick * 0.9;
    this.arms.L.shoulder.rotation.z = 0.42;
    this.arms.L.elbow.rotation.x = 1.0 - kick * 0.4;

    // hit feedback
    if (this.hit > 0) {
      this.hit = Math.max(0, this.hit - dt);
      const f = this.hit / 0.18;
      this.materials.suit.emissive.setRGB(f * 0.5, 0, 0);
    } else {
      this.materials.suit.emissive.setRGB(0, 0, 0);
    }

    // contact shadow follows the ground, not the jump
    if (this.blob) {
      this.blob.position.y = 0.02 - state.pos.y;
      const airFade = Math.max(0, 1 - state.pos.y * 0.6);
      this.blob.material.opacity = this.blobOpacity * airFade;
      this.blob.scale.setScalar(1 + state.pos.y * 0.18);
    }
  }

  dispose() {
    this.group.traverse((o) => { o.geometry?.dispose?.(); });
    for (const m of Object.values(this.materials)) m.dispose();
    this.nameSprite?.material?.map?.dispose?.();
    this.nameSprite?.material?.dispose?.();
  }
}

// ---------------- effects ----------------
// Pooled shared geometries & materials: zero GPU buffer churn during combat.
export class Effects {
  constructor(scene, settings = {}) {
    this.scene = scene;
    this.quality = 1;
    this.enabled = settings.particles !== false;
    this.tracers = [];
    this.particles = [];
    this.smoke = [];
    this.decals = [];
    this.shells = [];
    this._tracerPool = [];
    this._shellPool = [];
    this._smokePool = [];
    this.maxDecals = settings.maxDecals ?? 48;

    this.sparkTex = radialAlphaTexture(32, 1.6);
    this.smokeTex = radialAlphaTexture(64, 1.1);
    this.tracerGeo = new THREE.BoxGeometry(0.024, 0.024, 1);
    this.tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd9a0, transparent: true, opacity: 0.92,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.sparkMat = new THREE.PointsMaterial({
      color: 0xffc67a, size: 0.075, map: this.sparkTex, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    this.decalGeo = new THREE.PlaneGeometry(0.22, 0.22);
    this.decalMat = new THREE.MeshBasicMaterial({
      color: 0x1a1512, transparent: true, opacity: 0.55, depthWrite: false,
      map: this.smokeTex, polygonOffset: true, polygonOffsetFactor: -4,
    });
    this.shellGeo = new THREE.BoxGeometry(0.014, 0.014, 0.03);
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.35 });
  }

  setQuality(q) {
    this.quality = Math.max(0, Math.min(1, q));
    this.enabled = this.quality > 0;
    this.maxDecals = Math.round(48 * this.quality);
  }

  // fast thin tracer reusing shared unit geometry + pooled meshes
  tracer(from, to, color = 0xffd9a0, width = 1) {
    if (!this.enabled) return;
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.2) return;
    let mesh = this._tracerPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat.clone());
    }
    mesh.material.color.set(color);
    mesh.material.opacity = 0.92;
    mesh.scale.set(width, width, len);
    mesh.position.copy(from).addScaledVector(dir, 0.5);
    mesh.lookAt(to);
    mesh.visible = true;
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.065 });
  }

  impact(pos, color = 0xffb060, normal = null) {
    if (!this.enabled) return;

    // sparks
    const n = Math.max(3, Math.round(14 * this.quality));
    const positions = new Float32Array(n * 3);
    const vels = [];
    for (let i = 0; i < n; i++) {
      positions[i * 3] = pos.x; positions[i * 3 + 1] = pos.y; positions[i * 3 + 2] = pos.z;
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 4.5,
        Math.random() * 4,
        (Math.random() - 0.5) * 4.5,
      );
      if (normal) v.addScaledVector(normal, 2.6);
      vels.push(v);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = this.sparkMat.clone();
    mat.color.set(color);
    const pts = new THREE.Points(geo, mat);
    this.scene.add(pts);
    this.particles.push({ pts, vels, life: 0.4, max: 0.4 });

    // pooled smoke puff
    if (this.quality > 0.4) {
      let puff = this._smokePool.pop();
      if (!puff) {
        puff = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.smokeTex, color: 0x8d8d8d, transparent: true, opacity: 0.35,
          depthWrite: false, blending: THREE.NormalBlending,
        }));
      }
      puff.material.color.set(0x8d8d8d);
      puff.material.opacity = 0.35;
      puff.position.copy(pos).addScaledVector(normal || new THREE.Vector3(0, 1, 0), 0.08);
      puff.scale.setScalar(0.25);
      this.scene.add(puff);
      this.smoke.push({ puff, life: 0.55, max: 0.55 });
    }

    // bullet hole decal, oriented to the surface
    if (this.quality > 0.5 && this.decals.length < this.maxDecals) {
      const decal = new THREE.Mesh(this.decalGeo, this.decalMat);
      decal.position.copy(pos).addScaledVector(normal || new THREE.Vector3(0, 1, 0), 0.012);
      if (normal) {
        decal.lookAt(pos.clone().add(normal));
      } else {
        decal.rotation.x = -Math.PI / 2;
      }
      this.scene.add(decal);
      this.decals.push({ decal, life: 12 });
      while (this.decals.length > this.maxDecals) {
        const old = this.decals.shift();
        this.scene.remove(old.decal);
      }
    }
  }

  // ejected brass from the weapon, pooled
  shell(pos, dir) {
    if (!this.enabled || this.quality < 0.4) return;
    let mesh = this._shellPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    }
    mesh.position.copy(pos);
    mesh.rotation.set(0, 0, 0);
    this.scene.add(mesh);
    this.shells.push({
      mesh, life: 1.1,
      vel: new THREE.Vector3(dir.x + (Math.random() - 0.5) * 1.5, 1.6 + Math.random(), dir.z + (Math.random() - 0.5) * 1.5),
      spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
    });
  }

  // muzzle smoke that drifts up from the barrel
  muzzleSmoke(pos, dir) {
    if (!this.enabled || this.quality < 0.5) return;
    let puff = this._smokePool.pop();
    if (!puff) {
      puff = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.smokeTex, color: 0xb9b2a6, transparent: true, opacity: 0.22, depthWrite: false,
      }));
    }
    puff.material.color.set(0xb9b2a6);
    puff.material.opacity = 0.22;
    puff.position.copy(pos);
    puff.scale.setScalar(0.18);
    this.scene.add(puff);
    this.smoke.push({ puff, life: 0.7, max: 0.7, drift: dir.clone().multiplyScalar(0.6) });
  }

  update(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / 0.065) * 0.92;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        if (this._tracerPool.length < 32) this._tracerPool.push(t.mesh);
        else t.mesh.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      const pos = p.pts.geometry.attributes.position;
      for (let j = 0; j < p.vels.length; j++) {
        p.vels[j].y -= 11 * dt;
        pos.array[j * 3] += p.vels[j].x * dt;
        pos.array[j * 3 + 1] += p.vels[j].y * dt;
        pos.array[j * 3 + 2] += p.vels[j].z * dt;
        if (pos.array[j * 3 + 1] < 0.02) {          // sparks bounce off the floor
          pos.array[j * 3 + 1] = 0.02;
          p.vels[j].y *= -0.35;
          p.vels[j].x *= 0.7; p.vels[j].z *= 0.7;
        }
      }
      pos.needsUpdate = true;
      p.pts.material.opacity = Math.max(0, p.life / p.max);
      if (p.life <= 0) {
        this.scene.remove(p.pts);
        p.pts.geometry.dispose();
        p.pts.material.dispose();
        this.particles.splice(i, 1);
      }
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.life -= dt;
      const k = 1 - s.life / s.max;
      s.puff.scale.setScalar(0.2 + k * 0.9);
      s.puff.material.opacity = Math.max(0, (1 - k) * 0.35);
      s.puff.position.y += dt * 0.35;
      if (s.drift) s.puff.position.addScaledVector(s.drift, dt);
      if (s.life <= 0) {
        this.scene.remove(s.puff);
        if (this._smokePool.length < 32) this._smokePool.push(s.puff);
        else s.puff.material.dispose();
        this.smoke.splice(i, 1);
      }
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      if (s.mesh.position.y < 0.02) {
        s.mesh.position.y = 0.02;
        s.vel.set(s.vel.x * 0.5, Math.abs(s.vel.y) * 0.3, s.vel.z * 0.5);
        s.spin.multiplyScalar(0.5);
      }
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        if (this._shellPool.length < 32) this._shellPool.push(s.mesh);
        this.shells.splice(i, 1);
      }
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.decal);
        this.decals.splice(i, 1);
      }
    }
  }

  dispose() {
    for (const t of this.tracers) { this.scene.remove(t.mesh); t.mesh.material.dispose(); }
    for (const m of this._tracerPool) { m.material.dispose(); }
    for (const p of this.particles) { this.scene.remove(p.pts); p.pts.geometry.dispose(); p.pts.material.dispose(); }
    for (const s of this.smoke) { this.scene.remove(s.puff); s.puff.material.dispose(); }
    for (const p of this._smokePool) { p.material.dispose(); }
    for (const s of this.shells) this.scene.remove(s.mesh);
    for (const d of this.decals) this.scene.remove(d.decal);
    this.tracers = []; this.particles = []; this.smoke = []; this.shells = []; this.decals = [];
    this._tracerPool = []; this._smokePool = []; this._shellPool = [];
    this.sparkTex.dispose(); this.smokeTex.dispose();
    this.tracerGeo.dispose(); this.tracerMat.dispose(); this.sparkMat.dispose(); this.decalMat.dispose();
    this.shellMat.dispose(); this.decalGeo.dispose(); this.shellGeo.dispose();
  }
}
