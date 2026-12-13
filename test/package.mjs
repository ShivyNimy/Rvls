// FRAGLINE packaging test — verifies the installable-app layer end to end:
// PWA manifest + icons + service worker, the launcher screen wiring, every
// static route the app depends on, and (when they have been built) the
// .deb / portable archives / macOS bundle / Windows package.
//
//   node test/package.mjs            # requires a server on :3000
//   npm run package && node test/package.mjs   # also checks real artifacts
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import crypto from 'crypto';
import { execFileSync } from 'child_process';

let failures = 0;
let skipped = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const skip = (name, why) => { console.log(`SKIP  ${name} — ${why}`); skipped++; };
const ok = (file) => fs.existsSync(file);
const read = (file) => fs.readFileSync(file, 'utf8');
const BASE = process.env.FRAGLINE_TEST_URL || 'http://127.0.0.1:3000';

// ---------------- PWA manifest ----------------
const manifestPath = 'client/manifest.webmanifest';
let manifest = null;
try { manifest = JSON.parse(read(manifestPath)); } catch (e) { check('manifest parses as JSON', false, e.message); }

if (manifest) {
  check('manifest has a name and short name', manifest.name === 'FRAGLINE' && manifest.short_name.length <= 12);
  check('manifest start_url and scope are root-relative',
    manifest.start_url.startsWith('/') && manifest.scope === '/');
  check('manifest runs fullscreen standalone',
    manifest.display === 'fullscreen' && manifest.display_override.includes('standalone'));
  check('manifest declares theme and background colours',
    /^#[0-9a-f]{6}$/i.test(manifest.theme_color) && /^#[0-9a-f]{6}$/i.test(manifest.background_color));
  check('manifest allows every orientation', manifest.orientation === 'any');

  const sizes = (manifest.icons || []).map((i) => i.sizes);
  check('manifest ships 192 and 512 icons', sizes.includes('192x192') && sizes.includes('512x512'));
  check('manifest has a maskable icon',
    (manifest.icons || []).some((i) => (i.purpose || '').includes('maskable')));

  // every declared icon must exist and really be that size
  for (const icon of manifest.icons || []) {
    const file = path.join('client', icon.src.replace(/^\//, ''));
    if (!ok(file)) { check(`icon exists: ${icon.src}`, false); continue; }
    const buf = fs.readFileSync(file);
    const isPng = buf.subarray(1, 4).toString() === 'PNG';
    const [w, h] = icon.sizes.split('x').map(Number);
    const actual = { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    check(`icon ${icon.src} is a ${icon.sizes} PNG`, isPng && actual.w === w && actual.h === h,
      `got ${actual.w}x${actual.h}`);
  }

  check('manifest shortcuts point at in-app routes',
    Array.isArray(manifest.shortcuts) && manifest.shortcuts.every((s) => s.url.startsWith('/')));
}

// ---------------- icons outside the manifest ----------------
for (const [file, size] of [
  ['client/icons/favicon-32.png', 32],
  ['client/icons/icon-maskable-512.png', 512],
  ['desktop/assets/fragline.png', 512],
  ['desktop/assets/hicolor/fragline-256.png', 256],
]) {
  if (!ok(file)) { check(`icon file ${file} exists`, false); continue; }
  const buf = fs.readFileSync(file);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  check(`${file} is a ${size}px PNG`, w === size && h === size, `got ${w}x${h}`);
}
check('windows icon container exists', ok('desktop/assets/fragline.ico') && fs.statSync('desktop/assets/fragline.ico').size > 512);
check('macOS icon container exists', ok('desktop/assets/fragline.icns') && fs.statSync('desktop/assets/fragline.icns').size > 512);

// ---------------- service worker ----------------
const swSrc = ok('client/sw.js') ? read('client/sw.js') : '';
check('service worker exists', swSrc.length > 100);
try { new vm.Script(swSrc); check('service worker parses', true); } catch (e) { check('service worker parses', false, e.message); }
check('service worker versions its cache', /CACHE_VERSION\s*=\s*'fragline-v[\d.]+'/.test(swSrc));
check('service worker claims clients on activate', /clients\.claim\(\)/.test(swSrc));
check('service worker never caches API traffic', /startsWith\('\/api\/'\)/.test(swSrc));
check('service worker ignores non-GET requests', /req\.method\s*!==\s*'GET'/.test(swSrc));
check('service worker falls back to the cached shell on navigation',
  /req\.mode === 'navigate'/.test(swSrc) && /caches\.match\('\/index\.html'\)/.test(swSrc));

// ---------------- launcher screen wiring ----------------
const launcherHtml = ok('desktop/web/launcher.html') ? read('desktop/web/launcher.html') : '';
const launcherJs = ok('desktop/web/launcher.js') ? read('desktop/web/launcher.js') : '';
check('launcher HTML and JS exist', launcherHtml.length > 500 && launcherJs.length > 500);

if (launcherHtml && launcherJs) {
  const idsUsed = [...launcherJs.matchAll(/\$\('([a-z0-9-]+)'\)/gi)].map((m) => m[1]);
  const missing = [...new Set(idsUsed)].filter((id) => !launcherHtml.includes(`id="${id}"`));
  check(`every element id launcher.js touches exists in the HTML (${idsUsed.length} refs)`,
    missing.length === 0, `missing: ${missing.join(', ')}`);
  check('launcher has no placeholder buttons',
    !/coming soon|not implemented|todo/i.test(launcherHtml + launcherJs));
  check('launcher reads the real version endpoint', launcherJs.includes('/api/version'));
  check('launcher reads live health', launcherJs.includes('/api/health'));
  check('launcher shares the account key with the game', launcherJs.includes('fragline-last-user'));
  check('launcher shares the server key with the game', launcherJs.includes('fragline-server'));
  check('launcher reports cached-file repair honestly', launcherHtml.includes('Maintenance'));
}

// ---------------- static routes the app needs ----------------
async function get(p) {
  try {
    const res = await fetch(BASE + p);
    return { status: res.status, type: res.headers.get('content-type') || '', text: await res.text() };
  } catch (e) {
    return { status: 0, type: '', text: '', error: e.message };
  }
}

const routes = [
  ['/', 200, 'text/html'],
  ['/launch', 200, 'text/html'],
  ['/manifest.webmanifest', 200, 'manifest'],
  ['/sw.js', 200, 'javascript'],
  ['/icons/icon-192.png', 200, 'image/png'],
  ['/icons/icon-maskable-512.png', 200, 'image/png'],
  ['/icons/favicon-32.png', 200, 'image/png'],
  ['/desktop/launcher.css', 200, 'text/css'],
  ['/desktop/launcher.js', 200, 'javascript'],
  ['/vendor/three.module.js', 200, 'javascript'],
  ['/vendor/three.core.js', 200, 'javascript'],
  ['/shared/weapons.js', 200, 'javascript'],
  ['/shared/maps.js', 200, 'javascript'],
  ['/shared/physics.js', 200, 'javascript'],
  ['/shared/app-info.js', 200, 'javascript'],
  ['/src/main.js', 200, 'javascript'],
  ['/css/style.css', 200, 'text/css'],
];
const probe = await get('/api/version');
if (probe.status !== 200) {
  skip('static route checks', `no server answering on ${BASE}`);
} else {
  for (const [route, status, type] of routes) {
    const res = await get(route);
    check(`GET ${route} -> ${status} ${type}`, res.status === status && res.type.includes(type),
      `got ${res.status} ${res.type}`);
  }
  const launch = await get('/launch');
  check('launcher screen is served with its stylesheet and script',
    launch.text.includes('/desktop/launcher.css') && launch.text.includes('/desktop/launcher.js'));
  const index = await get('/');
  check('game index links the manifest, icons and boot screen',
    index.text.includes('manifest.webmanifest') && index.text.includes('screen-boot')
    && index.text.includes('icons/icon-192.png'));
  const sw = await get('/sw.js');
  check('served service worker allows root scope', sw.status === 200 && sw.text.includes('skipWaiting'));

  const version = JSON.parse((await get('/api/version')).text);
  const info = await import('../shared/app-info.js');
  check('/api/version matches shared/app-info.js',
    version.version === info.APP_VERSION && version.protocol === info.PROTOCOL_VERSION);
  check('/api/version publishes release notes', Array.isArray(version.notes) && version.notes.length > 0);
  check('release notes carry a version, date and highlights',
    version.notes.every((n) => n.version && n.date && Array.isArray(n.highlights) && n.highlights.length));
}

// ---------------- built artifacts ----------------
// Gated on the platform build report, not on dist/: the desktop suite creates
// dist/build-report-desktop.json on its own, and a lone desktop report is not
// a package build.
if (!ok('dist/build-report.json')) {
  skip('built package verification', 'no platform build yet — run `npm run package` first');
} else {
  const reports = fs.readdirSync('dist').filter((f) => f.startsWith('build-report') && f.endsWith('.json'));
  check('build reports exist', reports.length >= 3, reports.join(', '));

  for (const reportFile of reports) {
    const report = JSON.parse(read(path.join('dist', reportFile)));
    const appVersion = (await import('../shared/app-info.js')).APP_VERSION;
    check(`${reportFile}: records the app version`, report.version === appVersion);
    check(`${reportFile}: matches package.json`, JSON.parse(read('package.json')).version === appVersion,
      `package.json says ${JSON.parse(read('package.json')).version}`);
    for (const artifact of report.artifacts || []) {
      if (!ok(artifact.file)) { check(`${artifact.file} exists`, false); continue; }
      const hash = crypto.createHash('sha256').update(fs.readFileSync(artifact.file)).digest('hex');
      check(`${path.basename(artifact.file)} matches its recorded sha256`, hash === artifact.sha256);
      check(`${path.basename(artifact.file)} matches its recorded size`,
        fs.statSync(artifact.file).size === artifact.bytes);
    }
  }

  // ---- Debian package ----
  const deb = fs.readdirSync('dist').find((f) => f.endsWith('.deb'));
  if (!deb) {
    skip('.deb inspection', 'no .deb was built');
  } else {
    let info = '';
    try {
      info = execFileSync('dpkg-deb', ['--info', path.join('dist', deb)], { encoding: 'utf8' });
    } catch (e) {
      skip('.deb inspection', `dpkg-deb unavailable: ${e.message.split('\n')[0]}`);
    }
    if (info) {
      const pkgVersion = (await import('../shared/app-info.js')).APP_VERSION;
      check('.deb declares the current version', info.includes(`Version: ${pkgVersion}`), info.match(/Version: .*/)?.[0]);
      check('.deb depends on Node 20+', /Depends: nodejs \(>= 20\)/.test(info));
      check('.deb is in the games section', /Section: games/.test(info));
      const contents = execFileSync('dpkg-deb', ['--contents', path.join('dist', deb)], { encoding: 'utf8' });
      const need = [
        './usr/bin/fragline',
        './usr/share/applications/fragline.desktop',
        './usr/lib/fragline/desktop/launcher.mjs',
        './usr/lib/fragline/client/index.html',
        './usr/lib/fragline/client/manifest.webmanifest',
        './usr/lib/fragline/client/sw.js',
        './usr/lib/fragline/node_modules/three/build/three.core.js',
        './usr/lib/fragline/node_modules/ws/index.js',
        './usr/lib/fragline/desktop/web/launcher.html',
      ];
      for (const entry of need) check(`.deb contains ${entry}`, contents.includes(entry));
      for (const size of [32, 64, 128, 256, 512]) {
        check(`.deb installs the ${size}px icon`,
          contents.includes(`./usr/share/icons/hicolor/${size}x${size}/apps/fragline.png`));
      }
      check('.deb marks the launcher executable', /-rwxr-xr-x .*\.\/usr\/bin\/fragline/.test(contents));
      check('.deb ships player data outside the package',
        !contents.includes('./usr/lib/fragline/server/data/db.json'));
    }
    // desktop entry contents
    const entry = ok('dist/AppDir/fragline.desktop') ? read('dist/AppDir/fragline.desktop') : '';
    if (entry) {
      check('desktop entry has the required keys',
        /\[Desktop Entry\]/.test(entry) && /Name=FRAGLINE/.test(entry) && /Type=Application/.test(entry)
        && /Exec=/.test(entry) && /Icon=fragline/.test(entry) && /Categories=Game/.test(entry));
      check('desktop entry declares its window class', entry.includes('StartupWMClass=FRAGLINE'));
    }
    check('AppDir is ready for appimagetool',
      ok('dist/AppDir/AppRun') && ok('dist/AppDir/usr/bin/fragline') && ok('dist/AppDir/fragline.png'));
  }

  // ---- portable archives ----
  // Precise match: the desktop-application bundle archive
  // (FRAGLINE-<v>-desktop-linux-x64.tar.gz) must not be mistaken for the
  // portable game archive (FRAGLINE-<v>-linux-x64.tar.gz).
  const tarball = fs.readdirSync('dist')
    .find((f) => /^FRAGLINE-[\d.]+-linux-(x64|arm64)\.tar\.gz$/.test(f));
  if (!tarball) {
    skip('tar.gz inspection', 'no linux tarball was built');
  } else {
    const listing = execFileSync('tar', ['-tzf', path.join('dist', tarball)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    for (const entry of ['/bin/fragline', '/fragline/desktop/launcher.mjs', '/fragline/client/index.html', '/README.md', '/install-desktop-entry.sh']) {
      check(`tarball contains ${entry}`, listing.includes(entry));
    }
  }

  // ---- macOS bundle ----
  const appRoot = fs.existsSync('dist/build')
    ? fs.readdirSync('dist/build').find((d) => d.includes('macos'))
    : null;
  if (!appRoot) {
    skip('macOS bundle inspection', 'no macOS bundle was built');
  } else {
    const bundle = path.join('dist/build', appRoot, 'FRAGLINE.app');
    const plist = path.join(bundle, 'Contents/Info.plist');
    check('macOS bundle has Info.plist', ok(plist));
    if (ok(plist)) {
      const p = read(plist);
      check('Info.plist names the bundle FRAGLINE', /<key>CFBundleName<\/key>\s*<string>FRAGLINE<\/string>/.test(p));
      check('Info.plist sets a reverse-DNS identifier', /<key>CFBundleIdentifier<\/key>\s*<string>dev\.fragline\.app<\/string>/.test(p));
      check('Info.plist declares a game category', /public\.app-category\.games/.test(p));
      check('Info.plist points at the icns icon', /fragline\.icns/.test(p));
    }
    check('macOS bundle has an executable stub', ok(path.join(bundle, 'Contents/MacOS/FRAGLINE'))
      && (fs.statSync(path.join(bundle, 'Contents/MacOS/FRAGLINE')).mode & 0o111) !== 0);
    check('macOS bundle ships the icon', ok(path.join(bundle, 'Contents/Resources/fragline.icns')));
    check('macOS bundle ships the game payload', ok(path.join(bundle, 'Contents/Resources/fragline/client/index.html')));
  }

  // ---- Windows package ----
  const winZip = fs.readdirSync('dist').find((f) => f.endsWith('.zip') && f.includes('windows'));
  if (!winZip) {
    skip('Windows package inspection', 'no Windows zip was built');
  } else {
    let names = [];
    try {
      names = execFileSync('unzip', ['-Z1', path.join('dist', winZip)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
    } catch {
      const py = execFileSync('python3', ['-c',
        `import zipfile,sys;print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))`, path.join('dist', winZip)],
      { encoding: 'utf8' });
      names = py.split('\n').filter(Boolean);
    }
    for (const entry of ['fragline.cmd', 'install.ps1', 'uninstall.ps1', 'README.md', 'fragline/desktop/launcher.mjs', 'fragline/client/index.html']) {
      check(`Windows zip contains ${entry}`, names.some((n) => n.endsWith(entry)));
    }
    const winDir = names.find((n) => n.endsWith('fragline.cmd'));
    if (winDir) {
      const root = path.join('dist/build', winDir.split('/')[0]);
      const cmd = fs.readFileSync(path.join(root, 'fragline.cmd'), 'binary');
      check('fragline.cmd uses CRLF line endings', cmd.includes('\r\n') && !/[^\r]\n/.test(cmd));
      const install = read(path.join(root, 'install.ps1'));
      for (const marker of ['Uninstall\\FRAGLINE', 'WScript.Shell', 'Start Menu', 'DisplayVersion', 'nodejs.org']) {
        check(`install.ps1 handles ${marker}`, install.includes(marker));
      }
      const uninstall = read(path.join(root, 'uninstall.ps1'));
      check('uninstall.ps1 removes the registry entry', uninstall.includes('Uninstall\\FRAGLINE'));
      check('uninstall.ps1 keeps player data unless asked to purge', uninstall.includes('PurgeData'));
    }
  }
}

// ---------------- mobile projects ----------------
const capConfig = ok('mobile/capacitor.config.json') ? JSON.parse(read('mobile/capacitor.config.json')) : null;
if (capConfig) {
  check('capacitor config targets the right app id', capConfig.appId === 'dev.fragline.app' && capConfig.appName === 'FRAGLINE');
  check('capacitor webDir points at the generated bundle', capConfig.webDir === 'www');
  check('capacitor uses a secure scheme', capConfig.server?.androidScheme === 'https');
} else {
  check('capacitor config exists', false);
}

const androidManifest = ok('mobile/android/app/src/main/AndroidManifest.xml')
  ? read('mobile/android/app/src/main/AndroidManifest.xml') : '';
if (androidManifest) {
  check('Android manifest grants internet access', androidManifest.includes('android.permission.INTERNET'));
  check('Android manifest accepts every orientation', androidManifest.includes('android:screenOrientation="fullSensor"'));
  check('Android manifest survives rotation without recreating the activity',
    /configChanges="[^"]*orientation[^"]*"/.test(androidManifest) && /configChanges="[^"]*screenSize[^"]*"/.test(androidManifest));
  check('Android manifest allows resize/multi-window', androidManifest.includes('resizeableActivity="true"'));
  check('Android manifest declares a game category', androidManifest.includes('android:appCategory="game"'));
  check('Android manifest references the network policy',
    androidManifest.includes('networkSecurityConfig="@xml/network_security_config"'));
  check('Android manifest keeps backups of local settings', androidManifest.includes('fullBackupContent'));
} else {
  check('Android manifest exists', false);
}
check('Android network policy allows LAN cleartext but keeps system trust',
  ok('mobile/android/app/src/main/res/xml/network_security_config.xml')
  && read('mobile/android/app/src/main/res/xml/network_security_config.xml').includes('certificates src="system"'));
check('Android launch theme configures the Android 12 splash',
  read('mobile/android/app/src/main/res/values/styles.xml').includes('windowSplashScreenBackground'));
check('Android icons were generated for all densities',
  ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].every((d) => ok(`mobile/android/app/src/main/res/mipmap-${d}/ic_launcher.png`)));
check('Android adaptive foreground exists',
  ok('mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png'));

const iosPlist = ok('mobile/ios/App/App/Info.plist') ? read('mobile/ios/App/App/Info.plist') : '';
if (iosPlist) {
  check('iOS Info.plist supports game controllers',
    iosPlist.includes('GCSupportedGameControllers') && iosPlist.includes('ExtendedGamepad'));
  check('iOS Info.plist explains local network access',
    iosPlist.includes('NSLocalNetworkUsageDescription') && iosPlist.includes('NSAllowsLocalNetworking'));
  check('iOS Info.plist enables indirect input (trackpad/mouse)', iosPlist.includes('UIApplicationSupportsIndirectInputEvents'));
  check('iOS Info.plist declares no exempt encryption', iosPlist.includes('ITSAppUsesNonExemptEncryption'));
} else {
  check('iOS Info.plist exists', false);
}
check('iOS audio session + lifecycle hooks are implemented',
  ok('mobile/ios/App/App/AppDelegate.swift')
  && read('mobile/ios/App/App/AppDelegate.swift').includes('AVAudioSession.interruptionNotification'));

// no credentials may ever be committed
const secrets = [];
(function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'build'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scan(full);
    else if (/\.(jks|keystore|p12|p8|mobileprovision|pem|key)$/i.test(entry.name)) secrets.push(full);
  }
})('.');
check('no signing keys or certificates are committed', secrets.length === 0, secrets.join(', '));

console.log(`\n${failures === 0 ? `ALL PACKAGE CHECKS PASSED${skipped ? ` (${skipped} skipped)` : ''}` : `${failures} PACKAGE CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
