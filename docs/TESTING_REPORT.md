# FRAGLINE — testing report

Build under test: **1.2.5** · Date: 2026-12-13 · Environment: Debian 12
x86_64, Node 22.22.3, no GPU, no browser, no JDK/Android SDK, no macOS or
Windows toolchain, no reachable Electron runtime.

```
npm test
──────── SUMMARY ────────
PASS static · physics · maps · client-ui · platform · e2e · voting · private
PASS friends · loadouts · progression · matchflow · bots · graphics2
PASS exe · desktop · security · package
ALL SUITES PASSED           18 suites · 880 checks · 0 failures · ~155 s
```

Every check runs against real code: the real `index.html` in jsdom, the real
server over a real WebSocket, the real `.deb`/archives/bundles when `dist/`
exists. Nothing below is a mock of a system that does not exist.

## Suites

| Suite | Checks | Covers |
| --- | --- | --- |
| `static.mjs` | 8 | every import resolves, every export exists, DOM ids referenced by JS are present |
| `physics.mjs` | 21 | movement constants, collision, raycasts, step-up, gravity |
| `maps.mjs` | 33 | map geometry validity, spawn placement, bounds, bomb/site data |
| `client-ui.mjs` | 80 | menus, navigation, profile rendering, settings binding, keybind editing, WebGL fallbacks |
| **`platform.mjs`** | 83 | platform/form-factor/tier detection, 5 graphics presets, dynamic resolution, merged input (KBM + gamepad + touch), touch layout persistence and clamping, server-URL resolution, version comparison, update checker, boot steps |
| `e2e.mjs` | 19 | login, queue, match start, movement, shooting, damage, score |
| `voting.mjs` | 16 | map vote flow and tallying, explicit map choice (immediate start, mixed picks go to a ballot), invalid picks |
| `private.mjs` | 9 | private match codes, join/leave, capacity |
| **`friends.mjs`** | 29 | live friend presence, party create/invite/join/leave, private-match invites and codes, invite rate limiting and permission guards, share-link and deep-link wiring, service-worker freshness |
| `loadouts.mjs` | 13 | three presets, swap, server-authoritative ownership |
| `progression.mjs` | 12 | XP, levels, credits, achievements, daily reward |
| `matchflow.mjs` | 19 | round end, rematch, leave, results |
| `bots.mjs` | 34 | bot fill, behaviour, scoring |
| `graphics2.mjs` | 202 | procedural surfaces (detail/determinism/tiling/ORM/normals), material library caching and quality ladder, baked vertex AO, sky + IBL degradation, shadow frustum fitting, per-map art data, character posing, effects lifetimes, bloom/ACES chain, all 7 weapon models, and static wiring of every new setting |
| **`exe.mjs`** | 28 | single-file executable payload (contents, determinism, no player data), embedded entry script (built-ins only, traversal guard, hand-over), SEA builder wiring, and — when built — PE headers, injected blob identity and payload extraction of the Windows `.exe` |
| **`desktop.mjs`** | 90 | window-host ladder (Electron → Chromium app window → default browser, pinned modes, injected probes), window spawn args, the Electron shell's URL allow-list and lifecycle/security wiring, launcher `--window` wiring and help, payload coverage for the new files, the desktop bundle step (built against a runtime fixture *and* honestly skipped without one), and the native single-file executable executed end to end (unpack, `/api/version`, clean SIGTERM) |
| `security.mjs` | 23 | auth, payload hardening (`null`/array/string), client cannot set currency, dev allowlist |
| **`package.mjs`** | 161 | PWA manifest + icon dimensions, service worker, launcher wiring, all static routes, `.deb` metadata/contents, desktop entry, tarball, macOS bundle, Windows package, Android/iOS project config, no committed keystores |

## Bugs found by the new suites (and fixed)

Writing `platform.mjs` against real code, not assumptions, exposed three defects:

1. **Every Mac was detected as an iPad.** The iPadOS heuristic tested
   `'ontouchend' in document`, which is true in every browser. It now uses
   `navigator.maxTouchPoints > 1`. macOS players were getting phone graphics
   presets and touch UI.
2. **Steam Deck was invisible.** It reported plain `linux`. Now detected from
   the UA and given its own platform id and `handheld` form factor.
3. **The “Control scheme” setting did nothing.** `#set-scheme` was bound and
   saved but never read. `detectInputScheme()` now honours a forced scheme,
   `main.js` resolves an effective scheme for touch visibility and pointer
   lock, and a settings change re-applies it immediately. A second, smaller
   issue fell out of this: a 4-core/4 GB machine lands on `low` — that is the
   intended threshold, now documented in the test.

Also fixed while wiring the layer: the launcher's single-instance lock was
fooled by PID reuse (a recycled pid blocked every launch). The lock now records
pid **and** URL, verifies `/proc/<pid>/cmdline`, and probes the recorded URL
before declaring an instance live.

## Runtime verification beyond the test suites

Performed by hand against built artifacts (transcripts summarised):

| Scenario | Result |
| --- | --- |
| Extract the `.deb` with `dpkg-deb -x`, run the packaged launcher | `FRAGLINE launcher 1.1.0 (node v22.22.3, linux/x64)` |
| Serve the game from the extracted package | `/`, `/launch`, `/sw.js`, `/shared/*.js`, `/src/main.js`, `/desktop/launcher.js`, `/vendor/three.module.js`, `/vendor/three.core.js` all `200` with correct sizes — vendored three + ws are complete |
| Guest login over WebSocket to the packaged server | `authOk`, 8 achievements returned |
| Re-login with the same name | same account (persistence works), `db.json` written to the data directory, not inside the package |
| `launcher --no-window --port N` then `SIGTERM` | server stopped, port released, lock removed |
| Second launch while one runs | attaches to the running instance (`FRAGLINE is already running at …`) instead of starting a second server |
| Lock pointing at a live non-launcher pid | cleared as stale, launch proceeds |
| Lock pointing at a dead pid | cleared, launch proceeds |
| `FRAGLINE.app/Contents/MacOS/FRAGLINE --version` | resolves its payload correctly (path logic proven, macOS-specific behaviour not) |
| Native single-file executable: `--selftest`, then `--no-window` + `/api/version`, then `SIGTERM` | payload complete, server answered `{"version":"1.2.5"}`, `received SIGTERM` / `server stopped`, exit 0 |
| `npm run package` | 5/6 steps built, 7 artifacts, `dist/build-summary.json` written with 4 honest advisories (desktop bundle skipped: no Electron runtime here) |
| Icons | rendered and visually inspected (targeting ring, ticks, “F”), including the circular and adaptive Android variants |

## What is NOT verified here

Being explicit, because the alternative is a false claim:

* **No rendered frame.** There is no GPU and no browser. WebGL code paths are
  exercised only through jsdom fallbacks (`client-ui.mjs` proves the failure
  path works) and source review. Smoothness, frame pacing and visual quality
  must be judged on real hardware.
* **No browser has ever loaded `client/src/main.js`.** It parses, its imports
  resolve, and its DOM ids exist, but its runtime behaviour after boot is
  unproven in this environment.
* **The Electron application shell has never executed.** The runtime cannot be
  downloaded here, so `desktop.mjs` verifies the shell statically (single
  instance, sandbox, navigation/popup guards, URL allow-list, standalone
  server bootstrap) and exercises the window-host ladder with injected probes —
  but no BrowserWindow has ever opened. See `docs/KNOWN_LIMITATIONS.md`.
* **Windows and macOS packages were never run on their platforms.** They are
  structurally correct and linted (CRLF endings, PowerShell markers, plist
  keys) but unexecuted.
* **No APK/AAB and no IPA exist.** Projects are generated and configured; the
  toolchains are absent.
* **No service-worker update swap in a live browser**, no `apt` upgrade of a
  real installation, no AppImage (no `appimagetool`), no RPM (no `rpmbuild`),
  no Flatpak (no runtime, and no way to fetch the Node source).
* **No multi-device session test.** Two clients are tested over one server;
  the same account on two devices simultaneously is not exercised.

## Reproducing

```bash
npm install
npm test                 # 18 suites, spawns its own server on :3000
npm run package          # then: node test/package.mjs verifies the artifacts
node test/platform.mjs   # stands alone, no server needed
```

A suite run against a server you started yourself will skip the dev-only checks
in `security.mjs`; `run-all.mjs` prints a warning when it reuses a server.
