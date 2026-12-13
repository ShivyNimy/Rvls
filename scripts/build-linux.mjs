#!/usr/bin/env node
// ============================================================
// FRAGLINE — Linux packaging
// Produces, from one staging tree:
//   dist/FRAGLINE-<v>-linux-<arch>.deb        (dpkg-deb, real package)
//   dist/FRAGLINE-<v>-linux-<arch>.tar.gz     (portable)
//   dist/FRAGLINE-<v>-linux-<arch>.zip        (portable)
//   dist/AppDir/                              (AppImage-ready tree)
//   dist/build-report.json                    (hashes + sizes + log)
//
//   node scripts/build-linux.mjs [--arch x64|arm64] [--keep]
// ============================================================
import { execFileSync } from 'node:child_process';
import {
  cpSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, chmodSync,
  statSync, readdirSync, createWriteStream,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { APP_INFO } from '../shared/app-info.js';
import { copyPayload, readme, dirSize } from './lib/stage.mjs';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const STAGE_ROOT = join(DIST, 'build');
const VERSION = APP_INFO.version;
const log = [];
function step(msg) { console.log(`  ${msg}`); log.push(msg); }
function sh(cmd, args, opts = {}) {
  const out = execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  log.push(`$ ${cmd} ${args.join(' ')}`);
  return out;
}
function have(cmd) {
  try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; }
}

// ---------------- payload ----------------
function copyTree(dest) {
  copyPayload(dest, (m) => step(m));
}

function writeEntrypoints(dest) {
  // portable launcher script used by both the tarball and the AppDir
  const shim = `#!/bin/sh
# FRAGLINE launcher shim
set -e
SELF=$(readlink -f "$0")
HERE=$(dirname "$SELF")
if [ -x "$HERE/../lib/fragline/node/bin/node" ]; then
  NODE="$HERE/../lib/fragline/node/bin/node"
else
  NODE=$(command -v node || true)
fi
if [ -z "$NODE" ]; then
  echo "FRAGLINE needs Node.js 20 or newer." >&2
  echo "Install it (apt install nodejs / dnf install nodejs / pacman -S nodejs) and run again." >&2
  exit 127
fi
APP="$HERE/../lib/fragline"
[ -f "$APP/desktop/launcher.mjs" ] || APP="$HERE/fragline"
exec "$NODE" "$APP/desktop/launcher.mjs" "$@"
`;
  mkdirSync(join(dest, 'bin'), { recursive: true });
  writeFileSync(join(dest, 'bin/fragline'), shim);
  chmodSync(join(dest, 'bin/fragline'), 0o755);
  step('wrote bin/fragline launcher shim');
}

function desktopEntry() {
  return `[Desktop Entry]
Type=Application
Name=FRAGLINE
GenericName=Competitive Arena FPS
Comment=Competitive arena FPS with server-authoritative matches
Exec=fragline %U
TryExec=fragline
Icon=fragline
Terminal=false
Categories=Game;ActionGame;
Keywords=fps;shooter;arena;multiplayer;fragline;
StartupWMClass=FRAGLINE
StartupNotify=true
Actions=Play;Launcher;

[Desktop Action Play]
Name=Play
Exec=fragline

[Desktop Action Launcher]
Name=Open launcher
Exec=fragline --no-window --help
`;
}

function writeHicolor(dest) {
  const sizes = [32, 64, 128, 256, 512];
  for (const s of sizes) {
    const src = join(ROOT, 'desktop/assets/hicolor', `fragline-${s}.png`);
    if (!existsSync(src)) continue;
    const out = join(dest, `usr/share/icons/hicolor/${s}x${s}/apps`);
    mkdirSync(out, { recursive: true });
    cpSync(src, join(out, 'fragline.png'));
  }
  step(`installed icons: ${sizes.join('/')}px`);
}

// ---------------- build ----------------
const archArg = process.argv.includes('--arch') ? process.argv[process.argv.indexOf('--arch') + 1] : process.arch;
const DEB_ARCH = archArg === 'arm64' ? 'arm64' : 'amd64';
const TAG = `${VERSION}-linux-${archArg}`;
const PKG_NAME = `fragline_${VERSION}_${DEB_ARCH}`;
const STAGE = join(STAGE_ROOT, PKG_NAME);

console.log(`\nFRAGLINE build ${VERSION} (linux/${archArg})`);
if (existsSync(STAGE_ROOT) && !process.argv.includes('--keep')) rmSync(STAGE_ROOT, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1. staging tree = what the .deb installs under /usr/lib/fragline
step('staging payload');
const APP_DIR = join(STAGE, 'usr/lib/fragline');
mkdirSync(APP_DIR, { recursive: true });
copyTree(APP_DIR);
writeEntrypoints(join(STAGE, 'usr'));

// 1b. native single-file executable: /usr/bin/fragline becomes a real ELF
// (Node SEA) instead of a shell shim, so the installed game is an application
// binary the system runs directly. Only the host architecture can be
// embedded — a cross build keeps the shim above.
let nativeExe = null;
if (archArg === process.arch) {
  try {
    const { buildSeaExe } = await import('./lib/sea-exe.mjs');
    const sea = buildSeaExe({
      nodeExe: process.execPath,
      outFile: join(STAGE, 'usr/bin/fragline'),
      tmpDir: join(STAGE_ROOT, 'sea-linux'),
      targetPlatform: 'linux',
      log: step,
    });
    step(`native executable usr/bin/fragline (${(sea.bytes / 1048576).toFixed(1)} MiB, payload ${sea.payloadFiles} files)`);
    // publish the bare executable next to the archives, like the Windows .exe
    nativeExe = join(DIST, `FRAGLINE-${TAG}`);
    copyFileSync(join(STAGE, 'usr/bin/fragline'), nativeExe);
    step(`published ${relative(ROOT, nativeExe)}`);
  } catch (e) {
    step(`native executable unavailable (${String(e.message).split('\n')[0]}) — keeping the shell launcher`);
  }
} else {
  step(`cross build (${archArg} on ${process.arch}) — keeping the shell launcher`);
}

// 2. metadata
mkdirSync(join(STAGE, 'DEBIAN'), { recursive: true });
const installedKb = Math.ceil(dirSize(join(STAGE, 'usr')) / 1024);

writeFileSync(join(STAGE, 'DEBIAN/control'), `Package: fragline
Version: ${VERSION}
Section: games
Priority: optional
Architecture: ${DEB_ARCH}
Installed-Size: ${installedKb}
Depends: nodejs (>= 20)
Recommends: chromium | chromium-browser | google-chrome-stable | microsoft-edge-stable
Maintainer: FRAGLINE Team <team@fragline.invalid>
Homepage: https://github.com/ShivyNimy/Rvls
Description: FRAGLINE — competitive arena FPS
 A server-authoritative multiplayer arena shooter with seven modes, three
 maps and seven weapons. The package ships the game server, the client and a
 desktop launcher that opens a dedicated app window.
 .
 Accounts, progression and inventories are stored on the machine that runs
 the server, so a single install can host a LAN party.
`);
writeFileSync(join(STAGE, 'DEBIAN/postinst'), `#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
# The native single-file executable carries everything it needs; only the
# shell-launcher fallback (a cross build) requires a system Node.js.
if [ "$(head -c 2 /usr/bin/fragline 2>/dev/null)" = "#!" ] && ! command -v node >/dev/null 2>&1; then
  echo "FRAGLINE: Node.js was not found and this install uses the shell launcher. Install nodejs (>= 20)." >&2
fi
exit 0
`);
writeFileSync(join(STAGE, 'DEBIAN/prerm'), `#!/bin/sh
set -e
# never touch player data on upgrade/removal: it lives in the package payload
# directory and is listed in DEBIAN/conffiles
exit 0
`);
writeFileSync(join(STAGE, 'DEBIAN/postrm'), `#!/bin/sh
set -e
if [ "$1" = "purge" ]; then
  rm -rf /usr/lib/fragline || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
exit 0
`);
// Player data is NOT in the package: the launcher stores it in
// $XDG_DATA_HOME/fragline/data, so upgrades and purges cannot touch it.
for (const f of ['postinst', 'prerm', 'postrm']) chmodSync(join(STAGE, `DEBIAN/${f}`), 0o755);
step(`wrote DEBIAN metadata (Installed-Size ${installedKb} KiB)`);

// 3. desktop entry + icons + docs
mkdirSync(join(STAGE, 'usr/share/applications'), { recursive: true });
writeFileSync(join(STAGE, 'usr/share/applications/fragline.desktop'), desktopEntry());
chmodSync(join(STAGE, 'usr/share/applications/fragline.desktop'), 0o644);
writeHicolor(STAGE);
mkdirSync(join(STAGE, 'usr/share/doc/fragline'), { recursive: true });
writeFileSync(join(STAGE, 'usr/share/doc/fragline/README.md'), readme());
writeFileSync(join(STAGE, 'usr/share/doc/fragline/copyright'), `Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/
Upstream-Name: FRAGLINE

Files: *
Copyright: ${new Date().getFullYear()} FRAGLINE Team
License: proprietary
 All game code, art, audio and map data in this package are original work
 created for FRAGLINE. Redistribution of modified builds requires permission.
`);
step('wrote desktop entry, icons, documentation');

// 4. build the .deb
const debPath = join(DIST, `FRAGLINE-${TAG}.deb`);
let debBuilt = false;
if (have('dpkg-deb')) {
  try {
    sh('dpkg-deb', ['--build', '--root-owner-group', STAGE, debPath]);
    step(`built ${relative(ROOT, debPath)} (${(statSync(debPath).size / 1024 / 1024).toFixed(1)} MiB)`);
    debBuilt = true;
  } catch (e) {
    step(`dpkg-deb failed: ${e.message.split('\n')[0]}`);
  }
} else {
  step('dpkg-deb not available — skipped .deb');
}

// 5. portable archives from a relocatable tree
const portable = join(STAGE_ROOT, `FRAGLINE-${TAG}`);
mkdirSync(portable, { recursive: true });
cpSync(join(STAGE, 'usr/lib/fragline'), join(portable, 'fragline'), { recursive: true });
mkdirSync(join(portable, 'bin'), { recursive: true });
cpSync(join(STAGE, 'usr/bin/fragline'), join(portable, 'bin/fragline'));
chmodSync(join(portable, 'bin/fragline'), 0o755);
writeFileSync(join(portable, 'README.md'), readme(`
Portable install
----------------
  Unpack anywhere and run ./bin/fragline
  To add a menu entry: ./install-desktop-entry.sh
  To remove it:        ./install-desktop-entry.sh --remove
`));
writeFileSync(join(portable, 'install-desktop-entry.sh'), `#!/bin/sh
# Adds (or removes) a menu entry pointing at this unpacked copy.
set -e
HERE=$(readlink -f "$0"); HERE=$(dirname "$HERE")
DEST="\${XDG_DATA_HOME:-$HOME/.local/share}"
if [ "$1" = "--remove" ]; then
  rm -f "$DEST/applications/fragline.desktop"
  rm -f "$DEST/icons/hicolor/512x512/apps/fragline.png"
  echo "Removed menu entry."
  exit 0
fi
mkdir -p "$DEST/applications" "$DEST/icons/hicolor/512x512/apps"
sed "s|^Exec=fragline %U|Exec=$HERE/bin/fragline %U|; s|^Exec=fragline$|Exec=$HERE/bin/fragline|; s|^TryExec=fragline|TryExec=$HERE/bin/fragline|" \\
  "$HERE/fragline/desktop/assets/fragline.desktop" 2>/dev/null > "$DEST/applications/fragline.desktop" || \\
  cat > "$DEST/applications/fragline.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=FRAGLINE
Comment=Competitive arena FPS
Exec=$HERE/bin/fragline %U
Icon=fragline
Terminal=false
Categories=Game;ActionGame;
EOF
cp "$HERE/fragline/desktop/assets/fragline.png" "$DEST/icons/hicolor/512x512/apps/fragline.png"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$DEST/applications" || true
echo "Menu entry installed. FRAGLINE should appear in your application list."
`);
chmodSync(join(portable, 'install-desktop-entry.sh'), 0o755);
cpSync(join(STAGE, 'usr/share/applications/fragline.desktop'), join(portable, 'fragline/desktop/assets/fragline.desktop'));

const tarPath = join(DIST, `FRAGLINE-${TAG}.tar.gz`);
sh('tar', ['-czf', tarPath, '-C', STAGE_ROOT, `FRAGLINE-${TAG}`]);
step(`built ${relative(ROOT, tarPath)} (${(statSync(tarPath).size / 1024 / 1024).toFixed(1)} MiB)`);

let zipPath = null;
if (have('zip')) {
  zipPath = join(DIST, `FRAGLINE-${TAG}.zip`);
  try {
    rmSync(zipPath, { force: true });
    execFileSync('zip', ['-qr', zipPath, `FRAGLINE-${TAG}`], { cwd: STAGE_ROOT, maxBuffer: 32 * 1024 * 1024 });
    step(`built ${relative(ROOT, zipPath)} (${(statSync(zipPath).size / 1024 / 1024).toFixed(1)} MiB)`);
  } catch (e) {
    step(`zip failed: ${e.message.split('\n')[0]}`);
    zipPath = null;
  }
} else {
  step('zip not available — skipped .zip');
}

// 6. AppDir (AppImage input; appimagetool is not available in this environment)
const appDir = join(DIST, 'AppDir');
rmSync(appDir, { recursive: true, force: true });
mkdirSync(appDir, { recursive: true });
cpSync(join(STAGE, 'usr/lib/fragline'), join(appDir, 'usr/lib/fragline'), { recursive: true });
mkdirSync(join(appDir, 'usr/bin'), { recursive: true });
cpSync(join(STAGE, 'usr/bin/fragline'), join(appDir, 'usr/bin/fragline'));
chmodSync(join(appDir, 'usr/bin/fragline'), 0o755);
mkdirSync(join(appDir, 'usr/share/applications'), { recursive: true });
writeFileSync(join(appDir, 'fragline.desktop'), desktopEntry().replace('Exec=fragline %U', 'Exec=fragline'));
writeFileSync(join(appDir, 'AppRun'), `#!/bin/sh
HERE=$(dirname "$(readlink -f "$0")")
exec "$HERE/usr/bin/fragline" "$@"
`);
chmodSync(join(appDir, 'AppRun'), 0o755);
cpSync(join(ROOT, 'desktop/assets/fragline.png'), join(appDir, 'fragline.png'));
cpSync(join(ROOT, 'desktop/assets/fragline.png'), join(appDir, '.DirIcon'));
step('prepared AppDir (run appimagetool to produce an .AppImage)');

// 7. build report with hashes
function sha(p) { return createHash('sha256').update(readFileSync(p)).digest('hex'); }
const artifacts = [debPath, tarPath, zipPath].filter((p) => p && existsSync(p)).map((p) => ({
  file: relative(ROOT, p), bytes: statSync(p).size, sha256: sha(p),
}));
const report = {
  app: APP_INFO.name, version: VERSION, builtAt: new Date().toISOString(),
  platform: 'linux', arch: archArg, debArch: DEB_ARCH, debBuilt,
  installedSizeKiB: installedKb,
  nativeExecutable: nativeExe ? relative(ROOT, nativeExe) : null,
  artifacts,
  appDirReady: existsSync(appDir),
  log,
};
writeFileSync(join(DIST, 'build-report.json'), JSON.stringify(report, null, 2));
step('wrote dist/build-report.json');

console.log(`\nDone. ${artifacts.length} artifact(s) in dist/`);
for (const a of artifacts) console.log(`  ${a.file}  ${(a.bytes / 1024 / 1024).toFixed(1)} MiB  sha256:${a.sha256.slice(0, 16)}…`);
