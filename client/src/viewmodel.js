// ============================================================
// FRAGLINE — procedural weapon view models
// Every weapon is assembled from primitives into a distinct
// silhouette with real material separation: anodised receiver,
// gunmetal barrel/bolt, polymer furniture, rubber grips, optical
// lenses (zero transmission pass) and a tinted skin inlay.
// ============================================================
import * as THREE from 'three';
import { MaterialLibrary } from './materials.js';

let _lib = null;
function lib() {
  if (!_lib) {
    _lib = new MaterialLibrary({ quality: 1, maxTextureSize: 128, anisotropy: 4, envIntensity: 1.9 });
  }
  return _lib;
}

function lift(hex, targetLinear) {
  const c = new THREE.Color(hex);
  const max = Math.max(c.r, c.g, c.b);
  if (max < 1e-4) return hex;
  return c.multiplyScalar(max < targetLinear ? targetLinear / max : 1).getHex();
}

const mGun = (color) => lib().get('gunmetal', { color: lift(color, 0.30), repeat: 1, ao: false });
const mAno = (color) => lib().get('anodized', { color: lift(color, 0.20), repeat: 1, ao: false });
const mEngraved = (color) => lib().get('engraved', { color: lift(color, 0.46), repeat: 1, ao: false });
const mPoly = (color) => lib().get('plastic', { color: lift(color, 0.16), repeat: 1, ao: false, roughness: 1.25 });
const mRubber = (color = 0x121316) => lib().get('rubber', { color: lift(color, 0.17), repeat: 1, ao: false });
const mWood = (color = 0x6b462c) => lib().get('crate', { color: lift(color, 0.26), repeat: 1, ao: false });
const mBrass = (color = 0xb9954a) => lib().get('gunmetal', { color: lift(color, 0.45), repeat: 1, ao: false, roughness: 0.45 });

// Optical lens with specular clearcoat reflection and ZERO transmission pass
// (avoids Three.js HalfFloat MSAA transmissionRenderTarget re-render FPS drop)
const mLens = (tint = 0x3b8ab0) => new THREE.MeshPhysicalMaterial({
  color: tint,
  metalness: 0.85,
  roughness: 0.04,
  clearcoat: 1.0,
  clearcoatRoughness: 0.03,
  envMapIntensity: 2.4,
  emissive: new THREE.Color(0x0f3c54),
  emissiveIntensity: 0.65,
  transparent: true,
  opacity: 0.84,
});

const STYLE = {
  dark: 0x30353d,
  steel: 0x9aa2ac,
  bright: 0xc6ccd4,
  brass: 0xb9954a,
};

// ---- primitive helpers ----
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  return m;
}
const box = (w, h, d, material, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z);
const cyl = (rTop, rBot, len, material, x, y, z, axis = 'z', seg = 14) => {
  const m = mesh(new THREE.CylinderGeometry(rTop, rBot, len, seg), material, x, y, z);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  return m;
};

function rail(len, material, x = 0, y = 0, zStart = 0, slats = 7) {
  const g = new THREE.Group();
  g.add(box(0.026, 0.008, len, material, x, y, zStart - len / 2));
  for (let i = 0; i < slats; i++) {
    const t = (i + 0.5) / slats;
    g.add(box(0.03, 0.006, len / slats * 0.42, material, x, y + 0.007, zStart - t * len));
  }
  return g;
}

function vents(count, material, dark, x, y, zStart, spacing) {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    g.add(box(0.004, 0.016, 0.026, dark, x + 0.026, y, zStart - i * spacing));
    g.add(box(0.004, 0.016, 0.026, dark, x - 0.026, y, zStart - i * spacing));
  }
  return g;
}

function triggerGroup(materialDark, materialSteel, z = 0.01) {
  const g = new THREE.Group();
  g.add(box(0.03, 0.006, 0.052, materialDark, 0, -0.052, z));
  g.add(box(0.03, 0.03, 0.006, materialDark, 0, -0.038, z - 0.026));
  const t = box(0.008, 0.026, 0.008, materialSteel, 0, -0.042, z + 0.004);
  t.rotation.x = -0.35;
  g.add(t);
  return g;
}

function skinStripe(skinColor, w, h, d, x, y, z) {
  return box(w, h, d, mEngraved(skinColor), x, y, z);
}

// ---------------- weapon builders (14 total) ----------------
function buildVk7(skin) {
  const g = new THREE.Group();
  const ano = mAno(STYLE.dark);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x363b42);
  const rub = mRubber();

  g.add(box(0.056, 0.072, 0.3, ano, 0, 0, -0.1));
  g.add(box(0.05, 0.024, 0.26, ano, 0, 0.048, -0.11));
  g.add(skinStripe(skin, 0.004, 0.013, 0.13, 0.029, 0.012, -0.1));
  g.add(skinStripe(skin, 0.004, 0.013, 0.13, -0.029, 0.012, -0.1));
  for (const z of [-0.2, -0.14, -0.08, -0.02]) {
    g.add(cyl(0.005, 0.005, 0.004, mGun(0x6f767e), 0.029, -0.014, z, 'x', 6));
  }
  g.add(box(0.03, 0.01, 0.09, mGun(STYLE.bright), 0.012, 0.03, -0.14));
  g.add(box(0.006, 0.022, 0.055, mRubber(0x05060a), 0.028, 0.012, -0.13));
  g.add(box(0.014, 0.012, 0.05, steel, -0.032, 0.03, -0.03));
  g.add(cyl(0.008, 0.008, 0.03, steel, -0.032, 0.03, -0.005, 'x'));
  g.add(box(0.05, 0.05, 0.2, poly, 0, -0.004, -0.31));
  g.add(vents(5, poly, mRubber(0x05060a), 0, -0.004, -0.25, 0.035));
  g.add(rail(0.16, ano, 0, -0.033, -0.22, 6));
  g.add(cyl(0.011, 0.011, 0.2, steel, 0, 0.004, -0.44));
  g.add(cyl(0.017, 0.015, 0.05, mGun(STYLE.dark), 0, 0.004, -0.545));
  g.add(cyl(0.019, 0.019, 0.008, steel, 0, 0.004, -0.567));
  g.add(box(0.028, 0.028, 0.03, steel, 0, 0.022, -0.4));

  const mag = new THREE.Group();
  mag.add(box(0.036, 0.12, 0.062, mAno(0x2c2f34), 0, -0.09, 0.0));
  for (let i = 0; i < 3; i++) mag.add(box(0.038, 0.006, 0.05, ano, 0, -0.06 - i * 0.03, 0));
  mag.position.set(0, -0.046, -0.13);
  mag.rotation.x = 0.16;
  g.add(mag);

  const grip = box(0.036, 0.1, 0.052, poly, 0, -0.075, 0.03);
  grip.rotation.x = -0.28;
  g.add(grip);
  g.add(box(0.038, 0.02, 0.006, rub, 0, -0.09, 0.055));
  g.add(triggerGroup(ano, steel, 0.0));

  g.add(cyl(0.026, 0.026, 0.17, ano, 0, 0.004, 0.115));
  g.add(box(0.036, 0.042, 0.055, ano, 0, 0.004, 0.06));
  g.add(box(0.048, 0.07, 0.075, poly, 0, -0.006, 0.205));
  g.add(box(0.044, 0.026, 0.09, poly, 0, 0.026, 0.19));
  g.add(box(0.052, 0.085, 0.018, rub, 0, -0.006, 0.245));
  g.add(box(0.05, 0.012, 0.02, rub, 0, -0.038, 0.20));

  g.add(box(0.02, 0.026, 0.012, ano, 0, 0.072, 0.02));
  g.add(box(0.026, 0.004, 0.006, steel, 0, 0.076, 0.015));
  g.add(box(0.014, 0.03, 0.012, ano, 0, 0.07, -0.42));
  g.add(box(0.003, 0.012, 0.003, mRubber(0x101014), 0, 0.08, -0.42));
  g.add(cyl(0.008, 0.008, 0.004, steel, 0.03, -0.02, 0.04, 'x', 8));
  return g;
}

function buildViper(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x20242c);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x2b3038);
  const rub = mRubber();

  // Bullpup monolithic chassis extending behind grip
  g.add(box(0.058, 0.082, 0.36, ano, 0, 0.0, 0.02));
  g.add(box(0.050, 0.022, 0.38, ano, 0, 0.048, -0.04));
  g.add(skinStripe(skin, 0.004, 0.016, 0.22, 0.030, 0.010, 0.02));
  g.add(skinStripe(skin, 0.004, 0.016, 0.22, -0.030, 0.010, 0.02));
  g.add(box(0.052, 0.095, 0.022, rub, 0, -0.008, 0.21)); // rubber buttpad

  // Rear bullpup magazine + forward pistol grip + bridge trigger guard
  const mag = box(0.034, 0.11, 0.058, mAno(0x2c2f34), 0, -0.085, 0.13);
  mag.rotation.x = 0.12;
  g.add(mag);
  g.add(box(0.036, 0.014, 0.062, mBrass(), 0, -0.142, 0.138));
  const grip = box(0.036, 0.095, 0.05, poly, 0, -0.075, -0.04);
  grip.rotation.x = -0.26;
  g.add(grip);
  g.add(triggerGroup(ano, steel, -0.09));

  // Forward vented shroud + angled grip
  g.add(box(0.050, 0.052, 0.18, poly, 0, -0.002, -0.25));
  g.add(vents(5, poly, mRubber(0x07080c), 0, 0.002, -0.18, 0.032));
  const fg = box(0.032, 0.056, 0.038, rub, 0, -0.05, -0.25);
  fg.rotation.x = 0.25;
  g.add(fg);

  // Top rail + low-profile holographic reflex sight
  g.add(rail(0.28, ano, 0, 0.062, -0.01, 10));
  g.add(box(0.038, 0.032, 0.068, ano, 0, 0.082, -0.08));
  g.add(box(0.026, 0.020, 0.004, mLens(0x2884aa), 0, 0.082, -0.112));
  g.add(mesh(new THREE.SphereGeometry(0.0024, 6, 6), lib().emissive(0x22ff99, 4.0), 0, 0.082, -0.08));

  // Fluted barrel + triple-port compensator
  g.add(cyl(0.012, 0.012, 0.16, steel, 0, 0.008, -0.41));
  g.add(box(0.036, 0.028, 0.058, mGun(STYLE.dark), 0, 0.008, -0.515));
  return g;
}

function buildWasp9(skin) {
  const g = new THREE.Group();
  const ano = mAno(STYLE.dark);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x26282c);
  const rub = mRubber();

  g.add(box(0.05, 0.062, 0.24, ano, 0, 0, -0.06));
  g.add(box(0.046, 0.016, 0.22, ano, 0, 0.038, -0.07));
  g.add(skinStripe(skin, 0.004, 0.012, 0.1, 0.026, 0.008, -0.06));
  g.add(skinStripe(skin, 0.004, 0.012, 0.1, -0.026, 0.008, -0.06));
  g.add(cyl(0.023, 0.023, 0.16, mGun(0x2a2d33), 0, 0.004, -0.27));
  for (let i = 0; i < 4; i++) g.add(cyl(0.025, 0.025, 0.006, steel, 0, 0.004, -0.21 - i * 0.04));
  g.add(cyl(0.019, 0.023, 0.014, steel, 0, 0.004, -0.355));
  g.add(box(0.044, 0.042, 0.1, poly, 0, -0.004, -0.16));
  g.add(rail(0.08, ano, 0, -0.03, -0.13, 4));
  const mag = box(0.032, 0.15, 0.05, mAno(0x2b2e33), 0, -0.094, -0.05);
  mag.rotation.x = 0.1;
  g.add(mag);
  g.add(box(0.036, 0.014, 0.054, ano, 0, -0.172, -0.042));
  const grip = box(0.034, 0.09, 0.048, poly, 0, -0.07, 0.05);
  grip.rotation.x = -0.3;
  g.add(grip);
  g.add(box(0.036, 0.018, 0.006, rub, 0, -0.085, 0.072));
  g.add(triggerGroup(ano, steel, 0.02));
  g.add(cyl(0.008, 0.008, 0.12, ano, 0.026, 0.004, 0.1));
  g.add(box(0.016, 0.05, 0.03, poly, 0.026, 0.0, 0.16));
  g.add(cyl(0.016, 0.016, 0.05, ano, 0, 0.062, -0.02));
  g.add(cyl(0.013, 0.013, 0.004, mLens(), 0, 0.062, -0.046));
  const dot = mesh(new THREE.SphereGeometry(0.0022, 6, 6), lib().emissive(0xff4030, 4));
  dot.position.set(0, 0.062, -0.044);
  g.add(dot);
  g.add(box(0.012, 0.02, 0.012, ano, 0, 0.045, -0.02));
  return g;
}

function buildStriker(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x23262e);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x282b32);
  const rub = mRubber();

  g.add(box(0.052, 0.064, 0.22, ano, 0, 0.004, -0.04));
  g.add(box(0.046, 0.022, 0.20, poly, 0, 0.042, -0.05));
  g.add(skinStripe(skin, 0.004, 0.014, 0.12, 0.027, 0.010, -0.04));
  g.add(skinStripe(skin, 0.004, 0.014, 0.12, -0.027, 0.010, -0.04));
  g.add(box(0.046, 0.046, 0.11, poly, 0, -0.002, -0.19));
  g.add(box(0.030, 0.038, 0.026, rub, 0, -0.038, -0.20)); // front handstop
  g.add(cyl(0.012, 0.012, 0.09, steel, 0, 0.004, -0.28));
  g.add(box(0.034, 0.028, 0.044, mGun(STYLE.dark), 0, 0.004, -0.34));

  // Forward-angled 40-rd stick magazine
  const mag = box(0.028, 0.16, 0.044, mAno(0x2b2e33), 0, -0.10, -0.10);
  mag.rotation.x = 0.26;
  g.add(mag);
  g.add(box(0.032, 0.016, 0.048, mBrass(), 0, -0.175, -0.078));

  const grip = box(0.034, 0.09, 0.048, poly, 0, -0.072, 0.048);
  grip.rotation.x = -0.28;
  g.add(grip);
  g.add(triggerGroup(ano, steel, 0.01));

  // Compact folding stock + micro reflex sight
  g.add(box(0.030, 0.032, 0.14, poly, 0, -0.002, 0.14));
  g.add(box(0.038, 0.082, 0.020, rub, 0, -0.016, 0.215));
  g.add(rail(0.14, ano, 0, 0.056, -0.01, 6));
  g.add(box(0.028, 0.024, 0.022, ano, 0, 0.072, -0.04));
  g.add(box(0.018, 0.016, 0.004, mLens(0x3a88aa), 0, 0.072, -0.052));
  g.add(mesh(new THREE.SphereGeometry(0.0022, 6, 6), lib().emissive(0xff6633, 4.0), 0, 0.072, -0.04));
  return g;
}

function buildMule12(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x202226);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x2a2118);
  const rub = mRubber();

  g.add(box(0.058, 0.075, 0.26, ano, 0, 0, -0.05));
  g.add(skinStripe(skin, 0.004, 0.03, 0.14, 0.031, 0.004, -0.05));
  g.add(skinStripe(skin, 0.004, 0.03, 0.14, -0.031, 0.004, -0.05));
  g.add(cyl(0.019, 0.019, 0.34, steel, 0, 0.022, -0.3));
  g.add(cyl(0.024, 0.024, 0.03, mGun(STYLE.dark), 0, 0.022, -0.475));
  g.add(cyl(0.014, 0.014, 0.3, mGun(0x2e3136), 0, -0.014, -0.28));
  g.add(cyl(0.02, 0.02, 0.03, steel, 0, -0.014, -0.44));

  const pump = new THREE.Group();
  pump.add(box(0.052, 0.046, 0.15, poly, 0, 0.004, 0));
  for (let i = 0; i < 5; i++) pump.add(box(0.054, 0.05, 0.008, rub, 0, 0.004, -0.06 + i * 0.028));
  pump.position.set(0, 0.0, -0.28);
  g.add(pump);

  g.add(rail(0.14, ano, 0, 0.042, -0.02, 5));
  g.add(box(0.008, 0.01, 0.008, lib().emissive(0xffdd88, 1.6), 0, 0.052, -0.455));
  g.add(box(0.02, 0.016, 0.05, mGun(STYLE.dark), 0, -0.04, -0.08));
  g.add(triggerGroup(ano, steel, 0.0));

  const wrist = box(0.04, 0.05, 0.1, poly, 0, -0.024, 0.12);
  wrist.rotation.x = -0.16;
  g.add(wrist);
  g.add(box(0.044, 0.07, 0.1, poly, 0, -0.018, 0.21));
  g.add(box(0.046, 0.075, 0.014, rub, 0, -0.02, 0.285));
  g.add(box(0.03, 0.012, 0.05, ano, 0, 0.014, 0.2));
  return g;
}

function buildWarden(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x252830);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x2f362a);
  const rub = mRubber();
  const brass = mBrass();

  // Heavy LMG receiver + hinged top feed tray
  g.add(box(0.068, 0.082, 0.30, ano, 0, 0.0, -0.06));
  g.add(box(0.060, 0.024, 0.22, mGun(STYLE.dark), 0, 0.052, -0.04));
  g.add(skinStripe(skin, 0.005, 0.018, 0.18, 0.036, 0.008, -0.06));
  g.add(skinStripe(skin, 0.005, 0.018, 0.18, -0.036, 0.008, -0.06));
  g.add(rail(0.16, ano, 0, 0.068, 0.01, 7));

  // Large ammo box drum + brass linked cartridges
  g.add(box(0.105, 0.115, 0.115, poly, -0.01, -0.088, -0.08));
  g.add(box(0.11, 0.018, 0.12, ano, -0.01, -0.088, -0.08));
  for (let i = 0; i < 4; i++) {
    g.add(cyl(0.006, 0.006, 0.038, brass, -0.042, -0.022 + i * 0.012, -0.095 + i * 0.01, 'x', 6));
  }

  // Perforated heat shield + heavy barrel + folded bipod
  g.add(box(0.058, 0.058, 0.24, poly, 0, 0.006, -0.32));
  g.add(vents(6, poly, mRubber(0x06070a), 0, 0.006, -0.23, 0.035));
  g.add(cyl(0.015, 0.016, 0.22, steel, 0, 0.010, -0.51));
  g.add(box(0.038, 0.030, 0.054, mGun(STYLE.dark), 0, 0.010, -0.63));
  g.add(cyl(0.008, 0.008, 0.20, steel, 0.028, -0.028, -0.34));
  g.add(cyl(0.008, 0.008, 0.20, steel, -0.028, -0.028, -0.34));

  // Grip, trigger & heavy LMG stock
  const grip = box(0.038, 0.105, 0.052, poly, 0, -0.08, 0.055);
  grip.rotation.x = -0.26;
  g.add(grip);
  g.add(triggerGroup(ano, steel, 0.01));
  g.add(box(0.052, 0.072, 0.18, ano, 0, -0.004, 0.17));
  g.add(box(0.056, 0.11, 0.028, rub, 0, -0.022, 0.27));
  return g;
}

function buildKestrel(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x21242a);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x2d3036);
  const rub = mRubber();

  g.add(box(0.054, 0.070, 0.30, ano, 0, 0, -0.09));
  g.add(box(0.048, 0.022, 0.26, ano, 0, 0.046, -0.10));
  g.add(skinStripe(skin, 0.004, 0.014, 0.15, 0.028, 0.010, -0.09));
  g.add(skinStripe(skin, 0.004, 0.014, 0.15, -0.028, 0.010, -0.09));

  // Extended M-LOK handguard + fluted barrel + DMR brake
  g.add(box(0.048, 0.048, 0.26, poly, 0, -0.004, -0.36));
  g.add(vents(6, poly, mRubber(0x06070a), 0, -0.004, -0.26, 0.036));
  g.add(cyl(0.012, 0.013, 0.26, steel, 0, 0.006, -0.58));
  g.add(box(0.034, 0.024, 0.052, mGun(STYLE.dark), 0, 0.006, -0.72));

  // Top rail + ACOG prism scope + glowing fiber optic tube
  g.add(rail(0.24, ano, 0, 0.060, -0.02, 10));
  g.add(box(0.030, 0.022, 0.072, ano, 0, 0.074, -0.08));
  g.add(cyl(0.020, 0.018, 0.12, mGun(0x262930), 0, 0.096, -0.08));
  g.add(cyl(0.023, 0.021, 0.03, mGun(0x262930), 0, 0.096, -0.145));
  g.add(cyl(0.019, 0.019, 0.004, mLens(0x2a88ad), 0, 0.096, -0.161));
  g.add(cyl(0.017, 0.017, 0.004, mLens(0x2a88ad), 0, 0.096, -0.019));
  g.add(cyl(0.004, 0.004, 0.068, lib().emissive(0xff5522, 3.0), 0, 0.118, -0.08));

  // Short DMR mag, grip & precision adjustable stock
  const mag = box(0.032, 0.095, 0.062, mAno(0x2c2f34), 0, -0.076, -0.12);
  mag.rotation.x = 0.08;
  g.add(mag);
  const grip = box(0.036, 0.1, 0.05, poly, 0, -0.075, 0.045);
  grip.rotation.x = -0.26;
  g.add(grip);
  g.add(triggerGroup(ano, steel, 0.0));
  g.add(box(0.044, 0.068, 0.18, ano, 0, -0.006, 0.15));
  g.add(box(0.042, 0.022, 0.10, rub, 0, 0.030, 0.16));
  g.add(box(0.048, 0.095, 0.022, rub, 0, -0.016, 0.25));
  return g;
}

function buildLongbow(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x1b1d21);
  const steel = mGun(0x9aa1a9);
  const poly = mPoly(0x232619);
  const rub = mRubber();

  g.add(box(0.052, 0.07, 0.36, ano, 0, 0, -0.1));
  g.add(box(0.046, 0.02, 0.3, ano, 0, 0.045, -0.12));
  g.add(skinStripe(skin, 0.004, 0.011, 0.16, 0.027, 0.008, -0.1));
  g.add(skinStripe(skin, 0.004, 0.011, 0.16, -0.027, 0.008, -0.1));
  g.add(cyl(0.013, 0.013, 0.4, steel, 0, 0.004, -0.46));
  for (let i = 0; i < 5; i++) g.add(cyl(0.015, 0.015, 0.05, mGun(0x30333a), 0, 0.004, -0.32 - i * 0.08));
  g.add(cyl(0.019, 0.019, 0.045, mGun(STYLE.dark), 0, 0.004, -0.675));
  g.add(box(0.042, 0.008, 0.05, steel, 0, 0.004, -0.675));
  g.add(box(0.046, 0.046, 0.22, ano, 0, -0.006, -0.36));
  g.add(vents(4, ano, mRubber(0x05060a), 0, -0.006, -0.3, 0.05));
  g.add(rail(0.18, ano, 0, -0.032, -0.28, 6));

  const scope = new THREE.Group();
  scope.add(cyl(0.022, 0.022, 0.24, mGun(0x24272c), 0, 0, 0));
  scope.add(cyl(0.031, 0.026, 0.06, mGun(0x24272c), 0, 0, -0.14));
  scope.add(cyl(0.026, 0.026, 0.05, mGun(0x24272c), 0, 0, 0.13));
  scope.add(cyl(0.028, 0.028, 0.004, mLens(), 0, 0, -0.169));
  scope.add(cyl(0.026, 0.026, 0.004, mLens(), 0, 0, 0.156));
  scope.add(cyl(0.013, 0.013, 0.022, steel, 0, 0.024, -0.02, 'y', 10));
  scope.add(cyl(0.011, 0.011, 0.02, steel, 0.024, 0, -0.02, 'x', 10));
  scope.position.set(0, 0.095, -0.06);
  g.add(scope);
  g.add(box(0.026, 0.04, 0.02, ano, 0, 0.068, -0.14));
  g.add(box(0.026, 0.04, 0.02, ano, 0, 0.068, 0.02));

  const bolt = box(0.012, 0.012, 0.05, steel, 0.034, 0.012, 0.03);
  bolt.rotation.z = -0.5;
  g.add(bolt);
  g.add(mesh(new THREE.SphereGeometry(0.011, 8, 6), steel, 0.052, 0.024, 0.03));
  g.add(box(0.036, 0.09, 0.07, mAno(0x2a2d32), 0, -0.07, -0.14));
  const grip = box(0.034, 0.1, 0.05, poly, 0, -0.078, 0.06);
  grip.rotation.x = -0.26;
  g.add(grip);
  g.add(box(0.036, 0.02, 0.006, rub, 0, -0.095, 0.082));
  g.add(triggerGroup(ano, steel, 0.02));

  // Solid precision chassis stock (continuous buffer + bridge strut + adjustable butt)
  g.add(box(0.046, 0.048, 0.14, ano, 0, 0.002, 0.14));
  g.add(box(0.048, 0.068, 0.17, poly, 0, -0.008, 0.25));
  const monopod = box(0.032, 0.028, 0.16, ano, 0, -0.048, 0.20);
  monopod.rotation.x = -0.14;
  g.add(monopod);
  g.add(box(0.038, 0.018, 0.09, rub, 0, 0.032, 0.24));
  g.add(box(0.05, 0.092, 0.02, rub, 0, -0.014, 0.345));
  return g;
}

function buildSpectre(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x1f242c);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x282d36);
  const rub = mRubber();

  g.add(box(0.048, 0.064, 0.30, ano, 0, 0, -0.08));
  g.add(box(0.044, 0.018, 0.24, ano, 0, 0.042, -0.09));
  g.add(skinStripe(skin, 0.004, 0.012, 0.15, 0.025, 0.008, -0.08));
  g.add(skinStripe(skin, 0.004, 0.012, 0.15, -0.025, 0.008, -0.08));

  // Integral suppressed fluted barrel
  g.add(box(0.042, 0.042, 0.18, poly, 0, -0.004, -0.31));
  g.add(cyl(0.023, 0.023, 0.36, mGun(0x262930), 0, 0.008, -0.49));
  for (let i = 0; i < 4; i++) g.add(cyl(0.025, 0.025, 0.008, steel, 0, 0.008, -0.36 - i * 0.08));

  // Compact tactical sniper scope
  const scope = new THREE.Group();
  scope.add(cyl(0.020, 0.020, 0.20, mGun(0x24272c), 0, 0, 0));
  scope.add(cyl(0.026, 0.022, 0.05, mGun(0x24272c), 0, 0, -0.12));
  scope.add(cyl(0.024, 0.024, 0.004, mLens(0x2884aa), 0, 0, -0.146));
  scope.add(cyl(0.021, 0.021, 0.004, mLens(0x2884aa), 0, 0, 0.102));
  scope.position.set(0, 0.086, -0.06);
  g.add(scope);
  g.add(box(0.024, 0.036, 0.018, ano, 0, 0.062, -0.12));
  g.add(box(0.024, 0.036, 0.018, ano, 0, 0.062, 0.0));

  const bolt = box(0.010, 0.010, 0.042, steel, 0.030, 0.012, 0.02);
  bolt.rotation.z = -0.45;
  g.add(bolt);
  g.add(mesh(new THREE.SphereGeometry(0.009, 8, 6), steel, 0.046, 0.022, 0.02));
  g.add(box(0.032, 0.080, 0.060, mAno(0x2a2d32), 0, -0.064, -0.11));
  const grip = box(0.032, 0.095, 0.048, poly, 0, -0.072, 0.05);
  grip.rotation.x = -0.26;
  g.add(grip);
  g.add(triggerGroup(ano, steel, 0.02));

  // Lightweight skeleton folding stock
  g.add(box(0.036, 0.028, 0.22, ano, 0, 0.006, 0.18));
  const strut = box(0.028, 0.022, 0.20, ano, 0, -0.042, 0.18);
  strut.rotation.x = -0.18;
  g.add(strut);
  g.add(box(0.042, 0.084, 0.022, rub, 0, -0.014, 0.30));
  return g;
}

function buildP9(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x212429);
  const steel = mGun(0x9ba2ab);
  const poly = mPoly(0x2b2d31);
  const rub = mRubber();

  g.add(box(0.038, 0.044, 0.19, ano, 0, 0.018, -0.05));
  g.add(box(0.036, 0.014, 0.17, steel, 0, 0.044, -0.05));
  for (let i = 0; i < 5; i++) g.add(box(0.04, 0.026, 0.004, mGun(0x3a3e45), 0, 0.02, 0.02 + i * 0.008));
  g.add(skinStripe(skin, 0.04, 0.008, 0.06, 0, 0.03, -0.1));
  g.add(box(0.034, 0.02, 0.16, poly, 0, -0.008, -0.05));
  g.add(rail(0.06, ano, 0, -0.022, -0.1, 3));
  g.add(triggerGroup(ano, steel, -0.02));
  g.add(cyl(0.009, 0.009, 0.04, steel, 0, 0.018, -0.152));
  const grip = box(0.036, 0.1, 0.052, poly, 0, -0.062, 0.032);
  grip.rotation.x = -0.22;
  g.add(grip);
  g.add(box(0.038, 0.08, 0.008, rub, 0, -0.062, 0.055));
  g.add(box(0.032, 0.014, 0.05, ano, 0, -0.116, 0.028));
  g.add(box(0.024, 0.012, 0.01, steel, 0, 0.054, 0.012));
  g.add(box(0.004, 0.006, 0.006, mRubber(0x0d0e11), 0, 0.058, 0.012));
  g.add(box(0.006, 0.008, 0.006, steel, 0, 0.054, -0.14));
  g.add(mesh(new THREE.SphereGeometry(0.0024, 6, 6), lib().emissive(0x66ff9a, 3.5), 0, 0.058, -0.14));
  return g;
}

function buildHornet(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x1e2024);
  const steel = mGun(0x9aa1a9);
  const poly = mPoly(0x363b42);
  const rub = mRubber();

  g.add(box(0.04, 0.046, 0.2, ano, 0, 0.016, -0.04));
  g.add(box(0.038, 0.014, 0.18, steel, 0, 0.042, -0.04));
  g.add(skinStripe(skin, 0.042, 0.01, 0.07, 0, 0.028, -0.09));
  const comp = new THREE.Group();
  comp.add(box(0.03, 0.03, 0.07, mGun(STYLE.dark), 0, 0.016, 0));
  for (let i = 0; i < 3; i++) comp.add(box(0.032, 0.006, 0.008, mRubber(0x0a0b0e), 0, 0.03, -0.02 + i * 0.018));
  comp.position.set(0, 0, -0.19);
  g.add(comp);
  for (let i = 0; i < 6; i++) g.add(box(0.042, 0.024, 0.004, mGun(0x3a3e45), 0, 0.018, 0.03 + i * 0.007));
  g.add(box(0.032, 0.13, 0.05, mAno(0x2b2e33), 0, -0.075, 0.02));
  g.add(box(0.036, 0.016, 0.054, ano, 0, -0.142, 0.02));
  for (let i = 0; i < 3; i++) g.add(box(0.034, 0.005, 0.05, ano, 0, -0.09 - i * 0.02, 0.02));
  const grip = box(0.036, 0.09, 0.05, poly, 0, -0.05, 0.055);
  grip.rotation.x = -0.24;
  g.add(grip);
  g.add(box(0.038, 0.075, 0.008, rub, 0, -0.05, 0.078));
  g.add(triggerGroup(ano, steel, -0.01));
  g.add(box(0.02, 0.02, 0.03, ano, 0, 0.056, -0.02));
  g.add(cyl(0.011, 0.011, 0.03, ano, 0, 0.056, -0.02));
  g.add(mesh(new THREE.SphereGeometry(0.002, 6, 6), lib().emissive(0xff2d20, 4.5), 0, 0.056, -0.032));
  g.add(box(0.008, 0.01, 0.008, steel, 0, 0.05, -0.14));
  return g;
}

function buildAtlas(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x262930);
  const steel = mGun(0xb0b7bf);
  const wood = mWood(0x6c4228);
  const brass = mBrass();

  // Heavy revolver frame + underlug ventilated barrel
  g.add(box(0.034, 0.052, 0.14, steel, 0, 0.006, -0.01));
  g.add(skinStripe(skin, 0.036, 0.014, 0.11, 0, 0.014, -0.01));
  g.add(box(0.026, 0.034, 0.18, steel, 0, 0.014, -0.16));
  g.add(cyl(0.011, 0.011, 0.19, ano, 0, 0.026, -0.165));
  g.add(box(0.018, 0.008, 0.17, ano, 0, 0.038, -0.155));

  // Six-chamber fluted cylinder + visible brass case rims
  g.add(cyl(0.024, 0.024, 0.056, ano, 0, 0.014, -0.01, 'z', 16));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.add(cyl(0.005, 0.005, 0.059, brass, Math.cos(a) * 0.014, 0.014 + Math.sin(a) * 0.014, -0.01, 'z', 8));
  }

  // Hammer + trigger + contoured walnut revolver grip
  const hammer = box(0.012, 0.024, 0.022, steel, 0, 0.034, 0.068);
  hammer.rotation.x = -0.45;
  g.add(hammer);
  g.add(triggerGroup(ano, steel, -0.01));
  const grip = box(0.034, 0.10, 0.048, wood, 0, -0.058, 0.056);
  grip.rotation.x = -0.34;
  g.add(grip);
  g.add(box(0.036, 0.016, 0.052, steel, 0, -0.105, 0.072));
  g.add(box(0.006, 0.010, 0.010, lib().emissive(0x33ff88, 3.0), 0, 0.046, -0.245));
  return g;
}

function buildKnife(skin) {
  const g = new THREE.Group();
  const blade = mGun(0xc2c8d0);
  const edge = mGun(0xe8edf3);
  const rub = mRubber(0x17181c);
  const steel = mGun(STYLE.dark);

  const bladeGeo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    -0.006, 0.016, 0.0, -0.006, 0.014, -0.215, -0.006, -0.004, -0.185,
    -0.006, 0.016, 0.0, -0.006, -0.004, -0.185, -0.006, -0.012, -0.05,
    0.006, 0.016, 0.0, 0.006, -0.004, -0.185, 0.006, 0.014, -0.215,
    0.006, 0.016, 0.0, 0.006, -0.012, -0.05, 0.006, -0.004, -0.185,
  ]);
  bladeGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  const uv = new Float32Array((verts.length / 3) * 2);
  for (let i = 0; i < verts.length / 3; i++) {
    uv[i * 2] = (verts[i * 3 + 2] + 0.28) / 0.28;
    uv[i * 2 + 1] = (verts[i * 3 + 1] + 0.014) / 0.032;
  }
  bladeGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  bladeGeo.computeVertexNormals();
  g.add(new THREE.Mesh(bladeGeo, blade));

  const edgeStrip = box(0.0026, 0.004, 0.15, edge, 0, -0.009, -0.11);
  edgeStrip.rotation.x = 0.07;
  g.add(edgeStrip);
  g.add(box(0.014, 0.005, 0.18, steel, 0, 0.015, -0.1));
  g.add(skinStripe(skin, 0.013, 0.003, 0.09, 0, 0.008, -0.08));
  g.add(box(0.028, 0.012, 0.014, steel, 0, 0.0, 0.0));
  g.add(box(0.022, 0.032, 0.11, rub, 0, -0.002, 0.058));
  for (let i = 0; i < 5; i++) {
    const wrap = box(0.026, 0.036, 0.008, mPoly(0x3a3026), 0, -0.002, 0.02 + i * 0.02);
    wrap.rotation.z = (i % 2 ? 1 : -1) * 0.25;
    g.add(wrap);
  }
  g.add(cyl(0.014, 0.012, 0.014, steel, 0, -0.002, 0.118));
  g.add(cyl(0.006, 0.006, 0.006, mGun(STYLE.bright), 0, -0.002, 0.126));
  return g;
}

function buildTalon(skin) {
  const g = new THREE.Group();
  const blade = mGun(0xcad0d8);
  const edge = mEngraved(skin);
  const rub = mRubber(0x181a1e);
  const steel = mGun(STYLE.dark);

  // Ergonomic curved handle + finger retention ring
  g.add(box(0.024, 0.032, 0.11, rub, 0, 0.0, 0.055));
  g.add(skinStripe(skin, 0.026, 0.014, 0.085, 0, 0.004, 0.055));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.0055, 8, 18), steel);
  ring.position.set(0, -0.002, 0.122);
  ring.rotation.y = Math.PI / 2;
  g.add(ring);
  g.add(box(0.028, 0.036, 0.014, steel, 0, 0.002, -0.005));

  // Curved swept crescent claw blade (segmented bevel + tip)
  const seg1 = box(0.006, 0.028, 0.068, blade, 0, 0.004, -0.048);
  seg1.rotation.x = -0.18;
  g.add(seg1);
  const seg2 = box(0.006, 0.024, 0.068, blade, 0, -0.016, -0.105);
  seg2.rotation.x = -0.48;
  g.add(seg2);
  const spine1 = box(0.008, 0.008, 0.065, edge, 0, 0.014, -0.045);
  spine1.rotation.x = -0.18;
  g.add(spine1);
  const spine2 = box(0.008, 0.008, 0.062, edge, 0, -0.006, -0.102);
  spine2.rotation.x = -0.48;
  g.add(spine2);

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.056, 4), blade);
  tip.position.set(0, -0.044, -0.152);
  tip.rotation.set(-Math.PI / 2 - 0.72, Math.PI / 4, 0);
  tip.scale.set(0.28, 1, 1);
  g.add(tip);
  return g;
}

const BUILDERS = {
  vk7: buildVk7,
  viper: buildViper,
  wasp9: buildWasp9,
  striker: buildStriker,
  mule12: buildMule12,
  warden: buildWarden,
  kestrel: buildKestrel,
  longbow: buildLongbow,
  spectre: buildSpectre,
  p9: buildP9,
  hornet: buildHornet,
  atlas: buildAtlas,
  knife: buildKnife,
  talon: buildTalon,
};

export const WEAPON_MODEL_IDS = Object.keys(BUILDERS);

// ---------------- first-person arms ----------------
export const HAND_ANCHORS = {
  vk7:     { grip: [0, -0.094, 0.032], fore: [0.002, -0.022, -0.30], style: 'rifle' },
  viper:   { grip: [0, -0.094, -0.04], fore: [0.002, -0.024, -0.25], style: 'rifle' },
  wasp9:   { grip: [0, -0.086, 0.052], fore: [0.002, -0.018, -0.245], style: 'rifle' },
  striker: { grip: [0, -0.086, 0.048], fore: [0.002, -0.022, -0.20], style: 'rifle' },
  mule12:  { grip: [0, -0.094, 0.062], fore: [0.002, 0.0, -0.28], style: 'rifle' },
  warden:  { grip: [0, -0.096, 0.055], fore: [0.002, -0.028, -0.28], style: 'rifle' },
  kestrel: { grip: [0, -0.094, 0.045], fore: [0.002, -0.024, -0.30], style: 'rifle' },
  longbow: { grip: [0, -0.07, 0.05],   fore: [0.002, -0.03, -0.26], style: 'rifle' },
  spectre: { grip: [0, -0.07, 0.05],   fore: [0.002, -0.028, -0.26], style: 'rifle' },
  p9:      { grip: [0, -0.078, 0.036], fore: [0.006, -0.088, 0.006], style: 'pistol' },
  hornet:  { grip: [0, -0.066, 0.058], fore: [0.006, -0.076, 0.024], style: 'pistol' },
  atlas:   { grip: [0, -0.078, 0.056], fore: [0.006, -0.088, 0.026], style: 'pistol' },
  knife:   { grip: [0, -0.004, 0.07],  fore: null, style: 'blade' },
  talon:   { grip: [0, -0.004, 0.06],  fore: null, style: 'blade' },
};

const mGlove = () => lib().get('rubber', { color: lift(0x9c8a6c, 0.52), repeat: 1, ao: false });
const mGloveDark = () => lib().get('rubber', { color: lift(0x6b5c45, 0.34), repeat: 1, ao: false });
const mKnuckle = () => lib().get('gunmetal', { color: lift(0x6d6a63, 0.42), repeat: 1, ao: false, roughness: 1.3 });
const mSleeve = () => lib().get('fabric', { color: lift(0x272c34, 0.22), repeat: 1, ao: false, roughness: 1.6 });
const mCuff = () => lib().get('rubber', { color: lift(0x4a4438, 0.30), repeat: 1, ao: false });

function buildHand({ style, mirror = false }) {
  const h = new THREE.Group();
  const glove = mGlove();
  const dark = mGloveDark();
  const knuckle = mKnuckle();
  const side = mirror ? -1 : 1;

  h.add(box(0.055, 0.072, 0.052, glove, 0, 0.002, 0.004));
  h.add(box(0.05, 0.058, 0.016, glove, 0, 0.006, -0.028));
  h.add(box(0.046, 0.014, 0.01, knuckle, 0, 0.028, -0.035));
  h.add(box(0.012, 0.03, 0.008, knuckle, side * 0.019, 0.012, -0.034));

  if (style === 'pistol') {
    for (let i = 0; i < 3; i++) {
      const y = -0.014 - i * 0.019;
      h.add(box(0.05, 0.017, 0.042, glove, 0, y, 0.03));
      h.add(box(0.044, 0.014, 0.016, dark, 0, y - 0.004, 0.056));
    }
    h.add(box(0.016, 0.052, 0.02, glove, side * 0.026, 0.004, 0.008));
  } else {
    for (let i = 0; i < 4; i++) {
      const z = -0.024 + i * 0.016;
      h.add(box(0.052, 0.017, 0.017, glove, 0, -0.03, z));
      h.add(box(0.046, 0.013, 0.014, dark, 0, -0.045, z));
    }
    h.add(box(0.018, 0.018, 0.05, glove, side * 0.027, 0.012, -0.002));
  }
  return h;
}

function buildCuff(dir, len = 0.24) {
  const g = new THREE.Group();
  const axis = new THREE.Vector3(...dir).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.030, len, 14), mSleeve());
  sleeve.position.copy(axis.clone().multiplyScalar(len / 2));
  sleeve.quaternion.copy(quat);
  g.add(sleeve);
  const cuffBand = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.022, 14), mCuff());
  cuffBand.position.copy(axis.clone().multiplyScalar(0.028));
  cuffBand.quaternion.copy(quat);
  g.add(cuffBand);
  const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), mGlove());
  g.add(wrist);
  return g;
}

function attachHands(group, weaponId) {
  const cfg = HAND_ANCHORS[weaponId];
  if (!cfg) return;
  const arms = new THREE.Group();
  arms.name = 'hands';

  const grip = new THREE.Group();
  grip.position.set(...cfg.grip);
  const right = buildHand({ style: cfg.style });
  // Natural angled forearm coming from lower-right camera edge
  grip.add(buildCuff([0.34, -0.78, 0.56], 0.26));
  grip.add(right);
  arms.add(grip);

  if (cfg.fore) {
    const fore = new THREE.Group();
    fore.position.set(...cfg.fore);
    const left = buildHand({ style: cfg.style === 'pistol' ? 'pistol' : 'rifle', mirror: true });
    if (cfg.style === 'pistol') left.position.set(0, -0.012, -0.028);
    fore.add(buildCuff([-0.48, -0.78, 0.30], 0.20));
    fore.add(left);
    arms.add(fore);
  } else {
    // Melee off-hand guard fist & forearm tucked at lower-left stance
    const offArm = new THREE.Group();
    offArm.position.set(-0.24, -0.14, 0.02);
    offArm.add(buildCuff([-0.42, -0.78, 0.42], 0.20));
    offArm.add(buildHand({ style: 'rifle', mirror: true }));
    arms.add(offArm);
  }

  group.add(arms);
  group.traverse((o) => {
    if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; if (o.material) o.material.fog = false; }
  });
}

function readableFloor(root, k = 0.34) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m || !m.color || !m.emissive || m.userData.__floor) continue;
      m.userData.__floor = true;
      m.emissive.copy(m.color).multiplyScalar(k);
      m.emissiveIntensity = 1;
      m.needsUpdate = true;
    }
  });
}

export function buildWeaponModel(weaponId, skinColor) {
  const build = BUILDERS[weaponId] || buildVk7;
  const g = new THREE.Group();
  const model = build(skinColor ?? 0x6f8fb0);
  attachHands(model, weaponId);
  model.scale.setScalar(0.9);
  model.position.z -= 0.06;
  g.add(model);
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
      if (o.material) o.material.fog = false;
    }
  });
  readableFloor(g);
  return g;
}

// ---------------- muzzle flash ----------------
export function buildMuzzleFlash() {
  const g = new THREE.Group();

  const coreTex = (() => {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - size / 2) / (size / 2);
        const dy = (y - size / 2) / (size / 2);
        const r = Math.hypot(dx, dy);
        const star = Math.max(0, 1 - r) ** 2 + Math.max(0, 1 - Math.abs(dx) * 6) * Math.max(0, 1 - Math.abs(dy)) * 0.8
          + Math.max(0, 1 - Math.abs(dy) * 6) * Math.max(0, 1 - Math.abs(dx)) * 0.8;
        const v = Math.min(1, star);
        const i = (y * size + x) * 4;
        data[i] = 255;
        data[i + 1] = Math.round(180 + v * 60);
        data[i + 2] = Math.round(90 + v * 120);
        data[i + 3] = Math.round(v * 255);
      }
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.needsUpdate = true;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();

  const flashMat = new THREE.MeshBasicMaterial({
    map: coreTex, color: 0xffcf8a, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
  const quads = [];
  for (let i = 0; i < 3; i++) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), flashMat);
    q.position.z = -0.06 - i * 0.01;
    q.rotation.z = (i / 3) * Math.PI;
    quads.push(q);
    g.add(q);
  }
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xfff3d0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }),
  );
  core.position.z = -0.07;
  g.add(core);

  const light = new THREE.PointLight(0xffb060, 0, 7, 2);
  light.position.z = -0.12;
  g.add(light);

  g.userData = { flash: quads[0], quads, core, light, life: 0, tex: coreTex, keepLightVisible: false };
  g.visible = false;
  return g;
}

export function setMuzzleLightPermanent(muzzle) {
  if (!muzzle) return;
  muzzle.userData.keepLightVisible = true;
  muzzle.visible = true;
  for (const q of muzzle.userData.quads) q.visible = false;
  if (muzzle.userData.core) muzzle.userData.core.visible = false;
  if (muzzle.userData.light) muzzle.userData.light.intensity = 0;
}

export function fireMuzzleFlash(muzzle) {
  const u = muzzle.userData;
  u.life = 0.055;
  muzzle.visible = true;
  for (const q of u.quads) {
    q.visible = true;
    q.rotation.z = Math.random() * Math.PI * 2;
  }
  if (u.core) {
    u.core.visible = true;
    u.core.scale.setScalar(0.8 + Math.random() * 0.5);
  }
  const s = 0.8 + Math.random() * 0.7;
  for (const q of u.quads) q.scale.setScalar(s);
  u.light.intensity = 3.2;
}

export function updateMuzzleFlash(muzzle, dt) {
  const u = muzzle.userData;
  if (u.life > 0) {
    u.life -= dt;
    if (u.life <= 0) {
      u.light.intensity = 0;
      if (u.keepLightVisible) {
        for (const q of u.quads) q.visible = false;
        if (u.core) u.core.visible = false;
      } else {
        muzzle.visible = false;
      }
    } else {
      const k = Math.max(0, u.life / 0.055);
      u.light.intensity = 3.2 * k;
      for (const q of u.quads) q.material.opacity = 0.95 * k;
    }
  }
}
