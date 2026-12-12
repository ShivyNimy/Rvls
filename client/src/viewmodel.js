// ============================================================
// FRAGLINE — procedural weapon view models
// Every weapon is assembled from primitives into a distinct
// silhouette with real material separation: anodised receiver,
// gunmetal barrel/bolt, polymer furniture, rubber grips, glass
// optics and a tinted skin stripe. Geometry is authored around
// the same origin/scale the animator expects (barrel down -Z).
// ============================================================
import * as THREE from 'three';
import { MaterialLibrary } from './materials.js';

// ---- shared material library (small maps: the viewmodel is close to camera) ----
let _lib = null;
function lib() {
  if (!_lib) {
    _lib = new MaterialLibrary({ quality: 1, maxTextureSize: 128, anisotropy: 4, envIntensity: 1.9 });
  }
  return _lib;
}
// Gun tints are multiplied by the albedo map, so a very dark tint landed the
// whole weapon near black however much light reached it. Lift each tint to a
// workable albedo while keeping its hue.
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
// rubber detail (grip texture, ports, vents) used to sit at 0.09 albedo, which
// is a black hole on a dark map — 0.16 still reads as black rubber, but keeps
// its shape once the emissive floor is added.
const mRubber = (color = 0x121316) => lib().get('rubber', { color: lift(color, 0.17), repeat: 1, ao: false });
const mLens = () => lib().glass({ color: 0x8fd4ff, transmission: 0.55, roughness: 0.04, thickness: 0.05 });

const STYLE = {
  // 1.2.4: everything moved up a stop. Against a dusk sky the old values
  // resolved to a black silhouette with no readable surface at all.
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

// picatinny rail: evenly spaced cross slats, cheap and reads instantly
function rail(len, material, x = 0, y = 0, zStart = 0, slats = 7) {
  const g = new THREE.Group();
  g.add(box(0.026, 0.008, len, material, x, y, zStart - len / 2));
  for (let i = 0; i < slats; i++) {
    const t = (i + 0.5) / slats;
    g.add(box(0.03, 0.006, len / slats * 0.42, material, x, y + 0.007, zStart - t * len));
  }
  return g;
}

// vented handguard: shell + holes faked with dark inset slots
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
  g.add(box(0.03, 0.006, 0.052, materialDark, 0, -0.052, z));           // guard bottom
  g.add(box(0.03, 0.03, 0.006, materialDark, 0, -0.038, z - 0.026));    // front of guard
  const t = box(0.008, 0.026, 0.008, materialSteel, 0, -0.042, z + 0.004);
  t.rotation.x = -0.35;
  g.add(t);
  return g;
}

function skinStripe(skinColor, w, h, d, x, y, z) {
  // a thin engraved plate in the skin colour: the "skin" reads as inlay, not paint
  return box(w, h, d, mEngraved(skinColor), x, y, z);
}

// ---------------- weapon builders ----------------
function buildVk7(skin) {
  const g = new THREE.Group();
  const ano = mAno(STYLE.dark);
  const steel = mGun(STYLE.steel);
  const poly = mPoly(0x363b42);
  const rub = mRubber();

  // receiver: main body plus a slimmer upper
  g.add(box(0.056, 0.072, 0.3, ano, 0, 0, -0.1));
  g.add(box(0.05, 0.024, 0.26, ano, 0, 0.048, -0.11));
  // skin inlay along both flats, plus receiver bolt heads
  g.add(skinStripe(skin, 0.004, 0.013, 0.13, 0.029, 0.012, -0.1));
  g.add(skinStripe(skin, 0.004, 0.013, 0.13, -0.029, 0.012, -0.1));
  for (const z of [-0.2, -0.14, -0.08, -0.02]) {
    g.add(cyl(0.005, 0.005, 0.004, mGun(0x6f767e), 0.029, -0.014, z, 'x', 6));
  }
  // dust cover + ejection port
  g.add(box(0.03, 0.01, 0.09, mGun(STYLE.bright), 0.012, 0.03, -0.14));
  g.add(box(0.006, 0.022, 0.055, mRubber(0x05060a), 0.028, 0.012, -0.13));
  // charging handle
  g.add(box(0.014, 0.012, 0.05, steel, -0.032, 0.03, -0.03));
  g.add(cyl(0.008, 0.008, 0.03, steel, -0.032, 0.03, -0.005, 'x'));
  // handguard with vent slots + bottom rail
  g.add(box(0.05, 0.05, 0.2, poly, 0, -0.004, -0.31));
  g.add(vents(5, poly, mRubber(0x05060a), 0, -0.004, -0.25, 0.035));
  g.add(rail(0.16, ano, 0, -0.033, -0.22, 6));
  // barrel + muzzle device
  g.add(cyl(0.011, 0.011, 0.2, steel, 0, 0.004, -0.44));
  g.add(cyl(0.017, 0.015, 0.05, mGun(STYLE.dark), 0, 0.004, -0.545));
  g.add(cyl(0.019, 0.019, 0.008, steel, 0, 0.004, -0.567));
  // gas block
  g.add(box(0.028, 0.028, 0.03, steel, 0, 0.022, -0.4));
  // magazine: curved, ribbed
  const mag = new THREE.Group();
  mag.add(box(0.036, 0.12, 0.062, mAno(0x2c2f34), 0, -0.09, 0.0));
  for (let i = 0; i < 3; i++) mag.add(box(0.038, 0.006, 0.05, ano, 0, -0.06 - i * 0.03, 0));
  mag.position.set(0, -0.046, -0.13);
  mag.rotation.x = 0.16;
  g.add(mag);
  // pistol grip + trigger
  const grip = box(0.036, 0.1, 0.052, poly, 0, -0.075, 0.03);
  grip.rotation.x = -0.28;
  g.add(grip);
  g.add(box(0.038, 0.02, 0.006, rub, 0, -0.09, 0.055));
  g.add(triggerGroup(ano, steel, 0.0));
  // stock: a solid buffer tube with a comb and butt pad — a 14 mm rod reads
  // as a wire coat hanger once it leaves the receiver
  g.add(cyl(0.026, 0.026, 0.17, ano, 0, 0.004, 0.115));
  g.add(box(0.036, 0.042, 0.055, ano, 0, 0.004, 0.06));   // buffer tube collar
  g.add(box(0.048, 0.07, 0.075, poly, 0, -0.006, 0.205)); // stock body
  g.add(box(0.044, 0.026, 0.09, poly, 0, 0.026, 0.19));   // cheek comb
  g.add(box(0.052, 0.085, 0.018, rub, 0, -0.006, 0.245)); // butt pad
  g.add(box(0.05, 0.012, 0.02, rub, 0, -0.038, 0.20));
  // sights: rear aperture + front post on the rail
  g.add(box(0.02, 0.026, 0.012, ano, 0, 0.072, 0.02));
  g.add(box(0.026, 0.004, 0.006, steel, 0, 0.076, 0.015));
  g.add(box(0.014, 0.03, 0.012, ano, 0, 0.07, -0.42));
  g.add(box(0.003, 0.012, 0.003, mRubber(0x101014), 0, 0.08, -0.42));
  // sling loop
  g.add(cyl(0.008, 0.008, 0.004, steel, 0.03, -0.02, 0.04, 'x', 8));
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
  // suppressor stack
  g.add(cyl(0.023, 0.023, 0.16, mGun(0x2a2d33), 0, 0.004, -0.27));
  for (let i = 0; i < 4; i++) g.add(cyl(0.025, 0.025, 0.006, steel, 0, 0.004, -0.21 - i * 0.04));
  g.add(cyl(0.019, 0.023, 0.014, steel, 0, 0.004, -0.355));
  // short handguard
  g.add(box(0.044, 0.042, 0.1, poly, 0, -0.004, -0.16));
  g.add(rail(0.08, ano, 0, -0.03, -0.13, 4));
  // stick magazine
  const mag = box(0.032, 0.15, 0.05, mAno(0x2b2e33), 0, -0.094, -0.05);
  mag.rotation.x = 0.1;
  g.add(mag);
  g.add(box(0.036, 0.014, 0.054, ano, 0, -0.172, -0.042));
  // grip + trigger
  const grip = box(0.034, 0.09, 0.048, poly, 0, -0.07, 0.05);
  grip.rotation.x = -0.3;
  g.add(grip);
  g.add(box(0.036, 0.018, 0.006, rub, 0, -0.085, 0.072));
  g.add(triggerGroup(ano, steel, 0.02));
  // folding stock, folded along the body
  g.add(cyl(0.008, 0.008, 0.12, ano, 0.026, 0.004, 0.1));
  g.add(box(0.016, 0.05, 0.03, poly, 0.026, 0.0, 0.16));
  // optic: small tube with a glowing dot
  g.add(cyl(0.016, 0.016, 0.05, ano, 0, 0.062, -0.02));
  g.add(cyl(0.013, 0.013, 0.004, mLens(), 0, 0.062, -0.046));
  const dot = mesh(new THREE.SphereGeometry(0.0022, 6, 6), lib().emissive(0xff4030, 4));
  dot.position.set(0, 0.062, -0.044);
  g.add(dot);
  g.add(box(0.012, 0.02, 0.012, ano, 0, 0.045, -0.02));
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
  // barrel + heat shield + mag tube
  g.add(cyl(0.019, 0.019, 0.34, steel, 0, 0.022, -0.3));
  g.add(cyl(0.024, 0.024, 0.03, mGun(STYLE.dark), 0, 0.022, -0.475));
  g.add(cyl(0.014, 0.014, 0.3, mGun(0x2e3136), 0, -0.014, -0.28));
  g.add(cyl(0.02, 0.02, 0.03, steel, 0, -0.014, -0.44));
  // pump with grip ridges
  const pump = new THREE.Group();
  pump.add(box(0.052, 0.046, 0.15, poly, 0, 0.004, 0));
  for (let i = 0; i < 5; i++) pump.add(box(0.054, 0.05, 0.008, rub, 0, 0.004, -0.06 + i * 0.028));
  pump.position.set(0, 0.0, -0.28);
  g.add(pump);
  // top rail + bead sight
  g.add(rail(0.14, ano, 0, 0.042, -0.02, 5));
  g.add(box(0.008, 0.01, 0.008, lib().emissive(0xffdd88, 1.6), 0, 0.052, -0.455));
  // loading gate + trigger
  g.add(box(0.02, 0.016, 0.05, mGun(STYLE.dark), 0, -0.04, -0.08));
  g.add(triggerGroup(ano, steel, 0.0));
  // stock: wrist + comb + recoil pad
  const wrist = box(0.04, 0.05, 0.1, poly, 0, -0.024, 0.12);
  wrist.rotation.x = -0.16;
  g.add(wrist);
  g.add(box(0.044, 0.07, 0.1, poly, 0, -0.018, 0.21));
  g.add(box(0.046, 0.075, 0.014, rub, 0, -0.02, 0.285));
  g.add(box(0.03, 0.012, 0.05, ano, 0, 0.014, 0.2));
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
  // fluted barrel + muzzle brake
  g.add(cyl(0.013, 0.013, 0.4, steel, 0, 0.004, -0.46));
  for (let i = 0; i < 5; i++) g.add(cyl(0.015, 0.015, 0.05, mGun(0x30333a), 0, 0.004, -0.32 - i * 0.08));
  g.add(cyl(0.019, 0.019, 0.045, mGun(STYLE.dark), 0, 0.004, -0.675));
  g.add(box(0.042, 0.008, 0.05, steel, 0, 0.004, -0.675));
  // chassis handguard
  g.add(box(0.046, 0.046, 0.22, ano, 0, -0.006, -0.36));
  g.add(vents(4, ano, mRubber(0x05060a), 0, -0.006, -0.3, 0.05));
  g.add(rail(0.18, ano, 0, -0.032, -0.28, 6));
  // scope: tube, objective bell, turrets, lens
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
  // scope mounts
  g.add(box(0.026, 0.04, 0.02, ano, 0, 0.068, -0.14));
  g.add(box(0.026, 0.04, 0.02, ano, 0, 0.068, 0.02));
  // bolt handle
  const bolt = box(0.012, 0.012, 0.05, steel, 0.034, 0.012, 0.03);
  bolt.rotation.z = -0.5;
  g.add(bolt);
  g.add(mesh(new THREE.SphereGeometry(0.011, 8, 6), steel, 0.052, 0.024, 0.03));
  // magazine + grip + trigger
  g.add(box(0.036, 0.09, 0.07, mAno(0x2a2d32), 0, -0.07, -0.14));
  const grip = box(0.034, 0.1, 0.05, poly, 0, -0.078, 0.06);
  grip.rotation.x = -0.26;
  g.add(grip);
  g.add(box(0.036, 0.02, 0.006, rub, 0, -0.095, 0.082));
  g.add(triggerGroup(ano, steel, 0.02));
  // stock with cheek riser + adjustable butt
  g.add(cyl(0.016, 0.016, 0.1, ano, 0, 0.004, 0.16));
  g.add(box(0.048, 0.06, 0.16, poly, 0, -0.008, 0.26));
  g.add(box(0.03, 0.016, 0.08, ano, 0, 0.03, 0.24));
  g.add(box(0.05, 0.075, 0.016, rub, 0, -0.008, 0.348));
  return g;
}

function buildP9(skin) {
  const g = new THREE.Group();
  const ano = mAno(0x212429);
  const steel = mGun(0x9ba2ab);
  const poly = mPoly(0x2b2d31);
  const rub = mRubber();

  // slide with serrations
  g.add(box(0.038, 0.044, 0.19, ano, 0, 0.018, -0.05));
  g.add(box(0.036, 0.014, 0.17, steel, 0, 0.044, -0.05));
  for (let i = 0; i < 5; i++) g.add(box(0.04, 0.026, 0.004, mGun(0x3a3e45), 0, 0.02, 0.02 + i * 0.008));
  // skin inlay
  g.add(skinStripe(skin, 0.04, 0.008, 0.06, 0, 0.03, -0.1));
  // frame + rail + trigger guard
  g.add(box(0.034, 0.02, 0.16, poly, 0, -0.008, -0.05));
  g.add(rail(0.06, ano, 0, -0.022, -0.1, 3));
  g.add(triggerGroup(ano, steel, -0.02));
  // barrel + crown
  g.add(cyl(0.009, 0.009, 0.04, steel, 0, 0.018, -0.152));
  // grip with texture panels
  const grip = box(0.036, 0.1, 0.052, poly, 0, -0.062, 0.032);
  grip.rotation.x = -0.22;
  g.add(grip);
  g.add(box(0.038, 0.08, 0.008, rub, 0, -0.062, 0.055));
  // magazine base + extension
  g.add(box(0.032, 0.014, 0.05, ano, 0, -0.116, 0.028));
  // sights: rear notch + front dot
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
  // compensator with ports
  const comp = new THREE.Group();
  comp.add(box(0.03, 0.03, 0.07, mGun(STYLE.dark), 0, 0.016, 0));
  for (let i = 0; i < 3; i++) comp.add(box(0.032, 0.006, 0.008, mRubber(0x0a0b0e), 0, 0.03, -0.02 + i * 0.018));
  comp.position.set(0, 0, -0.19);
  g.add(comp);
  // slide serrations
  for (let i = 0; i < 6; i++) g.add(box(0.042, 0.024, 0.004, mGun(0x3a3e45), 0, 0.018, 0.03 + i * 0.007));
  // extended magazine
  g.add(box(0.032, 0.13, 0.05, mAno(0x2b2e33), 0, -0.075, 0.02));
  g.add(box(0.036, 0.016, 0.054, ano, 0, -0.142, 0.02));
  for (let i = 0; i < 3; i++) g.add(box(0.034, 0.005, 0.05, ano, 0, -0.09 - i * 0.02, 0.02));
  // grip + trigger
  const grip = box(0.036, 0.09, 0.05, poly, 0, -0.05, 0.055);
  grip.rotation.x = -0.24;
  g.add(grip);
  g.add(box(0.038, 0.075, 0.008, rub, 0, -0.05, 0.078));
  g.add(triggerGroup(ano, steel, -0.01));
  // mini red dot
  g.add(box(0.02, 0.02, 0.03, ano, 0, 0.056, -0.02));
  g.add(cyl(0.011, 0.011, 0.03, ano, 0, 0.056, -0.02));
  const dot = mesh(new THREE.SphereGeometry(0.002, 6, 6), lib().emissive(0xff2d20, 4.5), 0, 0.056, -0.032);
  g.add(dot);
  g.add(box(0.008, 0.01, 0.008, steel, 0, 0.05, -0.14));
  return g;
}

function buildKnife(skin) {
  const g = new THREE.Group();
  const blade = mGun(0xc2c8d0);
  const edge = mGun(0xe8edf3);
  const rub = mRubber(0x17181c);
  const steel = mGun(STYLE.dark);

  // tanto profile: thick spine, tapered tip
  const bladeGeo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // left face
    -0.006, 0.016, 0.0, -0.006, 0.014, -0.215, -0.006, -0.004, -0.185,
    -0.006, 0.016, 0.0, -0.006, -0.004, -0.185, -0.006, -0.012, -0.05,
    // right face
    0.006, 0.016, 0.0, 0.006, -0.004, -0.185, 0.006, 0.014, -0.215,
    0.006, 0.016, 0.0, 0.006, -0.012, -0.05, 0.006, -0.004, -0.185,
  ]);
  bladeGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  // the blade material samples the albedo map, so it needs a uv set
  const uv = new Float32Array((verts.length / 3) * 2);
  for (let i = 0; i < verts.length / 3; i++) {
    uv[i * 2] = (verts[i * 3 + 2] + 0.28) / 0.28;
    uv[i * 2 + 1] = (verts[i * 3 + 1] + 0.014) / 0.032;
  }
  bladeGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  bladeGeo.computeVertexNormals();
  const bladeMesh = new THREE.Mesh(bladeGeo, blade);
  g.add(bladeMesh);
  // cutting edge highlight (thin bright strip) + spine
  const edgeStrip = box(0.0026, 0.004, 0.15, edge, 0, -0.009, -0.11);
  edgeStrip.rotation.x = 0.07;
  g.add(edgeStrip);
  g.add(box(0.014, 0.005, 0.18, steel, 0, 0.015, -0.1));
  // fuller / skin accent groove
  g.add(skinStripe(skin, 0.013, 0.003, 0.09, 0, 0.008, -0.08));
  // guard
  g.add(box(0.028, 0.012, 0.014, steel, 0, 0.0, 0.0));
  // handle with paracord wraps
  g.add(box(0.022, 0.032, 0.11, rub, 0, -0.002, 0.058));
  for (let i = 0; i < 5; i++) {
    const wrap = box(0.026, 0.036, 0.008, mPoly(0x3a3026), 0, -0.002, 0.02 + i * 0.02);
    wrap.rotation.z = (i % 2 ? 1 : -1) * 0.25;
    g.add(wrap);
  }
  // pommel
  g.add(cyl(0.014, 0.012, 0.014, steel, 0, -0.002, 0.118));
  g.add(cyl(0.006, 0.006, 0.006, mGun(STYLE.bright), 0, -0.002, 0.126));
  return g;
}

const BUILDERS = {
  vk7: buildVk7,
  wasp9: buildWasp9,
  mule12: buildMule12,
  longbow: buildLongbow,
  p9: buildP9,
  hornet: buildHornet,
  knife: buildKnife,
};

/**
 * Build the first-person weapon model.
 * @param {string} weaponId one of the keys in shared/weapons.js
 * @param {number} skinColor tint for the inlay plates
 */

// ---------------- first-person arms ----------------
// A weapon alone in the corner of the screen reads as a floating prop. These
// are procedural gloved hands and sleeves that actually hold it: one hand on
// the pistol grip, one on the handguard (or cupping the grip on a pistol).
export const HAND_ANCHORS = {
  // grip hand sits on the pistol grip; support hand on the fore-end.
  // local units, weapon space (barrel points down -Z)
  vk7: { grip: [0, -0.094, 0.032], fore: [0.002, -0.022, -0.30], style: 'rifle' },
  wasp9: { grip: [0, -0.086, 0.052], fore: [0.002, -0.018, -0.245], style: 'rifle' },
  mule12: { grip: [0, -0.094, 0.062], fore: [0.002, 0.0, -0.28], style: 'rifle' },
  longbow: { grip: [0, -0.07, 0.05], fore: [0.002, -0.03, -0.26], style: 'rifle' },
  p9: { grip: [0, -0.078, 0.036], fore: [0.006, -0.088, 0.006], style: 'pistol' },
  hornet: { grip: [0, -0.066, 0.058], fore: [0.006, -0.076, 0.024], style: 'pistol' },
  knife: { grip: [0, -0.004, 0.07], fore: null, style: 'blade' },
};

const mGlove = () => lib().get('rubber', { color: lift(0x9c8a6c, 0.52), repeat: 1, ao: false });
const mGloveDark = () => lib().get('rubber', { color: lift(0x6b5c45, 0.34), repeat: 1, ao: false });
const mKnuckle = () => lib().get('gunmetal', { color: lift(0x6d6a63, 0.42), repeat: 1, ao: false, roughness: 1.3 });
const mSleeve = () => lib().get('plastic', { color: lift(0x2b2d30, 0.22), repeat: 1, ao: false, roughness: 1.5 });
const mCuff = () => lib().get('rubber', { color: lift(0x4a4438, 0.30), repeat: 1, ao: false });

// One hand wrapping a grip. `fingers` decides which way the fingers curl:
// downward around a horizontal fore-end, or forward around a vertical grip.
function buildHand({ style, mirror = false }) {
  const h = new THREE.Group();
  const glove = mGlove();
  const dark = mGloveDark();
  const knuckle = mKnuckle();
  const side = mirror ? -1 : 1;

  // palm: a little wider than the grip so it reads at a glance
  h.add(box(0.055, 0.072, 0.052, glove, 0, 0.002, 0.004));
  // back of the hand, facing the player (the part actually on camera)
  h.add(box(0.05, 0.058, 0.016, glove, 0, 0.006, -0.028));
  h.add(box(0.046, 0.014, 0.01, knuckle, 0, 0.028, -0.035));      // knuckle ridge
  h.add(box(0.012, 0.03, 0.008, knuckle, side * 0.019, 0.012, -0.034)); // index knuckle

  if (style === 'pistol') {
    // fingers wrap around the front strap
    for (let i = 0; i < 3; i++) {
      const y = -0.014 - i * 0.019;
      h.add(box(0.05, 0.017, 0.042, glove, 0, y, 0.03));
      h.add(box(0.044, 0.014, 0.016, dark, 0, y - 0.004, 0.056));
    }
    // thumb laid along the frame
    h.add(box(0.016, 0.052, 0.02, glove, side * 0.026, 0.004, 0.008));
  } else {
    // fingers curl down and around a horizontal fore-end
    for (let i = 0; i < 4; i++) {
      const z = -0.024 + i * 0.016;
      h.add(box(0.052, 0.017, 0.017, glove, 0, -0.03, z));
      h.add(box(0.046, 0.013, 0.014, dark, 0, -0.045, z));
    }
    // thumb hooks over the top
    h.add(box(0.018, 0.018, 0.05, glove, side * 0.027, 0.012, -0.002));
  }
  return h;
}

// Short cuff at the wrist. Long forearms look like planks in first person —
// the sleeves are what fill the corner of the screen in a bad viewmodel — so
// the hands carry the pose and the cuff only suggests where the arm goes.
function buildCuff(dir, len = 0.30) {
  const g = new THREE.Group();
  const axis = new THREE.Vector3(...dir).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  // A straight, wrist-thick tube that leaves the frame instead of a flared
  // cone pointing at the lens: a taper end-on reads as a lampshade, not an arm.
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.031, len, 14), mSleeve());
  sleeve.position.copy(axis.clone().multiplyScalar(len / 2));
  sleeve.quaternion.copy(quat);
  g.add(sleeve);
  const cuffBand = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.022, 14), mCuff());
  cuffBand.position.copy(axis.clone().multiplyScalar(0.028));
  cuffBand.quaternion.copy(quat);
  g.add(cuffBand);
  const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 8), mGlove());
  g.add(wrist);
  return g;
}

// kept for callers that want a full forearm (unused by the view model)
function buildArm(dir, len) {
  const g = new THREE.Group();
  const axis = new THREE.Vector3(...dir).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  // A forearm is ~7 cm across; anything thicker fills the screen because the
  // sleeve is the nearest thing to the camera in the whole frame.
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.034, len, 12, 1, false), mSleeve());
  sleeve.position.copy(axis.clone().multiplyScalar(len / 2));
  sleeve.quaternion.copy(quat);
  g.add(sleeve);
  // rolled cuff at the wrist
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.029, 0.026, 12), mCuff());
  cuff.position.copy(axis.clone().multiplyScalar(0.014));
  cuff.quaternion.copy(quat);
  g.add(cuff);
  // wrist joint
  const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.029, 10, 8), mGlove());
  wrist.position.copy(axis.clone().multiplyScalar(-0.002));
  g.add(wrist);
  return g;
}

// Attach both hands (and the arms behind them) to a weapon model group.
function attachHands(group, weaponId) {
  const cfg = HAND_ANCHORS[weaponId];
  if (!cfg) return;
  const arms = new THREE.Group();
  arms.name = 'hands';

  const grip = new THREE.Group();
  grip.position.set(...cfg.grip);
  const right = buildHand({ style: cfg.style });
  // the strong hand comes from the lower right, past the bottom of the frame
  grip.add(buildCuff([0.26, -1.0, 0.52]));
  grip.add(right);
  arms.add(grip);

  if (cfg.fore) {
    const fore = new THREE.Group();
    fore.position.set(...cfg.fore);
    const left = buildHand({ style: cfg.style === 'pistol' ? 'pistol' : 'rifle', mirror: true });
    if (cfg.style === 'pistol') left.position.set(0, -0.012, -0.028);
    fore.add(buildCuff([-0.45, -1.0, 0.20], 0.17));
    fore.add(left);
    arms.add(fore);
  }

  group.add(arms);
  group.traverse((o) => {
    if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; if (o.material) o.material.fog = false; }
  });
}

// The view model must never depend on where the sun happens to be. A constant
// self-lit floor (emissive = albedo x 0.34) means map lighting only decides the
// shading: the silhouette, the material separation and the gloves stay visible
// on the darkest map instead of collapsing into a black cut-out.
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
  // The models are authored at true scale; trim them slightly and push them
  // forward so the stock never intrudes into the near plane.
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
      // the viewmodel sits inside the near plane; keep it out of fog
      if (o.material) o.material.fog = false;
    }
  });
  readableFloor(g);
  return g;
}

export const WEAPON_MODEL_IDS = Object.keys(BUILDERS);

// ---------------- muzzle flash ----------------
// Crossed additive quads with a hot core, a smoke puff sprite and a
// short-lived point light so shots light up nearby geometry.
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
        // four-point star with a hot centre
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

  g.userData = { flash: quads[0], quads, core, light, life: 0, tex: coreTex };
  g.visible = false;
  return g;
}

export function fireMuzzleFlash(muzzle) {
  const u = muzzle.userData;
  u.life = 0.055;
  muzzle.visible = true;
  for (const q of u.quads) q.rotation.z = Math.random() * Math.PI * 2;
  const s = 0.8 + Math.random() * 0.7;
  for (const q of u.quads) q.scale.setScalar(s);
  u.core.scale.setScalar(0.8 + Math.random() * 0.5);
  u.light.intensity = 3.2;
}

export function updateMuzzleFlash(muzzle, dt) {
  const u = muzzle.userData;
  if (u.life > 0) {
    u.life -= dt;
    if (u.life <= 0) {
      muzzle.visible = false;
      u.light.intensity = 0;
    } else {
      const k = Math.max(0, u.life / 0.055);
      u.light.intensity = 3.2 * k;
      for (const q of u.quads) q.material.opacity = 0.95 * k;
    }
  }
}
