// FRAGLINE desktop application suite — the "real app, not a shortcut" layer:
// window-host ladder (Electron → Chromium app window → default browser), the
// Electron shell's security and lifecycle wiring, the URL allow-list, payload
// coverage, the desktop bundle step (built or honestly skipped) and — when it
// has been built — the native single-file executable, executed end to end.
//
//   node test/desktop.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
let failures = 0;
let skipped = 0;
const check = (n, c, detail = '') => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c || !detail ? '' : ` — ${detail}`}`);
  if (!c) failures++;
};
const skip = (n, why) => { console.log(`SKIP  ${n} — ${why}`); skipped++; };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const host = await import('../desktop/window-host.mjs');
const { buildPayloadTar } = await import('../scripts/lib/sea-exe.mjs');
const { APP_VERSION } = await import('../shared/app-info.js');

// ================= window-host ladder =================
// Probes are faked so the ladder is tested without any browser installed.
const noHosts = { env: {}, platform: 'linux', exists: () => false, which: () => null };
const withElectron = { ...noHosts, which: (c) => (c === 'electron' ? '/usr/bin/electron' : null) };
const withChromium = { ...noHosts, which: (c) => (c === 'chromium' ? '/usr/bin/chromium' : null) };
const withBoth = { ...noHosts, which: (c) => (c === 'electron' ? '/usr/bin/electron' : c === 'chromium' ? '/usr/bin/chromium' : null) };

{
  const r = host.resolveWindowHost(noHosts);
  check('auto with no hosts falls back to the default browser', r.host === 'browser' && r.command === null, JSON.stringify(r));
  check('the browser fallback is explained honestly (browser chrome)', /browser chrome/.test(r.reason), r.reason);

  const e = host.resolveWindowHost(withElectron);
  check('auto prefers an Electron application window', e.host === 'electron' && e.command === '/usr/bin/electron', JSON.stringify(e));

  const c = host.resolveWindowHost(withChromium);
  check('auto uses a Chromium app window when Electron is absent', c.host === 'chromium' && c.command === '/usr/bin/chromium', JSON.stringify(c));

  const b = host.resolveWindowHost(withBoth);
  check('Electron wins over Chromium when both exist', b.host === 'electron', b.host);

  const pinC = host.resolveWindowHost({ ...withBoth, mode: 'chromium' });
  check('mode=chromium pins the ladder below Electron', pinC.host === 'chromium', pinC.host);

  const pinB = host.resolveWindowHost({ ...withBoth, mode: 'browser' });
  check('mode=browser pins the default browser', pinB.host === 'browser', pinB.host);

  const none = host.resolveWindowHost({ ...withBoth, mode: 'none' });
  check('mode=none opens nothing', none.host === 'none', none.host);

  const missE = host.resolveWindowHost({ ...noHosts, mode: 'electron' });
  check('pinned electron without a runtime fails loudly, not silently',
    missE.host === 'none' && /npm i -D electron/.test(missE.reason), missE.reason);

  const missC = host.resolveWindowHost({ ...noHosts, mode: 'chromium' });
  check('pinned chromium without a runtime fails loudly',
    missC.host === 'none' && /chromium/i.test(missC.reason), missC.reason);

  let threw = null;
  try { host.resolveWindowHost({ ...noHosts, mode: 'netscape' }); } catch (err) { threw = err; }
  check('an unknown window mode is rejected', !!threw && /unknown window mode/.test(threw.message), threw && threw.message);

  // explicit runtime override, the way FRAGLINE_ELECTRON is documented
  // these two probes touch the real filesystem, only PATH stays faked
  const realFs = { ...noHosts, exists: (p) => fs.existsSync(p) };

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-electron-'));
  fs.writeFileSync(path.join(tmp, 'electron'), '#!/bin/sh\n', { mode: 0o755 });
  const explicit = host.resolveWindowHost({ ...realFs, env: { FRAGLINE_ELECTRON: tmp } });
  check('FRAGLINE_ELECTRON points at a runtime directory',
    explicit.host === 'electron' && explicit.command === path.join(tmp, 'electron'), JSON.stringify(explicit));

  const pkgRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-epkg-'));
  fs.mkdirSync(path.join(pkgRoot, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(pkgRoot, 'path.txt'), 'electron');
  fs.writeFileSync(path.join(pkgRoot, 'dist', 'electron'), '#!/bin/sh\n', { mode: 0o755 });
  const pkg = host.resolveWindowHost({ ...realFs, env: { FRAGLINE_ELECTRON: pkgRoot } });
  check('an Electron package root (path.txt + dist/) resolves to its binary',
    pkg.command === path.join(pkgRoot, 'dist', 'electron'), pkg.command);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(pkgRoot, { recursive: true, force: true });
}

// ================= window arguments =================
{
  const url = 'http://127.0.0.1:3000/launch';
  const profile = '/home/player/.local/share/fragline/data/window-profile';

  const e = host.buildWindowArgs({ host: 'electron', command: '/opt/electron/electron' }, url, { profileDir: profile });
  check('electron window opens the shell with the server URL',
    e.command === '/opt/electron/electron'
    && e.args[0].endsWith(path.join('desktop', 'electron', 'main.cjs'))
    && e.args[1] === `--url=${url}`, JSON.stringify(e.args));
  check('electron gets its own profile directory (never inside the browser one)',
    e.env.FRAGLINE_WINDOW_PROFILE === path.join(profile, 'electron'), e.env.FRAGLINE_WINDOW_PROFILE);
  check('the Electron entry point exists on disk', fs.existsSync(e.args[0]), e.args[0]);

  const c = host.buildWindowArgs({ host: 'chromium', command: '/usr/bin/chromium' }, url, { profileDir: profile });
  check('chromium window uses --app mode with the shared profile',
    c.args[0] === `--app=${url}` && c.args.includes(`--user-data-dir=${profile}`), c.args[0]);
  check('chromium window keeps the FRAGLINE window class', c.args.includes('--class=FRAGLINE'));

  let threw = null;
  try { host.buildWindowArgs({ host: 'none', command: null }, url, {}); } catch (err) { threw = err; }
  check('there is nothing to spawn for host "none"', !!threw);
}

// ================= URL allow-list (the shell may only load localhost) =================
{
  const { isTrustedAppUrl, parseWindowArgs } = require(path.join(ROOT, 'desktop/electron/url-guard.cjs'));
  const trusted = [
    'http://127.0.0.1:3000/launch',
    'http://127.0.0.1:3000/',
    'https://localhost:8443/',
    'http://[::1]:3000/launch',
    'http://0.0.0.0:3000/',
  ];
  for (const u of trusted) check(`url guard accepts ${u}`, isTrustedAppUrl(u) === true);

  const rejected = [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<script>x</script>',
    'http://evil.com/',
    'https://127.0.0.1.evil.com/',
    'http://localhost.evil.com/',
    'ftp://127.0.0.1/',
    '',
    null,
    42,
  ];
  for (const u of rejected) check(`url guard rejects ${JSON.stringify(u)}`, isTrustedAppUrl(u) === false);

  check('parseWindowArgs reads --url=', parseWindowArgs(['--url=http://127.0.0.1:1/']).url === 'http://127.0.0.1:1/');
  check('parseWindowArgs defaults to standalone mode', parseWindowArgs([]).url === '');
}

// ================= Electron shell wiring =================
{
  const shell = read('desktop/electron/main.cjs');
  check('shell requests a single-instance lock', shell.includes('requestSingleInstanceLock()'));
  check('shell focuses the running window on a second launch', shell.includes("app.on('second-instance'"));
  check('shell disables nodeIntegration', /nodeIntegration:\s*false/.test(shell));
  check('shell keeps context isolation and the sandbox',
    /contextIsolation:\s*true/.test(shell) && /sandbox:\s*true/.test(shell));
  check('shell never attaches webviews', shell.includes("webviewTag: false") && shell.includes("will-attach-webview"));
  check('shell denies every popup and hands links to the OS', shell.includes('setWindowOpenHandler') && shell.includes('shell.openExternal'));
  check('shell guards navigation to non-local URLs', shell.includes('will-navigate') && shell.includes('isTrustedAppUrl(target)'));
  check('shell validates the URL before anything is loaded',
    /if \(START_URL && !isTrustedAppUrl\(START_URL\)\)/.test(shell));
  check('standalone mode re-checks the URL the server reports',
    shell.includes('isTrustedAppUrl(m[1])'));
  check('shell allows only pointer lock and fullscreen', /permission === 'pointerLock' \|\| permission === 'fullscreen'/.test(shell));
  check('standalone mode boots the launcher in --no-window mode', shell.includes("'--no-window'") && shell.includes('launcher.mjs'));
  check('closing the window stops the embedded server', shell.includes('stopEmbeddedServer()') && shell.includes("app.on('before-quit'"));
  check('the shell loads its URL through one guarded call', (shell.match(/loadURL\(/g) || []).length === 1);
  check('the shell refuses to run without an Electron runtime guard', shell.includes("require('electron')"));

  const guard = read('desktop/electron/url-guard.cjs');
  check('url guard is CommonJS so the shell can require() it', guard.includes('module.exports'));
}

// ================= launcher wiring =================
{
  const launcher = read('desktop/launcher.mjs');
  check('launcher resolves its window host through window-host.mjs',
    launcher.includes("from './window-host.mjs'") && launcher.includes('resolveWindowHost('));
  check('launcher builds window arguments through buildWindowArgs', launcher.includes('buildWindowArgs('));
  check('launcher no longer hardcodes a browser list', !launcher.includes('APP_HOSTS') && !launcher.includes('findWindowHost'));
  check('launcher no longer assembles raw --app= arguments itself', !launcher.includes('--app='));
  check('launcher exposes --window and FRAGLINE_WINDOW', launcher.includes("case '--window'") && launcher.includes('FRAGLINE_WINDOW'));
  check('launcher still falls back to the default browser', launcher.includes('openDefaultBrowser('));
  check('launcher treats a closed window as the end of the session', launcher.includes('await shutdown(code ?? 0)'));

  const help = spawnSync(process.execPath, ['desktop/launcher.mjs', '--help'], { cwd: ROOT, encoding: 'utf8' });
  check('--help documents the window modes', help.status === 0 && /--window <mode>/.test(help.stdout) && /electron \| chromium \| browser \| none/.test(help.stdout));

  const bad = spawnSync(process.execPath, ['desktop/launcher.mjs', '--window', 'netscape'], { cwd: ROOT, encoding: 'utf8' });
  check('an unknown --window mode exits non-zero with a clear message',
    bad.status !== 0 && /invalid --window/.test(bad.stderr + bad.stdout), `status ${bad.status}`);
}

// ================= shipped payload =================
{
  const stage = read('scripts/lib/stage.mjs');
  check('package payload carries the window host', stage.includes("'desktop/window-host.mjs'"));
  check('package payload carries the Electron shell', stage.includes("'desktop/electron'"));

  const payload = buildPayloadTar();
  const tar = payload.gz; // gzipped tar of everything the single-file build ships
  const { gunzipSync } = await import('node:zlib');
  const raw = gunzipSync(tar);
  const names = [];
  for (let off = 0; off + 512 <= raw.length;) {
    const h = raw.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const name = h.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(h.subarray(124, 136).toString('ascii').trim() || '0', 8) || 0;
    const type = String.fromCharCode(h[156] || 48);
    if (type === '0' || type === '') names.push(name);
    off += 512 + Math.ceil(size / 512) * 512;
  }
  check('single-file payload carries the window host', names.includes('desktop/window-host.mjs'));
  check('single-file payload carries the Electron shell', names.includes('desktop/electron/main.cjs')
    && names.includes('desktop/electron/url-guard.cjs'));

  const sea = read('scripts/lib/sea-exe.mjs');
  check('single-file build fails loudly if the shell goes missing', sea.includes("'desktop/electron/main.cjs'"));
}

// ================= desktop bundle step =================
const bundleName = `FRAGLINE-${APP_VERSION}-desktop-${process.platform}-${process.arch}`;
const bundleDir = path.join(ROOT, 'dist', 'build', bundleName);
const reportPath = path.join(ROOT, 'dist', 'build-report-desktop.json');

{
  // Build path: a fake-but-complete runtime directory exercises every stage
  // (payload, package.json main, entry points, archive, report) without
  // needing a real Electron download.
  const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-fake-electron-'));
  fs.mkdirSync(path.join(fake, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(fake, 'electron'), '#!/bin/sh\necho fake\n', { mode: 0o755 });
  fs.writeFileSync(path.join(fake, 'resources', 'default_app.asar'), 'not a real asar');

  const run = spawnSync(process.execPath, ['scripts/build-desktop.mjs'], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, FRAGLINE_ELECTRON_DIST: fake },
  });
  check('build-desktop exits 0 with a runtime present', run.status === 0, run.stderr || run.stdout);

  const report = fs.existsSync(reportPath) ? JSON.parse(read('dist/build-report-desktop.json')) : null;
  check('build-desktop reports "built" when it built something', report && report.status === 'built', report && report.status);
  if (report && report.status === 'built') {
    const appPkgPath = path.join(bundleDir, 'electron', 'resources', 'app', 'package.json');
    check('bundle exists with resources/app', fs.existsSync(appPkgPath));
    if (fs.existsSync(appPkgPath)) {
      const appPkg = JSON.parse(fs.readFileSync(appPkgPath, 'utf8'));
      check('bundle package.json main is the Electron shell', appPkg.main === 'desktop/electron/main.cjs');
      check('bundle package.json keeps the game ESM', appPkg.type === 'module');
      check('bundle package.json carries the app version', appPkg.version === APP_VERSION);
    }
    check('bundle ships the Electron shell and the window host',
      fs.existsSync(path.join(bundleDir, 'electron', 'resources', 'app', 'desktop', 'electron', 'main.cjs'))
      && fs.existsSync(path.join(bundleDir, 'electron', 'resources', 'app', 'desktop', 'window-host.mjs')));
    const entry = path.join(bundleDir, 'fragline');
    check('bundle has an executable entry point', fs.existsSync(entry) && (fs.statSync(entry).mode & 0o111) !== 0);
    check('bundle has a Windows entry point', fs.existsSync(path.join(bundleDir, 'fragline.cmd')));
    check('bundle has a Linux menu entry', fs.existsSync(path.join(bundleDir, 'fragline.desktop')));
    check('bundle has a README', fs.existsSync(path.join(bundleDir, 'README.md')));
    check('report records its artifacts honestly',
      Array.isArray(report.artifacts) && report.artifacts.length >= 1);
    for (const a of report.artifacts || []) {
      const file = path.join(ROOT, a.file);
      if (!fs.existsSync(file)) { check(`${a.file} exists`, false); continue; }
      const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      check(`${path.basename(a.file)} matches its recorded sha256`, hash === a.sha256);
    }
  }
  fs.rmSync(fake, { recursive: true, force: true });

  // Skip path: only claimable when no real Electron exists to fall back on —
  // the step must say "skipped" and why, never "built".
  const realElectron = host.findElectron({ env: { ...process.env, FRAGLINE_ELECTRON: '', FRAGLINE_ELECTRON_DIST: '' } });
  if (realElectron) {
    skip('build-desktop skip honesty', 'a real Electron runtime is installed here, so the skip path cannot be forced');
  } else {
    const env = { ...process.env };
    delete env.FRAGLINE_ELECTRON;
    delete env.FRAGLINE_ELECTRON_DIST;
    const skippedRun = spawnSync(process.execPath, ['scripts/build-desktop.mjs'], { cwd: ROOT, encoding: 'utf8', env });
    const report2 = fs.existsSync(reportPath) ? JSON.parse(read('dist/build-report-desktop.json')) : null;
    check('build-desktop exits 0 without a runtime (a skip, not a crash)', skippedRun.status === 0, skippedRun.stderr);
    check('build-desktop reports "skipped" without a runtime', report2 && report2.status === 'skipped', report2 && report2.status);
    check('the skip reason tells the player how to get a runtime',
      report2 && /npm i -D electron/.test(report2.reason || ''), report2 && report2.reason);
    check('a skipped build records no artifacts', report2 && Array.isArray(report2.artifacts) && report2.artifacts.length === 0);
    check('a skipped build does not claim a bundle', report2 && !report2.application);
  }
}

// ================= packaging wiring =================
{
  const pkg = JSON.parse(read('package.json'));
  check('npm run package:desktop exists', pkg.scripts['package:desktop'] === 'node scripts/build-desktop.mjs');
  const all = read('scripts/build-all.mjs');
  check('package-all runs the desktop step', all.includes("script: 'scripts/build-desktop.mjs'"));
  check('package-all downgrades a skipped desktop report instead of counting it as built',
    all.includes("dr.status === 'skipped'") && all.includes("status: 'skipped'"));
}

// ================= native single-file executable =================
// Built by `npm run package:linux` on the host architecture: a real ELF the
// system executes directly, carrying the whole game. When present, run it.
const nativeExe = path.join(ROOT, 'dist', `FRAGLINE-${APP_VERSION}-linux-${process.arch}`);
if (!fs.existsSync(nativeExe)) {
  skip('native executable end-to-end', `not built — run \`npm run package:linux\` first (${path.relative(ROOT, nativeExe)})`);
} else {
  const head = fs.readFileSync(nativeExe).subarray(0, 4);
  check('native executable is a real ELF binary', head[0] === 0x7f && head.subarray(1, 4).toString('ascii') === 'ELF');
  check('native executable is executable', (fs.statSync(nativeExe).mode & 0o111) !== 0);

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-native-home-'));
  const env = { ...process.env, HOME: home, FRAGLINE_DATA_DIR: path.join(home, 'data') };

  // 1. self-test: unpack the payload and prove it is complete
  const selftest = spawnSync(nativeExe, ['--selftest'], { encoding: 'utf8', env, timeout: 120000 });
  check('native executable unpacks a complete payload',
    selftest.status === 0 && /payload .* is complete/.test(selftest.stdout), selftest.stderr || selftest.stdout.split('\n').slice(-3).join(' | '));

  // 2. boot the real server from the binary, then stop it cleanly
  await new Promise((resolve) => {
    const child = spawn(nativeExe, ['--no-window', '--port', '0'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let settled = false;
    const done = (ok, detail) => {
      if (settled) return;
      settled = true;
      clearTimeout(startupTimer);
      check('native executable serves the game as a system process', ok, detail);
      const stop = (code) => {
        check('native executable stops on SIGTERM', code === 0 || code === null, `exit ${code}`);
        fs.rmSync(home, { recursive: true, force: true });
        resolve();
      };
      if (child.exitCode !== null || child.signalCode !== null) return stop(child.exitCode);
      child.once('exit', (code) => stop(code));
      child.kill('SIGTERM');
      const giveUp = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* gone */ }
        check('native executable stops on SIGTERM', false, 'still running after SIGTERM + 10 s');
        fs.rmSync(home, { recursive: true, force: true });
        resolve();
      }, 10000);
      if (giveUp.unref) giveUp.unref();
    };
    const startupTimer = setTimeout(() => done(false, 'server never printed its URL'), 30000);
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/server listening on (http:\/\/\S+)/);
      if (!m || settled) return;
      const url = m[1];
      (async () => {
        try {
          const res = await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(4000) });
          const json = await res.json();
          done(res.ok && json.version === APP_VERSION, `GET /api/version -> ${res.status} ${json.version}`);
        } catch (e) {
          done(false, e.message);
        }
      })();
    });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => done(false, e.message));
    child.on('exit', (code) => {
      if (!settled) done(false, `exited early with code ${code}: ${out.slice(-300)}`);
    });
  });
}

console.log(`\n${failures === 0 ? `ALL DESKTOP CHECKS PASSED${skipped ? ` (${skipped} skipped)` : ''}` : `${failures} DESKTOP CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
