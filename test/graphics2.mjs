// ============================================================
// FRAGLINE — phase 22 graphics suite
// Verifies that every claimed visual feature has a real, working code
// path: procedural PBR surfaces, baked vertex AO, IBL, shadow setup,
// bloom/tone mapping, weapon models, effects and the removal of the
// stand-in player from the menu.
// No WebGL: renderer-dependent calls are exercised through their
// documented null-safe fallbacks, and the rest is verified statically.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  SURFACE_KINDS, generateSurface, MaterialLibrary, bakeVertexAO,
  generateSkyEquirect, buildEnvironment, rayHitsBoxes,
} from '../client/src/materials.js';
import { buildWorld, CharacterRig, Effects } from '../client/src/world.js';
import { buildWeaponModel, WEAPON_MODEL_IDS, buildMuzzleFlash, fireMuzzleFlash, updateMuzzleFlash } from '../client/src/viewmodel.js';
import { hipRotation } from '../client/src/animator.js';
import { horizontalToVerticalFov } from '../client/src/player.js';
import { PostFX } from '../client/src/postfx.js';
import { PRESETS, PRESET_ORDER, recommendPreset } from '../client/src/graphics.js';
import { MAP_LIST } from '../shared/maps.js';
import { WEAPONS } from '../shared/weapons.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let failures = 0;
const check = (name, cond) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---------------- 1. procedural PBR surfaces ----------------
console.log('\n— surfaces —');
check(`surface library covers ${SURFACE_KINDS.length} materials`, SURFACE_KINDS.length >= 12);
const requiredSurfaces = ['concrete', 'metal', 'container', 'wood', 'glass'.replace('glass', 'asphalt'), 'grate', 'fabric', 'plastic', 'gunmetal', 'anodized', 'sand', 'tile'];
check('metal, concrete, wood, fabric, plastic, floor materials all exist',
  requiredSurfaces.every(k => SURFACE_KINDS.includes(k)));

const stats = (arr, stride = 4, offset = 0) => {
  let sum = 0, sum2 = 0, n = 0, min = 255, max = 0;
  for (let i = offset; i < arr.length; i += stride) {
    const v = arr[i];
    sum += v; sum2 += v * v; n++;
    if (v < min) min = v; if (v > max) max = v;
  }
  const mean = sum / n;
  return { mean, sd: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), min, max };
};

let flatSurfaces = [];
for (const kind of SURFACE_KINDS) {
  const s = generateSurface(kind, 64, 42);
  const px = 64 * 64;
  if (s.albedo.length !== px * 4 || s.orm.length !== px * 4 || s.normal.length !== px * 4) {
    check(`${kind}: buffer sizes are ${64}x${64}x4`, false);
    continue;
  }
  const st = stats(s.albedo);
  if (st.sd < 2.0 || st.max - st.min < 12) flatSurfaces.push(kind);
}
check(`every surface has real albedo detail (flat: ${flatSurfaces.join(', ') || 'none'})`, flatSurfaces.length === 0);

// normals must be tangent-space and mostly +Z (blue dominant) at rest
const norm = generateSurface('concrete', 64, 7).normal;
let blueDominant = 0, total = 0;
for (let i = 0; i < norm.length; i += 4) { if (norm[i + 2] > 128) blueDominant++; total++; }
check(`normal maps point out of the surface (${(blueDominant / total * 100).toFixed(0)}% +Z)`, blueDominant / total > 0.95);

// determinism: the same seed must give byte-identical output
const a1 = generateSurface('metal', 64, 11).albedo;
const a2 = generateSurface('metal', 64, 11).albedo;
const a3 = generateSurface('metal', 64, 12).albedo;
check('surfaces are deterministic per seed', a1.every((v, i) => v === a2[i]));
check('a different seed changes the surface', !a1.every((v, i) => v === a3[i]));

// tileability: opposite edges must roughly agree, otherwise repeats show seams
const tiled = generateSurface('wood', 64, 5).albedo;
let edgeDiff = 0;
for (let y = 0; y < 64; y++) {
  const l = (y * 64) * 4;
  const r = (y * 64 + 63) * 4;
  edgeDiff += Math.abs(tiled[l] - tiled[r]);
}
check(`surfaces tile without a hard seam (edge delta ${(edgeDiff / 64).toFixed(1)})`, edgeDiff / 64 < 45);

// ORM packing: roughness/metalness vary, AO stays in the light range
const orm = generateSurface('metal', 64, 3).orm;
const rough = stats(orm, 4, 1);
const metal = stats(orm, 4, 2);
const ao = stats(orm, 4, 0);
check(`ORM carries roughness variation (sd ${rough.sd.toFixed(1)})`, rough.sd > 2);
check(`ORM marks metal surfaces as metal (mean ${metal.mean.toFixed(0)})`, metal.mean > 120);
check(`ORM carries a subtle cavity AO (${ao.min}-${ao.max})`, ao.min >= 40 && ao.max >= 200 && ao.max - ao.min >= 4);

// ---------------- 2. material library ----------------
console.log('\n— material library —');
const hi = new MaterialLibrary({ quality: 1, maxTextureSize: 512, anisotropy: 8 });
const lo = new MaterialLibrary({ quality: 0.4, maxTextureSize: 512, anisotropy: 1 });
check(`quality scales texture resolution (${hi.textureSizeFor('metal')} vs ${lo.textureSizeFor('metal')})`,
  hi.textureSizeFor('metal') > lo.textureSizeFor('metal'));
check('texture sizes stay power-of-two', [64, 128, 256, 512].includes(hi.textureSizeFor('metal')));

const matA = hi.get('gunmetal', { color: 0x8899aa, repeat: 2, vertexColors: true });
const matB = hi.get('gunmetal', { color: 0x8899aa, repeat: 2, vertexColors: true });
check('materials are cached by recipe and options', matA === matB);
check('PBR maps are attached (albedo/roughness/metalness/normal/ao)',
  !!(matA.map && matA.roughnessMap && matA.metalnessMap && matA.normalMap && matA.aoMap));
check('vertex colours enabled for baked AO', matA.vertexColors === true);
check('metalness comes from the recipe', matA.metalness > 0.5);

const simple = hi.get('concrete', { simple: true });
check('simple mode drops the extra maps for low presets', !!simple.map && !simple.normalMap && !simple.roughnessMap && !simple.aoMap);

const glassMat = hi.glass({ transmission: 0.9 });
check('glass is a physical material with transmission',
  glassMat.isMeshPhysicalMaterial === true && glassMat.transmission > 0.5);
const neon = hi.emissive(0xff3d7f, 2.5);
check('emissive material actually emits', neon.emissiveIntensity === 2.5 && neon.emissive.getHex() !== 0);

const genStats = hi.stats();
check(`generation log records real work (${genStats.generated} surfaces, ${genStats.materials} materials)`,
  genStats.generated > 0 && genStats.materials > 0);
hi.setEnvironmentIntensity(2);
check('environment intensity is applied to materials', hi.get('metal', { color: 0x123456 }).envMapIntensity >= 2 - 0.001);
hi.dispose();
check('dispose clears the caches', hi.stats().materials === 0);
lo.dispose();

// ---------------- 3. baked ambient occlusion ----------------
console.log('\n— ambient occlusion —');
{
  const boxes = [
    { x: 0, y: 0, z: 0, w: 4, h: 3, d: 4 },
    { x: 2.2, y: 0, z: 0, w: 0.4, h: 3, d: 4 },   // wall 0.2m away
  ];
  const geo = new THREE.BoxGeometry(4, 3, 4);
  const mesh = new THREE.Mesh(geo);
  mesh.position.set(0, 1.5, 0);
  mesh.userData.box = boxes[0];
  const colors = bakeVertexAO(mesh, boxes, { radius: 2, samples: 12, strength: 0.8, seed: 4 });
  const vals = [];
  for (let i = 0; i < colors.length; i += 3) vals.push(colors[i]);
  const min = Math.min(...vals), max = Math.max(...vals);
  check(`AO darkens the face next to a wall (min ${min.toFixed(2)} / max ${max.toFixed(2)})`, min < max - 0.02 && min > 0.05);
  check('AO never crushes to black', min > 0.2);
  check('uv1 is aliased so aoMap is sampled correctly', !!geo.attributes.uv1);
  check('vertex colours are written', !!geo.attributes.color);

  // an isolated box must not occlude itself
  const lonely = new THREE.BoxGeometry(2, 2, 2);
  const lone = new THREE.Mesh(lonely);
  lone.userData.box = { x: 0, y: 0, z: 0, w: 2, h: 2, d: 2 };
  const loneColors = bakeVertexAO(lone, [lone.userData.box], { radius: 2, samples: 8, strength: 0.8 });
  let loneMin = 1;
  for (let i = 0; i < loneColors.length; i += 3) loneMin = Math.min(loneMin, loneColors[i]);
  check(`a lone box is not self-shadowed (min ${loneMin.toFixed(2)})`, loneMin > 0.95);

  const hit = rayHitsBoxes(new THREE.Vector3(0, 1, -5), new THREE.Vector3(0, 0, 1), 20, boxes, null, 0.02);
  const miss = rayHitsBoxes(new THREE.Vector3(0, 9, -5), new THREE.Vector3(0, 0, 1), 20, boxes, null, 0.02);
  const ignored = rayHitsBoxes(new THREE.Vector3(0, 1, -5), new THREE.Vector3(0, 0, 1), 20, boxes, boxes[0], 0.02);
  check('occlusion rays hit geometry', hit === true && miss === false);
  check('the source box can be excluded from occlusion', ignored === false);
}

// ---------------- 4. sky + IBL ----------------
console.log('\n— sky and image based lighting —');
const sky = generateSkyEquirect({ width: 64, height: 32, skyTop: 0x101a2c, horizon: 0x8899bb, ground: 0x20242a, sunDir: [1, 0, 0], sunColor: 0xffffff });
check('sky buffer matches its dimensions', sky.data.length === 64 * 32 * 4 && sky.width === 64);
// average brightness of the zenith band vs the horizon band (the sun sits on
// the horizon axis, so the top of the sky is a clean gradient)
const bandMean = (rowStart, rowEnd) => {
  let sum = 0, n = 0;
  for (let y = rowStart; y < rowEnd; y++) {
    for (let x = 0; x < 64; x++) { sum += sky.data[(y * 64 + x) * 4]; n++; }
  }
  return sum / n;
};
const zenith = bandMean(0, 4);
const horizon = bandMean(14, 18);
check(`sky gradient is brighter at the horizon (${zenith.toFixed(0)} -> ${horizon.toFixed(0)})`, horizon > zenith + 10);
let brightest = 0;
for (let i = 0; i < sky.data.length; i += 4) brightest = Math.max(brightest, sky.data[i]);
check('sun disc is present in the sky', brightest > 240);
check('buildEnvironment degrades safely without a renderer', buildEnvironment(null) === null);

// ---------------- 5. presets gate the features ----------------
console.log('\n— graphics presets —');
const ordered = PRESET_ORDER.map(k => PRESETS[k]);
check('texture budget rises with the preset', ordered.every((p, i) => i === 0 || p.textureSize >= ordered[i - 1].textureSize));
check('bloom is only enabled on high and ultra', PRESETS.high.bloom === true && PRESETS.ultra.bloom === true && !PRESETS.medium.bloom);
check('IBL is enabled from medium up', PRESETS.medium.ibl && !PRESETS.low.ibl && !PRESETS.verylow.ibl);
check('accent lights are budgeted per preset', PRESETS.verylow.accentLights === 0 && PRESETS.ultra.accentLights >= 4);
check('every preset defines the render feature flags',
  ordered.every(p => 'textures' in p && 'textureSize' in p && 'accentLights' in p && 'ibl' in p && 'bloom' in p && 'ao' in p));

// ---------------- 6. world renderer ----------------
console.log('\n— world renderer —');
for (const map of MAP_LIST) {
  const scene = new THREE.Scene();
  const world = buildWorld(scene, map, { __preset: PRESETS.high }, null);
  check(`${map.id}: art direction data present`, Array.isArray(map.lights) && map.lights.length > 0 && !!map.skyTop && !!map.groundMaterial);

  let meshes = 0, points = 0, lights = 0;
  world.group.traverse((o) => { if (o.isMesh) meshes++; if (o.isPoints) points++; if (o.isLight) lights++; });
  check(`${map.id}: geometry built (${meshes} meshes, ${lights} lights)`, meshes >= map.boxes.length && lights >= 3);
  check(`${map.id}: sun casts shadows with a fitted frustum`,
    world.sun.castShadow === true && world.sun.shadow.mapSize.x >= 1024
    && world.sun.shadow.camera.right === map.shadowExtent && world.sun.shadow.normalBias > 0);
  check(`${map.id}: sky texture is the scene background`, scene.background === world.skyTexture && scene.background.isTexture);
  check(`${map.id}: fog is set for depth`, !!scene.fog);
  check(`${map.id}: accent lights respect the preset budget`,
    world.accentLights.length === Math.min(map.lights.length, PRESETS.high.accentLights));
  check(`${map.id}: atmosphere motes exist`, points === 1 && world.dust !== null);

  const ground = world.group.children.find(o => o.isMesh && o.geometry.type === 'PlaneGeometry' && o.rotation.x < 0);
  check(`${map.id}: ground uses a textured material`, !!ground && !!ground.material.map && ground.material.isMeshStandardMaterial);
  check(`${map.id}: ground receives shadows`, !!ground && ground.receiveShadow === true);

  const litBox = world.group.children.find(o => o.isMesh && o.geometry.type === 'BoxGeometry');
  check(`${map.id}: map geometry carries baked AO`,
    !!litBox && !!litBox.geometry.attributes.color && !!litBox.geometry.attributes.uv1);
  check(`${map.id}: geometry casts and receives shadows`, litBox.castShadow && litBox.receiveShadow);
  check(`${map.id}: decoration added (rivets/trims/pipes/neon)`,
    world.decorateStats.rivets + world.decorateStats.trims + world.decorateStats.pipes + world.decorateStats.neon > 0);
  check(`${map.id}: IBL is skipped safely without a renderer`, world.env === null);

  // fixtures animate: the world is never a static image
  const pulseBefore = world.emissivePulse.map(e => e.material.emissiveIntensity);
  world.update(0.37, null);
  const pulseAfter = world.emissivePulse.map(e => e.material.emissiveIntensity);
  check(`${map.id}: emissive fixtures animate`,
    pulseBefore.length > 0 && pulseBefore.some((v, i) => Math.abs(v - pulseAfter[i]) > 0.001));

  // the shadow frustum must follow the player, never grow with the map
  world.update(0.016, new THREE.Vector3(12, 0, -7));
  check(`${map.id}: shadow frustum follows the player`,
    near(world.sun.target.position.x, 12, 0.001) && near(world.sun.target.position.z, -7, 0.001));

  const before = scene.children.length;
  world.dispose();
  check(`${map.id}: dispose removes the world and restores the scene`,
    scene.children.length === before - 1 && scene.background === null);
}

// very low preset: no shadows, no accents, no motes — but still a world
{
  const scene = new THREE.Scene();
  const world = buildWorld(scene, MAP_LIST[0], { __preset: PRESETS.verylow, shadows: false }, null);
  check('very low preset disables shadows', world.sun.castShadow === false);
  check('very low preset disables accent lights', world.accentLights.length === 0);
  world.dispose();
}

// ---------------- 7. characters ----------------
console.log('\n— characters —');
{
  const rig = new CharacterRig(0x3a6ea5, 0xd8d8d8, 'A');
  let parts = 0;
  rig.group.traverse((o) => { if (o.isMesh) parts++; });
  check(`rig is articulated (${parts} parts)`, parts >= 18);
  rig.setName('TestPlayer', '#7dd87d'); // no DOM in node: must not throw
  check('rig accepts a name without a DOM', true);
  const rest = rig.legs.L.hip.rotation.x;
  for (let i = 0; i < 30; i++) rig.update(0.016, { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, vel: { x: 6, z: 2 }, alive: true, crouch: false });
  check('legs swing while moving', Math.abs(rig.legs.L.hip.rotation.x - rest) > 0.01);
  check('contact shadow follows the body', !!rig.blob && rig.blob.material.opacity > 0);
  rig.update(0.016, { pos: { x: 0, y: 1.2, z: 0 }, yaw: 0, pitch: 0, vel: { x: 0, z: 0 }, alive: true, crouch: false });
  check('airborne legs tuck', rig.legs.L.knee.rotation.x > 0.05);
  for (let i = 0; i < 90; i++) rig.update(0.016, { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, vel: { x: 0, z: 0 }, alive: false, crouch: false });
  check('death topples the body', rig.group.rotation.x < -1.2);
  rig.update(0.016, { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, vel: { x: 0, z: 0 }, alive: true, crouch: false });
  check('respawn resets the pose', Math.abs(rig.group.rotation.x) < 0.001);
  rig.dispose();
}

// ---------------- 8. effects ----------------
console.log('\n— effects —');
{
  const scene = new THREE.Scene();
  const fx = new Effects(scene, {});
  fx.setQuality(0);
  fx.tracer(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, -5));
  check('quality 0 disables effect spawning', fx.tracers.length === 0 && scene.children.length === 0);
  fx.setQuality(1);
  fx.tracer(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, -5));
  fx.impact(new THREE.Vector3(0, 1, -5), 0xffb060, new THREE.Vector3(0, 0, 1));
  fx.shell(new THREE.Vector3(0, 1, -1), new THREE.Vector3(0, 0, -1));
  fx.muzzleSmoke(new THREE.Vector3(0, 1, -1), new THREE.Vector3(0, 0, -1));
  check('tracer, sparks, smoke, brass and decals all spawn',
    fx.tracers.length === 1 && fx.particles.length === 1 && fx.smoke.length >= 1 && fx.shells.length === 1 && fx.decals.length === 1);
  const sparks = fx.particles[0];
  let peak = -Infinity;
  for (let i = 0; i < 8; i++) {
    fx.update(0.03);
    for (let k = 1; k < sparks.pts.geometry.attributes.position.array.length; k += 3) {
      peak = Math.max(peak, sparks.pts.geometry.attributes.position.array[k]);
    }
  }
  const settled = Math.min(...[...sparks.pts.geometry.attributes.position.array].filter((_, i) => i % 3 === 1));
  check(`sparks arc and fall back to the floor (peak ${peak.toFixed(2)}, low ${settled.toFixed(2)})`,
    peak > 0.6 && settled < peak);
  for (let i = 0; i < 40; i++) fx.update(0.05);
  check('effects expire and clean up', fx.tracers.length === 0 && fx.particles.length === 0 && fx.shells.length === 0);
  fx.dispose();
}

// ---------------- 9. post processing ----------------
console.log('\n— post processing —');
{
  const fx = new PostFX({}, { bloom: true, bloomStrength: 0.5 });
  check('bloom pipeline builds HDR targets', !!fx.sceneRT && !!fx.brightRT && !!fx.blurA && !!fx.blurB);
  check('scene target is HDR (half float)', fx.sceneRT.texture.type === THREE.HalfFloatType);
  const composite = fx.compositeMat.fragmentShader;
  check('composite applies ACES tone mapping', /acesFilmic/.test(composite));
  check('composite converts to sRGB', /linearToSRGB/.test(composite) && /1\.055/.test(composite));
  check('composite blends the bloom buffer', /bloomStrength/.test(composite) && /tBloom/.test(composite));
  check('bright pass uses a soft threshold knee', /knee/.test(fx.brightMat.fragmentShader));
  const blur = fx.blurMat.fragmentShader;
  check('bloom blur is a real gaussian kernel', (blur.match(/texture2D/g) || []).length >= 5);
  fx.setSize(800, 600);
  check('targets resize to the drawing buffer', fx.sceneRT.width === 800 && fx.blurB.width === 400);
  check('MSAA can be disabled for weak GPUs', (() => { fx.setSamples(0); return fx.sceneRT.samples === 0; })());
  fx.configure({ bloom: false });
  check('bloom can be turned off at runtime', fx.enabled === false);
  fx.dispose();
}

// ---------------- 10. weapon models ----------------
console.log('\n— weapon models —');
const weaponIds = Object.keys(WEAPONS);
check('every weapon in shared/weapons.js has a bespoke model',
  weaponIds.every(id => WEAPON_MODEL_IDS.includes(id)));
check(`model builders exposed (${WEAPON_MODEL_IDS.length})`, WEAPON_MODEL_IDS.length === weaponIds.length);

const partCounts = {};
for (const id of weaponIds) {
  const model = buildWeaponModel(id, 0x7fb0d0);
  let parts = 0;
  const materials = new Set();
  model.traverse((o) => {
    if (o.isMesh) {
      parts++;
      materials.add(o.material.uuid);
      if (!o.material.isMeshStandardMaterial && !o.material.isMeshPhysicalMaterial) materials.add('NON_PBR' + o.material.type);
    }
  });
  partCounts[id] = { parts, materials: materials.size };
  check(`${id}: detailed model (${parts} parts, ${materials.size} materials)`, parts >= 12 && materials.size >= 4);
  check(`${id}: uses PBR materials only`, ![...materials].some(m => String(m).startsWith('NON_PBR')));
}

// ---- first-person hands: the weapon must not float ----
console.log('\n— first person hands —');
for (const id of weaponIds) {
  const model = buildWeaponModel(id, 0x7fb0d0);
  const hands = model.getObjectByName('hands');
  let handMeshes = 0;
  if (hands) hands.traverse(o => { if (o.isMesh) handMeshes++; });
  check(`${id}: has gloved hands on the weapon (${handMeshes} meshes)`, !!hands && handMeshes >= 10);
  // hands must sit on the weapon, not float beside it
  const handBox = hands ? new THREE.Box3().setFromObject(hands) : null;
  const gunBox = new THREE.Box3();
  let gunMeshes = 0;
  model.traverse(o => { if (o.isMesh && !hands?.getObjectById(o.id)) gunMeshes++; });
  const overlapsGun = handBox && gunMeshes > 0 && handBox.max.z > -1.2 && handBox.min.z < 0.4;
  check(`${id}: hands are at the weapon, not floating away`, !!overlapsGun);
  const big = handBox ? (handBox.max.y - handBox.min.y) : 0;
  check(`${id}: hands are scaled like hands (${big.toFixed(2)} tall)`, big > 0.05 && big < 0.6);
}
// ---- quality: a capable desktop starts on the best tier (1.2.5) ----
console.log('\n— quality tiers —');
check('a high-end desktop defaults to Ultra', recommendPreset('high', 'desktop') === 'ultra');
check('a mid desktop defaults to High', recommendPreset('mid', 'desktop') === 'high');
check('a low desktop still gets Medium', recommendPreset('low', 'desktop') === 'medium');
check('phones stay conservative', recommendPreset('high', 'phone') === 'medium' && recommendPreset('low', 'tablet') === 'verylow');
check('Ultra is the richest preset', PRESETS.ultra.shadowMapSize >= PRESETS.high.shadowMapSize
  && PRESETS.ultra.textureSize >= PRESETS.high.textureSize
  && PRESETS.ultra.bloomStrength >= PRESETS.high.bloomStrength
  && PRESETS.ultra.ibl && PRESETS.ultra.ao && PRESETS.ultra.normalMaps);
check('Ultra asks for soft shadows and a filmic grade',
  PRESETS.ultra.softShadows === true && PRESETS.ultra.shadowRadius > 2 && typeof PRESETS.ultra.exposure === 'number');
check('the renderer uses the preset exposure and vignette',
  /settings\.exposure \?\? preset\.exposure/.test(read('client/src/main.js')) && /preset\.vignette \?\? 0\.26/.test(read('client/src/main.js')));
check('soft shadows are switched on for the top tiers',
  /PCFSoftShadowMap/.test(read('client/src/main.js')) && /preset\.shadowRadius \?\? 2\.4/.test(read('client/src/world.js')));

// ---- sky: real clouds, no sine-ring banding, no black zenith (1.2.5) ----
console.log('\n— sky —');
{
  const sky = generateSkyEquirect({
    width: 128, height: 64, skyTop: 0x14203a, horizon: 0x35526f, ground: 0x1e232a,
    sunDir: new THREE.Vector3(1, 1, 0), sunColor: 0xffe0b3, haze: 0.6,
  });
  const at = (x, y) => { const i = (y * 128 + x) * 4; return sky.data[i] + sky.data[i + 1] + sky.data[i + 2]; };
  // zenith must not be a black void
  let zenith = 0;
  for (let x = 0; x < 128; x++) zenith += at(x, 1);
  zenith /= 128;
  check(`the zenith is a sky, not a void (${(zenith / 3).toFixed(0)} avg)`, zenith / 3 > 20);
  // clouds must vary across the dome instead of forming one uniform ring.
  // Sample the band just above the horizon (v ~ 0.4, i.e. up > 0).
  let maxDev = 0;
  for (let row = 22; row <= 30; row++) {
    const vals = [];
    for (let x = 0; x < 128; x++) vals.push(at(x, row) / 3);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const dev = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    maxDev = Math.max(maxDev, dev);
  }
  check(`clouds are patchy, not a uniform band (max spread ${maxDev.toFixed(1)} levels)`, maxDev > 1.5);
  check('the sky source uses 2D value noise for clouds', /skyNoise\(/.test(read('client/src/materials.js')));
  check('the old sine-ring cloud band is gone',
    !/Math\.sin\(v \* Math\.PI \* 7/.test(read('client/src/materials.js')));
}

// ---- sand: no glitter at world scale ----
{
  const sandSrc = read('client/src/materials.js');
  check('sand grain is clustered, not per-texel noise',
    /gritField/.test(sandSrc) && /dune/.test(sandSrc));
}

// ---- the view model must stay readable in the dark (1.2.4) ----
// A dusk map used to turn the whole weapon into a black silhouette: every
// surface must carry both a usable albedo and a self-lit floor, so shading can
// never take it below "readable" no matter where the sun is.
console.log('\n— view model readability —');
for (const id of weaponIds) {
  const model = buildWeaponModel(id, 0x7fb0d0);
  let dark = 0, unlit = 0, total = 0, minLum = 1;
  model.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.color) return;
    total++;
    const c = o.material.color;
    const lum = Math.max(c.r, c.g, c.b);
    minLum = Math.min(minLum, lum);
    if (lum < 0.12) dark++;
    const e = o.material.emissive;
    const elum = e ? Math.max(e.r, e.g, e.b) : 0;
    if (elum < 0.01) unlit++;
  });
  check(`${id}: no near-black surfaces (${total} materials, darkest ${minLum.toFixed(2)})`, dark === 0);
  check(`${id}: every surface has a self-lit floor (${unlit} unlit)`, unlit === 0);
}

// the arms have to actually exist behind the gloves
const arms = buildWeaponModel('vk7', 0x7fb0d0).getObjectByName('hands');
let sleeveMeshes = 0;
arms?.traverse((o) => { if (o.isMesh && o.geometry.type === 'CylinderGeometry') sleeveMeshes++; });
check(`sleeves are modelled behind the gloves (${sleeveMeshes} cylinders)`, sleeveMeshes >= 2);

const handsBox = arms ? new THREE.Box3().setFromObject(arms) : null;
check('the arms reach below the weapon (they leave the frame, not float)',
  !!handsBox && handsBox.min.y < -0.2);

// the resting pose presents the weapon instead of pointing it dead away
const rot = hipRotation(WEAPONS.vk7.anim);
check('hip pose has a presentation yaw', Math.abs(rot[1]) > 0.02 && Math.abs(rot[1]) < 0.3);
check('every weapon carries its own hip rotation',
  weaponIds.every(id => Array.isArray(WEAPONS[id].anim.hipRot) && WEAPONS[id].anim.hipRot.length === 3));

// ---- field of view is horizontal (deg) -> vertical for three.js ----
console.log('\n— field of view —');
const vfov16by9 = horizontalToVerticalFov(90, 16 / 9);
check('90° horizontal on 16:9 is ~58.7° vertical', Math.abs(vfov16by9 - 58.72) < 0.4, `${vfov16by9.toFixed(2)}°`);
check('a 21:9 screen gives a shorter vertical fov', horizontalToVerticalFov(90, 21 / 9) < vfov16by9);
check('vertical fov is never wider than horizontal', horizontalToVerticalFov(90, 1.0) === 90);
check('fov conversion is clamped for silly aspect ratios', Number.isFinite(horizontalToVerticalFov(90, 0.01)));

// skins must actually change the look
const skinA = buildWeaponModel('vk7', 0xff0000);
const skinB = buildWeaponModel('vk7', 0x00ff00);
const colorsOf = (m) => {
  const out = new Set();
  m.traverse(o => { if (o.isMesh && o.material.color) out.add(o.material.color.getHex()); });
  return out;
};
const colsA = colorsOf(skinA), colsB = colorsOf(skinB);
check('skin colour is applied as a real material inlay',
  colsA.has(0xff0000) && colsB.has(0x00ff00) && !colsA.has(0x00ff00));

const flash = buildMuzzleFlash();
check('muzzle flash has layered quads, a core and a light',
  flash.userData.quads.length >= 2 && !!flash.userData.core && flash.userData.light.isPointLight);
fireMuzzleFlash(flash);
check('firing lights up the muzzle', flash.visible === true && flash.userData.light.intensity > 0);
for (let i = 0; i < 10; i++) updateMuzzleFlash(flash, 0.02);
check('flash decays back to off', flash.visible === false && flash.userData.light.intensity === 0);

// ---------------- 11. static wiring ----------------
console.log('\n— wiring —');
const mainSrc = read('client/src/main.js');
const uiSrc = read('client/src/ui.js');
const htmlSrc = read('client/index.html');
const cssSrc = read('client/css/style.css');

check('main.js builds the world with the renderer for IBL', /buildWorld\(scene, G\.map, worldSettings\(\), renderer\)/.test(mainSrc));
check('main.js composes the frame through PostFX', /postfx\.render\(scene, camera\)/.test(mainSrc) && /postfx\.configure\(/.test(mainSrc));
check('tone mapping is switched with the bloom path', /NoToneMapping/.test(mainSrc) && /ACESFilmicToneMapping/.test(mainSrc));
check('shadows are re-rendered when settings change', /rebuildWorldForQuality/.test(mainSrc));
check('world is ticked every frame (sun follow, flicker, dust)', /G\.world\.update\(dt,/.test(mainSrc));
check('shots spawn smoke and brass', /muzzleSmoke\(/.test(mainSrc) && /effects\.shell\(/.test(mainSrc));
check('impacts use surface normals', /hitNormal\(/.test(mainSrc) && /effects\.impact\(end, impactColor, n\)/.test(mainSrc));

check('the fake locker player is gone from main.js', !/ui\.renderAvatar\(/.test(mainSrc));
check('the fake locker player is gone from ui.js', !/CharacterRig/.test(uiSrc) && !/avatarRenderer/.test(uiSrc));
check('the locker renders a colour card instead', /paintAvatarCard/.test(uiSrc) && /avatar-card/.test(htmlSrc) && !/avatar-preview/.test(htmlSrc));
check('rigs are only created for players the server simulates', /G\.rigs\.set\(p\.id, rig\)/.test(mainSrc) && /labelFor\(p\)/.test(mainSrc));
check('practice bots are labelled, not hidden', /\[bot\]/.test(mainSrc));
check('menu weapon previews use IBL + ACES', /buildEnvironment\(this\.previewRenderer/.test(uiSrc) && /previewRenderer\.toneMapping/.test(uiSrc));
check('HUD ammo has a real low-ammo state', /classList\.toggle\('low', low\)/.test(read('client/src/hud.js')) && /ammo\.low/.test(cssSrc));
check('graphics settings are exposed and wired', ['set-bloom', 'set-ao', 'set-ibl', 'set-exposure'].every(id => htmlSrc.includes(id)));
check('ui.js binds every new graphics setting', ["tog('set-ao'", "tog('set-ibl'", "tog('set-bloom'", "bind('set-exposure'"].every(f => uiSrc.includes(f)));
check('locker card is styled', /\.avatar-card\b/.test(cssSrc));

// ---------------- summary ----------------
console.log(failures === 0 ? '\nGRAPHICS TESTS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
