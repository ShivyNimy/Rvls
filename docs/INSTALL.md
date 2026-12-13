# FRAGLINE — installation

Pick the row that matches your machine. Every method runs the same game and the
same server; only the packaging differs.

| You have | Use | Status |
| --- | --- | --- |
| Ubuntu / Debian / Mint | `FRAGLINE-1.1.0-linux-x64.deb` | built and tested here |
| Desktop app window | `FRAGLINE-<v>-desktop-<platform>-<arch>/fragline` (build with `npm i -D electron && npm run package:desktop`) | builds with a local Electron runtime; the runtime cannot be downloaded in the CI environment |
| Any Linux | `FRAGLINE-1.1.0-linux-x64.tar.gz` (or `.zip`) | built and tested here |
| Windows 10/11 | `FRAGLINE-1.1.0-windows-x64.zip` → `install.ps1` | built, not run on Windows |
| macOS 11+ | `FRAGLINE-1.1.0-macos-universal.zip` → `FRAGLINE.app` | built, not run on macOS |
| Android / iPhone | the web app, installed to the home screen | manifest + icons verified |
| Anything with a browser | `http://<host>:3000` | verified |

All packages need **Node.js 20 or newer** on the machine that runs the server.
The Windows package can bundle its own runtime; the Linux and macOS packages
use the system `node`.

---

## Ubuntu / Debian / Mint

```bash
sudo apt install ./FRAGLINE-1.1.0-linux-x64.deb
fragline                      # or launch “FRAGLINE” from the app grid
```

The package installs to `/usr/lib/fragline`, adds `/usr/bin/fragline` — a
**native single-file executable**: the whole game embedded in one ELF the
system runs directly (a shell launcher that needs Node is the fallback when
the build host cannot produce one) — plus a menu entry (`Game` category),
icons at five sizes and a documentation folder. It declares
`Depends: nodejs (>= 20)` and recommends a Chromium-family browser for the app
window when no Electron runtime is present. Remove it with
`sudo apt remove fragline` — your account,
progression and inventory are **not** in the package directory and survive
removal; they live in `~/.local/share/fragline/data`.

## Portable Linux

```bash
tar xzf FRAGLINE-1.1.0-linux-x64.tar.gz
cd FRAGLINE-1.1.0-linux-x64
./bin/fragline                 # run (the native single-file executable)
./install-desktop-entry.sh     # optional: add a menu entry
./install-desktop-entry.sh --remove
```

## Desktop application bundle (real app window)

`FRAGLINE-<v>-desktop-<platform>-<arch>/` is a standalone **application**,
not a shortcut to a URL: an Electron process with its own native window, its
own taskbar/dock entry and no browser chrome. It boots the server and opens
the launcher screen.

```bash
npm i -D electron               # one-time: fetch the Electron runtime
npm run package:desktop         # -> dist/FRAGLINE-<v>-desktop-<platform>-<arch>/
cd dist/FRAGLINE-<v>-desktop-<platform>-<arch>
./fragline                      # Linux/macOS — or fragline.cmd on Windows
```

Without an installed Electron runtime the step reports `skipped` and says why;
it never pretends to have built the bundle. Wherever the game runs, the window
host ladder is the same: **Electron → Chromium app window → default browser**,
pinned with `--window electron|chromium|browser|none` (or `FRAGLINE_WINDOW`).

## Steam Deck

Desktop mode → the portable tarball as above, or add it as a non-Steam game
pointing at `bin/fragline`. The frame limiter and the in-game battery mode
(30 fps cap, no shadows, no dynamic resolution) keep it cool. Not tested on
Deck hardware — see `docs/PLATFORM_SUPPORT.md`.

## Windows 10/11

1. Unzip anywhere.
2. Right-click `install.ps1` → **Run with PowerShell**
   (or `powershell -ExecutionPolicy Bypass -File install.ps1`).

That copies the app to `%LOCALAPPDATA%\Programs\FRAGLINE`, creates Start Menu
and Desktop shortcuts, and registers an entry in *Apps & features*. No
administrator rights are needed.

* Portable use without installing: double-click `fragline.cmd`.
* Uninstall: `powershell -ExecutionPolicy Bypass -File uninstall.ps1`
  (add `-KeepData` is the default — `-PurgeData` deletes `%LOCALAPPDATA%\FRAGLINE`).

## macOS

1. Unzip and drag `FRAGLINE.app` to `/Applications`.
2. First launch: right-click → **Open**, or clear the quarantine flag:

```bash
xattr -dr com.apple.quarantine /Applications/FRAGLINE.app
```

The bundle is unsigned: signing and notarisation need an Apple Developer ID and
must be done on macOS (`docs/BUILD.md`).

## Android / iPhone / iPad (installable web app)

The game is a full PWA. With the server reachable from your phone:

* **Android / Chrome / Edge**: open the URL → menu → *Install app* (or the
  in-game **Install** banner). It then runs fullscreen from the home screen.
* **iPhone / iPad / Safari**: open the URL → Share → *Add to Home Screen*.

Touch controls appear automatically (and can be rearranged in the pause menu).
If the game was packaged as an APK/IPA, see `mobile/README.md` instead.

## Chromebook

Either install the Android app (when an APK is available) or install the PWA in
Chrome. Both give a window without browser chrome.

---

## First run

1. **Server address.** A packaged launcher starts a local server automatically.
   On a phone, the first launch cannot connect; the boot screen shows a server
   field — enter `192.168.1.20:3000` (the address is remembered).
2. **Account.** Pick a name (3–16 characters). Guest accounts are instant;
   add a password to keep progression.
3. **Graphics.** The game picks a preset from a hardware probe. Override it any
   time in *Settings → Video* (Very Low → Ultra), or turn on battery mode.
4. **Controls.** Keyboard + mouse, controller and touch are detected
   automatically. Bindings are editable in *Settings → Controls*; the touch
   layout is editable in the pause menu.

## Hosting a match for others

The packaged server listens on `0.0.0.0:3000`.

```bash
fragline --no-window --port 3000        # server only
fragline --remote http://192.168.1.20:3000   # a client joining a host
```

Allow TCP 3000 through the firewall for LAN play. For internet play, put the
server behind TLS (`wss://`) and a reverse proxy; the client honours `wss://`
addresses.

## Where your data lives

| What | Where |
| --- | --- |
| Accounts, XP, currency, inventory, match history | `db.json` in the server's data directory: `~/.local/share/fragline/data` (Linux), `%LOCALAPPDATA%\FRAGLINE\data` (Windows), `~/Library/Application Support/FRAGLINE/data` (macOS) |
| Unpacked game payload of the single-file executable | `~/.local/share/fragline/app/<version>` (Linux), `%LOCALAPPDATA%\FRAGLINE\app\<version>` (Windows) — regenerated on every version change, safe to delete |
| Launcher settings | `~/.config/fragline/launcher.json` (Linux) |
| Launcher log | `~/.local/state/fragline/launcher.log` (Linux) |
| Graphics/audio/control settings, touch layout, keybinds, last server | browser/app local storage |

Back up `db.json` to keep everything. Deleting local storage only resets
settings — never progression.
