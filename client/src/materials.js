// ============================================================
// FRAGLINE — procedural PBR material library
// Textures are generated as raw pixel buffers (no canvas, no network
// assets) and uploaded as DataTextures. Each surface produces:
//   albedo   RGB   (sRGB)
//   ORM      RGB   R = ambient occlusion, G = roughness, B = metalness
//   normal   RGB   (tangent-space, derived from the height field)
// Everything is deterministic from a seed, so a map looks the same on
// every run and every device.
//
// Resolution scales with the graphics preset: a phone at Very Low
// generates 128px surfaces, Ultra generates 512px. Generation happens
// once per surface type and is cached, so load cost stays flat.
// ============================================================
import * as THREE from 'three';

// ---------------- deterministic noise ----------------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable value noise on a `period` x `period` lattice.
function lattice(period, rand) {
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return g;
}

function smooth(t) { return t * t * (3 - 2 * t); }

export function valueNoise(grid, period, x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smooth(x - x0), fy = smooth(y - y0);
  const at = (i, j) => grid[(((j % period) + period) % period) * period + (((i % period) + period) % period)];
  const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

// Fractal sum of tileable noise octaves; returns 0..1
export function fbm(grids, periods, x, y, octaves = 4) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    const p = periods[Math.min(o, periods.length - 1)];
    sum += valueNoise(grids[Math.min(o, grids.length - 1)], p, x * p, y * p) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

// ---------------- surface kinds ----------------
// Each generator fills height/rough/metal/albedo conventions for one look.
// Coordinates are normalised 0..1 across the tile.
const SURFACES = {
  // poured concrete: fine speckle, aggregate pits, hairline cracks
  concrete(c, size, rand, o) {
    const { u, v, f, n } = c;
    const speck = f(0, 1) * 0.35 + f(1, 3) * 0.4 + n * 0.25;
    const stain = Math.max(0, f(2, 2, 3) - 0.55) * 1.4;
    const crack = Math.pow(Math.abs(f(3, 2, 2) - 0.5), 8) * 26;
    const height = 0.55 + speck * 0.12 - stain * 0.18 - crack * 0.5;
    const tone = 0.52 - speck * 0.14 - stain * 0.1 - crack * 0.22;
    u[0] = tone * 0.98; u[1] = tone * 1.0; u[2] = tone * 1.02;
    v[0] = 0.92 - speck * 0.1 + stain * 0.06;      // roughness
    v[1] = 0.02;                                    // metalness
    o.height[0] = height;
  },

  // brushed / painted steel panels with a weld seam and rust bleed
  metal(c, size, rand, o) {
    const { u, v, f, n } = c;
    // horizontal brushing: high-frequency bands stretched along one axis
    const brush = f(4, 26) * 0.55 + f(14, 40) * 0.3 + n * 0.15;
    const rust = Math.max(0, f(5, 3) - 0.78) * 1.6;          // sparse corrosion
    const grime = Math.pow(f(2, 2), 2) * 0.12;
    const seam = Math.abs(((c.px / size) % 1) - 0.5) < 0.0012 ? 1 : 0;
    const height = 0.72 + brush * 0.03 - rust * 0.12 - seam * 0.25;
    const base = 0.4 + brush * 0.1 - grime;
    u[0] = base * (1 - rust * 0.55) + rust * 0.42;
    u[1] = base * (1 - rust * 0.65) + rust * 0.26;
    u[2] = base * (1 - rust * 0.75) + rust * 0.18;
    v[0] = 0.3 + brush * 0.14 + rust * 0.45;
    v[1] = 0.92 * (1 - rust * 0.8);
    o.height[0] = height;
  },

  // painted shipping container: ribs, chipped paint, rust at the base
  container(c, size, rand, o) {
    const { u, v, f, n } = c;
    const rib = 0.5 + 0.5 * Math.sin(c.px * 0.5);       // vertical corrugation
    const chip = Math.max(0, f(6, 5, 3) - 0.6) * 2.4;
    const grime = Math.pow(c.py / size, 2) * 0.5;
    const height = 0.5 + rib * 0.4 - chip * 0.15;
    const base = 0.4 + rib * 0.12;
    u[0] = base * (1 - chip * 0.5) + chip * 0.45;
    u[1] = base * (1 - chip * 0.6) + chip * 0.28;
    u[2] = base * (1 - chip * 0.7) + chip * 0.18;
    v[0] = 0.55 + chip * 0.35 + grime * 0.2 + (1 - rib) * 0.1;
    v[1] = 0.62 * (1 - chip * 0.9);
    o.height[0] = height;
  },

  // reclaimed timber: four planks per tile, lengthwise grain, knots, end wear
  wood(c, size, rand, o) {
    const { u, v, f, n } = c;
    const planks = 4;
    const plankPx = size / planks;
    const row = Math.floor(c.py / plankPx);
    const rowT = (c.py % plankPx) / plankPx;          // 0..1 across one plank
    const seamEdge = rowT < 0.035 || rowT > 0.965;
    // grain runs along the plank, offset per plank so seams never line up
    const warp = f(7, 2) * 1.4 + row * 0.7;
    const grain = 0.5 + 0.5 * Math.sin(rowT * 22 + warp * 5 + f(8, 9) * 2.4);
    const fine = f(17, 14) * 0.35;
    const knot = Math.max(0, 0.3 - Math.hypot(c.tu - 0.32 - row * 0.11, c.tv - (row + 0.55) / planks)) * 4.5;
    const height = 0.62 + grain * 0.14 + fine * 0.08 - (seamEdge ? 0.4 : 0) - knot * 0.3;
    const base = 0.3 + grain * 0.2 + fine * 0.08;
    u[0] = base * 1.42 * (1 - knot * 0.45);
    u[1] = base * 0.94 * (1 - knot * 0.45);
    u[2] = base * 0.58 * (1 - knot * 0.45);
    v[0] = 0.72 - grain * 0.14 + knot * 0.18 + (seamEdge ? 0.12 : 0);
    v[1] = 0.0;
    o.height[0] = height;
  },

  // worn asphalt with puddle patches (low roughness -> reads as wet)
  asphalt(c, size, rand, o) {
    const { u, v, f, n } = c;
    const grit = f(9, 12, 3) * 0.6 + n * 0.4;
    const puddle = Math.max(0, f(10, 2, 2) - 0.58) * 2.6;
    const height = 0.5 + grit * 0.3 - puddle * 0.25;
    const tone = 0.2 + grit * 0.13;
    u[0] = tone; u[1] = tone * 1.02; u[2] = tone * 1.08;
    v[0] = Math.max(0.06, 0.88 - puddle * 0.8 - grit * 0.1);
    v[1] = 0.06;
    o.height[0] = height;
  },

  // floor plate with a diamond tread pattern (industrial catwalks)
  grate(c, size, rand, o) {
    const { u, v } = c;
    const gx = (c.px % 32) / 32 - 0.5, gy = (c.py % 32) / 32 - 0.5;
    const cell = 1 - Math.min(1, Math.hypot(gx, gy) * 2.2);
    const bar = cell > 0.55 ? 1 : 0;
    const wear = c.f(11, 8, 2);
    const height = 0.2 + bar * 0.7 + wear * 0.08;
    const tone = 0.28 + bar * 0.22 + wear * 0.08;
    u[0] = tone; u[1] = tone * 1.01; u[2] = tone * 1.04;
    v[0] = 0.45 + (1 - bar) * 0.3;
    v[1] = 0.85;
    o.height[0] = height;
  },

  // woven fabric (uniform sleeves, sandbags, upholstery)
  fabric(c, size, rand, o) {
    const { u, v, f, n } = c;
    const weft = 0.5 + 0.5 * Math.sin(c.px * 1.4);
    const warp = 0.5 + 0.5 * Math.sin(c.py * 1.4);
    const weave = (weft * warp) * 0.8 + n * 0.2;
    const dirt = Math.max(0, f(12, 3, 2) - 0.55) * 1.6;
    const height = 0.45 + weave * 0.3;
    const base = 0.34 + weave * 0.14;
    u[0] = base * (1 - dirt * 0.3);
    u[1] = base * 0.96 * (1 - dirt * 0.3);
    u[2] = base * 0.9 * (1 - dirt * 0.3);
    v[0] = 0.94 - weave * 0.06;
    v[1] = 0.0;
    o.height[0] = height;
  },

  // moulded polymer: soft speckle, slight orange peel
  plastic(c, size, rand, o) {
    const { u, v, f, n } = c;
    const peel = f(13, 6, 2) * 0.6 + n * 0.4;
    const height = 0.5 + peel * 0.14;
    const base = 0.16 + peel * 0.1;
    u[0] = base; u[1] = base * 1.02; u[2] = base * 1.06;
    v[0] = 0.62 - peel * 0.12;
    v[1] = 0.0;
    o.height[0] = height;
  },

  // brushed gunmetal: fine directional streaks, high metalness
  gunmetal(c, size, rand, o) {
    const { u, v, f, n } = c;
    const streak = f(14, 40, 2) * 0.7 + n * 0.3;
    const height = 0.5 + streak * 0.1;
    const base = 0.2 + streak * 0.12;
    u[0] = base; u[1] = base * 1.03; u[2] = base * 1.08;
    v[0] = 0.26 + streak * 0.16;
    v[1] = 0.97;
    o.height[0] = height;
  },

  // anodised receiver finish with machined edges
  anodized(c, size, rand, o) {
    const { u, v, f, n } = c;
    const micro = f(15, 22, 3) * 0.5 + n * 0.5;
    const height = 0.5 + micro * 0.08;
    const base = 0.13 + micro * 0.09;
    u[0] = base; u[1] = base * 1.04; u[2] = base * 1.1;
    v[0] = 0.36 + micro * 0.1;
    v[1] = 0.92;
    o.height[0] = height;
  },

  // sand / desert ground with wind ripples
  // Desert ground. The old recipe was dominated by per-texel noise, which at
  // world scale turned into glitter (a salt flat, not sand). Grain is now low
  // amplitude and clustered, dunes carry the large-scale variation, and the
  // tone wanders slowly so a 10 m tile no longer repeats visibly.
  sand(c, size, rand, o) {
    const { u, v, f, n } = c;
    const t = c.px / size;
    // wind ripples: long, soft, slightly irregular
    const ripple = 0.5 + 0.5 * Math.sin(t * 46 + f(16, 3, 2) * 6 + (c.py / size) * 3);
    // dunes / patches: two low frequencies, no aliasing at distance
    const dune = f(2, 2, 3) * 0.55 + f(5, 4, 2) * 0.45;
    // clustered grit: breaks up the smooth gradient without sparkling
    const gritField = f(17, 6, 3);
    const grit = Math.max(0, gritField - 0.45) * 0.5 + n * 0.06;
    const height = 0.40 + ripple * 0.16 + dune * 0.22 + grit * 0.16;
    const tone = 0.46 + dune * 0.16 + ripple * 0.06 + grit * 0.05;
    u[0] = tone;
    u[1] = tone * 0.90 + 0.01;
    u[2] = tone * 0.70;
    v[0] = 0.90 - grit * 0.06;
    v[1] = 0.0;
    o.height[0] = height;
  },

  // interior tiled floor for the vertical arena
  tile(c, size, rand, o) {
    const { u, v } = c;
    const t = 64;
    const gx = (c.px % t) / t, gy = (c.py % t) / t;
    const edge = Math.min(gx, 1 - gx, gy, 1 - gy) < 0.03 ? 1 : 0;
    const wear = c.f(18, 6, 3);
    const height = 0.6 - edge * 0.4 + wear * 0.05;
    const base = 0.4 + wear * 0.12;
    u[0] = base * (1 - edge * 0.5);
    u[1] = base * 1.01 * (1 - edge * 0.5);
    u[2] = base * 1.03 * (1 - edge * 0.5);
    v[0] = 0.4 + edge * 0.3 + wear * 0.1;
    v[1] = 0.05;
    o.height[0] = height;
  },
};

export const SURFACE_KINDS = Object.keys(SURFACES);

// ---------------- generation ----------------
// Noise fields are precomputed once per surface (six frequency bands) and the
// per-surface recipe then just reads them, which keeps 512px surfaces around
// a hundred milliseconds instead of seconds.
export const FIELD_COUNT = 6;

function buildFields(size, rand) {
  const fields = [];
  const periods = [3, 6, 12, 24, 48, 96];
  for (let i = 0; i < FIELD_COUNT; i++) {
    const period = periods[i];
    const grid = lattice(period, rand);
    const field = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      const v = (y / size) * period;
      for (let x = 0; x < size; x++) {
        field[y * size + x] = valueNoise(grid, period, (x / size) * period, v);
      }
    }
    fields.push(field);
  }
  return fields;
}

/**
 * Build one tileable surface.
 * @returns {{size:number, albedo:Uint8Array, orm:Uint8Array, normal:Uint8Array}}
 */
export function generateSurface(kind, size = 256, seed = 1, opts = {}) {
  const fn = SURFACES[kind];
  if (!fn) throw new Error(`unknown surface kind: ${kind}`);
  const rand = mulberry32(seed);
  const fields = buildFields(size, rand);
  const heights = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  const scratchHeight = new Float32Array(1);
  let hash = (seed ^ 0x9e3779b9) >>> 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      hash = (hash * 1664525 + 1013904223) >>> 0;
      const n = hash / 4294967296;
      // recipe-facing noise access: (a, b) selects and decorrelates a band
      const f = (a = 0, b = 0) => fields[Math.abs((a * 7 + b * 3)) % FIELD_COUNT][i];
      const u = [0, 0, 0];        // albedo scratch (0..1)
      const v = [0, 0, 0];        // roughness / metalness scratch
      fn({ px: x, py: y, tu: x / size, tv: y / size, u, v, f, n, rand }, size, rand, { height: scratchHeight });

      const h = Math.max(0, Math.min(1, scratchHeight[0]));
      heights[i] = h;

      albedo[i * 4] = clamp255(u[0]);
      albedo[i * 4 + 1] = clamp255(u[1]);
      albedo[i * 4 + 2] = clamp255(u[2]);
      albedo[i * 4 + 3] = 255;

      const ao = opts.uniformAO !== undefined ? opts.uniformAO : 0.82 + h * 0.18;
      orm[i * 4] = clamp255(ao);
      orm[i * 4 + 1] = clamp255(v[0]);
      orm[i * 4 + 2] = clamp255(v[1]);
      orm[i * 4 + 3] = 255;
    }
  }

  return { size, albedo, orm, normal: normalFromHeight(heights, size, opts.normalStrength ?? 2.2) };
}

function clamp255(x) { return Math.max(0, Math.min(255, Math.round(x * 255))); }

// Sobel over a wrapping height field -> tangent-space normal map (0..1 RGB).
export function normalFromHeight(height, size, strength = 2) {
  const out = new Uint8Array(size * size * 4);
  const at = (x, y) => height[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1))
        - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1))
        - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength, ny = -dy * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      out[i] = clamp255(nx * 0.5 + 0.5);
      out[i + 1] = clamp255(ny * 0.5 + 0.5);
      out[i + 2] = clamp255(nz * 0.5 + 0.5);
      out[i + 3] = 255;
    }
  }
  return out;
}

// ---------------- texture upload ----------------
export function dataTexture(data, size, { srgb = false, repeat = 1, anisotropy = 1 } = {}) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------- material library ----------------
// Surface recipes: which generator feeds which material, and how it is tiled
// across a 1x1 world-space face. `scale` is metres per texture tile.
const RECIPES = {
  concrete:   { surface: 'concrete',  scale: 4,   metalness: 0.0,  roughness: 1.0, tint: 0x9aa0a6, normal: 1.6 },
  wall:       { surface: 'concrete',  scale: 6,   metalness: 0.0,  roughness: 1.05, tint: 0x8f959c, normal: 1.2 },
  metal:      { surface: 'metal',     scale: 2.4, metalness: 0.78, roughness: 1.0, tint: 0xb9c0c8, normal: 1.4 },
  painted:    { surface: 'metal',     scale: 3.0, metalness: 0.25, roughness: 1.1, tint: 0x8c99a6, normal: 1.0 },
  container:  { surface: 'container', scale: 3.2, metalness: 0.45, roughness: 1.0, tint: 0xffffff, normal: 1.8 },
  crate:      { surface: 'wood',      scale: 1.6, metalness: 0.0,  roughness: 1.0, tint: 0xc8a878, normal: 1.4 },
  asphalt:    { surface: 'asphalt',   scale: 8,   metalness: 0.08, roughness: 1.0, tint: 0x9ba3ab, normal: 1.2 },
  grate:      { surface: 'grate',     scale: 1.6, metalness: 0.7, roughness: 1.0, tint: 0xaab2ba, normal: 1.6 },
  fabric:     { surface: 'fabric',    scale: 1.0, metalness: 0.0,  roughness: 1.0, tint: 0xb0b4b8, normal: 1.0 },
  plastic:    { surface: 'plastic',   scale: 0.8, metalness: 0.0,  roughness: 1.0, tint: 0x6f767e, normal: 0.8 },
  gunmetal:   { surface: 'gunmetal',  scale: 0.35, metalness: 1.0, roughness: 0.85, tint: 0x8e979f, normal: 0.7 },
  anodized:   { surface: 'anodized',  scale: 0.4, metalness: 0.9,  roughness: 0.9, tint: 0x7f8890, normal: 0.6 },
  sand:       { surface: 'sand',      scale: 10,  metalness: 0.0,  roughness: 1.0, tint: 0xd8c9a8, normal: 1.0 },
  tile:       { surface: 'tile',      scale: 5,   metalness: 0.12, roughness: 1.0, tint: 0xa8b0b8, normal: 1.2 },
  rubber:     { surface: 'plastic',   scale: 0.5, metalness: 0.0,  roughness: 1.15, tint: 0x3a3d42, normal: 1.2 },
  engraved:   { surface: 'gunmetal',  scale: 0.25, metalness: 1.0, roughness: 0.8, tint: 0x707880, normal: 1.0 },
};

// Surfaces that are seen at large world scale (floors, walls) get the full
// texel budget; small props and weapon materials do not need it.
const SURFACE_RES_SCALE = {
  concrete: 1, wall: 1, asphalt: 1, sand: 1, tile: 1,
  metal: 0.75, container: 0.75, wood: 0.75, crate: 0.75,
  grate: 0.5, fabric: 0.5, plastic: 0.5, gunmetal: 0.5, anodized: 0.5,
  engraved: 0.25, rubber: 0.25,
};

// Generated texture sets are expensive, so they are shared between worlds and
// between matches. They are deliberately not freed by MaterialLibrary.dispose()
// (only the materials are) — call clearTextureCache() to release them all.
const TEXTURE_CACHE = new Map(); // `${kind}:${seed}:${size}` -> {albedo, orm, normal, size}

export function clearTextureCache() {
  for (const set of TEXTURE_CACHE.values()) {
    set.albedo.dispose(); set.orm.dispose(); set.normal.dispose();
  }
  TEXTURE_CACHE.clear();
}

export function textureCacheStats() {
  return { sets: TEXTURE_CACHE.size, keys: [...TEXTURE_CACHE.keys()] };
}

export class MaterialLibrary {
  /**
   * @param {{quality?:number, anisotropy?:number, maxTextureSize?:number, envIntensity?:number}} opts
   */
  constructor({ quality = 1, anisotropy = 4, maxTextureSize = 512, envIntensity = 1 } = {}) {
    this.quality = quality;
    this.anisotropy = anisotropy;
    this.maxTextureSize = maxTextureSize;
    this.envIntensity = envIntensity;
    this.textures = new Map();   // surface kind -> {albedo, orm, normal, size}
    this.materials = new Map();  // recipe+opts key -> THREE material
    this.generated = [];         // generation log for tests/diagnostics
  }

  textureSizeFor(kind) {
    // lighter surfaces and small props do not need the full budget
    const base = this.maxTextureSize;
    const qualityScale = this.quality >= 0.65 ? 1 : this.quality >= 0.35 ? 0.5 : 0.25;
    const kindScale = SURFACE_RES_SCALE[kind] ?? 1;
    const size = Math.max(64, Math.round(base * qualityScale * kindScale));
    // keep powers of two for clean mipmapping (round down: never exceed budget)
    return 2 ** Math.floor(Math.log2(size));
  }

  texturesFor(surfaceKind, seed = 7) {
    const size = this.textureSizeFor(surfaceKind);
    const key = `${surfaceKind}:${seed}:${size}`;
    if (TEXTURE_CACHE.has(key)) {
      const shared = TEXTURE_CACHE.get(key);
      this.textures.set(`${surfaceKind}:${seed}`, shared);
      return shared;
    }
    if (this.textures.has(`${surfaceKind}:${seed}`)) return this.textures.get(`${surfaceKind}:${seed}`);
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const su = generateSurface(surfaceKind, size, seed);
    const set = {
      size,
      albedo: dataTexture(su.albedo, size, { srgb: true, anisotropy: this.anisotropy }),
      orm: dataTexture(su.orm, size, { anisotropy: this.anisotropy }),
      normal: dataTexture(su.normal, size, { anisotropy: this.anisotropy }),
    };
    const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    this.generated.push({ surfaceKind, size, ms: Math.round(ms) });
    this.textures.set(`${surfaceKind}:${seed}`, set);
    TEXTURE_CACHE.set(key, set);
    return set;
  }

  /**
   * Get a cached PBR material.
   * @param {string} recipe key of RECIPES
   * @param {{color?:number, repeat?:number, emissive?:number, emissiveIntensity?:number,
   *          transparent?:boolean, opacity?:number, side?:number, seed?:number, vertexColors?:boolean}} opts
   */
  get(recipe = 'concrete', opts = {}) {
    const r = RECIPES[recipe] || RECIPES.concrete;
    const key = `${recipe}|${JSON.stringify(opts)}`;
    if (this.materials.has(key)) return this.materials.get(key);

    const tex = this.texturesFor(r.surface, opts.seed ?? 7);
    const repeat = opts.repeat ?? 1;
    // repeat is applied per material by cloning the textures with a shared image
    const clone = (t) => {
      const c = t.clone();
      c.needsUpdate = true;
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(repeat, repeat);
      c.anisotropy = this.anisotropy;
      c.generateMipmaps = true;
      c.minFilter = THREE.LinearMipmapLinearFilter;
      return c;
    };

    // `simple` drops the PBR maps entirely (very low preset / battery saver)
    const simple = opts.simple === true;
    const withNormals = !simple && opts.normalMaps !== false;
    const mat = new THREE.MeshStandardMaterial({
      color: opts.color !== undefined ? opts.color : r.tint,
      map: clone(tex.albedo),
      roughnessMap: simple ? null : clone(tex.orm),
      metalnessMap: simple ? null : clone(tex.orm),
      normalMap: withNormals ? clone(tex.normal) : null,
      roughness: (opts.roughness ?? 1) * r.roughness,
      metalness: (opts.metalness ?? 1) * r.metalness,
      normalScale: new THREE.Vector2(r.normal * (opts.normalScale ?? 0.6), r.normal * (opts.normalScale ?? 0.6)),
      envMapIntensity: this.envIntensity * (opts.envIntensity ?? 1),
      vertexColors: opts.vertexColors === true,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 1,
      transparent: opts.transparent === true,
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
    });
    // aoMap needs uv1; box/plane geometry has one uv set, so alias it
    mat.userData.aoMapPending = true;
    if (!simple && opts.ao !== false) mat.aoMap = clone(tex.orm);
    mat.aoMapIntensity = opts.aoIntensity ?? 1;

    this.materials.set(key, mat);
    return mat;
  }

  // Bright neon / lamp surface: emissive, no lighting response needed.
  emissive(color = 0x66d9ff, intensity = 2.2) {
    const key = `emissive|${color}|${intensity}`;
    if (this.materials.has(key)) return this.materials.get(key);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).multiplyScalar(0.25),
      emissive: new THREE.Color(color),
      emissiveIntensity: intensity,
      roughness: 0.4,
      metalness: 0.0,
      toneMapped: true,
    });
    this.materials.set(key, mat);
    return mat;
  }

  glass(opts = {}) {
    const key = `glass|${JSON.stringify(opts)}`;
    if (this.materials.has(key)) return this.materials.get(key);
    const mat = new THREE.MeshPhysicalMaterial({
      color: opts.color ?? 0x9fc4d8,
      metalness: 0,
      roughness: opts.roughness ?? 0.08,
      transmission: opts.transmission ?? 0.85,
      thickness: opts.thickness ?? 0.4,
      ior: 1.5,
      transparent: true,
      opacity: 1,
      envMapIntensity: 1.2,
      side: THREE.DoubleSide,
    });
    this.materials.set(key, mat);
    return mat;
  }

  setEnvironmentIntensity(k) {
    this.envIntensity = k;
    for (const m of this.materials.values()) {
      if ('envMapIntensity' in m) m.envMapIntensity = k;
    }
  }

  stats() {
    let textures = 0;
    for (const set of this.textures.values()) textures += 3;
    return { materials: this.materials.size, textures, generated: this.generated.length, size: this.maxTextureSize };
  }

  dispose() {
    for (const set of this.textures.values()) {
      set.albedo.dispose(); set.orm.dispose(); set.normal.dispose();
    }
    for (const m of this.materials.values()) {
      if (m.map) m.map.dispose();
      if (m.roughnessMap && m.roughnessMap !== m.map) m.roughnessMap.dispose();
      if (m.normalMap) m.normalMap.dispose();
      if (m.aoMap) m.aoMap.dispose();
      m.dispose();
    }
    this.textures.clear();
    this.materials.clear();
  }
}

// ---------------- baked ambient occlusion ----------------
// Real (not faked) vertex AO: every vertex of a mesh casts a fan of rays into
// the world AABB set and accumulates how much of the hemisphere is blocked.
// Cheap one-off cost per map, and the result is genuinely geometric.
export function bakeVertexAO(mesh, boxes, {
  radius = 2.0, samples = 10, strength = 0.75, bias = 0.02, seed = 11,
} = {}) {
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  if (!pos) return null;
  mesh.updateWorldMatrix(true, false);

  const colors = new Float32Array(pos.count * 3);
  const origin = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const rand = mulberry32(seed);

  for (let v = 0; v < pos.count; v++) {
    origin.fromBufferAttribute(pos, v).applyMatrix4(mesh.matrixWorld);
    normal.set(0, 0, 0);
    if (geo.attributes.normal) normal.fromBufferAttribute(geo.attributes.normal, v)
      .transformDirection(mesh.matrixWorld);
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
    normal.normalize();

    let blocked = 0;
    for (let s = 0; s < samples; s++) {
      // cosine-weighted hemisphere sample around the vertex normal
      const u1 = rand(), u2 = rand();
      const r = Math.sqrt(u1), theta = 2 * Math.PI * u2;
      const x = r * Math.cos(theta), y = r * Math.sin(theta);
      const z = Math.sqrt(Math.max(0, 1 - u1));
      // build a basis around the normal
      const t = Math.abs(normal.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const bitangent = new THREE.Vector3().crossVectors(normal, t).normalize();
      const tangent = new THREE.Vector3().crossVectors(bitangent, normal).normalize();
      dir.set(0, 0, 0)
        .addScaledVector(tangent, x)
        .addScaledVector(bitangent, y)
        .addScaledVector(normal, z)
        .normalize();
      if (rayHitsBoxes(origin, dir, radius, boxes, mesh, bias)) blocked++;
    }
    const ao = 1 - (blocked / samples) * strength;
    colors[v * 3] = ao; colors[v * 3 + 1] = ao; colors[v * 3 + 2] = ao;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // aoMap requires uv1; alias the base uv so the ORM texture also drives AO
  if (geo.attributes.uv && !geo.attributes.uv1) {
    geo.setAttribute('uv1', geo.attributes.uv);
  }
  return colors;
}

// Ray vs axis-aligned boxes (map collision boxes are exactly that shape).
export function rayHitsBoxes(origin, dir, maxDist, boxes, ignoreMesh = null, bias = 0.02) {
  // the surface being baked must not occlude itself: accept either the mesh
  // (its userData.box) or the box record directly
  const ignore = ignoreMesh && ignoreMesh.userData ? ignoreMesh.userData.box : ignoreMesh;
  for (const b of boxes) {
    if (b === ignore) continue;
    const minX = b.x - b.w / 2, maxX = b.x + b.w / 2;
    const minY = b.y, maxY = b.y + b.h;
    const minZ = b.z - b.d / 2, maxZ = b.z + b.d / 2;
    let tmin = bias, tmax = maxDist;
    let hit = true;
    for (const axis of ['x', 'y', 'z']) {
      const o = axis === 'x' ? origin.x : axis === 'y' ? origin.y : origin.z;
      const d = axis === 'x' ? dir.x : axis === 'y' ? dir.y : dir.z;
      const lo = axis === 'x' ? minX : axis === 'y' ? minY : minZ;
      const hi = axis === 'x' ? maxX : axis === 'y' ? maxY : maxZ;
      if (Math.abs(d) < 1e-8) {
        if (o < lo || o > hi) { hit = false; break; }
      } else {
        let t1 = (lo - o) / d, t2 = (hi - o) / d;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) { hit = false; break; }
      }
    }
    if (hit) return true;
  }
  return false;
}

// ---------------- environment map ----------------
// Equirectangular sky as raw pixels, then PMREM-filtered for real IBL:
// metals get reflections, everything gets soft ambient light that matches
// the sky instead of a flat hemisphere colour.
// Deterministic 2D value noise (smoothstep interpolation) for the sky. Cheap
// enough to run once per map while the dome is generated.
function skyHash(x, y) {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}
function skyNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = skyHash(xi, yi), b = skyHash(xi + 1, yi);
  const c = skyHash(xi, yi + 1), d = skyHash(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export function generateSkyEquirect({ width = 256, height = 128, skyTop, horizon, ground, sunDir, sunColor, haze = 0.5, boost = 1 } = {}) {
  const data = new Uint8Array(width * height * 4);
  const top = new THREE.Color(skyTop ?? 0x1b2b45);
  const hor = new THREE.Color(horizon ?? 0x8fa6c0);
  const gnd = new THREE.Color(ground ?? 0x2a2e34);
  const sun = new THREE.Color(sunColor ?? 0xfff0c8);
  // The buffer is tagged SRGBColorSpace, so linear working-space colours have to
  // be encoded or the whole sky (and the IBL built from it) comes out far too dark.
  boost = Math.max(0.1, boost);
  // accept either a THREE.Vector3 or a plain [x,y,z] (map data is arrays)
  const sd = sunDir
    ? (Array.isArray(sunDir) ? new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]) : sunDir.clone()).normalize()
    : null;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);              // 0 top .. 1 bottom
    const theta = v * Math.PI;               // 0 up, PI down
    const up = Math.cos(theta);
    for (let x = 0; x < width; x++) {
      const phi = (x / width) * Math.PI * 2;
      // sky gradient: zenith -> horizon -> ground
      let c;
      if (up >= 0) {
        const t = Math.pow(1 - up, 0.6);
        c = top.clone().lerp(hor, Math.min(1, t * (1 + haze * 0.2)));
      } else {
        c = hor.clone().lerp(gnd, Math.min(1, Math.pow(-up, 0.45)));
      }
      // sun disc + glow
      if (sd) {
        const dx = Math.sin(theta) * Math.cos(phi), dy = up, dz = Math.sin(theta) * Math.sin(phi);
        const dot = dx * sd.x + dy * sd.y + dz * sd.z;
        if (dot > 0) {
          const glow = Math.pow(dot, 220) * 6 + Math.pow(dot, 12) * 0.35;
          c.r += sun.r * glow; c.g += sun.g * glow; c.b += sun.b * glow;
        }
      }
      // Soft cirrus, sampled from a small value-noise field laid on the dome.
      // The old version was a single sine ring, which read as regular squiggles
      // wrapped around the sky; a 2D field gives patches instead, and sampling
      // on a circle keeps it seamless where phi wraps.
      if (up > 0.02) {
        // sample in angle/elevation so the field stays seamless where phi wraps
        // (8 noise cells per revolution) and never compresses into filaments
        const nx = phi * 1.273;
        const ny = (1 - up) * 3.2;
        const n1 = skyNoise(nx, ny);
        const n2 = skyNoise(nx * 2.0 + 5.3, ny * 2.0 + 1.7);
        const n3 = skyNoise(nx * 4.0 + 17.9, ny * 4.0 + 9.4);
        const field = n1 * 0.6 + n2 * 0.28 + n3 * 0.12;
        const shape = Math.max(0, field - 0.5) / 0.5;
        const fade = Math.pow(1 - up, 2.2) * Math.min(1, (up - 0.02) * 6);
        const cloud = shape * fade * (0.14 + haze * 0.08);
        // clouds pick up the sun's tint, so a sunset sky glows warm
        c.r += cloud * (0.72 + sun.r * 0.4);
        c.g += cloud * (0.76 + sun.g * 0.32);
        c.b += cloud * (0.84 + sun.b * 0.26);
      }

      const i = (y * width + x) * 4;
      const enc = new THREE.Color(
        Math.min(1, c.r * boost), Math.min(1, c.g * boost), Math.min(1, c.b * boost));
      enc.convertLinearToSRGB();
      data[i] = clamp255(enc.r);
      data[i + 1] = clamp255(enc.g);
      data[i + 2] = clamp255(enc.b);
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

// Build the PMREM environment from the procedural sky. Returns null when the
// renderer cannot provide it (tests, WebGL1 fallback) so callers can skip IBL.
export function buildEnvironment(renderer, skyOpts = {}) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;
  const { data, width, height } = generateSkyEquirect(skyOpts);
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  let pmrem = null;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromEquirectangular(tex);
    return { texture: rt.texture, dispose: () => { rt.dispose(); pmrem.dispose(); tex.dispose(); } };
  } catch (err) {
    pmrem?.dispose?.();
    tex.dispose();
    console.warn('[fragline] environment map unavailable:', err.message);
    return null;
  }
}
