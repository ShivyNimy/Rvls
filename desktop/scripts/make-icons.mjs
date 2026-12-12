#!/usr/bin/env node
// ============================================================
// FRAGLINE — icon generator
// Pure JS (no ImageMagick / sharp): rasterises the FRAGLINE mark and
// encodes PNG, ICO and ICNS so every package ships a real icon.
//   node desktop/scripts/make-icons.mjs
// ============================================================
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

// ---------------- tiny PNG encoder ----------------
function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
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

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;    // bit depth
  ihdr[9] = 6;    // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------- drawing (supersampled) ----------------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function makeCanvas(size, ss = 2) {
  const S = size * ss;
  const px = new Float32Array(S * S * 4); // premultiplied-ish accumulation
  const put = (x, y, r, g, b, a) => {
    if (x < 0 || y < 0 || x >= S || y >= S || a <= 0) return;
    const i = (y * S + x) * 4;
    const dst = 1 - px[i + 3];
    px[i] = r * a + px[i] * dst;
    px[i + 1] = g * a + px[i + 1] * dst;
    px[i + 2] = b * a + px[i + 2] * dst;
    px[i + 3] = a + px[i + 3] * dst;
  };
  return {
    S, ss, px, put,
    rect(x0, y0, x1, y1, color, alpha = 1) {
      const [r, g, b] = hex(color);
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) put(x, y, r / 255, g / 255, b / 255, alpha);
      }
    },
    // ring between r0..r1
    ring(cx, cy, r0, r1, color, alpha = 1) {
      const [r, g, b] = hex(color);
      for (let y = Math.floor(cy - r1); y < Math.ceil(cy + r1); y++) {
        for (let x = Math.floor(cx - r1); x < Math.ceil(cx + r1); x++) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (d >= r0 && d <= r1) put(x, y, r / 255, g / 255, b / 255, alpha);
        }
      }
    },
    // axis-aligned rounded rect
    roundRect(x0, y0, x1, y1, radius, color, alpha = 1) {
      const [r, g, b] = hex(color);
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const dx = Math.max(x0 + radius - x - 0.5, 0, x + 0.5 - (x1 - radius));
          const dy = Math.max(y0 + radius - y - 0.5, 0, y + 0.5 - (y1 - radius));
          if (dx * dx + dy * dy <= radius * radius) put(x, y, r / 255, g / 255, b / 255, alpha);
        }
      }
    },
    // vertical gradient background
    gradient(x0, y0, x1, y1, from, to) {
      const [r0, g0, b0] = hex(from), [r1, g1, b1] = hex(to);
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        const t = (y - y0) / Math.max(1, y1 - y0);
        const r = (r0 + (r1 - r0) * t) / 255, g = (g0 + (g1 - g0) * t) / 255, b = (b0 + (b1 - b0) * t) / 255;
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) put(x, y, r, g, b, 1);
      }
    },
    // downscale to final RGBA buffer
    resolve(size) {
      const out = Buffer.alloc(size * size * 4);
      const ss = this.ss;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          let r = 0, g = 0, b = 0, a = 0;
          for (let sy = 0; sy < ss; sy++) {
            for (let sx = 0; sx < ss; sx++) {
              const i = ((y * ss + sy) * this.S + (x * ss + sx)) * 4;
              r += this.px[i]; g += this.px[i + 1]; b += this.px[i + 2]; a += this.px[i + 3];
            }
          }
          const n = ss * ss;
          const o = (y * size + x) * 4;
          const alpha = a / n;
          // un-premultiply so colours stay correct at the edges
          const k = alpha > 0.001 ? 255 / alpha / n : 0;
          out[o] = Math.min(255, Math.round(r * k));
          out[o + 1] = Math.min(255, Math.round(g * k));
          out[o + 2] = Math.min(255, Math.round(b * k));
          out[o + 3] = Math.round(alpha * 255);
        }
      }
      return out;
    },
  };
}

// The FRAGLINE mark: cyan targeting ring with four orange ticks and a hard
// geometry "F". Rendered in three shapes:
//   mask    'rounded' | 'circle' | 'none'  (none = full bleed, for adaptives)
//   bg      false = transparent (Android adaptive foreground layer)
//   content 1 = normal, ~0.6 = keep art inside Android's adaptive safe zone
export function drawIcon(size, { mask = 'rounded', bg = true, content = 1 } = {}) {
  const c = makeCanvas(size, 2);
  const S = c.S;
  const cx = S / 2, cy = S / 2;
  const pad = bg && mask !== 'none' ? 0.055 * S : 0;
  const scale = content;

  if (bg) {
    if (mask === 'none' || mask === 'circle') {
      // full bleed: the mask itself defines the silhouette
      c.gradient(0, 0, S, S, mask === 'circle' ? '#0a0d13' : '#0a0d13', '#1a2431');
    } else {
      c.roundRect(pad, pad, S - pad, S - pad, 0.17 * S, '#0a0d13');
      c.gradient(pad, pad, S - pad, S - pad, '#0e131b', '#1a2431');
    }
  }

  // targeting ring
  const R = 0.30 * S * scale;
  const thick = Math.max(1, 0.052 * S * scale);
  c.ring(cx, cy, R - thick / 2, R + thick / 2, '#5ac8ff', 0.96);

  // outward ticks
  const tickLen = 0.072 * S * scale, tickW = Math.max(1, 0.040 * S * scale);
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const ix = cx + dx * (R + thick / 2), iy = cy + dy * (R + thick / 2);
    const ex = cx + dx * (R + thick / 2 + tickLen), ey = cy + dy * (R + thick / 2 + tickLen);
    if (dx === 0) c.rect(ix - tickW / 2, Math.min(iy, ey), ix + tickW / 2, Math.max(iy, ey), '#ffb347');
    else c.rect(Math.min(ix, ex), iy - tickW / 2, Math.max(ix, ex), iy + tickW / 2, '#ffb347');
  }

  // motion slash behind the F
  for (let t = 0; t < 1; t += 0.0012) {
    const x = cx - 0.25 * S * scale + t * 0.40 * S * scale;
    const y = cy + 0.29 * S * scale - t * 0.44 * S * scale;
    c.rect(x, y, x + 0.011 * S * scale, y + 0.011 * S * scale, '#ffb347', 0.45);
  }

  // the F
  const fx = cx - 0.126 * S * scale;
  const fy = cy - 0.185 * S * scale;
  const fw = 0.25 * S * scale;
  const fh = 0.37 * S * scale;
  const stem = Math.max(1, 0.058 * S * scale);
  c.rect(fx, fy, fx + stem, fy + fh, '#eaf2ff');
  c.rect(fx, fy, fx + fw, fy + stem, '#eaf2ff');
  c.rect(fx, fy + fh * 0.42, fx + fw * 0.72, fy + fh * 0.42 + stem, '#eaf2ff');

  // shape mask (rounded square, circle, or nothing)
  if (mask !== 'none') {
    const r = 0.17 * S;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const px = x + 0.5, py = y + 0.5;
        let inside;
        if (mask === 'circle') inside = Math.hypot(px - cx, py - cy) <= S / 2;
        else {
          const dx = Math.max(pad + r - px, 0, px - (S - pad - r));
          const dy = Math.max(pad + r - py, 0, py - (S - pad - r));
          const outsideCorner = dx * dx + dy * dy > r * r;
          const outsidePad = px < pad || py < pad || px > S - pad || py > S - pad;
          inside = mask === 'rounded' ? !(outsideCorner && outsidePad) : true;
          if (mask === 'rounded' && (px < pad - 1 && py < pad - 1)) inside = inside;
        }
        if (!inside) {
          const i = (y * S + x) * 4;
          c.px[i] = 0; c.px[i + 1] = 0; c.px[i + 2] = 0; c.px[i + 3] = 0;
        }
      }
    }
  }

  return encodePng(size, size, c.resolve(size));
}

// ---------------- containers ----------------
function encodeIco(pngBuffers) {
  // ICO with PNG payloads (supported since Vista)
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + 16 * count;
  for (const { size, data } of pngBuffers) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e[2] = 0; e[3] = 0;
    e.writeUInt16LE(1, 4);      // planes
    e.writeUInt16LE(32, 6);     // bpp
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngBuffers.map(p => p.data)]);
}

function encodeIcns(pngBuffers) {
  const typeFor = { 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' };
  const parts = [];
  for (const { size, data } of pngBuffers) {
    const type = typeFor[size];
    if (!type) continue;
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(data.length + 8, 4);
    parts.push(head, data);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

// ---------------- output ----------------
const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;

const png = (size, opts) => drawIcon(size, opts);
const out = (p) => { const f = join(ROOT, p); mkdirSync(dirname(f), { recursive: true }); return f; };

const icons = {
  192: drawIcon(192),
  512: drawIcon(512),
  1024: drawIcon(1024),
  maskable512: drawIcon(512, { mask: 'none' }),
  256: drawIcon(256),
  128: drawIcon(128),
  64: drawIcon(64),
  32: drawIcon(32),
  circle512: drawIcon(512, { mask: 'circle' }),
};

if (isMain) {
writeFileSync(out('client/icons/icon-192.png'), icons[192]);
writeFileSync(out('client/icons/icon-512.png'), icons[512]);
writeFileSync(out('client/icons/icon-maskable-512.png'), icons.maskable512);
writeFileSync(out('client/icons/favicon-32.png'), icons[32]);
// Linux icon themes expect a size ladder under hicolor
for (const size of [32, 64, 128, 256, 512]) {
  writeFileSync(out(`desktop/assets/hicolor/fragline-${size}.png`), drawIcon(size));
}
writeFileSync(out('desktop/assets/fragline.png'), icons[512]);         // Linux desktop icon
writeFileSync(out('desktop/assets/fragline-1024.png'), icons[1024]);   // macOS / store art
writeFileSync(out('desktop/assets/fragline.ico'), encodeIco([
  { size: 256, data: icons[256] },
  { size: 128, data: icons[128] },
  { size: 64, data: icons[64] },
  { size: 32, data: icons[32] },
]));
writeFileSync(out('desktop/assets/fragline.icns'), encodeIcns([
  { size: 128, data: icons[128] },
  { size: 256, data: icons[256] },
  { size: 512, data: icons[512] },
  { size: 1024, data: icons[1024] },
]));

// ---------------- Android launcher icons ----------------
// legacy square/round mipmaps + an adaptive foreground on the Android safe zone
const ANDROID_DENSITIES = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const ANDROID_RES = 'mobile/android/app/src/main/res';
if (existsSync(join(ROOT, 'mobile/android'))) {
  for (const [density, px] of Object.entries(ANDROID_DENSITIES)) {
    const dir = join(ANDROID_RES, `mipmap-${density}`);
    mkdirSync(dir, { recursive: true });
    // 108dp adaptive canvas -> foreground art lives in the middle ~66%
    writeFileSync(join(dir, 'ic_launcher.png'), drawIcon(px, { mask: 'rounded' }));
    writeFileSync(join(dir, 'ic_launcher_round.png'), drawIcon(px, { mask: 'circle' }));
    writeFileSync(join(dir, 'ic_launcher_foreground.png'), drawIcon(Math.round(px * 108 / 48), { mask: 'none', bg: false, content: 0.62 }));
  }
  console.log(`  ${ANDROID_RES}/mipmap-* (launcher + adaptive foreground)`);
}

console.log('icons written:');
for (const [p, b] of [
  ['client/icons/icon-192.png', icons[192]],
  ['client/icons/icon-512.png', icons[512]],
  ['client/icons/icon-maskable-512.png', icons.maskable512],
  ['desktop/assets/fragline.png', icons[512]],
  ['desktop/assets/fragline-1024.png', icons[1024]],
]) console.log(`  ${p} (${b.length} bytes)`);
console.log('  desktop/assets/fragline.ico');
console.log('  desktop/assets/fragline.icns');
}
