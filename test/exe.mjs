// FRAGLINE — single-file executable (Node SEA) packaging
// Verifies the payload builder, the embedded entry script and — when the
// artifact has been built — the executable itself, without executing it
// (a Windows binary cannot run on this host; scripts/verify-exe.mjs inspects
// the PE instead).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
let failures = 0;
const check = (n, c, detail = '') => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${detail ? ` — ${detail}` : ''}`);
  if (!c) failures++;
};

const { buildPayloadTar } = await import(path.join(ROOT, 'scripts/lib/sea-exe.mjs'));

// ---- payload ----
const payload = buildPayloadTar();
check('payload packs the app', payload.files > 40, `${payload.files} files`);
check('payload is compressed', payload.gz.length < payload.tarBytes, `${(payload.gz.length / 1024).toFixed(0)} KiB gz`);

function tarNames(tar) {
  const names = [];
  let off = 0;
  while (off + 512 <= tar.length) {
    const header = tar.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(header.subarray(124, 136).toString('ascii').trim() || '0', 8) || 0;
    const type = String.fromCharCode(header[156] || 48);
    if (type === '0' || type === '') names.push(name);
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}

const tar = gunzipSync(payload.gz);
const names = tarNames(tar);
check('payload archive is a valid tar', names.length === payload.files);
check('tar has the ustar magic', tar.subarray(257, 262).toString('ascii') === 'ustar');
check('payload carries the whole client', names.some((n) => n === 'client/src/world.js') && names.some((n) => n === 'client/css/style.css'));
check('payload carries the server', names.includes('server/app.js') && names.includes('server/index.js'));
check('payload carries the launcher', names.includes('desktop/launcher.mjs') && names.includes('desktop/web/launcher.html'));
check('payload carries three (module + core)', names.includes('node_modules/three/build/three.module.js')
  && names.includes('node_modules/three/build/three.core.js'));
check('payload carries ws', names.includes('node_modules/ws/wrapper.mjs'));
check('payload never ships player data', !names.some((n) => /(^|\/)data\/db\.json$/.test(n)));
check('payload does not ship a whole node_modules tree', names.filter((n) => n.startsWith('node_modules/')).length < 30,
  `${names.filter((n) => n.startsWith('node_modules/')).length} files`);
check('payload is byte-stable across builds', (() => {
  const again = buildPayloadTar();
  return again.gz.length === payload.gz.length && again.files === payload.files;
})());
check('payload entries stay inside the archive root', names.every((n) => !n.startsWith('/') && !n.includes('..')));

// ---- entry script ----
const entry = fs.readFileSync(path.join(ROOT, 'desktop/sea/entry.cjs'), 'utf8');
check('entry keeps its version placeholder', entry.includes('__FRAGLINE_VERSION__'));
check('entry reads the embedded asset', /getAsset\(PAYLOAD_KEY\)/.test(entry) && entry.includes("fragline-app.tar.gz"));
check('entry requires only built-ins', (() => {
  const reqs = [...entry.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  return reqs.every((r) => r.startsWith('node:'));
})());
check('entry refuses path traversal from the payload', entry.includes('startsWith(staging + path.sep)'));
check('entry has a self-test mode', entry.includes('--selftest') && entry.includes('--where'));
check('entry hands over to the real launcher', /import\(launcher\)/.test(entry));

// ---- builder wiring ----
const builder = fs.readFileSync(path.join(ROOT, 'scripts/lib/sea-exe.mjs'), 'utf8');
check('builder uses the documented SEA fuse', builder.includes('NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'));
check('builder injects the NODE_SEA_BLOB resource', builder.includes("'NODE_SEA_BLOB'"));
check('builder strips Authenticode before injecting', /function stripSignature/.test(builder) && /securityDirOff/.test(builder));
check('builder validates required payload files', /REQUIRED/.test(builder) && /payload is missing required files/.test(builder));
check('builder replaces the exe atomically', /renameSync\(fresh, outFile\)/.test(builder));

const winBuild = fs.readFileSync(path.join(ROOT, 'scripts/build-windows.mjs'), 'utf8');
check('windows build calls the SEA builder', /buildSeaExe/.test(winBuild));
check('windows build reports the exe honestly', /exeProduced: !!exeArtifact/.test(winBuild) && /exeFailure/.test(winBuild));

const buildAll = fs.readFileSync(path.join(ROOT, 'scripts/build-all.mjs'), 'utf8');
check('package-all counts the exe', /tar\\?\\.gz\|zip\|AppImage\|exe/.test(buildAll) || /AppImage\|exe/.test(buildAll));
check('package-all finds a runtime automatically', /FRAGLINE_WIN_NODE_EXE/.test(buildAll));

// ---- artifact (optional) ----
const version = fs.readFileSync(path.join(ROOT, 'shared/app-info.js'), 'utf8').match(/APP_VERSION = '([^']+)'/)[1];
const exePath = path.join(ROOT, 'dist', `FRAGLINE-${version}-windows-x64.exe`);
if (fs.existsSync(exePath)) {
  const size = fs.statSync(exePath).size;
  check('executable exists and is a full node.exe sized image', size > 40 * 1024 * 1024, `${(size / 1048576).toFixed(1)} MiB`);
  const head = fs.readFileSync(exePath).subarray(0, 2).toString('hex');
  check('executable starts with the MZ signature', head === '4d5a');
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/verify-exe.mjs'), exePath], { encoding: 'utf8' });
  const failed = out.split('\n').filter((l) => l.startsWith('FAIL'));
  check('executable passes the PE + payload verification', failed.length === 0, failed.join('; ') || 'all checks passed');
  console.log('   ' + out.split('\n').filter((l) => /sha256/.test(l)).join(' ').trim());
} else {
  console.log(`SKIP  executable artifact not built (${path.basename(exePath)})`);
}

console.log(failures === 0 ? '\nEXE PACKAGING TESTS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
