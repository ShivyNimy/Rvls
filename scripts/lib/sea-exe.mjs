// ============================================================
// FRAGLINE — build a single-file executable with Node SEA
//
// Node 20+ can inject a JavaScript payload into a copy of node itself
// ("single executable application"). That gives a real, self-contained
// .exe with no external Node install, no installer toolchain and no
// bundler: node.exe + our payload, one file.
//
//   1. pack the runtime payload (client, shared, server, desktop, three)
//      into a deterministic gzipped tar
//   2. emit the SEA blob for desktop/sea/entry.cjs
//   3. strip any Authenticode signature from node.exe (postject cannot
//      write into a signed PE image)
//   4. inject the blob with `postject` and the Node SEA fuse
//
// Used by scripts/build-windows.mjs --with-runtime <dir-with-node.exe>;
// also works for the host platform (used by the test suite to prove the
// mechanism end to end without a Windows machine).
// ============================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync,
  statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ROOT, VERSION } from './stage.mjs';

const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const PAYLOAD_KEY = 'fragline-app.tar.gz';

// ---- payload -------------------------------------------------------------
// Everything the running app needs. node_modules is not copied wholesale:
// the server has no runtime dependencies and the client only loads three.
const PAYLOAD_ENTRIES = [
  'client', 'shared', 'server', 'desktop/launcher.mjs', 'desktop/window-host.mjs',
  'desktop/electron', 'desktop/web',
  'package.json',
  // the two runtime packages the app actually loads: three (browser) and ws (server)
  // three.module.js re-exports from three.core.js, so both files are required
  'node_modules/three/build/three.module.js',
  'node_modules/three/build/three.core.js',
  'node_modules/ws',
];

function walk(relPath, out) {
  const abs = join(ROOT, relPath);
  if (!existsSync(abs)) return;
  const st = statSync(abs);
  if (st.isDirectory()) {
    for (const child of readdirSync(abs).sort()) {
      if (child === 'node_modules' || child === 'data') continue; // player data never ships
      walk(join(relPath, child), out);
    }
  } else if (st.isFile()) {
    out.push({ name: relPath.split('\\').join('/'), abs, size: st.size });
  }
}

function tarHeader(name, size, mtime) {
  const h = Buffer.alloc(512, 0);
  const put = (str, off, len) => h.write(str.slice(0, len), off, len, 'utf8');
  put(name, 0, 100);
  put('000644 \0', 100, 8);
  put('0000000 \0', 108, 8);
  put('0000000 \0', 116, 8);
  put(size.toString(8).padStart(11, '0') + ' ', 124, 12);
  put(mtime.toString(8).padStart(11, '0') + ' ', 136, 12);
  put('        ', 148, 8);
  put('0', 156, 1);
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}

// Files the running app cannot start without. A missing one here means a
// broken executable, so the build fails instead of shipping it.
const REQUIRED = [
  'server/index.js',
  'client/index.html',
  'client/src/main.js',
  'desktop/launcher.mjs',
  'desktop/window-host.mjs',
  'desktop/electron/main.cjs',
  'desktop/web/launcher.html',
  'node_modules/three/build/three.module.js',
  'node_modules/three/build/three.core.js',
  'node_modules/ws/wrapper.mjs',
];

export function buildPayloadTar() {
  const files = [];
  for (const entry of PAYLOAD_ENTRIES) walk(entry, files);
  const names = new Set(files.map((f) => f.name));
  const missing = REQUIRED.filter((r) => !names.has(r));
  if (missing.length) throw new Error(`payload is missing required files: ${missing.join(', ')}`);
  const mtime = 1735689600; // fixed: byte-identical payloads across builds
  const chunks = [];
  for (const f of files) {
    if (f.name.length > 99) throw new Error(`payload path too long for ustar: ${f.name}`);
    chunks.push(tarHeader(f.name, f.size, mtime), readFileSync(f.abs));
    const pad = (512 - (f.size % 512)) % 512;
    if (pad) chunks.push(Buffer.alloc(pad, 0));
  }
  chunks.push(Buffer.alloc(1024, 0)); // end-of-archive
  const tar = Buffer.concat(chunks);
  return { gz: gzipSync(tar, { level: 9 }), files: files.length, tarBytes: tar.length };
}

// ---- PE helpers ----------------------------------------------------------
function peInfo(buf) {
  if (buf.readUInt16LE(0) !== 0x5a4d) return null; // "MZ"
  const peOff = buf.readUInt32LE(0x3c);
  if (buf.readUInt32LE(peOff) !== 0x00004550) return null; // "PE\0\0"
  const machine = buf.readUInt16LE(peOff + 4);
  const sections = buf.readUInt16LE(peOff + 6);
  const optMagic = buf.readUInt16LE(peOff + 24);
  const optOff = peOff + 24;
  const dataDirOff = optOff + (optMagic === 0x20b ? 112 : 96);
  return {
    machine, sections, magic: optMagic, peOff,
    checksumOff: optOff + 64,
    securityDirOff: dataDirOff + 4 * 8, // IMAGE_DIRECTORY_ENTRY_SECURITY
    size: buf.length,
  };
}

// postject appends a resource and rewrites section tables; an Authenticode
// signature lives in a data directory pointing past the last section and
// would be invalidated, so drop it (the build is unsigned either way).
function stripSignature(buf) {
  const pe = peInfo(buf);
  if (!pe) return { buf, stripped: false };
  const size = buf.readUInt32LE(pe.securityDirOff + 4);
  if (!size) return { buf, stripped: false };
  const out = Buffer.from(buf);
  out.writeUInt32LE(0, pe.securityDirOff);
  out.writeUInt32LE(0, pe.securityDirOff + 4);
  out.writeUInt32LE(0, pe.checksumOff);
  return { buf: out, stripped: true, removed: size };
}

// ---- blob + injection ----------------------------------------------------
function writeSeaConfig(tmpDir, payloadPath, outConfig) {
  const config = {
    main: join(ROOT, 'desktop/sea/entry.cjs'),
    output: join(tmpDir, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets: { [PAYLOAD_KEY]: payloadPath },
  };
  writeFileSync(outConfig, JSON.stringify(config, null, 2));
  return config;
}

function postjectBin() {
  const local = join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'postject.cmd' : 'postject');
  if (existsSync(local)) return local;
  // fall back to a globally installed postject
  try { execFileSync('postject', ['--help'], { stdio: 'ignore' }); return 'postject'; } catch { return null; }
}

/**
 * Build the executable.
 * @param {{nodeExe:string, outFile:string, tmpDir:string, log?:(m:string)=>void, targetPlatform?:string}} opts
 */
export function buildSeaExe({ nodeExe, outFile, tmpDir, log = () => {}, targetPlatform = 'windows' }) {
  if (!existsSync(nodeExe)) throw new Error(`node executable not found: ${nodeExe}`);
  mkdirSync(tmpDir, { recursive: true });
  mkdirSync(dirname(outFile), { recursive: true });

  // 1. payload
  const payload = buildPayloadTar();
  const payloadPath = join(tmpDir, PAYLOAD_KEY);
  writeFileSync(payloadPath, payload.gz);
  log(`payload: ${payload.files} files, ${(payload.gz.length / 1024 / 1024).toFixed(2)} MiB (tar ${(payload.tarBytes / 1024).toFixed(0)} KiB)`);

  // 2. entry with the version baked in
  const entrySrc = readFileSync(join(ROOT, 'desktop/sea/entry.cjs'), 'utf8');
  if (!entrySrc.includes('__FRAGLINE_VERSION__')) throw new Error('entry.cjs lost its version placeholder');
  const entryPath = join(tmpDir, 'entry.cjs');
  writeFileSync(entryPath, entrySrc.replaceAll('__FRAGLINE_VERSION__', VERSION));

  // 3. blob
  const configPath = join(tmpDir, 'sea-config.json');
  writeSeaConfig(tmpDir, payloadPath, configPath);
  const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  cfg.main = entryPath;
  writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  execFileSync(process.execPath, ['--experimental-sea-config', configPath], { stdio: 'pipe' });
  const blobPath = join(tmpDir, 'sea-prep.blob');
  if (!existsSync(blobPath)) throw new Error('SEA blob was not produced');
  log(`sea blob: ${(statSync(blobPath).size / 1024 / 1024).toFixed(2)} MiB`);

  // 4. target image (strip signature for PE)
  let image = readFileSync(nodeExe);
  let stripped = false;
  if (targetPlatform === 'windows') {
    const r = stripSignature(image);
    image = r.buf; stripped = r.stripped;
    if (stripped) log('stripped Authenticode signature from node.exe (postject cannot patch signed images)');
  }
  const staged = join(tmpDir, 'staged-exe');
  writeFileSync(staged, image);

  // 4b. ELF targets: node ships with debug symbols it never needs at runtime.
  // Stripping before injection keeps the single-file executable ~15% smaller.
  if (targetPlatform === 'linux') {
    try {
      execFileSync('strip', ['--strip-all', staged], { stdio: 'pipe' });
      log(`stripped debug symbols (image now ${(statSync(staged).size / 1048576).toFixed(1)} MiB)`);
    } catch {
      log('strip unavailable — shipping the unstripped image');
    }
  }

  // 5. inject
  const postject = postjectBin();
  if (!postject) throw new Error('postject is not installed — run: npm i --no-save postject');
  execFileSync(postject, [staged, 'NODE_SEA_BLOB', blobPath, '--sentinel-fuse', SEA_FUSE], { stdio: 'pipe' });
  log('injected SEA blob (NODE_SEA_BLOB + fuse)');

  // Rename over the destination: replacing a file another process is
  // executing fails with ETXTBSY on Linux, a rename does not.
  const fresh = `${outFile}.new`;
  copyFileSync(staged, fresh);
  rmSync(outFile, { force: true });
  renameSync(fresh, outFile);
  if (process.platform !== 'win32') {
    try { execFileSync('chmod', ['755', outFile]); } catch { /* ignore */ }
  }

  const out = readFileSync(outFile);
  const pe = peInfo(out);
  const sha256 = createHash('sha256').update(out).digest('hex');
  // sanity: the fuse string must be gone, the blob resource must be present
  const fuseLeft = out.includes(SEA_FUSE);
  const hasBlob = out.includes('NODE_SEA_BLOB');
  return {
    file: outFile, relative: relative(ROOT, outFile), bytes: out.length, sha256,
    machine: pe ? `0x${pe.machine.toString(16)}` : 'elf',
    payloadBytes: payload.gz.length, payloadFiles: payload.files,
    signatureStripped: stripped, fuseReplaced: !fuseLeft, blobResource: hasBlob,
  };
}
