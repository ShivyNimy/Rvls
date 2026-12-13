# FRAGLINE — build instructions

Everything is plain JavaScript on Node.js. There is no compile step for the
game itself: the client is ES modules served straight from disk, and the server
is a Node process.

```bash
npm install          # three (client renderer) + ws (server transport)
npm start            # http://localhost:3000 — server + client
npm test             # all suites (spawns its own server)
npm run package      # every artifact this machine can produce -> dist/
```

## One command

```bash
npm run package                     # icons + Linux + Windows + macOS + mobile bundle
npm run package -- --only linux     # just one target (linux|windows|macos|desktop|mobile|icons)
```

Output lands in `dist/` with `build-summary.json` (timings, artifacts, and an
explicit list of what was *not* produced and why).

| Command | Produces |
| --- | --- |
| `npm run package:icons` | PNG set, `.ico`, `.icns`, Android mipmaps |
| `npm run package:linux` | `.deb`, `.tar.gz`, `.zip`, native single-file executable, `AppDir/` |
| `npm run package:windows` | `.zip` with `fragline.cmd` + `install.ps1` |
| `npm run package:macos` | `FRAGLINE.app` + `.zip` |
| `npm run package:desktop` | Electron desktop application bundle (needs a local Electron runtime) |
| `npm run package:mobile` | `mobile/www` for Capacitor |

## Windows single-file executable

`scripts/build-windows.mjs --with-runtime <dir>` produces
`dist/FRAGLINE-<version>-windows-x64.exe`: a copy of `node.exe` with the entire
game injected by Node's SEA generator (`node --experimental-sea-config`) and
`postject`. Double-clicking it unpacks the payload to
`%LOCALAPPDATA%\FRAGLINE\app\<version>` on first run, starts the server and
opens the app window. No Node install, no installer, no external files.

```bash
# any sample of a Windows node.exe works (zip from nodejs.org, or a wheel):
pip download nodejs-wheel-binaries==22.20.0 --only-binary :all: --platform win_amd64 -d .cache/win
unzip -o .cache/win/nodejs_wheel_binaries-*.whl 'nodejs_wheel/node.exe' -d .cache/win

npm i --no-save postject                       # injection tool (build-time only)
node scripts/build-windows.mjs --with-runtime .cache/win/nodejs_wheel
node scripts/verify-exe.mjs                   # PE + payload inspection
npm run package                               # uses .cache/win/node.exe automatically
```

Set `FRAGLINE_WIN_NODE_EXE` to point at any other `node.exe`. The build fails
loudly if a required payload file is missing, and `scripts/verify-exe.mjs`
proves the injected blob is byte-identical to the generated one — useful
because a Windows binary cannot be executed on the Linux build host.

**Signing.** The executable is unsigned, so Windows SmartScreen shows "Windows
protected your PC" on first launch (More info → Run anyway). Code signing
needs a certificate this build host does not have. See `docs/KNOWN_LIMITATIONS.md`.

## Linux single-file executable

`scripts/build-linux.mjs` embeds the same payload into the host's own `node`
with the same SEA machinery, so the Linux package installs
`/usr/bin/fragline` as a real ELF application binary (and publishes it as
`dist/FRAGLINE-<version>-linux-<arch>`). First run unpacks the payload to
`~/.local/share/fragline/app/<version>`, then the normal launcher takes over.
The image is stripped before injection (~15% smaller). A cross build
(`--arch` ≠ host) and any injection failure keep the shell launcher instead,
and the build says so in its log.

```bash
node scripts/build-linux.mjs     # native executable + .deb + archives
dist/FRAGLINE-1.2.5-linux-x64 --selftest   # unpack + verify the payload
```

## Requirements per target

| Target | Needs |
| --- | --- |
| Linux package | `dpkg-deb`, `tar`, `zip` (all present on Debian/Ubuntu) |
| AppImage | `appimagetool` — `dist/AppDir/` is the complete input |
| Windows package | `zip` with `fragline.cmd` + `install.ps1`; `--with-runtime <dir>` bundles `node.exe` |
| Windows single-file `.exe` | **built**: `node.exe` + the app injected with Node SEA (no installer toolchain) |
| Windows `.exe` *installer* (setup wizard) | NSIS or WiX, or `electron-builder` with a downloadable Electron binary |
| macOS bundle | nothing beyond Node (bundle is a directory tree) |
| macOS signing | macOS + Apple Developer ID + `codesign`/`notarytool` |
| Electron desktop app | a local Electron runtime: `npm i -D electron`, or `FRAGLINE_ELECTRON_DIST=<unpacked dist dir>` (the binary downloads from GitHub releases) |
| Android APK/AAB | JDK 17+, Android SDK 35, then `mobile/android/gradlew` |
| iOS IPA | macOS + Xcode 15+ + Apple Developer team |
| RPM / Flatpak | `rpmbuild` / `flatpak-builder` |

## Reproducing the desktop application window

The launcher starts the server in-process, then hands the window to the first
host that exists (`desktop/window-host.mjs` owns the ladder):

1. **Electron** (`desktop/electron/main.cjs`) — a real application process:
   native window, own taskbar/dock entry, no tabs, no address bar, single
   instance, loopback-only URL allow-list. Available once
   `npm i -D electron` has fetched the runtime.
2. **Chromium app window** — installed Chrome/Edge/Chromium in `--app` mode
   (own profile, no tabs, no URL bar).
3. **Default browser** — last resort; the window has browser chrome.

```bash
node desktop/launcher.mjs                 # best available window + local server
node desktop/launcher.mjs --window electron   # pin a host (fails loudly if missing)
node desktop/launcher.mjs --port 3000 --verbose
node desktop/launcher.mjs --no-window     # server only, prints the URLs
node desktop/launcher.mjs --remote http://192.168.1.20:3000   # join a host
npx electron desktop/electron/main.cjs    # the shell standalone (boots the server itself)
```

Flags: `--port`, `--host`, `--remote`, `--window <auto|electron|chromium|browser|none>`,
`--no-window`, `--dev`, `--verbose`, `--version`, `--help`
(`FRAGLINE_WINDOW` sets the default mode). If a launcher instance is already
running, a second launch attaches to it instead of starting a second server
(the lock records the pid *and* its URL, so a recycled pid cannot block a
launch).

The Electron runtime itself is a ~100 MB download from GitHub releases, which
this build environment cannot reach — so the shell is committed, unit-tested
(`test/desktop.mjs`, 90 checks) and packaged by `npm run package:desktop`
*when* a runtime is present, and honestly reported as skipped when it is not.

## Versioning

`shared/app-info.js` is the single source of truth: `APP_VERSION`,
`PROTOCOL_VERSION`, `DATA_VERSION`, `RELEASE_CHANNEL`, `RELEASE_NOTES`.
`package.json`, `mobile/package.json`, the Android `versionName`/`versionCode`,
the macOS `Info.plist`, the `.deb` control file and `/api/version` all derive
from it. `npm test` fails if they drift apart.

Bump `PROTOCOL_VERSION` when a client/server message change is incompatible;
bump `DATA_VERSION` when the database schema changes (with a migration in
`server/db.js`).

## Release channels

`stable` is what `shared/app-info.js` currently declares and what every script
stamps into a build. A `dev` build is any working tree plus
`FRAGLINE_DEV_USERS=name` on the server, which enables the in-game devtools
overlay for allow-listed accounts. Test builds are produced by the same scripts
with `APP_VERSION` suffixed (for example `1.2.0-rc1`); the client compares
versions with `compareVersions()` and only offers an update when the server
reports something newer, so a release candidate never advertises itself to
stable players.
