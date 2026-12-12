// ============================================================
// FRAGLINE — embedded entry point of the single-file executable
//
// This file is bundled *inside* FRAGLINE.exe by Node's SEA generator
// (`node --experimental-sea-config`) together with the whole game as a
// gzipped tar asset. It cannot require() any sibling file — only built-ins —
// so it carries its own tar reader.
//
// On first run it unpacks the payload into the per-user data directory and
// then hands over to the normal launcher, which starts the server and opens
// the app window.
//
// Build-time values are substituted below (__FRAGLINE_VERSION__ etc.).
// ============================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { gunzipSync } = require('node:zlib');
const { pathToFileURL } = require('node:url');

const APP_VERSION = '__FRAGLINE_VERSION__';
const PAYLOAD_KEY = 'fragline-app.tar.gz';

function fail(msg, code = 1) {
  console.error(`\n  ${msg}\n`);
  if (process.platform === 'win32') {
    console.error('  Press Enter to close…');
    try { require('node:child_process').execFileSync('cmd', ['/c', 'pause'], { stdio: 'inherit' }); } catch { /* ignore */ }
  }
  process.exit(code);
}

function dataRoot() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'FRAGLINE');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'FRAGLINE');
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'fragline');
}

// ---- minimal tar reader (ustar, regular files and directories only) ----
function tarEntries(buf) {
  const out = [];
  let off = 0;
  let longName = '';
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const str = (start, len) => header.subarray(start, start + len).toString('utf8').replace(/\0.*$/, '');
    const sizeOctal = str(124, 12).trim();
    const size = parseInt(sizeOctal || '0', 8) || 0;
    const type = String.fromCharCode(header[156] || 48);
    const prefix = str(345, 155);
    let name = str(0, 100);
    if (prefix) name = `${prefix}/${name}`;
    if (longName) { name = longName; longName = ''; }
    const body = buf.subarray(off + 512, off + 512 + size);
    if (type === 'L') {
      longName = body.toString('utf8').replace(/\0.*$/, '');
    } else if (type === '0' || type === '') {
      out.push({ name, body });
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

function extractPayload(dest) {
  const sea = require('node:sea');
  const asset = sea.getAsset(PAYLOAD_KEY);
  if (!asset) fail('This executable is missing its game payload. Rebuild it with scripts/build-windows.mjs --with-runtime.');
  const tar = gunzipSync(Buffer.from(asset));
  const entries = tarEntries(tar);
  const staging = `${dest}.staging`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  for (const e of entries) {
    const target = path.join(staging, e.name);
    // never let a payload entry escape the staging directory
    if (!target.startsWith(staging + path.sep)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.body);
  }
  fs.writeFileSync(path.join(staging, '.complete'), `${APP_VERSION}\n${new Date().toISOString()}\n`);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(staging, dest);
  return entries.length;
}

function installPayload() {
  const root = dataRoot();
  const appDir = path.join(root, 'app', APP_VERSION);
  const marker = path.join(appDir, '.complete');
  if (fs.existsSync(marker)) {
    try {
      if (fs.readFileSync(marker, 'utf8').startsWith(APP_VERSION)) return appDir;
    } catch { /* re-extract below */ }
  }
  process.stdout.write(`  first run: unpacking FRAGLINE ${APP_VERSION} to ${appDir}\n`);
  fs.mkdirSync(path.join(root, 'app'), { recursive: true });
  const count = extractPayload(appDir);
  process.stdout.write(`  unpacked ${count} files\n`);
  return appDir;
}

(async () => {
  // `--print-path` and friends are answered here so the exe can be inspected
  // without starting a server.
  const args = process.argv.slice(2);
  if (args.includes('--where')) {
    const dir = installPayload();
    process.stdout.write(`${dir}\n`);
    return;
  }
  if (args.includes('--selftest')) {
    const dir = installPayload();
    const needed = [
      'server/index.js', 'server/app.js', 'shared/app-info.js', 'client/index.html',
      'client/src/main.js', 'desktop/launcher.mjs', 'node_modules/three/build/three.module.js',
    ];
    let ok = true;
    for (const rel of needed) {
      const present = fs.existsSync(path.join(dir, rel));
      if (!present) ok = false;
      process.stdout.write(`  ${present ? 'ok  ' : 'MISS'} ${rel}\n`);
    }
    process.stdout.write(ok ? `\n  payload ${APP_VERSION} is complete in ${dir}\n\n` : '\n  payload is INCOMPLETE\n\n');
    process.exitCode = ok ? 0 : 1;
    return;
  }
  if (!process.defaultApp && !process.argv[1]) { /* SEA: argv[1] is the exe */ }

  const appDir = installPayload();
  const launcher = pathToFileURL(path.join(appDir, 'desktop', 'launcher.mjs')).href;
  // The launcher reads its own arguments, so user arguments pass straight
  // through: FRAGLINE.exe --port 4000, --no-window, --version, ...
  try {
    await import(launcher);
  } catch (err) {
    fail(`FRAGLINE failed to start:\n  ${err && err.stack ? err.stack : err}`);
  }
})();
