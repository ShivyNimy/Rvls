#!/usr/bin/env node
// ============================================================
// FRAGLINE — one command for every package
// Regenerates the icon set, then builds each platform that this machine can
// build, and writes dist/build-summary.json with timings and outcomes.
// Steps that cannot run here are reported as skipped with the reason, never
// as success.
//
//   node scripts/build-all.mjs [--only linux,windows,macos,mobile]
// ============================================================
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_INFO } from '../shared/app-info.js';

const onlyArg = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const want = (name) => !onlyArg || onlyArg.includes(name);

const steps = [
  { name: 'icons', script: 'desktop/scripts/make-icons.mjs', label: 'icon set (PNG/ICO/ICNS/Android mipmaps)' },
  { name: 'linux', script: 'scripts/build-linux.mjs', label: 'Linux .deb + portable archives + AppDir' },
  { name: 'windows', script: 'scripts/build-windows.mjs', label: 'Windows package, single-file .exe + PowerShell installer' },
  { name: 'macos', script: 'scripts/build-macos.mjs', label: 'macOS .app bundle' },
  { name: 'desktop', script: 'scripts/build-desktop.mjs', label: 'Electron desktop application (native window)' },
  { name: 'mobile', script: 'scripts/build-mobile.mjs', label: 'mobile web bundle (Capacitor www)' },
];

console.log(`\nFRAGLINE ${APP_INFO.version} — packaging\n${'='.repeat(46)}`);
if (!existsSync('dist')) mkdirSync('dist', { recursive: true });

// A Windows node.exe lets the Windows step also emit the self-contained
// FRAGLINE.exe (Node SEA). Supplied via FRAGLINE_WIN_NODE_EXE or the build
// cache; without it the step still produces the portable package.
const winNodeExe = process.env.FRAGLINE_WIN_NODE_EXE
  || ['.cache/win/nodejs_wheel/node.exe', '.cache/win/node.exe'].find((p) => existsSync(p))
  || null;
if (winNodeExe) console.log(`\nwindows runtime: ${winNodeExe}`);

const results = [];
for (const step of steps) {
  const started = Date.now();
  if (!want(step.name)) {
    results.push({ ...step, status: 'skipped', reason: 'not selected with --only', ms: 0 });
    console.log(`\n— ${step.label}: skipped (--only)`);
    continue;
  }
  console.log(`\n— ${step.label}`);
  const extraArgs = step.name === 'windows' && winNodeExe
    ? ['--with-runtime', winNodeExe.replace(/[\\/]node\.exe$/, '')]
    : [];
  const run = spawnSync(process.execPath, [step.script, ...extraArgs], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: process.env,
  });
  const ms = Date.now() - started;
  const status = run.status === 0 ? 'built' : 'failed';
  results.push({ ...step, status, ms, exitCode: run.status });
  if (status === 'failed') console.log(`  step failed with exit code ${run.status} (continuing)`);
}

// what ended up in dist/
const artifacts = existsSync('dist')
  ? readdirSync('dist')
    .filter((f) => /\.(deb|tar\.gz|zip|AppImage|exe)$/.test(f)
      // the Linux native single-file executable has no extension
      || /^FRAGLINE-[\d.]+-linux-(x64|arm64)$/.test(f))
    .map((f) => ({ file: `dist/${f}`, bytes: statSync(join('dist', f)).size }))
  : [];

const advisories = [];
// The desktop step writes its own verdict: "skipped because Electron is not
// installed" must never be summarised as a successful build.
const desktopIdx = results.findIndex((r) => r.name === 'desktop');
if (desktopIdx !== -1 && existsSync('dist/build-report-desktop.json')) {
  try {
    const dr = JSON.parse(readFileSync('dist/build-report-desktop.json', 'utf8'));
    if (dr.status === 'skipped') {
      results[desktopIdx] = { ...results[desktopIdx], status: 'skipped', reason: dr.reason || 'reported skipped' };
      advisories.push(`No desktop application bundle: ${dr.reason || 'reported skipped'}`);
    }
  } catch { /* unreadable report: keep the raw step status */ }
}
if (results.some((r) => r.name === 'icons' && r.status !== 'built')) {
  advisories.push('The icon set did not regenerate; package icons may be stale.');
}
if (!artifacts.some((a) => a.file.endsWith('.AppImage'))) {
  advisories.push('No .AppImage: appimagetool is not installed. dist/AppDir/ is ready for it.');
}
if (!artifacts.some((a) => a.file.includes('windows') && a.file.endsWith('.exe'))) {
  advisories.push('No Windows .exe: supply a Windows node.exe via FRAGLINE_WIN_NODE_EXE to build the single-file executable.');
}
if (!existsSync('mobile/android/app/build/outputs/apk')) {
  advisories.push('No Android APK/AAB: a JDK + Android SDK are required (see docs/BUILD.md).');
}
if (!existsSync('mobile/ios/App/App.xcodeproj')) {
  advisories.push('No iOS project build: Xcode on macOS is required.');
}

const report = {
  app: APP_INFO.name,
  version: APP_INFO.version,
  builtAt: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform}/${process.arch}`,
  steps: results,
  artifacts,
  advisories,
};
writeFileSync('dist/build-summary.json', JSON.stringify(report, null, 2));

console.log(`\n${'='.repeat(46)}`);
const built = results.filter((r) => r.status === 'built').length;
console.log(`${built}/${results.length} steps built · ${artifacts.length} artifact(s) in dist/`);
for (const a of artifacts) console.log(`  ${a.file}  ${(a.bytes / 1048576).toFixed(2)} MiB`);
if (advisories.length) {
  console.log('\nNot produced here:');
  for (const a of advisories) console.log(`  · ${a}`);
}
console.log('\nReport: dist/build-summary.json');
const anyFailed = results.some((r) => r.status === 'failed');
process.exit(anyFailed ? 1 : 0);
