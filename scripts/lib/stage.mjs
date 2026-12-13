// ============================================================
// FRAGLINE — shared packaging helpers
// One description of what ships, used by every platform build so the
// Linux, Windows and macOS packages can never drift apart.
// ============================================================
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { APP_INFO } from '../../shared/app-info.js';

export const ROOT = process.cwd();
export const DIST = join(ROOT, 'dist');
export const VERSION = APP_INFO.version;

// Everything the game needs at runtime, relative to the app root.
export const PAYLOAD = [
  'client/index.html',
  'client/manifest.webmanifest',
  'client/sw.js',
  'client/css',
  'client/icons',
  'client/src',
  'server/app.js',
  'server/db.js',
  'server/progression.js',
  'server/index.js',
  'shared',
  'desktop/launcher.mjs',
  'desktop/window-host.mjs',
  'desktop/electron',
  'desktop/web',
  'desktop/assets',
];

// three is 24 MB unpacked; the client only ever requests these two files.
const THREE_FILES = ['three.module.js', 'three.core.js'];

export function copyPayload(dest, log = () => {}) {
  for (const item of PAYLOAD) {
    const src = join(ROOT, item);
    if (!existsSync(src)) throw new Error(`missing source ${item}`);
    cpSync(src, join(dest, item), { recursive: true });
  }
  log(`copied ${PAYLOAD.length} payload groups`);

  const threeSrc = join(ROOT, 'node_modules/three');
  const threeOut = join(dest, 'node_modules/three/build');
  mkdirSync(threeOut, { recursive: true });
  for (const f of THREE_FILES) cpSync(join(threeSrc, 'build', f), join(threeOut, f));
  const threePkg = JSON.parse(readFileSync(join(threeSrc, 'package.json'), 'utf8'));
  writeFileSync(join(dest, 'node_modules/three/package.json'), JSON.stringify({
    name: 'three',
    version: threePkg.version,
    type: 'module',
    main: './build/three.cjs',
    module: './build/three.module.js',
    exports: {
      '.': { import: './build/three.module.js', require: './build/three.cjs' },
      './build/*': './build/*',
    },
  }, null, 2));
  log(`vendored three ${threePkg.version} (${THREE_FILES.join(', ')})`);

  const wsSrc = join(ROOT, 'node_modules/ws');
  const wsDest = join(dest, 'node_modules/ws');
  mkdirSync(wsDest, { recursive: true });
  for (const f of ['index.js', 'package.json', 'wrapper.mjs']) {
    if (existsSync(join(wsSrc, f))) cpSync(join(wsSrc, f), join(wsDest, f));
  }
  cpSync(join(wsSrc, 'lib'), join(wsDest, 'lib'), { recursive: true });
  log(`vendored ws ${JSON.parse(readFileSync(join(wsSrc, 'package.json'), 'utf8')).version}`);

  writeFileSync(join(dest, 'PACKAGE-INFO.json'), JSON.stringify({
    app: APP_INFO.name, version: VERSION, protocol: APP_INFO.protocol,
    builtAt: new Date().toISOString(), node: process.version, host: process.platform,
  }, null, 2));
  return dest;
}

export function dirSize(dir) {
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) total += dirSize(full);
    else total += statSync(full).size;
  }
  return total;
}

export function readme(extra = '') {
  return `FRAGLINE ${VERSION}
================

Competitive arena FPS. One account, one progression, every device.

Quick start
-----------
  Launch the app (bin/fragline, fragline.cmd, or FRAGLINE.app).
  Options:  fragline --help
  Server only:  fragline --no-window --port 3000

Requirements
------------
  * Node.js 20 or newer. The launcher runs the game server and opens the window.
  * The window is a real application when an Electron runtime is present
    (npm i -D electron); otherwise a Chromium-family browser (Chrome,
    Chromium, Edge, Brave, Vivaldi) opens a chrome-free app window, and the
    default browser is the last resort.
  * WebGL 2 for full quality. WebGL 1 works with reduced effects.

Where data lives
----------------
  Accounts, progression, currency, inventory and match history are stored by
  the server in db.json inside the player data directory. Upgrading or
  reinstalling the app never touches that file.

    Linux    $XDG_DATA_HOME/fragline/data   (~/.local/share/fragline/data)
    Windows  %LOCALAPPDATA%\\FRAGLINE\\data
    macOS    ~/Library/Application Support/FRAGLINE/data

  Launcher config and logs:
    Linux    ~/.config/fragline/launcher.json, ~/.local/state/fragline/launcher.log
    Windows  %APPDATA%\\FRAGLINE\\launcher.json, %LOCALAPPDATA%\\FRAGLINE\\logs
    macOS    ~/Library/Application Support/FRAGLINE/launcher.json

Multiplayer
-----------
  The packaged server listens on 0.0.0.0:3000. Players on the same network
  point their launcher at the host:  fragline --remote http://192.168.1.20:3000
${extra}`;
}
