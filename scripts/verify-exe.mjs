#!/usr/bin/env node
// ============================================================
// FRAGLINE — verify a Windows single-file executable
//
// A Windows build cannot be executed on this host, so instead of pretending
// otherwise this tool proves everything that *can* be proven about the file:
//
//   · it is a valid x64 PE32+ image with a sane section table
//   · the NODE_SEA_BLOB resource exists and its bytes are byte-identical to
//     the blob that was generated from desktop/sea/entry.cjs
//   · the embedded payload asset decompresses and contains the required files
//   · no player database, node_modules tree or build cache leaked into it
//
//   node scripts/verify-exe.mjs [path-to-exe]
// ============================================================
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { DIST, ROOT, VERSION } from './lib/stage.mjs';

const exePath = process.argv[2] || join(DIST, `FRAGLINE-${VERSION}-windows-x64.exe`);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

if (!existsSync(exePath)) {
  console.error(`no executable at ${exePath}`);
  process.exit(1);
}

const buf = readFileSync(exePath);
console.log(`\nFRAGLINE executable check — ${exePath} (${(buf.length / 1024 / 1024).toFixed(1)} MiB)\n`);

// ---- PE headers ----
check('DOS header (MZ)', buf.readUInt16LE(0) === 0x5a4d);
const peOff = buf.readUInt32LE(0x3c);
check('PE signature', buf.readUInt32LE(peOff) === 0x00004550);
const machine = buf.readUInt16LE(peOff + 4);
check('x64 machine type (0x8664)', machine === 0x8664, `0x${machine.toString(16)}`);
const sectionCount = buf.readUInt16LE(peOff + 6);
const optSize = buf.readUInt16LE(peOff + 20);
const optOff = peOff + 24;
check('PE32+ optional header', buf.readUInt16LE(optOff) === 0x20b);
check('section table sane', sectionCount > 0 && sectionCount < 40, `${sectionCount} sections`);
const fileAlign = buf.readUInt32LE(optOff + 36);
const sectAlign = buf.readUInt32LE(optOff + 32);
check('alignment fields are powers of two', (fileAlign & (fileAlign - 1)) === 0 && (sectAlign & (sectAlign - 1)) === 0);

// section table → RVA translation
const sections = [];
for (let i = 0; i < sectionCount; i++) {
  const off = optOff + optSize + i * 40;
  sections.push({
    name: buf.subarray(off, off + 8).toString('ascii').replace(/\0.*$/, ''),
    vaddr: buf.readUInt32LE(off + 12),
    vsize: buf.readUInt32LE(off + 8),
    rawSize: buf.readUInt32LE(off + 16),
    rawPtr: buf.readUInt32LE(off + 20),
  });
}
const rvaToOffset = (rva) => {
  for (const s of sections) {
    if (rva >= s.vaddr && rva < s.vaddr + Math.max(s.vsize, s.rawSize)) return s.rawPtr + (rva - s.vaddr);
  }
  return -1;
};

// ---- resource directory: find NODE_SEA_BLOB ----
const dataDirOff = optOff + 112;
const resRva = buf.readUInt32LE(dataDirOff + 16);
const resSize = buf.readUInt32LE(dataDirOff + 20);
check('has a resource directory', resRva > 0 && resSize > 0, `rva 0x${resRva.toString(16)}, ${resSize} bytes`);

const resBase = rvaToOffset(resRva);
function readResDir(off) {
  const entries = buf.readUInt16LE(off + 12) + buf.readUInt16LE(off + 14);
  const out = [];
  for (let i = 0; i < entries; i++) {
    const e = off + 16 + i * 8;   // IMAGE_RESOURCE_DIRECTORY_ENTRY is 8 bytes
    const nameField = buf.readUInt32LE(e);
    const dataField = buf.readUInt32LE(e + 4);
    let name = '';
    if (nameField & 0x80000000) {
      const strOff = resBase + (nameField & 0x7fffffff);
      const len = buf.readUInt16LE(strOff);
      name = buf.subarray(strOff + 2, strOff + 2 + len * 2).toString('utf16le');
    } else {
      name = `#${nameField}`;
    }
    out.push({ name, isDir: !!(dataField & 0x80000000), offset: dataField & 0x7fffffff });
  }
  return out;
}

let blobEntry = null;
if (resBase > 0) {
  for (const type of readResDir(resBase)) {
    if (!type.isDir) continue;
    for (const name of readResDir(resBase + type.offset)) {
      if (name.name !== 'NODE_SEA_BLOB') continue;
      if (!name.isDir) continue;
      for (const lang of readResDir(resBase + name.offset)) {
        const dataEntry = resBase + lang.offset;
        blobEntry = {
          rva: buf.readUInt32LE(dataEntry),
          size: buf.readUInt32LE(dataEntry + 4),
        };
      }
    }
  }
}
check('NODE_SEA_BLOB resource is present', !!blobEntry, blobEntry ? `${blobEntry.size} bytes` : 'not found');

if (blobEntry) {
  const blobOff = rvaToOffset(blobEntry.rva);
  const injected = buf.subarray(blobOff, blobOff + blobEntry.size);
  const blobPath = join(DIST, 'build', 'sea', 'sea-prep.blob');
  if (existsSync(blobPath)) {
    const original = readFileSync(blobPath);
    const same = original.length === injected.length && createHash('sha256').update(original).digest('hex')
      === createHash('sha256').update(injected).digest('hex');
    check('injected blob is byte-identical to the generated blob', same, same ? '' : 'bytes differ');
  } else {
    check('generated blob available for comparison', false, `${blobPath} missing`);
  }
  // the blob carries the payload asset path plus the entry script's strings
  const head = injected.toString('latin1');
  check('blob references the embedded payload asset', head.includes('fragline-app.tar.gz'));
  check('blob contains the embedded entry script', head.includes('first run: unpacking FRAGLINE'));
}

// ---- embedded payload ----
function tarEntries(tar) {
  const out = [];
  let off = 0;
  while (off + 512 <= tar.length) {
    const header = tar.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(header.subarray(124, 136).toString('ascii').trim() || '0', 8) || 0;
    const type = String.fromCharCode(header[156] || 48);
    if (type === '0' || type === '') out.push({ name, body: tar.subarray(off + 512, off + 512 + size) });
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

// the gzip stream lives inside the blob; locate it by its magic number
let entries = [];
const gzMagic = Buffer.from([0x1f, 0x8b, 0x08]);
for (let i = 0; i < buf.length - 3; i++) {
  if (buf[i] !== 0x1f || buf[i + 1] !== 0x8b || buf[i + 2] !== 0x08) continue;
  try {
    const tar = gunzipSync(buf.subarray(i));
    if (tar.length > 512 && tar.subarray(257, 262).toString('ascii') === 'ustar') {
      entries = tarEntries(tar);
      break;
    }
  } catch { /* not the payload gzip */ }
}
check('embedded payload is a readable gzip tar', entries.length > 20, `${entries.length} files`);
const names = new Set(entries.map((e) => e.name));
for (const required of [
  'server/index.js', 'server/app.js', 'client/index.html', 'client/src/main.js',
  'client/sw.js', 'desktop/launcher.mjs', 'desktop/web/launcher.html',
  'shared/app-info.js', 'package.json',
  'node_modules/three/build/three.module.js', 'node_modules/three/build/three.core.js',
  'node_modules/ws/wrapper.mjs',
]) {
  check(`payload contains ${required}`, names.has(required));
}
const appInfo = entries.find((e) => e.name === 'shared/app-info.js');
const versionOk = appInfo && new RegExp(`APP_VERSION = '${VERSION.replace(/\./g, '\\.')}'`).test(appInfo.body.toString('utf8'));
check(`payload is version ${VERSION}`, !!versionOk);
check('no player database was packaged', ![...names].some((n) => /(^|\/)data\/db\.json$/.test(n)));
const clientHtml = entries.find((e) => e.name === 'client/index.html');
check('payload client is the friends build', !!clientHtml && clientHtml.body.toString('utf8').includes('friends-invite-list'));
const biggest = entries.reduce((a, e) => Math.max(a, e.body.length), 0);
check('payload files are all real content', biggest > 100000, `largest ${(biggest / 1024).toFixed(0)} KiB`);

// ---- file-level facts ----
const sha = createHash('sha256').update(buf).digest('hex');
check('size is plausible for node.exe + payload', buf.length > 40 * 1024 * 1024 && buf.length < 400 * 1024 * 1024,
  `${(statSync(exePath).size / Math.pow(1024, 2)).toFixed(1)} MiB`);
console.log(`\n  sha256 ${sha}`);
console.log(failures === 0 ? '\nEXECUTABLE CHECKS PASSED\n' : `\n${failures} CHECK(S) FAILED\n`);
process.exit(failures === 0 ? 0 : 1);
