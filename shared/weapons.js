// ============================================================
// FRAGLINE — shared weapon configuration
// Used by BOTH client (view models, animation, prediction) and
// server (authoritative damage / ammo validation).
// All values are fictional, game-balanced numbers.
// ============================================================

export const WEAPONS = {
  // ---- Assault Rifle ----
  vk7: {
    id: 'vk7', name: 'VK-7 Carbine', category: 'Assault Rifle',
    damage: 26, headshotMult: 2.0, fireRate: 720, // rpm
    magSize: 30, reserve: 120, reloadTime: 2.1, // seconds
    spreadHip: 0.028, spreadAds: 0.006, adsZoom: 1.35,
    recoil: 1.0, range: 120, falloffStart: 35, falloffEnd: 90,
    moveSpeed: 1.0, adsSpeed: 0.62, auto: true, pellets: 1,
    anim: { // animation personality
      equip: 0.45, unequip: 0.3, reload: 2.1, inspect: 2.6,
      bobAmp: 1.0, swayAmp: 1.0, recoilKick: 0.05, recoilRot: 0.045,
      adsPos: [0, -0.148, -0.32], hipPos: [0.165, -0.152, -0.500],
        hipRot: [0.030, 0.200, 0.050],
      sprintRot: [0.5, 0.35, 0.15], inspectRot: [0.4, -0.9, 0.2],
    },
    skinColors: [0x2b2f36, 0x3a4a3f, 0x5c3a2e, 0x2e3a5c, 0x6b6f75],
    price: 0,
  },
  // ---- SMG ----
  wasp9: {
    id: 'wasp9', name: 'Wasp-9 SMG', category: 'SMG',
    damage: 17, headshotMult: 1.8, fireRate: 900,
    magSize: 32, reserve: 128, reloadTime: 1.7,
    spreadHip: 0.045, spreadAds: 0.014, adsZoom: 1.25,
    recoil: 0.55, range: 80, falloffStart: 18, falloffEnd: 55,
    moveSpeed: 1.06, adsSpeed: 0.66, auto: true, pellets: 1,
    anim: {
      equip: 0.38, unequip: 0.26, reload: 1.7, inspect: 2.2,
      bobAmp: 1.25, swayAmp: 1.15, recoilKick: 0.03, recoilRot: 0.028,
      adsPos: [0, -0.142, -0.3], hipPos: [0.160, -0.148, -0.455],
        hipRot: [0.028, 0.205, 0.048],
      sprintRot: [0.55, 0.4, 0.2], inspectRot: [0.35, -1.1, 0.25],
    },
    skinColors: [0x33302b, 0x4a2e3a, 0x2e4a3a, 0x707070, 0x8a6d2f],
    price: 0,
  },
  // ---- Shotgun ----
  mule12: {
    id: 'mule12', name: 'Mule-12 Pump', category: 'Shotgun',
    damage: 11, headshotMult: 1.5, fireRate: 75,
    magSize: 6, reserve: 30, reloadTime: 2.8, shellReload: true,
    spreadHip: 0.075, spreadAds: 0.055, adsZoom: 1.15,
    recoil: 2.6, range: 45, falloffStart: 8, falloffEnd: 30,
    moveSpeed: 0.97, adsSpeed: 0.6, auto: false, pellets: 8,
    anim: {
      equip: 0.55, unequip: 0.35, reload: 2.8, inspect: 2.8,
      bobAmp: 0.85, swayAmp: 0.9, recoilKick: 0.11, recoilRot: 0.11,
      adsPos: [0, -0.15, -0.34], hipPos: [0.180, -0.168, -0.520],
        hipRot: [0.026, 0.185, 0.044],
      sprintRot: [0.45, 0.3, 0.1], inspectRot: [0.5, -0.7, 0.15],
    },
    skinColors: [0x4a3524, 0x2b2b2b, 0x5c2e2e, 0x3f4a3a, 0x6e5a3a],
    price: 0,
  },
  // ---- Sniper ----
  longbow: {
    id: 'longbow', name: 'Longbow .50', category: 'Sniper',
    damage: 95, headshotMult: 2.2, fireRate: 45,
    magSize: 5, reserve: 25, reloadTime: 3.2,
    spreadHip: 0.09, spreadAds: 0.0008, adsZoom: 3.2,
    recoil: 3.2, range: 220, falloffStart: 60, falloffEnd: 160,
    moveSpeed: 0.92, adsSpeed: 0.45, auto: false, pellets: 1,
    anim: {
      equip: 0.6, unequip: 0.4, reload: 3.2, inspect: 3.0,
      bobAmp: 0.7, swayAmp: 0.8, recoilKick: 0.14, recoilRot: 0.13,
      adsPos: [0, -0.155, -0.36], hipPos: [0.195, -0.176, -0.545],
        hipRot: [0.022, 0.180, 0.040],
      sprintRot: [0.4, 0.25, 0.08], inspectRot: [0.45, -0.6, 0.1],
    },
    skinColors: [0x2e3a2e, 0x3a2e2e, 0x232323, 0x4a4a52, 0x6b5a2e],
    price: 0,
  },
  // ---- Pistol ----
  p9: {
    id: 'p9', name: 'P9 Sidearm', category: 'Pistol',
    damage: 22, headshotMult: 2.1, fireRate: 380,
    magSize: 12, reserve: 60, reloadTime: 1.4,
    spreadHip: 0.03, spreadAds: 0.008, adsZoom: 1.2,
    recoil: 0.7, range: 90, falloffStart: 22, falloffEnd: 65,
    moveSpeed: 1.08, adsSpeed: 0.7, auto: false, pellets: 1,
    anim: {
      equip: 0.3, unequip: 0.2, reload: 1.4, inspect: 1.8,
      bobAmp: 1.35, swayAmp: 1.3, recoilKick: 0.045, recoilRot: 0.05,
      adsPos: [0, -0.138, -0.28], hipPos: [0.150, -0.142, -0.400],
        hipRot: [0.032, 0.190, 0.044],
      sprintRot: [0.6, 0.45, 0.25], inspectRot: [0.3, -1.2, 0.3],
    },
    skinColors: [0x2b2b30, 0x8a8f96, 0x3a2e4a, 0x6e2e2e, 0xd8d8d8],
    price: 0,
  },
  // ---- Machine pistol ----
  hornet: {
    id: 'hornet', name: 'Hornet M9', category: 'Machine Pistol',
    damage: 15, headshotMult: 1.7, fireRate: 850,
    magSize: 20, reserve: 80, reloadTime: 1.6,
    spreadHip: 0.05, spreadAds: 0.018, adsZoom: 1.2,
    recoil: 0.6, range: 75, falloffStart: 15, falloffEnd: 50,
    moveSpeed: 1.07, adsSpeed: 0.68, auto: true, pellets: 1,
    anim: {
      equip: 0.32, unequip: 0.22, reload: 1.6, inspect: 1.9,
      bobAmp: 1.3, swayAmp: 1.25, recoilKick: 0.035, recoilRot: 0.04,
      adsPos: [0, -0.14, -0.29], hipPos: [0.158, -0.148, -0.410],
        hipRot: [0.032, 0.195, 0.048],
      sprintRot: [0.58, 0.42, 0.22], inspectRot: [0.32, -1.15, 0.28],
    },
    skinColors: [0x1f1f22, 0x5c5c2e, 0x2e4a5c, 0x8a8f96, 0x4a2e3a],
    price: 0,
  },
  // ---- Melee ----
  knife: {
    id: 'knife', name: 'Combat Knife', category: 'Melee',
    damage: 55, headshotMult: 1.0, fireRate: 90,
    magSize: Infinity, reserve: Infinity, reloadTime: 0,
    spreadHip: 0, spreadAds: 0, adsZoom: 1.0,
    recoil: 0, range: 2.6, falloffStart: 99, falloffEnd: 100,
    moveSpeed: 1.14, adsSpeed: 1.0, auto: false, pellets: 1, melee: true,
    anim: {
      equip: 0.25, unequip: 0.18, reload: 0, inspect: 1.6,
      bobAmp: 1.5, swayAmp: 1.4, recoilKick: 0, recoilRot: 0,
      adsPos: [0, -0.2, -0.4], hipPos: [0.165, -0.170, -0.430],
        hipRot: [0.024, 0.175, 0.055],
      sprintRot: [0.5, 0.5, 0.3], inspectRot: [0.2, -1.3, 0.4],
    },
    skinColors: [0x9aa0a8, 0x2b2b2b, 0x8a6d2f, 0x5c2e2e, 0x3a4a5c],
    price: 0,
  },
};

export const WEAPON_LIST = Object.values(WEAPONS);

// Primary / secondary slots used by every loadout
export const SLOT_PRIMARY = ['vk7', 'wasp9', 'mule12', 'longbow'];
export const SLOT_SECONDARY = ['p9', 'hornet'];
export const SLOT_MELEE = ['knife'];

export function getWeapon(id) { return WEAPONS[id] || WEAPONS.vk7; }
