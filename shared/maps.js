// ============================================================
// FRAGLINE — shared map data (original layouts)
// Each map: list of AABB colliders with render info, spawn
// points per team, bot waypoints, sky/fog/lighting theme.
// Boxes: { x, y, z, w, h, d, c (color), t (material tag) }
// y = base height (bottom). Ground plane is implicit at y=0.
// ============================================================

function box(x, y, z, w, h, d, c, t = 'solid') {
  return { x, y, z, w, h, d, c, t };
}

// ---------------- MAP 1: FOUNDRY (industrial) ----------------
const FOUNDRY = {
  id: 'foundry', name: 'Foundry', theme: 'industrial',
  sky: 0x1a2233, fog: [0x1a2233, 40, 140],
  sun: { color: 0xffe0b3, intensity: 1.6, pos: [40, 60, 20] },
  ambient: 0x445566, ambientIntensity: 0.55,
  ground: 0x3a3f46, groundDetail: 0x2e333a,
  bounds: 70, // playable half-extent  // --- art direction (phase 22 renderer) ---
  skyTop: 0x14203a, skyHorizon: 0x35526f, skyGround: 0x1e232a, skyIntensity: 1.0,
  hemiSky: 0x4d6b8c, hemiGround: 0x1e2228, ambientLift: 0.14,
  groundMaterial: 'asphalt', groundTile: 5, dustColor: 0xffd9a8,
  shadowExtent: 34, aoRadius: 1.9,
  lights: [
    // furnace core: the room's key warm light, flickering like real fire
    { pos: [0, 3.4, 0], color: 0xff7a2e, intensity: 26, distance: 34, flicker: 0.18, fixtureSize: [3.2, 0.2, 3.2] },
    // work lamps over the container lanes
    { pos: [-38, 5.2, -26], color: 0xffe0b0, intensity: 14, distance: 26 },
    { pos: [38, 5.2, 26], color: 0xffe0b0, intensity: 14, distance: 26 },
    // cool spill from the warehouse gensets
    { pos: [-52, 4.4, 8], color: 0x6fa8ff, intensity: 9, distance: 22 },
  ],
  bounds: 70, // playable half-extent
  boxes: [
    // perimeter walls
    box(0, 0, -70, 144, 6, 2, 0x4a5058), box(0, 0, 70, 144, 6, 2, 0x4a5058),
    box(-70, 0, 0, 2, 6, 144, 0x4a5058), box(70, 0, 0, 2, 6, 144, 0x4a5058),
    // central furnace block
    box(0, 0, 0, 14, 7, 14, 0x5c4632, 'metal'),
    box(0, 7, 0, 10, 1.2, 10, 0x6e563e, 'metal'),
    // mid cover crates
    box(-20, 0, -18, 4, 2.2, 4, 0x6e563e, 'crate'), box(-20, 2.2, -18, 3, 1.8, 3, 0x7d6547, 'crate'),
    box(20, 0, 18, 4, 2.2, 4, 0x6e563e, 'crate'), box(20, 2.2, 18, 3, 1.8, 3, 0x7d6547, 'crate'),
    box(20, 0, -18, 4, 2.2, 4, 0x6e563e, 'crate'), box(-20, 0, 18, 4, 2.2, 4, 0x6e563e, 'crate'),
    // container rows (lanes)
    box(-38, 0, -30, 16, 3, 4, 0x3a5c6e, 'container'), box(-38, 0, -22, 16, 3, 4, 0x6e3a3a, 'container'),
    box(38, 0, 30, 16, 3, 4, 0x3a5c6e, 'container'), box(38, 0, 22, 16, 3, 4, 0x6e3a3a, 'container'),
    box(-38, 0, 30, 16, 3, 4, 0x6e3a3a, 'container'), box(38, 0, -30, 16, 3, 4, 0x3a5c6e, 'container'),
    // side warehouses
    box(-52, 0, 0, 14, 5, 20, 0x4f5a66, 'metal'), box(52, 0, 0, 14, 5, 20, 0x4f5a66, 'metal'),
    // catwalk platforms (standable)
    box(-14, 3.2, -34, 12, 0.5, 6, 0x707880, 'metal'),
    box(14, 3.2, 34, 12, 0.5, 6, 0x707880, 'metal'),
    box(-34, 3.2, 14, 6, 0.5, 12, 0x707880, 'metal'),
    box(34, 3.2, -14, 6, 0.5, 12, 0x707880, 'metal'),
    // ramps to catwalks
    box(-14, 0, -41, 4, 3.2, 8, 0x5a646e, 'metal'), box(14, 0, 41, 4, 3.2, 8, 0x5a646e, 'metal'),
    box(-41, 0, 14, 8, 3.2, 4, 0x5a646e, 'metal'), box(41, 0, -14, 8, 3.2, 4, 0x5a646e, 'metal'),
    // scattered cover
    box(-8, 0, 28, 3, 1.4, 3, 0x6e563e, 'crate'), box(8, 0, -28, 3, 1.4, 3, 0x6e563e, 'crate'),
    box(-28, 0, 8, 3, 1.4, 3, 0x6e563e, 'crate'), box(28, 0, -8, 3, 1.4, 3, 0x6e563e, 'crate'),
    box(0, 0, -44, 8, 2.4, 3, 0x4f5a66, 'metal'), box(0, 0, 44, 8, 2.4, 3, 0x4f5a66, 'metal'),
    box(-44, 0, 0, 3, 2.4, 8, 0x4f5a66, 'metal'), box(44, 0, 0, 3, 2.4, 8, 0x4f5a66, 'metal'),
    // pillars
    box(-30, 0, -44, 2, 5, 2, 0x5a646e, 'metal'), box(30, 0, 44, 2, 5, 2, 0x5a646e, 'metal'),
    box(-30, 0, 44, 2, 5, 2, 0x5a646e, 'metal'), box(30, 0, -44, 2, 5, 2, 0x5a646e, 'metal'),
  ],
  spawns: {
    A: [[-60, 0, -60], [-60, 0, -50], [-50, 0, -60], [-60, 0, 60], [-60, 0, 50], [-50, 0, 60], [-60, 0, 0], [-42, 0, 0]],
    B: [[60, 0, 60], [60, 0, 50], [50, 0, 60], [60, 0, -60], [60, 0, -50], [50, 0, -60], [60, 0, 0], [42, 0, 0]],
    FFA: [[-60, 0, -60], [60, 0, 60], [-60, 0, 60], [60, 0, -60], [0, 0, -58], [0, 0, 58], [-61, 0, 0], [61, 0, 0]],
  },
  waypoints: [
    [0, 0, -50], [0, 0, 50], [-50, 0, 0], [50, 0, 0], [0, 0, 0],
    [-30, 0, -30], [30, 0, 30], [-30, 0, 30], [30, 0, -30],
    [-14, 3.7, -34], [14, 3.7, 34], [-34, 3.7, 14], [34, 3.7, -14],
    [-20, 0, -18], [20, 0, 18], [-20, 0, 18], [20, 0, -18],
    [-38, 0, -26], [38, 0, 26], [-38, 0, 26], [38, 0, -26],
    [0, 0, -28], [0, 0, 28], [-28, 0, 0], [28, 0, 0],
  ],
};

// ---------------- MAP 2: DUSK YARDS (desert town) ----------------
const DUSK = {
  id: 'dusk', name: 'Dusk Yards', theme: 'desert',
  sky: 0x2b1f2e, fog: [0x3a2430, 35, 130],
  sun: { color: 0xff9a5c, intensity: 1.7, pos: [-50, 35, -30] },
  ambient: 0x664455, ambientIntensity: 0.5,
  ground: 0x8a6a4a, groundDetail: 0x75573c,
  bounds: 70,  // --- art direction (phase 22 renderer) ---
  skyTop: 0x2b2340, skyHorizon: 0xd98342, skyGround: 0x3a2a24, skyIntensity: 1.0,
  hemiSky: 0xff9e63, hemiGround: 0x3b2a22, ambientLift: 0.12,
  groundMaterial: 'sand', groundTile: 9, dustColor: 0xffc48a,
  shadowExtent: 36, aoRadius: 1.7, fogScale: 1.05,
  lights: [
    { pos: [0, 4.2, -24], color: 0xffb066, intensity: 12, distance: 22, flicker: 0.1 },
    { pos: [0, 4.2, 24], color: 0xffb066, intensity: 12, distance: 22, flicker: 0.1 },
    { pos: [-56, 10.6, -56], color: 0xffd9a0, intensity: 16, distance: 30 },
    { pos: [56, 10.6, 56], color: 0xffd9a0, intensity: 16, distance: 30 },
  ],
  boxes: [
    box(0, 0, -70, 144, 6, 2, 0x9a7a56), box(0, 0, 70, 144, 6, 2, 0x9a7a56),
    box(-70, 0, 0, 2, 6, 144, 0x9a7a56), box(70, 0, 0, 2, 6, 144, 0x9a7a56),
    // central mesa block
    box(0, 0, 0, 16, 5, 16, 0xa8845c, 'rock'),
    box(0, 5, 0, 10, 1.5, 10, 0xb8936a, 'rock'),
    // adobe buildings
    box(-34, 0, -34, 14, 6, 12, 0xb08a5e, 'adobe'), box(34, 0, 34, 14, 6, 12, 0xb08a5e, 'adobe'),
    box(-34, 0, 34, 12, 5, 14, 0xa8845c, 'adobe'), box(34, 0, -34, 12, 5, 14, 0xa8845c, 'adobe'),
    // rooftops standable
    box(-34, 6, -34, 12, 0.5, 10, 0xc09a6e, 'adobe'), box(34, 6, 34, 12, 0.5, 10, 0xc09a6e, 'adobe'),
    // market stalls / crates
    box(-16, 0, -16, 4, 1.6, 4, 0x8a6a3a, 'crate'), box(16, 0, 16, 4, 1.6, 4, 0x8a6a3a, 'crate'),
    box(16, 0, -16, 4, 1.6, 4, 0x8a6a3a, 'crate'), box(-16, 0, 16, 4, 1.6, 4, 0x8a6a3a, 'crate'),
    box(-16, 1.6, -16, 3, 1.4, 3, 0x9a7a46, 'crate'), box(16, 1.6, 16, 3, 1.4, 3, 0x9a7a46, 'crate'),
    // rock formations
    box(-46, 0, -10, 6, 4, 6, 0x9a7a56, 'rock'), box(46, 0, 10, 6, 4, 6, 0x9a7a56, 'rock'),
    box(-10, 0, -46, 6, 4, 6, 0x9a7a56, 'rock'), box(10, 0, 46, 6, 4, 6, 0x9a7a56, 'rock'),
    box(-46, 0, 24, 5, 3, 5, 0xa8845c, 'rock'), box(46, 0, -24, 5, 3, 5, 0xa8845c, 'rock'),
    // walls (lanes)
    box(-24, 0, -52, 2, 3, 16, 0xb08a5e, 'adobe'), box(24, 0, 52, 2, 3, 16, 0xb08a5e, 'adobe'),
    box(-52, 0, 24, 16, 3, 2, 0xb08a5e, 'adobe'), box(52, 0, -24, 16, 3, 2, 0xb08a5e, 'adobe'),
    box(0, 0, -24, 14, 2.2, 2, 0xa8845c, 'adobe'), box(0, 0, 24, 14, 2.2, 2, 0xa8845c, 'adobe'),
    box(-24, 0, 0, 2, 2.2, 14, 0xa8845c, 'adobe'), box(24, 0, 0, 2, 2.2, 14, 0xa8845c, 'adobe'),
    // towers
    box(-56, 0, -56, 8, 9, 8, 0xb08a5e, 'adobe'), box(56, 0, 56, 8, 9, 8, 0xb08a5e, 'adobe'),
    box(-56, 9, -56, 7, 0.5, 7, 0xc09a6e, 'adobe'), box(56, 9, 56, 7, 0.5, 7, 0xc09a6e, 'adobe'),
    // ramps
    box(-56, 0, -46, 4, 9, 12, 0xa8845c, 'adobe'), box(56, 0, 46, 4, 9, 12, 0xa8845c, 'adobe'),
    // scattered cover
    box(-8, 0, 40, 3, 1.3, 3, 0x8a6a3a, 'crate'), box(8, 0, -40, 3, 1.3, 3, 0x8a6a3a, 'crate'),
    box(-40, 0, -8, 3, 1.3, 3, 0x8a6a3a, 'crate'), box(40, 0, 8, 3, 1.3, 3, 0x8a6a3a, 'crate'),
    box(-14, 0, -40, 4, 1.8, 2, 0x9a7a56, 'rock'), box(14, 0, 40, 4, 1.8, 2, 0x9a7a56, 'rock'),
  ],
  spawns: {
    A: [[-60, 0, -60], [-60, 0, -50], [-50, 0, -60], [-60, 0, 60], [-60, 0, 50], [-50, 0, 60], [-60, 0, 0], [-42, 0, 0]],
    B: [[60, 0, 60], [60, 0, 50], [50, 0, 60], [60, 0, -60], [60, 0, -50], [50, 0, -60], [60, 0, 0], [42, 0, 0]],
    FFA: [[-60, 0, -60], [60, 0, 60], [-60, 0, 60], [60, 0, -60], [0, 0, -58], [0, 0, 58], [-58, 0, 0], [58, 0, 0]],
  },
  waypoints: [
    [0, 0, -50], [0, 0, 50], [-50, 0, 0], [50, 0, 0], [0, 0, 0],
    [-30, 0, -30], [30, 0, 30], [-30, 0, 30], [30, 0, -30],
    [-34, 6.5, -34], [34, 6.5, 34], [-56, 9.5, -56], [56, 9.5, 56],
    [-16, 0, -16], [16, 0, 16], [-16, 0, 16], [16, 0, -16],
    [-46, 0, -10], [46, 0, 10], [-10, 0, -46], [10, 0, 46],
    [0, 0, -28], [0, 0, 28], [-28, 0, 0], [28, 0, 0],
  ],
};


// ---------------- MAP 3: SPIRE (vertical three-lane arena) ----------------
// Design intent: tight centre tower forcing vertical fights, mirrored
// outer lanes for flanks, and two overpasses that reward map control.
const SPIRE = {
  id: 'spire', name: 'Spire', theme: 'vertical',
  sky: 0x161a24, fog: [0x161a24, 35, 130],
  sun: { color: 0xcfe2ff, intensity: 1.5, pos: [-30, 70, 40] },
  ambient: 0x39465c, ambientIntensity: 0.6,
  ground: 0x2b3038, groundDetail: 0x242830,
  bounds: 68,  // --- art direction (phase 22 renderer) ---
  skyTop: 0x0f1a30, skyHorizon: 0x27405e, skyGround: 0x151a22, skyIntensity: 0.95,
  hemiSky: 0x3a5478, hemiGround: 0x191d24, ambientLift: 0.12,
  groundMaterial: 'tile', groundTile: 4.5, dustColor: 0xa9d8ff,
  shadowExtent: 32, aoRadius: 1.6,
  lights: [
    // neon lane marking: magenta west, cyan east
    { pos: [-30, 6.6, -30], color: 0xff3d7f, intensity: 18, distance: 28, fixtureSize: [10, 0.16, 0.16] },
    { pos: [30, 6.6, 30], color: 0x35d7ff, intensity: 18, distance: 28, fixtureSize: [10, 0.16, 0.16] },
    { pos: [-30, 6.6, 30], color: 0x35d7ff, intensity: 14, distance: 26, fixtureSize: [10, 0.16, 0.16] },
    { pos: [30, 6.6, -30], color: 0xff3d7f, intensity: 14, distance: 26, fixtureSize: [10, 0.16, 0.16] },
    // spire summit beacon
    { pos: [0, 13.6, 0], color: 0x9fe8ff, intensity: 20, distance: 34, fixtureSize: [2.6, 0.2, 2.6] },
  ],
  boxes: [
    // perimeter
    box(0, 0, -68, 140, 8, 2, 0x424954), box(0, 0, 68, 140, 8, 2, 0x424954),
    box(-68, 0, 0, 2, 8, 140, 0x424954), box(68, 0, 0, 2, 8, 140, 0x424954),
    // central spire (staged tiers)
    box(0, 0, 0, 12, 4, 12, 0x4d5665, 'metal'),
    box(0, 4, 0, 9, 3.5, 9, 0x5b6577, 'metal'),
    box(0, 7.5, 0, 6.5, 3.5, 6.5, 0x69748a, 'metal'),
    box(0, 11, 0, 4.5, 2, 4.5, 0x7a869d, 'metal'),
    // spiral ramps up the spire
    box(-9, 0, 2, 7, 2.4, 4, 0x545e6e, 'metal'),
    box(2, 0, -9, 4, 4.6, 7, 0x545e6e, 'metal'),
    box(9, 0, -2, 7, 6.8, 4, 0x545e6e, 'metal'),
    box(-2, 0, 9, 4, 9.0, 7, 0x545e6e, 'metal'),
    // overpasses linking the lanes
    box(-30, 5.5, -30, 34, 0.6, 5, 0x6b7688, 'metal'),
    box(30, 5.5, 30, 34, 0.6, 5, 0x6b7688, 'metal'),
    box(-30, 5.5, 30, 34, 0.6, 5, 0x6b7688, 'metal'),
    box(30, 5.5, -30, 34, 0.6, 5, 0x6b7688, 'metal'),
    // overpass supports
    box(-45, 0, -32, 3, 5.5, 3, 0x4d5665, 'metal'), box(-15, 0, -28, 3, 5.5, 3, 0x4d5665, 'metal'),
    box(45, 0, 32, 3, 5.5, 3, 0x4d5665, 'metal'), box(15, 0, 28, 3, 5.5, 3, 0x4d5665, 'metal'),
    box(-45, 0, 32, 3, 5.5, 3, 0x4d5665, 'metal'), box(-15, 0, 28, 3, 5.5, 3, 0x4d5665, 'metal'),
    box(45, 0, -32, 3, 5.5, 3, 0x4d5665, 'metal'), box(15, 0, -28, 3, 5.5, 3, 0x4d5665, 'metal'),
    // ramps onto the overpasses (both sides, mirrored)
    box(-46, 0, -20, 3, 5.5, 10, 0x59636f, 'metal'), box(46, 0, 20, 3, 5.5, 10, 0x59636f, 'metal'),
    box(-20, 0, 46, 10, 5.5, 3, 0x59636f, 'metal'), box(20, 0, -46, 10, 5.5, 3, 0x59636f, 'metal'),
    // lane cover: low walls
    box(-34, 0, 8, 2, 2.6, 18, 0x4a525e, 'wall'), box(34, 0, -8, 2, 2.6, 18, 0x4a525e, 'wall'),
    box(8, 0, 34, 18, 2.6, 2, 0x4a525e, 'wall'), box(-8, 0, -34, 18, 2.6, 2, 0x4a525e, 'wall'),
    // sniper perches on the long axis
    box(0, 0, -54, 10, 3.2, 8, 0x505967, 'metal'),
    box(0, 0, 54, 10, 3.2, 8, 0x505967, 'metal'),
    // scattered crates
    box(-22, 0, -14, 3, 1.5, 3, 0x6a5a45, 'crate'), box(22, 0, 14, 3, 1.5, 3, 0x6a5a45, 'crate'),
    box(14, 0, -22, 3, 1.5, 3, 0x6a5a45, 'crate'), box(-14, 0, 22, 3, 1.5, 3, 0x6a5a45, 'crate'),
    box(-52, 0, 0, 6, 2.2, 6, 0x5d6775, 'metal'), box(52, 0, 0, 6, 2.2, 6, 0x5d6775, 'metal'),
  ],
  spawns: {
    A: [[-58, 0, -40], [-58, 0, -50], [-50, 0, -58], [-58, 0, 0], [-58, 0, 40], [-58, 0, 50], [-50, 0, 58], [-58, 8, 0]],
    B: [[58, 0, 40], [58, 0, 50], [50, 0, 58], [58, 0, 0], [58, 0, -40], [58, 0, -50], [50, 0, -58], [58, 8, 0]],
    FFA: [[-58, 0, -40], [58, 0, 40], [-58, 0, 40], [58, 0, -40], [0, 0, -58], [0, 0, 58], [-56, 0, 0], [56, 0, 0]],
  },
  waypoints: [
    [0, 0, -50], [0, 0, 50], [-52, 0, 0], [52, 0, 0],
    [0, 0, -16], [0, 0, 16], [-16, 0, 0], [16, 0, 0],
    [0, 13, 0],          // spire summit
    [-30, 6.2, -30], [30, 6.2, 30], [-30, 6.2, 30], [30, 6.2, -30],
    [-44, 0, -24], [44, 0, 24], [-24, 0, 44], [24, 0, -44],
    [-34, 0, 0], [34, 0, 0], [0, 0, 34], [0, 0, -34],
    [-22, 0, -22], [22, 0, 22], [22, 0, -22], [-22, 0, 22],
    [0, 8, -40], [0, 8, 40],
  ],
};

export const MAPS = { foundry: FOUNDRY, dusk: DUSK, spire: SPIRE };
export const MAP_LIST = [FOUNDRY, DUSK, SPIRE];

export function getMap(id) { return MAPS[id] || FOUNDRY; }
