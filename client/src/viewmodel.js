// ============================================================
// FRAGLINE — procedural weapon view models
// Each weapon is assembled from primitives with a distinct
// silhouette. Skins tint the main body material.
// ============================================================
import * as THREE from 'three';

function mat(color, rough = 0.55, metal = 0.35) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}
function box(w, h, d, color, x = 0, y = 0, z = 0, rough, metal) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, rough, metal));
  m.position.set(x, y, z);
  return m;
}
function cyl(r, len, color, x = 0, y = 0, z = 0, axis = 'z') {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat(color));
  m.position.set(x, y, z);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  return m;
}

export function buildWeaponModel(weaponId, skinColor) {
  const g = new THREE.Group();
  const body = skinColor;
  const dark = 0x1c1e22, grip = 0x141518;

  switch (weaponId) {
    case 'vk7': { // rifle: long receiver, carry handle, mag
      g.add(box(0.055, 0.075, 0.42, body, 0, 0, -0.08));
      g.add(box(0.04, 0.03, 0.3, dark, 0, 0.045, -0.1));
      g.add(cyl(0.016, 0.16, dark, 0, 0.005, -0.36));
      g.add(box(0.045, 0.11, 0.07, grip, 0, -0.08, 0.02));
      g.add(box(0.04, 0.13, 0.06, body, 0, -0.09, -0.14));
      g.add(box(0.02, 0.05, 0.02, dark, 0, 0.075, -0.05)); // rear sight
      g.add(box(0.02, 0.05, 0.02, dark, 0, 0.075, -0.24)); // front sight
      g.add(box(0.05, 0.04, 0.1, grip, 0, -0.05, -0.3)); // foregrip
      break;
    }
    case 'wasp9': { // smg: compact, suppressor, stick mag
      g.add(box(0.05, 0.07, 0.3, body, 0, 0, -0.05));
      g.add(cyl(0.02, 0.12, dark, 0, 0.005, -0.26));
      g.add(box(0.035, 0.14, 0.05, grip, 0, -0.1, -0.06));
      g.add(box(0.04, 0.05, 0.05, grip, 0, -0.06, 0.06));
      g.add(box(0.015, 0.04, 0.015, dark, 0, 0.06, -0.02));
      g.add(box(0.045, 0.03, 0.08, dark, 0, -0.045, -0.16));
      break;
    }
    case 'mule12': { // shotgun: thick barrel, pump, bead sight
      g.add(box(0.06, 0.08, 0.34, body, 0, 0, -0.06));
      g.add(cyl(0.024, 0.3, dark, 0, 0.02, -0.32));
      g.add(cyl(0.02, 0.26, grip, 0, -0.02, -0.3));
      g.add(box(0.05, 0.09, 0.09, grip, 0, -0.075, 0.05));
      g.add(box(0.055, 0.05, 0.16, grip, 0, -0.03, -0.18)); // pump
      g.add(box(0.012, 0.03, 0.012, dark, 0, 0.055, -0.44));
      break;
    }
    case 'longbow': { // sniper: very long, scope, bipod-ish
      g.add(box(0.055, 0.075, 0.5, body, 0, 0, -0.12));
      g.add(cyl(0.014, 0.34, dark, 0, 0.005, -0.5));
      g.add(cyl(0.028, 0.16, dark, 0, 0.085, -0.08)); // scope
      g.add(box(0.04, 0.1, 0.06, grip, 0, -0.08, 0.08));
      g.add(box(0.04, 0.12, 0.06, body, 0, -0.09, -0.2));
      g.add(box(0.045, 0.05, 0.12, grip, 0, -0.05, -0.34));
      g.add(box(0.03, 0.04, 0.03, dark, 0, 0.06, -0.16));
      break;
    }
    case 'p9': { // pistol: slide + grip
      g.add(box(0.04, 0.05, 0.2, body, 0, 0.02, -0.04));
      g.add(box(0.038, 0.1, 0.055, grip, 0, -0.05, 0.03));
      g.add(box(0.01, 0.02, 0.01, dark, 0, 0.055, -0.12));
      g.add(box(0.042, 0.02, 0.05, dark, 0, -0.005, 0.05));
      break;
    }
    case 'hornet': { // machine pistol: extended mag, muzzle brake
      g.add(box(0.042, 0.05, 0.22, body, 0, 0.02, -0.04));
      g.add(box(0.036, 0.13, 0.05, grip, 0, -0.07, 0.02));
      g.add(box(0.03, 0.03, 0.06, dark, 0, 0.02, -0.17));
      g.add(box(0.01, 0.018, 0.01, dark, 0, 0.055, -0.13));
      break;
    }
    case 'knife': { // melee: blade + handle
      g.add(box(0.012, 0.035, 0.3, 0xb8bec8, 0, 0.02, -0.18, 0.25, 0.9));
      g.add(box(0.03, 0.045, 0.1, grip, 0, -0.01, 0.03));
      g.add(box(0.05, 0.015, 0.02, dark, 0, 0.005, -0.02));
      break;
    }
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

// Muzzle flash: additive sprite-ish plane + point light, toggled per shot.
export function buildMuzzleFlash() {
  const g = new THREE.Group();
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffc266, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), flashMat);
  flash.position.z = -0.05;
  g.add(flash);
  const light = new THREE.PointLight(0xffa040, 0, 6);
  light.position.z = -0.1;
  g.add(light);
  g.userData = { flash, light, life: 0 };
  g.visible = false;
  return g;
}

export function fireMuzzleFlash(muzzle) {
  const u = muzzle.userData;
  u.life = 0.05;
  muzzle.visible = true;
  u.flash.rotation.z = Math.random() * Math.PI;
  u.flash.scale.setScalar(0.8 + Math.random() * 0.7);
  u.light.intensity = 2.2;
}

export function updateMuzzleFlash(muzzle, dt) {
  const u = muzzle.userData;
  if (u.life > 0) {
    u.life -= dt;
    if (u.life <= 0) { muzzle.visible = false; u.light.intensity = 0; }
  }
}
