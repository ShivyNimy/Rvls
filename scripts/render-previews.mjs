// ============================================================
// FRAGLINE — offline preview renderer
// Renders the procedural materials and the weapon models to PNG files
// without a GPU, using a small software rasteriser. Useful for reviewing
// texture/geometry work in environments where no browser is available.
//
//   node scripts/render-previews.mjs
//     -> docs/images/weapons-preview.png
//     -> docs/images/materials-preview.png
// ============================================================
import * as THREE from 'three';
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { buildWeaponModel } from '../client/src/viewmodel.js';
import { hipRotation } from '../client/src/animator.js';
import { generateSurface, SURFACE_KINDS, generateSkyEquirect } from '../client/src/materials.js';
import { WEAPONS } from '../shared/weapons.js';
import { MAP_LIST } from '../shared/maps.js';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'docs/images');
mkdirSync(OUT, { recursive: true });

// ---- minimal PNG writer ----
function crc32(buf) {
  let c;
  const table = crc32.t || (crc32.t = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function writePng(path, w, h, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  writeFileSync(path, Buffer.concat([
    sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]));
  console.log(`  ${path.replace(ROOT + '/', '')}`);
}

// ---- weapon silhouette render ----
function renderWeapons() {
  const CELL_W = 520, CELL_H = 150, SS = 3, PAD = 12;
  const ids = Object.keys(WEAPONS);
  const W = CELL_W, H = CELL_H * ids.length;
  const SW = W * SS, SH = H * SS;
  const buf = new Float32Array(SW * SH * 3).fill(0.055);
  const light = new THREE.Vector3(0.45, 0.75, 0.5).normalize();

  ids.forEach((id, index) => {
    const model = buildWeaponModel(id, 0x7fb0d0);
    model.updateMatrixWorld(true);
    const tris = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      const index2 = o.geometry.index;
      const color = o.material.color ? o.material.color.clone() : new THREE.Color(0x888888);
      const metal = o.material.metalness ?? 0.5;
      const count = index2 ? index2.count : pos.count;
      const v = new THREE.Vector3();
      for (let i = 0; i < count; i += 3) {
        const tri = [];
        for (let k = 0; k < 3; k++) {
          const vi = index2 ? index2.getX(i + k) : i + k;
          v.fromBufferAttribute(pos, vi).applyMatrix4(o.matrixWorld);
          tri.push([v.x, v.y, v.z]);
        }
        tris.push({ tri, color, metal });
      }
    });

    let minZ = Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const t of tris) for (const p of t.tri) {
      minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    }
    const spanZ = Math.max(1e-4, maxZ - minZ), spanY = Math.max(1e-4, maxY - minY);
    const scale = Math.min((CELL_W - PAD * 2) / spanZ, (CELL_H - PAD * 2) / spanY);
    const cx = (minZ + maxZ) / 2, cy = (minY + maxY) / 2;
    const project = (p) => [
      (p[2] - cx) * scale + CELL_W / 2,
      -(p[1] - cy) * scale + CELL_H * (index + 0.5),
      p[0],
    ];
    const zbuf = new Float32Array(SW * SH).fill(Infinity);

    for (const t of tris) {
      const [a, b, c] = t.tri.map(project);
      const wa = new THREE.Vector3(...t.tri[0]);
      const wb = new THREE.Vector3(...t.tri[1]);
      const wc = new THREE.Vector3(...t.tri[2]);
      const n = new THREE.Vector3().subVectors(wb, wa).cross(new THREE.Vector3().subVectors(wc, wa)).normalize();
      const lambert = Math.abs(n.dot(light));
      const spec = Math.pow(lambert, 22) * (0.4 + t.metal * 0.8);
      const shade = 0.22 + lambert * 0.78;
      const col = [
        Math.min(1, t.color.r * shade + spec),
        Math.min(1, t.color.g * shade + spec * 0.97),
        Math.min(1, t.color.b * shade + spec * 0.92),
      ];
      const pa = [a[0] * SS, a[1] * SS, a[2]];
      const pb = [b[0] * SS, b[1] * SS, b[2]];
      const pc = [c[0] * SS, c[1] * SS, c[2]];
      const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1]);
      if (Math.abs(area) < 1e-9) continue;
      const minX = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0])));
      const maxX = Math.min(SW - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
      const minYp = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1])));
      const maxYp = Math.min(SH - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
      for (let y = minYp; y <= maxYp; y++) {
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5, py = y + 0.5;
          const w0 = ((pb[0] - px) * (pc[1] - py) - (pc[0] - px) * (pb[1] - py)) / area;
          const w1 = ((pc[0] - px) * (pa[1] - py) - (pa[0] - px) * (pc[1] - py)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const depth = w0 * pa[2] + w1 * pb[2] + w2 * pc[2];
          const o = y * SW + x;
          if (depth < zbuf[o]) {
            zbuf[o] = depth;
            buf[o * 3] = col[0]; buf[o * 3 + 1] = col[1]; buf[o * 3 + 2] = col[2];
          }
        }
      }
    }
  });

  const out = Buffer.alloc(W * H * 4, 255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const o = ((y * SS + sy) * SW + (x * SS + sx)) * 3;
          r += buf[o]; g += buf[o + 1]; b += buf[o + 2];
        }
      }
      const n = SS * SS;
      const o = (y * W + x) * 4;
      out[o] = Math.round(Math.pow(r / n, 1 / 2.2) * 255);
      out[o + 1] = Math.round(Math.pow(g / n, 1 / 2.2) * 255);
      out[o + 2] = Math.round(Math.pow(b / n, 1 / 2.2) * 255);
      out[o + 3] = 255;
    }
  }
  console.log('weapon models:');
  writePng(join(OUT, 'weapons-preview.png'), W, H, out);
}


// ---- first-person render (what the player actually sees) ----
// Places each weapon where the animator puts it in hip pose and renders it
// through a 16:9 perspective camera, so hands, framing and the near-plane
// clip can be judged without a browser.
// `dim` reproduces the *in-game* light rig instead of a studio setup: a weak
// ambient, one lamp riding the camera (main.js: DirectionalLight 0.6 at
// 0.6,1.0,0.8) and the material's own emissive floor. That is what the player
// actually sees on a dusk map, and the only honest way to judge whether the
// weapon reads or turns into a black cut-out.
function renderFirstPerson({ dim = false, file = 'firstperson-preview.png', only = null, cell = [480, 270], cols = 2 } = {}) {
  const [CELL_W, CELL_H] = cell, COLS = cols, SS = 2;
  const ids = only ? [only] : Object.keys(WEAPONS);
  const rows = Math.ceil(ids.length / COLS);
  const W = CELL_W * COLS, H = CELL_H * rows;
  const SW = W * SS, SH = H * SS;
  const buf = new Float32Array(SW * SH * 3).fill(dim ? 0.05 : 0.09);
  const zbuf = new Float32Array(SW * SH).fill(Infinity);
  // the game's setting is horizontal; three.js wants vertical
  const hFov = 90, aspect = CELL_W / CELL_H;
  const vFov = 2 * Math.atan(Math.tan((hFov * Math.PI) / 360) / aspect);
  const focal = (CELL_H / 2) / Math.tan(vFov / 2);   // vertical FOV ⇒ height
  // studio: key from the upper left. game: the camera lamp sits at (0.6,1,0.8)
  const light = (dim ? new THREE.Vector3(0.6, 1.0, 0.8) : new THREE.Vector3(0.35, 0.8, 0.55)).normalize();
  const keyGain = dim ? 0.62 : 0.7;

  ids.forEach((id, index) => {
    const col = index % COLS, row = Math.floor(index / COLS);
    const ox = col * CELL_W, oy = row * CELL_H;
    const group = buildWeaponModel(id, 0x7fb0d0);
    const hip = WEAPONS[id].anim.hipPos;
    const rot = hipRotation(WEAPONS[id].anim);
    group.position.set(hip[0], hip[1], hip[2]);
    group.rotation.set(rot[0], rot[1], rot[2]);
    group.updateMatrixWorld(true);

    const tris = [];
    group.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      const idx = o.geometry.index;
      const color = o.material.color ? o.material.color.clone() : new THREE.Color(0x888888);
      const metal = o.material.metalness ?? 0.5;
      const emis = (o.material.emissive ? o.material.emissive.clone() : new THREE.Color(0x000000))
        .multiplyScalar(o.material.emissiveIntensity ?? 1);
      const count = idx ? idx.count : pos.count;
      const v = new THREE.Vector3();
      for (let i = 0; i < count; i += 3) {
        const tri = [];
        for (let k = 0; k < 3; k++) {
          const vi = idx ? idx.getX(i + k) : i + k;
          v.fromBufferAttribute(pos, vi).applyMatrix4(o.matrixWorld);
          tri.push([v.x, v.y, v.z]);
        }
        tris.push({ tri, color, metal, emis });
      }
    });

    for (const t of tris) {
      const pt = t.tri.map((p) => {
        const z = -p[2];                 // camera looks down -Z
        if (z <= 0.02) return null;
        return [(p[0] / z) * focal + CELL_W / 2 + ox, -(p[1] / z) * focal + CELL_H / 2 + oy, z];
      });
      if (pt.some((p) => p === null)) continue;
      const wa = new THREE.Vector3(...t.tri[0]);
      const wb = new THREE.Vector3(...t.tri[1]);
      const wc = new THREE.Vector3(...t.tri[2]);
      const n = new THREE.Vector3().subVectors(wb, wa).cross(new THREE.Vector3().subVectors(wc, wa)).normalize();
      // light from the view direction plus a key from the upper left
      const lambert = Math.max(0, n.dot(light) * keyGain + Math.abs(n.z) * (dim ? 0.30 : 0.45));
      const spec = Math.pow(lambert, 26) * (0.25 + t.metal * 0.9) * (dim ? 0.5 : 1);
      const shade = (dim ? 0.12 : 0.2) + lambert * (dim ? 0.95 : 0.85);
      const col3 = [
        Math.min(1, t.color.r * shade + t.emis.r + spec),
        Math.min(1, t.color.g * shade + t.emis.g + spec * 0.97),
        Math.min(1, t.color.b * shade + t.emis.b + spec * 0.92),
      ];
      const pa = [pt[0][0] * SS, pt[0][1] * SS, pt[0][2]];
      const pb = [pt[1][0] * SS, pt[1][1] * SS, pt[1][2]];
      const pc = [pt[2][0] * SS, pt[2][1] * SS, pt[2][2]];
      const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1]);
      if (Math.abs(area) < 1e-9) continue;
      // clip to this cell so a long arm cannot spill into the next weapon
      const minX = Math.max(ox * SS, Math.floor(Math.min(pa[0], pb[0], pc[0])));
      const maxX = Math.min((ox + CELL_W) * SS - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
      const minY = Math.max(oy * SS, Math.floor(Math.min(pa[1], pb[1], pc[1])));
      const maxY = Math.min((oy + CELL_H) * SS - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5, py = y + 0.5;
          const w0 = ((pb[0] - px) * (pc[1] - py) - (pc[0] - px) * (pb[1] - py)) / area;
          const w1 = ((pc[0] - px) * (pa[1] - py) - (pa[0] - px) * (pc[1] - py)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const depth = w0 * pa[2] + w1 * pb[2] + w2 * pc[2];
          const o = y * SW + x;
          if (depth < zbuf[o]) {
            zbuf[o] = depth;
            buf[o * 3] = col3[0]; buf[o * 3 + 1] = col3[1]; buf[o * 3 + 2] = col3[2];
          }
        }
      }
    }
  });

  const out = Buffer.alloc(W * H * 4, 255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const o = ((y * SS + sy) * SW + (x * SS + sx)) * 3;
          r += buf[o]; g += buf[o + 1]; b += buf[o + 2];
        }
      }
      const n = SS * SS;
      const o = (y * W + x) * 4;
      out[o] = Math.round(Math.pow(r / n, 1 / 2.2) * 255);
      out[o + 1] = Math.round(Math.pow(g / n, 1 / 2.2) * 255);
      out[o + 2] = Math.round(Math.pow(b / n, 1 / 2.2) * 255);
      out[o + 3] = 255;
    }
  }
  console.log(`first person (90° horizontal FOV, hip pose, ${dim ? 'in-game dusk light' : 'studio light'}):`);
  writePng(join(OUT, file), W, H, out);
}

// ---- sky sheets: what the sky dome + IBL actually look like ----
// The environment is generated from these pixels, so rendering them straight
// out is an honest review of the lighting mood of each map.
function renderSkies() {
  const W = 512, H = 256;
  const maps = MAP_LIST;
  const cols = 1, rows = maps.length;
  const out = Buffer.alloc(W * H * rows * 4, 255);
  maps.forEach((map, index) => {
    const sky = generateSkyEquirect({
      width: W,
      height: H,
      skyTop: map.skyTop ?? map.sky,
      horizon: map.skyHorizon ?? map.fog?.[0] ?? map.sky,
      ground: map.skyGround ?? map.ground,
      sunDir: map.sun?.pos ? new THREE.Vector3(...map.sun.pos) : new THREE.Vector3(1, 1, 0),
      sunColor: map.sun?.color ?? 0xffffff,
      haze: map.theme === 'desert' ? 0.75 : 0.45,
    });
    for (let i = 0; i < W * H; i++) {
      const o = (index * W * H + i) * 4;
      out[o] = sky.data[i * 4];
      out[o + 1] = sky.data[i * 4 + 1];
      out[o + 2] = sky.data[i * 4 + 2];
      out[o + 3] = 255;
    }
    console.log(`  ${map.name}: zenith → horizon → ground`);
  });
  console.log('skies (equirectangular, top = zenith):');
  writePng(join(OUT, 'sky-preview.png'), W, H * rows, out);
}

// ---- material sheet render (albedo | normal, per surface) ----
function renderMaterials() {
  const S = 160, COLS = 3, kinds = SURFACE_KINDS;
  const rows = Math.ceil(kinds.length / COLS);
  const W = COLS * S * 2, H = rows * S;
  const out = Buffer.alloc(W * H * 4, 255);
  kinds.forEach((kind, index) => {
    const surface = generateSurface(kind, S, 7);
    const x0 = (index % COLS) * S * 2;
    const y0 = Math.floor(index / COLS) * S;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4;
        let o = ((y0 + y) * W + x0 + x) * 4;
        out[o] = surface.albedo[i]; out[o + 1] = surface.albedo[i + 1]; out[o + 2] = surface.albedo[i + 2]; out[o + 3] = 255;
        o = ((y0 + y) * W + x0 + S + x) * 4;
        out[o] = surface.normal[i]; out[o + 1] = surface.normal[i + 1]; out[o + 2] = surface.normal[i + 2]; out[o + 3] = 255;
      }
    }
  });
  console.log(`materials (${kinds.length} surfaces, albedo | normal):`);
  writePng(join(OUT, 'materials-preview.png'), W, H, out);
}

renderWeapons();
renderFirstPerson({ dim: false, file: 'firstperson-preview.png' });
renderFirstPerson({ dim: true, file: 'firstperson-night-preview.png' });
// a big close-up of one weapon, lit like the game, for reviewing the hands
const solo = process.argv.indexOf('--solo');
const soloId = solo > 0 && process.argv[solo + 1] ? process.argv[solo + 1] : 'vk7';
if (!WEAPONS[soloId]) { console.error(`unknown weapon ${soloId}`); process.exit(1); }
renderFirstPerson({ dim: true, only: soloId, cell: [1440, 810], cols: 1, file: `firstperson-${soloId}.png` });
renderMaterials();
renderSkies();
