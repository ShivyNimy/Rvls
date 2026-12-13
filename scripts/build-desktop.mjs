#!/usr/bin/env node
// ============================================================
// FRAGLINE — Electron desktop application bundle
//
// Produces a REAL desktop application (an application process with its own
// native window), not a shortcut to a URL:
//
//   dist/FRAGLINE-<version>-desktop-<platform>-<arch>/
//     electron/            Electron runtime (copied from the local install)
//     resources/app/       the game payload; package.json main →
//                          desktop/electron/main.cjs
//     fragline (.cmd)      double-clickable / PATH entry point
//     fragline.desktop     Linux menu entry template
//     README.md            how to run, install and uninstall it
//
// The runtime must already be on disk with its downloaded binary:
//   npm i -D electron                     (or export FRAGLINE_ELECTRON_DIST=<dir>)
// A Chromium-only or bare `electron` launcher on PATH cannot be bundled, so
// it is reported as skipped with that reason.
//
// Honesty rule (same as every other step in scripts/): without a runtime the
// step writes dist/build-report-desktop.json with status "skipped" and says
// why — it never claims a successful build.
//
//   node scripts/build-desktop.mjs
// ============================================================
import { execFileSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, readFileSync, rmSync,
  statSync, writeFileSync, chmodSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { APP_INFO } from '../shared/app-info.js';
import { copyPayload, readme, dirSize } from './lib/stage.mjs';
import { findElectron } from '../desktop/window-host.mjs';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const STAGE_ROOT = join(DIST, 'build');
const VERSION = APP_INFO.version;
const NAME = `FRAGLINE-${VERSION}-desktop-${process.platform}-${process.arch}`;
const BUNDLE = join(STAGE_ROOT, NAME);
const APP_DIR = join(BUNDLE, 'electron', 'resources', 'app');
const REPORT = join(DIST, 'build-report-desktop.json');
const log = [];
function step(msg) { console.log(`  ${msg}`); log.push(msg); }

function sha(p) { return createHash('sha256').update(readFileSync(p)).digest('hex'); }

function writeReport(extra) {
  mkdirSync(DIST, { recursive: true });
  const report = {
    app: APP_INFO.name, version: VERSION, builtAt: new Date().toISOString(),
    platform: process.platform, arch: process.arch, ...extra, log,
  };
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  step(`wrote ${relative(ROOT, REPORT)}`);
  return report;
}

function skip(reason) {
  // This run produced nothing: clear any output of a previous run so a stale
  // bundle can never be listed as a current artifact.
  rmSync(join(DIST, `${NAME}.tar.gz`), { force: true });
  rmSync(join(DIST, `${NAME}.zip`), { force: true });
  rmSync(BUNDLE, { recursive: true, force: true });
  console.log(`\n  SKIPPED — ${reason}`);
  writeReport({ status: 'skipped', reason, artifacts: [] });
  process.exit(0);
}

// ---------------- 1. locate a bundleable Electron runtime ----------------
// FRAGLINE_ELECTRON_DIST is this step's alias for "an unpacked electron dist
// directory"; findElectron() itself keys off FRAGLINE_ELECTRON.
const runtimeHint = process.env.FRAGLINE_ELECTRON_DIST;
const electron = findElectron({ env: runtimeHint ? { ...process.env, FRAGLINE_ELECTRON: runtimeHint } : process.env });
if (!electron) {
  skip('no Electron runtime found — install one with `npm i -D electron` (or set FRAGLINE_ELECTRON_DIST to an unpacked electron dist directory)');
}

// The bundleable unit is the runtime DIRECTORY (electron binary + resources/
// + locales + shared libraries), not a distro wrapper script on PATH.
let runtimeDir = dirname(electron.command);
if (!existsSync(join(runtimeDir, 'resources'))) {
  // FRAGLINE_ELECTRON may point straight at a dist directory
  if (existsSync(join(electron.command, 'resources'))) runtimeDir = electron.command;
  else {
    skip(`Electron was found at ${electron.command} (${electron.source}) but that is a launcher script, not a runtime directory — bundle a local install instead: npm i -D electron`);
  }
}
const binName = process.platform === 'win32' ? 'electron.exe' : 'electron';
if (!existsSync(join(runtimeDir, binName))) skip(`runtime directory ${runtimeDir} does not contain ${binName}`);
step(`electron runtime: ${runtimeDir} (${electron.source})`);

// ---------------- 2. assemble the application ----------------
// Electron picks resources/app over resources/default_app.asar, so the
// payload staged there IS the application.
rmSync(BUNDLE, { recursive: true, force: true });
mkdirSync(BUNDLE, { recursive: true });

step('copying the Electron runtime');
cpSync(runtimeDir, join(BUNDLE, 'electron'), { recursive: true });

mkdirSync(APP_DIR, { recursive: true });
step('staging game payload');
copyPayload(APP_DIR, (m) => step(m));

// Electron entry: package.json main points at the application shell.
writeFileSync(join(APP_DIR, 'package.json'), `${JSON.stringify({
  name: 'fragline',
  productName: 'FRAGLINE',
  version: VERSION,
  private: true,
  type: 'module',
  main: 'desktop/electron/main.cjs',
}, null, 2)}\n`);
step('wrote app package.json (main: desktop/electron/main.cjs)');
step(`assembled ${relative(ROOT, BUNDLE)} (${(dirSize(BUNDLE) / 1024 / 1024).toFixed(0)} MiB)`);

// ---------------- 3. entry points ----------------
const shim = `#!/bin/sh
# FRAGLINE desktop application
set -e
SELF=$(readlink -f "$0" 2>/dev/null || echo "$0")
HERE=$(dirname "$SELF")
exec "$HERE/electron/${binName}" "$@"
`;
writeFileSync(join(BUNDLE, 'fragline'), shim);
chmodSync(join(BUNDLE, 'fragline'), 0o755);

writeFileSync(join(BUNDLE, 'fragline.cmd'), `@echo off\r\nrem FRAGLINE desktop application\r\n"%~dp0electron\\${binName}" %*\r\n`);

writeFileSync(join(BUNDLE, 'fragline.desktop'), `[Desktop Entry]
Type=Application
Name=FRAGLINE
GenericName=Competitive Arena FPS
Comment=Competitive arena FPS with server-authoritative matches
# Edit Exec to the absolute path of this bundle's fragline entry point.
Exec=fragline %U
Icon=fragline
Terminal=false
Categories=Game;ActionGame;
Keywords=fps;shooter;arena;multiplayer;fragline;
StartupWMClass=FRAGLINE
StartupNotify=true
`);
writeFileSync(join(BUNDLE, 'README.md'), readme(`
Desktop application
-------------------
This directory IS the game: an Electron application process with its own
native window (no tabs, no address bar), not a shortcut to a URL.

  Linux/macOS:  ./fragline
  Windows:      fragline.cmd

It boots the FRAGLINE server on this machine and opens the launcher screen.
Requirements: Node.js 20+ on PATH (the game server runs on it).

Menu entry (Linux): copy fragline.desktop to
~/.local/share/applications/ and point Exec at the absolute path of ./fragline.

Uninstall: delete this directory. Player data lives in
~/.local/share/fragline (Linux), %LOCALAPPDATA%\\FRAGLINE (Windows) or
~/Library/Application Support/FRAGLINE (macOS) and survives removal.
`));
step('wrote entry points (fragline / fragline.cmd / fragline.desktop / README)');

// ---------------- 4. archive ----------------
const artifacts = [];
function record(file) {
  artifacts.push({ file: relative(ROOT, file), bytes: statSync(file).size, sha256: sha(file) });
}
try {
  if (process.platform === 'win32') {
    const zip = join(DIST, `${NAME}.zip`);
    rmSync(zip, { force: true });
    execFileSync('zip', ['-qr', zip, NAME], { cwd: STAGE_ROOT, maxBuffer: 64 * 1024 * 1024 });
    record(zip);
  } else {
    const tar = join(DIST, `${NAME}.tar.gz`);
    rmSync(tar, { force: true });
    execFileSync('tar', ['-czf', tar, '-C', STAGE_ROOT, NAME], { maxBuffer: 64 * 1024 * 1024 });
    record(tar);
  }
  step(`archived ${artifacts[0].file} (${(artifacts[0].bytes / 1024 / 1024).toFixed(1)} MiB)`);
} catch (e) {
  step(`archive failed (${e.message.split('\n')[0]}) — the unpacked application in ${relative(ROOT, BUNDLE)} is still complete`);
}

// ---------------- 5. report ----------------
const report = writeReport({
  status: 'built',
  runtime: runtimeDir.startsWith(ROOT + '/') ? relative(ROOT, runtimeDir) : runtimeDir,
  runtimeSource: electron.source,
  application: relative(ROOT, BUNDLE),
  installedSizeKiB: Math.ceil(dirSize(BUNDLE) / 1024),
  artifacts,
});

console.log(`\nDesktop application built: ${relative(ROOT, BUNDLE)}`);
console.log(`  run it with: ${relative(ROOT, join(BUNDLE, 'fragline'))}`);
console.log(`  status: ${report.status}, ${artifacts.length} archived artifact(s)`);
