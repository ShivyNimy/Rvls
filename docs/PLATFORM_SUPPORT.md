# FRAGLINE — platform support

Every row below states what was **actually produced and tested in this build
environment**, not what the code is theoretically capable of. The environment is
a Debian 12 x86_64 container with Node 22, no GPU, no browser, no JDK/Android
SDK, no macOS toolchain and no Windows toolchain.

Legend: **VERIFIED** = built here *and* exercised. **BUILT-UNVERIFIED** =
a real artifact exists but could not be run here. **PREPARED** = source and
configuration committed, artifact requires a toolchain that is unavailable.

## Summary

| Platform | Artifact | State | Why |
| --- | --- | --- | --- |
| Linux x64 (Ubuntu/Debian/Mint) | `.deb` | **VERIFIED** | `dpkg-deb` built it; extracted payload served the full app |
| Linux x64 (any distro) | `.tar.gz`, `.zip` | **VERIFIED** | unpacked and launched from an independent directory |
| Linux x64 native single-file executable | `dist/FRAGLINE-<v>-linux-x64` → `/usr/bin/fragline` | **VERIFIED** | built and executed here: unpacks the payload, serves `/api/version` as one system process, stops on SIGTERM |
| Desktop application window (Electron shell) | `FRAGLINE-<v>-desktop-<platform>-<arch>/` | **PREPARED** | shell, URL allow-list and window-host ladder committed and covered by 90 checks; the Electron binary cannot be downloaded in this environment, so no bundle has been executed |
| Linux (AppImage) | `AppDir/` | **PREPARED** | `appimagetool` is not installed; AppDir + AppRun are complete |
| Linux (RPM) | `packaging/rpm/fragline.spec` | **PREPARED** | spec is complete; `rpmbuild` unavailable here |
| Linux (Flatpak) | `packaging/flatpak/dev.fragline.app.yml` | **PREPARED** | manifest needs the Node tarball checksum from nodejs.org, which is unreachable here |
| Windows 10/11 x64 | `.zip` + PowerShell installer | **BUILT-UNVERIFIED** | scripts and payload produced; no Windows host to run them |
| Windows `.exe` / MSI | — | **NOT BUILT** | no NSIS/WiX, and a single-file exe needs a bundled `node.exe` |
| macOS 11+ | `FRAGLINE.app` + `.zip` | **BUILT-UNVERIFIED** | bundle structure and `Info.plist` validated; unsigned, never launched on macOS |
| Android | Capacitor project | **PREPARED** | project generated and populated; no JDK/SDK so no APK/AAB |
| iOS/iPadOS | Xcode project | **PREPARED** | project generated and configured; needs macOS + Apple signing |
| Browser / PWA | installable web app | **VERIFIED** | manifest, icons, service worker and routes all served and fetched |
| Chromebook (ChromeOS) | Android APK, or PWA | **PREPARED** | same two paths as Android/browser; no ChromeOS device to test |
| Steam Deck | portable `.tar.gz` + PWA | **PREPARED** | Deck desktop mode runs Linux archives; not run on hardware |
| Handheld PCs (ROG Ally, Legion Go) | Windows package, PWA | **PREPARED** | inherits the Windows/browser paths |

## Architecture

“One app, many packages” — every target runs the same tree:

```
shared/   physics, weapons, maps (identical on client and server)
server/   authoritative match server + JSON persistence
client/   the game (WebGL2 via three.js, no framework)
desktop/  launcher (server bootstrap + window host), Electron shell, launcher UI
mobile/   Capacitor shells that wrap client/ unchanged
```

The desktop launcher starts the server in-process and opens the best
available application window: the Electron shell when a runtime exists, a
Chromium `--app` window otherwise, the default browser as the last resort
(`desktop/window-host.mjs`). That is why the Linux package can host a LAN
party on its own, and why the offline/`--remote` mode works unchanged.

## Known unsupported combinations

* **The Electron shell cannot be executed in this environment.** The runtime
  is a large prebuilt binary served from `release-assets.githubusercontent.com`,
  which this build environment cannot reach, so `npm run package:desktop`
  reports *skipped* here and no Electron window has ever opened. The shell
  (`desktop/electron/main.cjs`), the URL allow-list and the window-host ladder
  are committed and covered by `test/desktop.mjs` (90 checks); the fallbacks
  are real and tested: an installed Chromium-family browser in `--app` mode,
  then the default browser (whose window has browser chrome).
* **No GPU, no browser, no headless Chromium** in this environment means the
  WebGL render path is covered by unit/DOM tests and source review, not by a
  rendered frame. See `docs/TESTING_REPORT.md`.
* **iOS builds require macOS.** No IPA exists and none can exist here.
* **Android builds require a JDK + Android SDK.** No APK/AAB exists.
* **32-bit x86, armv7, Windows on ARM, Intel Macs**: the tree is pure
  JavaScript and three.js, so these should work, but nothing was built for
  them. They are listed as untested rather than supported.
