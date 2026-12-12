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
npm run package -- --only linux     # just one target (linux|windows|macos|mobile|icons)
```

Output lands in `dist/` with `build-summary.json` (timings, artifacts, and an
explicit list of what was *not* produced and why).

| Command | Produces |
| --- | --- |
| `npm run package:icons` | PNG set, `.ico`, `.icns`, Android mipmaps |
| `npm run package:linux` | `.deb`, `.tar.gz`, `.zip`, `AppDir/` |
| `npm run package:windows` | `.zip` with `fragline.cmd` + `install.ps1` |
| `npm run package:macos` | `FRAGLINE.app` + `.zip` |
| `npm run package:mobile` | `mobile/www` for Capacitor |

## Requirements per target

| Target | Needs |
| --- | --- |
| Linux package | `dpkg-deb`, `tar`, `zip` (all present on Debian/Ubuntu) |
| AppImage | `appimagetool` — `dist/AppDir/` is the complete input |
| Windows package | `zip`; a `node.exe` for a runtime-free build (`--with-runtime <dir>`) |
| Windows `.exe` installer | NSIS or WiX, or `electron-builder` with a downloadable Electron binary |
| macOS bundle | nothing beyond Node (bundle is a directory tree) |
| macOS signing | macOS + Apple Developer ID + `codesign`/`notarytool` |
| Android APK/AAB | JDK 17+, Android SDK 35, then `mobile/android/gradlew` |
| iOS IPA | macOS + Xcode 15+ + Apple Developer team |
| RPM / Flatpak | `rpmbuild` / `flatpak-builder` |

## Reproducing the desktop launcher window

The launcher starts the server in-process and opens a Chromium *app window*
(own profile, no tabs, no URL bar):

```bash
node desktop/launcher.mjs                 # window + local server
node desktop/launcher.mjs --port 3000 --verbose
node desktop/launcher.mjs --no-window     # server only, prints the URLs
node desktop/launcher.mjs --remote http://192.168.1.20:3000   # join a host
```

Flags: `--port`, `--host`, `--remote`, `--no-window`, `--dev`, `--verbose`,
`--version`, `--help`. If a launcher instance is already running, a second
launch attaches to it instead of starting a second server (the lock records the
pid *and* its URL, so a recycled pid cannot block a launch).

Why not Electron or Tauri: both need to download a ~100 MB prebuilt binary from
`release-assets.githubusercontent.com`, which this build environment cannot
reach. The app-window protocol needs nothing extra and gives the same
chrome-free window. If you want an Electron build later, the payload in
`dist/build/<pkg>/usr/lib/fragline` is already a complete app root — point
`BrowserWindow.loadFile()` at `client/index.html` and start the server with
`startServer()`.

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
