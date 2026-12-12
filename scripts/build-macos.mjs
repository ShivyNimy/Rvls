#!/usr/bin/env node
// ============================================================
// FRAGLINE — macOS packaging
// Builds a real FRAGLINE.app bundle (Info.plist + icns + launcher stub +
// payload) and a distributable zip. The bundle is *unsigned*: Gatekeeper
// on a stock Mac will quarantine it. Signing and notarising requires an
// Apple Developer ID certificate and the macOS-only codesign/notarytool
// tools, which cannot exist on this build host — see docs/BUILD.md.
//
//   node scripts/build-macos.mjs [--arch universal|x64|arm64]
// ============================================================
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync, chmodSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { APP_INFO } from '../shared/app-info.js';
import { copyPayload, readme, dirSize, DIST, ROOT, VERSION } from './lib/stage.mjs';

const log = [];
function step(m) { console.log(`  ${m}`); log.push(m); }
function have(cmd) { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } }

const archArg = process.argv.includes('--arch') ? process.argv[process.argv.indexOf('--arch') + 1] : 'universal';
const TAG = `${VERSION}-macos-${archArg}`;
const STAGE = join(DIST, 'build', `FRAGLINE-${TAG}`);
const APP = join(STAGE, 'FRAGLINE.app');
const MACOS = join(APP, 'Contents/MacOS');
const RES = join(APP, 'Contents/Resources');
const PAYLOAD_DIR = join(RES, 'fragline');

console.log(`\nFRAGLINE build ${VERSION} (macos/${archArg})`);
rmSync(STAGE, { recursive: true, force: true });
mkdirSync(MACOS, { recursive: true });
mkdirSync(RES, { recursive: true });

// 1. payload
copyPayload(PAYLOAD_DIR, (m) => step(m));

// 2. icon
const icns = join(ROOT, 'desktop/assets/fragline.icns');
if (!existsSync(icns)) throw new Error('desktop/assets/fragline.icns missing — run desktop/scripts/make-icons.mjs');
cpSync(icns, join(RES, 'fragline.icns'));
step('installed fragline.icns');

// 3. executable stub (a bundle needs Contents/MacOS/<CFBundleExecutable>)
const stub = `#!/bin/sh
# FRAGLINE.app launcher
set -e
HERE=$(cd "$(dirname "$0")/../Resources/fragline" && pwd)
if [ -x "$HERE/node/bin/node" ]; then
  NODE="$HERE/node/bin/node"
else
  NODE=$(command -v node || true)
fi
if [ -z "$NODE" ]; then
  osascript -e 'display dialog "FRAGLINE needs Node.js 20 or newer. Install it from nodejs.org, then reopen FRAGLINE." buttons {"OK"} with icon caution' || true
  exit 127
fi
exec "$NODE" "$HERE/desktop/launcher.mjs" "$@"
`;
writeFileSync(join(MACOS, 'FRAGLINE'), stub, { mode: 0o755 });
step('wrote Contents/MacOS/FRAGLINE');

// 4. Info.plist
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>FRAGLINE</string>
  <key>CFBundleDisplayName</key><string>FRAGLINE</string>
  <key>CFBundleExecutable</key><string>FRAGLINE</string>
  <key>CFBundleIdentifier</key><string>dev.fragline.app</string>
  <key>CFBundleIconFile</key><string>fragline.icns</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleSignature</key><string>????</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.games</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSRequiresAquaSystemAppearance</key><false/>
  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>
  <key>LSArchitecturePriority</key>
  <array><string>x86_64</string><string>arm64</string></array>
  <key>NSHumanReadableCopyright</key><string>FRAGLINE ${VERSION} — original work, all rights reserved</string>
</dict>
</plist>
`;
writeFileSync(join(APP, 'Contents/Info.plist'), plist);
step('wrote Info.plist');

writeFileSync(join(APP, 'Contents/PkgInfo'), 'APPL????');
writeFileSync(join(RES, 'README.md'), readme(`
macOS notes
-----------
  This bundle is unsigned. On first run macOS may quarantine it:
    xattr -dr com.apple.quarantine /Applications/FRAGLINE.app
  Or right-click the app and choose Open once.

  A signed, notarised build needs an Apple Developer ID:
    codesign --deep --force --options runtime \\
      --sign "Developer ID Application: <name> (<TEAMID>)" FRAGLINE.app
    xcrun notarytool submit FRAGLINE.zip --apple-id <id> --team-id <TEAMID> --wait
    xcrun stapler staple FRAGLINE.app
  Build that on macOS; this project's CI cannot notarise without credentials.
`));

// 5. zip the bundle (ditto keeps bundle metadata; zip is the portable fallback)
const zipPath = join(DIST, `FRAGLINE-${TAG}.zip`);
rmSync(zipPath, { force: true });
if (have('zip')) {
  execFileSync('zip', ['-qry', zipPath, `FRAGLINE-${TAG}`], { cwd: join(DIST, 'build'), maxBuffer: 64 * 1024 * 1024 });
  step(`built ${relative(ROOT, zipPath)} (${(statSync(zipPath).size / 1024 / 1024).toFixed(1)} MiB)`);
} else {
  step('zip unavailable — bundle left unpacked in dist/build');
}

const report = {
  app: APP_INFO.name, version: VERSION, platform: 'macos', arch: archArg,
  builtAt: new Date().toISOString(),
  bundle: relative(ROOT, APP),
  bundleBytes: dirSize(APP),
  architecture: process.arch,
  signed: false,
  notarised: false,
  signingRequirement: 'Apple Developer ID Application certificate + macOS codesign/notarytool',
  artifacts: existsSync(zipPath) ? [{
    file: relative(ROOT, zipPath), bytes: statSync(zipPath).size,
    sha256: createHash('sha256').update(readFileSync(zipPath)).digest('hex'),
  }] : [],
  log,
};
writeFileSync(join(DIST, `build-report-macos-${archArg}.json`), JSON.stringify(report, null, 2));
step('wrote build report');
console.log(`\nDone. FRAGLINE.app at ${relative(ROOT, APP)} (${(dirSize(APP) / 1024 / 1024).toFixed(1)} MiB, unsigned)`);
