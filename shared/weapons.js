// ============================================================
// FRAGLINE — shared weapon configuration
// Used by BOTH client (view models, animation, prediction) and
// server (authoritative damage / ammo validation).
// All values are fictional, game-balanced numbers.
// ============================================================

export const WEAPONS = {
  // ---- Assault Rifles ----
  vk7: {
    id: 'vk7', name: 'VK-7 Carbine', category: 'Assault Rifle',
    damage: 26, headshotMult: 2.0, fireRate: 720, // rpm
    magSize: 30, reserve: 120, reloadTime: 2.1, // seconds
    spreadHip: 0.028, spreadAds: 0.005, adsZoom: 1.35,
    recoil: 1.0, range: 120, falloffStart: 35, falloffEnd: 90,
    moveSpeed: 1.0, adsSpeed: 0.64, auto: true, pellets: 1,
    anim: {
      equip: 0.42, unequip: 0.28, reload: 2.1, inspect: 2.6, reloadStyle: 'rifle',
      bobAmp: 1.0, swayAmp: 1.0, recoilKick: 0.048, recoilRot: 0.042,
      adsPos: [0, -0.148, -0.32], hipPos: [0.165, -0.152, -0.500],
      hipRot: [0.030, 0.200, 0.050],
      sprintRot: [0.48, 0.35, 0.16], inspectRot: [0.4, -0.9, 0.2],
    },
    skinColors: [0x2b2f36, 0x3a4a3f, 0x5c3a2e, 0x2e3a5c, 0x6b6f75],
    price: 0,
  },
  viper: {
    id: 'viper', name: 'Viper-X Bullpup', category: 'Burst Rifle',
    damage: 24, headshotMult: 2.1, fireRate: 900, burst: 3, burstCooldown: 0.36,
    magSize: 30, reserve: 120, reloadTime: 2.0,
    spreadHip: 0.024, spreadAds: 0.003, adsZoom: 1.5,
    recoil: 0.72, range: 135, falloffStart: 42, falloffEnd: 105,
    moveSpeed: 1.01, adsSpeed: 0.66, auto: false, pellets: 1,
    anim: {
      equip: 0.4, unequip: 0.28, reload: 2.0, inspect: 2.5, reloadStyle: 'bullpup',
      bobAmp: 0.95, swayAmp: 0.95, recoilKick: 0.038, recoilRot: 0.035,
      adsPos: [0, -0.152, -0.31], hipPos: [0.168, -0.156, -0.485],
      hipRot: [0.028, 0.195, 0.048],
      sprintRot: [0.46, 0.34, 0.15], inspectRot: [0.38, -0.95, 0.22],
    },
    skinColors: [0x22262e, 0x1e4d40, 0x6e3a20, 0x3d2e5c, 0x9aa2ab],
    price: 0,
  },

  // ---- SMGs ----
  wasp9: {
    id: 'wasp9', name: 'Wasp-9 SMG', category: 'SMG',
    damage: 17, headshotMult: 1.8, fireRate: 900,
    magSize: 32, reserve: 128, reloadTime: 1.7,
    spreadHip: 0.042, spreadAds: 0.013, adsZoom: 1.25,
    recoil: 0.55, range: 80, falloffStart: 18, falloffEnd: 55,
    moveSpeed: 1.07, adsSpeed: 0.68, auto: true, pellets: 1,
    anim: {
      equip: 0.36, unequip: 0.24, reload: 1.7, inspect: 2.2, reloadStyle: 'smg',
      bobAmp: 1.2, swayAmp: 1.15, recoilKick: 0.028, recoilRot: 0.026,
      adsPos: [0, -0.142, -0.3], hipPos: [0.160, -0.148, -0.455],
      hipRot: [0.028, 0.205, 0.048],
      sprintRot: [0.54, 0.4, 0.2], inspectRot: [0.35, -1.1, 0.25],
    },
    skinColors: [0x33302b, 0x4a2e3a, 0x2e4a3a, 0x707070, 0x8a6d2f],
    price: 0,
  },
  striker: {
    id: 'striker', name: 'Striker-45 PDW', category: 'SMG',
    damage: 16, headshotMult: 1.75, fireRate: 1080,
    magSize: 40, reserve: 160, reloadTime: 1.9,
    spreadHip: 0.048, spreadAds: 0.016, adsZoom: 1.22,
    recoil: 0.48, range: 72, falloffStart: 15, falloffEnd: 48,
    moveSpeed: 1.08, adsSpeed: 0.70, auto: true, pellets: 1,
    anim: {
      equip: 0.35, unequip: 0.24, reload: 1.9, inspect: 2.2, reloadStyle: 'smg',
      bobAmp: 1.25, swayAmp: 1.2, recoilKick: 0.024, recoilRot: 0.024,
      adsPos: [0, -0.144, -0.29], hipPos: [0.158, -0.146, -0.445],
      hipRot: [0.030, 0.200, 0.046],
      sprintRot: [0.55, 0.42, 0.2], inspectRot: [0.34, -1.05, 0.22],
    },
    skinColors: [0x262930, 0x2a4f6e, 0x7c2d2d, 0x4b5320, 0xb8943e],
    price: 0,
  },

  // ---- Shotguns ----
  mule12: {
    id: 'mule12', name: 'Mule-12 Pump', category: 'Shotgun',
    damage: 12, headshotMult: 1.5, fireRate: 78,
    magSize: 6, reserve: 30, reloadTime: 2.6, shellReload: true,
    spreadHip: 0.072, spreadAds: 0.052, adsZoom: 1.15,
    recoil: 2.5, range: 45, falloffStart: 9, falloffEnd: 32,
    moveSpeed: 0.98, adsSpeed: 0.62, auto: false, pellets: 8,
    anim: {
      equip: 0.52, unequip: 0.34, reload: 2.6, inspect: 2.8, reloadStyle: 'shotgun', pumpAction: true,
      bobAmp: 0.85, swayAmp: 0.9, recoilKick: 0.105, recoilRot: 0.105,
      adsPos: [0, -0.15, -0.34], hipPos: [0.180, -0.168, -0.520],
      hipRot: [0.026, 0.185, 0.044],
      sprintRot: [0.45, 0.3, 0.1], inspectRot: [0.5, -0.7, 0.15],
    },
    skinColors: [0x4a3524, 0x2b2b2b, 0x5c2e2e, 0x3f4a3a, 0x6e5a3a],
    price: 0,
  },

  // ---- LMG ----
  warden: {
    id: 'warden', name: 'Warden-240 LMG', category: 'LMG',
    damage: 22, headshotMult: 1.85, fireRate: 640,
    magSize: 60, reserve: 180, reloadTime: 3.1,
    spreadHip: 0.052, spreadAds: 0.011, adsZoom: 1.32,
    recoil: 1.15, range: 130, falloffStart: 38, falloffEnd: 95,
    moveSpeed: 0.89, adsSpeed: 0.50, auto: true, pellets: 1,
    anim: {
      equip: 0.62, unequip: 0.42, reload: 3.1, inspect: 3.0, reloadStyle: 'lmg',
      bobAmp: 0.72, swayAmp: 0.75, recoilKick: 0.056, recoilRot: 0.048,
      adsPos: [0, -0.162, -0.35], hipPos: [0.195, -0.182, -0.535],
      hipRot: [0.024, 0.175, 0.038],
      sprintRot: [0.38, 0.25, 0.10], inspectRot: [0.42, -0.65, 0.12],
    },
    skinColors: [0x2a2d32, 0x454d38, 0x61412b, 0x2d4059, 0x7b7f87],
    price: 0,
  },

  // ---- Marksman Rifle ----
  kestrel: {
    id: 'kestrel', name: 'Kestrel DMR', category: 'Marksman',
    damage: 44, headshotMult: 2.2, fireRate: 260,
    magSize: 15, reserve: 75, reloadTime: 2.25,
    spreadHip: 0.046, spreadAds: 0.0018, adsZoom: 2.0,
    recoil: 1.55, range: 180, falloffStart: 50, falloffEnd: 135,
    moveSpeed: 0.96, adsSpeed: 0.58, auto: false, pellets: 1,
    anim: {
      equip: 0.48, unequip: 0.32, reload: 2.25, inspect: 2.7, reloadStyle: 'rifle',
      bobAmp: 0.88, swayAmp: 0.9, recoilKick: 0.075, recoilRot: 0.072,
      adsPos: [0, -0.156, -0.33], hipPos: [0.176, -0.164, -0.515],
      hipRot: [0.025, 0.190, 0.044],
      sprintRot: [0.44, 0.30, 0.12], inspectRot: [0.42, -0.80, 0.16],
    },
    skinColors: [0x23272e, 0x4f4332, 0x2c4238, 0x5c2b2b, 0x808792],
    price: 0,
  },

  // ---- Snipers ----
  longbow: {
    id: 'longbow', name: 'Longbow .50', category: 'Sniper',
    damage: 98, headshotMult: 2.4, fireRate: 46,
    magSize: 5, reserve: 25, reloadTime: 3.1,
    spreadHip: 0.085, spreadAds: 0.0004, adsZoom: 3.6, scoped: true, scopeType: 'heavy',
    recoil: 3.1, range: 230, falloffStart: 70, falloffEnd: 180,
    moveSpeed: 0.92, adsSpeed: 0.46, auto: false, pellets: 1,
    anim: {
      equip: 0.56, unequip: 0.38, reload: 3.1, inspect: 3.0, reloadStyle: 'sniper', boltAction: true,
      bobAmp: 0.68, swayAmp: 0.78, recoilKick: 0.135, recoilRot: 0.125,
      adsPos: [0, -0.178, -0.36], hipPos: [0.195, -0.176, -0.545],
      hipRot: [0.022, 0.180, 0.040],
      sprintRot: [0.40, 0.25, 0.08], inspectRot: [0.45, -0.60, 0.10],
    },
    skinColors: [0x2e3a2e, 0x3a2e2e, 0x232323, 0x4a4a52, 0x6b5a2e],
    price: 0,
  },
  spectre: {
    id: 'spectre', name: 'Spectre .338', category: 'Sniper',
    damage: 80, headshotMult: 2.4, fireRate: 64,
    magSize: 7, reserve: 35, reloadTime: 2.4,
    spreadHip: 0.072, spreadAds: 0.0006, adsZoom: 2.6, scoped: true, scopeType: 'tactical',
    recoil: 2.3, range: 200, falloffStart: 55, falloffEnd: 155,
    moveSpeed: 0.98, adsSpeed: 0.55, auto: false, pellets: 1,
    anim: {
      equip: 0.46, unequip: 0.30, reload: 2.4, inspect: 2.7, reloadStyle: 'sniper', boltAction: true,
      bobAmp: 0.80, swayAmp: 0.88, recoilKick: 0.105, recoilRot: 0.095,
      adsPos: [0, -0.170, -0.34], hipPos: [0.186, -0.168, -0.525],
      hipRot: [0.024, 0.186, 0.042],
      sprintRot: [0.43, 0.28, 0.10], inspectRot: [0.42, -0.72, 0.14],
    },
    skinColors: [0x20252d, 0x384b5c, 0x4d3a2c, 0x2f4538, 0x9aa2ae],
    price: 0,
  },

  // ---- Pistols / Secondaries ----
  p9: {
    id: 'p9', name: 'P9 Sidearm', category: 'Pistol',
    damage: 23, headshotMult: 2.1, fireRate: 390,
    magSize: 12, reserve: 60, reloadTime: 1.4,
    spreadHip: 0.028, spreadAds: 0.007, adsZoom: 1.2,
    recoil: 0.7, range: 90, falloffStart: 22, falloffEnd: 65,
    moveSpeed: 1.09, adsSpeed: 0.72, auto: false, pellets: 1,
    anim: {
      equip: 0.28, unequip: 0.18, reload: 1.4, inspect: 1.8, reloadStyle: 'pistol',
      bobAmp: 1.3, swayAmp: 1.25, recoilKick: 0.042, recoilRot: 0.048,
      adsPos: [0, -0.138, -0.28], hipPos: [0.150, -0.142, -0.400],
      hipRot: [0.032, 0.190, 0.044],
      sprintRot: [0.58, 0.44, 0.24], inspectRot: [0.3, -1.2, 0.3],
    },
    skinColors: [0x2b2b30, 0x8a8f96, 0x3a2e4a, 0x6e2e2e, 0xd8d8d8],
    price: 0,
  },
  hornet: {
    id: 'hornet', name: 'Hornet M9', category: 'Machine Pistol',
    damage: 15, headshotMult: 1.7, fireRate: 850,
    magSize: 20, reserve: 80, reloadTime: 1.6,
    spreadHip: 0.048, spreadAds: 0.017, adsZoom: 1.2,
    recoil: 0.58, range: 75, falloffStart: 15, falloffEnd: 50,
    moveSpeed: 1.08, adsSpeed: 0.69, auto: true, pellets: 1,
    anim: {
      equip: 0.30, unequip: 0.20, reload: 1.6, inspect: 1.9, reloadStyle: 'pistol',
      bobAmp: 1.25, swayAmp: 1.2, recoilKick: 0.034, recoilRot: 0.038,
      adsPos: [0, -0.14, -0.29], hipPos: [0.158, -0.148, -0.410],
      hipRot: [0.032, 0.195, 0.048],
      sprintRot: [0.56, 0.42, 0.22], inspectRot: [0.32, -1.15, 0.28],
    },
    skinColors: [0x1f1f22, 0x5c5c2e, 0x2e4a5c, 0x8a8f96, 0x4a2e3a],
    price: 0,
  },
  atlas: {
    id: 'atlas', name: 'Atlas .44', category: 'Revolver',
    damage: 48, headshotMult: 2.3, fireRate: 170,
    magSize: 6, reserve: 36, reloadTime: 2.15,
    spreadHip: 0.036, spreadAds: 0.005, adsZoom: 1.28,
    recoil: 1.9, range: 110, falloffStart: 28, falloffEnd: 78,
    moveSpeed: 1.06, adsSpeed: 0.66, auto: false, pellets: 1,
    anim: {
      equip: 0.36, unequip: 0.24, reload: 2.15, inspect: 2.3, reloadStyle: 'revolver',
      bobAmp: 1.15, swayAmp: 1.1, recoilKick: 0.095, recoilRot: 0.115,
      adsPos: [0, -0.140, -0.29], hipPos: [0.156, -0.146, -0.415],
      hipRot: [0.030, 0.188, 0.044],
      sprintRot: [0.54, 0.40, 0.20], inspectRot: [0.36, -1.25, 0.35],
    },
    skinColors: [0x8f969e, 0x23252a, 0x8f6b32, 0x592727, 0x2c475c],
    price: 0,
  },

  // ---- Melee ----
  knife: {
    id: 'knife', name: 'Combat Knife', category: 'Melee',
    damage: 55, headshotMult: 1.0, fireRate: 95,
    magSize: Infinity, reserve: Infinity, reloadTime: 0,
    spreadHip: 0, spreadAds: 0, adsZoom: 1.0,
    recoil: 0, range: 2.6, falloffStart: 99, falloffEnd: 100,
    moveSpeed: 1.15, adsSpeed: 1.0, auto: false, pellets: 1, melee: true,
    anim: {
      equip: 0.24, unequip: 0.16, reload: 0, inspect: 1.6, reloadStyle: 'melee',
      bobAmp: 1.45, swayAmp: 1.35, recoilKick: 0, recoilRot: 0,
      adsPos: [0, -0.2, -0.4], hipPos: [0.165, -0.170, -0.430],
      hipRot: [0.024, 0.175, 0.055],
      sprintRot: [0.48, 0.48, 0.28], inspectRot: [0.2, -1.3, 0.4],
    },
    skinColors: [0x9aa0a8, 0x2b2b2b, 0x8a6d2f, 0x5c2e2e, 0x3a4a5c],
    price: 0,
  },
  talon: {
    id: 'talon', name: 'Talon Karambit', category: 'Melee',
    damage: 50, headshotMult: 1.0, fireRate: 120,
    magSize: Infinity, reserve: Infinity, reloadTime: 0,
    spreadHip: 0, spreadAds: 0, adsZoom: 1.0,
    recoil: 0, range: 2.5, falloffStart: 99, falloffEnd: 100,
    moveSpeed: 1.18, adsSpeed: 1.0, auto: false, pellets: 1, melee: true,
    anim: {
      equip: 0.22, unequip: 0.15, reload: 0, inspect: 1.9, reloadStyle: 'melee',
      bobAmp: 1.5, swayAmp: 1.4, recoilKick: 0, recoilRot: 0,
      adsPos: [0, -0.2, -0.4], hipPos: [0.160, -0.168, -0.415],
      hipRot: [0.026, 0.180, 0.060],
      sprintRot: [0.45, 0.50, 0.32], inspectRot: [0.35, -1.7, 0.65],
    },
    skinColors: [0x2a2f36, 0xa8432b, 0x276b7c, 0xa68535, 0x623980],
    price: 0,
  },
};

export const WEAPON_LIST = Object.values(WEAPONS);

// Primary / secondary slots used by every loadout
export const SLOT_PRIMARY = ['vk7', 'viper', 'wasp9', 'striker', 'mule12', 'warden', 'kestrel', 'longbow', 'spectre'];
export const SLOT_SECONDARY = ['p9', 'hornet', 'atlas'];
export const SLOT_MELEE = ['knife', 'talon'];

export function getWeapon(id) { return WEAPONS[id] || WEAPONS.vk7; }
