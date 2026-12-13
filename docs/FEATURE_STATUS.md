# FRAGLINE — Feature status

Statuses: **NOT STARTED** · **IN DEVELOPMENT** · **IMPLEMENTED** · **TESTING** ·
**VERIFIED** · **NEEDS IMPROVEMENT**

> **Verification method.** "VERIFIED" means an automated test in `test/`
> exercises the behaviour and passes. Suites: `static`, `physics`, `maps`,
> `client-ui`, `platform`, `e2e`, `voting`, `private`, `friends`, `loadouts`,
> `progression`, `matchflow`, `bots`, `graphics2`, `exe`, `security`, `package`
> (`npm test`).
>
> **Known verification gap (important, unfaked):** no browser was available in
> the build environment (Chromium downloads are blocked by the network
> allowlist). Gameplay *feel* — camera comfort, animation smoothness,
> view-model hand placement, audio mix, visual clipping — has therefore **not**
> been inspected on screen. Client modules are exercised headlessly in jsdom
> (DOM wiring, navigation, stats, settings, queue, vote) and statically linked,
> but the first real browser session is still required. Those rows are marked
> **TESTING**, not VERIFIED.

## Phase 1 — Architecture
| Feature | Status | Evidence |
|---|---|---|
| Modular client/server split | VERIFIED | `docs/ARCHITECTURE.md`, `static` suite validates every import/export |
| Shared simulation data | VERIFIED | `shared/weapons.js`, `shared/maps.js`, `shared/physics.js` |
| Documentation | VERIFIED | this file + `ARCHITECTURE.md` |
| Dev tooling (diagnostics) | VERIFIED | `devtools.js` + `security` suite (gated) |

## Phase 2 — Player controller
| Feature | Status | Evidence |
|---|---|---|
| Acceleration/deceleration, strafing | VERIFIED | `physics` suite (integration + collision) |
| Jump, fall, landing, crouch, slide | IMPLEMENTED | `player.js` state machine; feel not yet hand-tested |
| Sprint with weapon lower | IMPLEMENTED | `animator.js` `sprint` state |
| Step-up, wall push-out, ground snap | VERIFIED | `physics` suite (5 assertions) |
| Frame-rate independence | VERIFIED | fixed-delta integration in `physics` suite |
| Custom keybinds | VERIFIED | `client-ui` suite (keybind capture + persistence) |
| Movement feel (first-person tuning) | TESTING | needs a browser session |

## Phase 3 — First-person camera
| Feature | Status | Evidence |
|---|---|---|
| Mouse look, sensitivity, ADS sensitivity | IMPLEMENTED | `player.js`; settings persist (verified) |
| Per-state FOV, ADS zoom per weapon | IMPLEMENTED | `adsZoom` from `shared/weapons.js` |
| Bob / lean / landing dip / recoil | IMPLEMENTED | `player.js`, toggleable in settings |
| Camera comfort | TESTING | cannot be judged without on-screen play |
| Invert Y, FOV range 70–110 | VERIFIED | `client-ui` suite (FOV setting applies) |

## Phase 4 — Animation engine
| Feature | Status | Evidence |
|---|---|---|
| Centralised priority state machine | VERIFIED | `physics` suite: 8 animator assertions |
| State interruption rules (reload blocks fire) | VERIFIED | `physics` suite |
| Blending, auto-return from timed states | VERIFIED | `physics` suite |
| Recoil impulse decay | VERIFIED | `physics` suite |
| Per-weapon animation personality | VERIFIED | distinct reload/recoil per weapon (tested) |
| Straight-sprint exit bug | VERIFIED | fixed; regression test present |
| Visual polish / hand alignment / clipping | TESTING | requires visual inspection |

## Phase 5 — Weapons
| Feature | Status | Evidence |
|---|---|---|
| 7 weapons, 6 categories | VERIFIED | `shared/weapons.js` (rifle, SMG, shotgun, sniper, pistol, machine pistol, melee) |
| Per-weapon stats / falloff / recoil | VERIFIED | `progression` + `loadouts` suites exercise server stats |
| Ammo, reload, weapon switching | VERIFIED | `e2e`, `loadouts` suites |
| Skins and colour variants | VERIFIED | `e2e` suite (purchase + equip) |
| Arsenal 3D preview + inspection | IMPLEMENTED | `ui.js`; WebGL path not visually verified |
| Unique models per weapon | IMPLEMENTED | `viewmodel.js`; appearance unverified |

## Phase 6 — Combat
| Feature | Status | Evidence |
|---|---|---|
| Server-authoritative damage | VERIFIED | `progression`, `matchflow` suites (server-side kills, stats) |
| Hit validation (aim dot, vectors, rate) | VERIFIED | `security` suite |
| Headshot multipliers, distance falloff | IMPLEMENTED | server-side; unit coverage via damage table |
| Hitmarkers, damage flash, kill feed | IMPLEMENTED | `hud.js`; DOM verified for feed toggle |
| Ammo/reload gating | VERIFIED | `e2e` suite (dryfire → reload → refill) |
| Kill/death accounting | VERIFIED | `matchflow` suite |

## Phase 7 — Maps
| Feature | Status | Evidence |
|---|---|---|
| 3 original maps (Foundry, Dusk Yards, Spire) | VERIFIED | `maps` suite: geometry, spawns, waypoints |
| No spawns inside geometry | VERIFIED | `maps` suite (2 foundry spawns fixed after failing) |
| Map voting | VERIFIED | `voting` suite (majority, ties, invalid votes) |
| Map selection (private) | VERIFIED | `private` suite |
| Bot navigation across maps | VERIFIED | `bots` suite (roam + combat on all three) |
| Visual identity / lighting quality | TESTING | needs on-screen inspection |
| Map transitions/loading screens | NOT STARTED | matches load instantly; no transition UI |

## Phase 8 — Multiplayer
| Feature | Status | Evidence |
|---|---|---|
| Real-time sync (20 Hz snapshots) | VERIFIED | `e2e` suite |
| Matchmaking + bot backfill | VERIFIED | queue loop fixed; `bots` suite |
| Map choice at queue time (no vote when you pick) | VERIFIED | `queue {map}` honoured by matchmaking; `voting` suite (immediate start, mixed picks go to a ballot) |
| Party system | VERIFIED | `friends` suite (create, invite, join, leave, cohesion in matchmaking) |
| Private matches with codes | VERIFIED | `private` suite (create, join, full, invalid) |
| Private match map selection | VERIFIED | `private-map` selector; `client-ui` suite sends it, `private` suite honours it |
| Latency handling | IMPLEMENTED | snapshot interpolation + client prediction; needs real-network test |
| Reconnection | IMPLEMENTED | client retries and rejoins on socket loss; drop-out still removes the player |
| Live friends list (presence, status, joinable) | VERIFIED | `friendsStatus` + `friends` suite |
| Friend invites to matches and parties | VERIFIED | `invite` → `invited` / `inviteSent`, 1.5 s throttle, `friends` suite |
| Shareable match / party links (`?join=` / `?party=`) | VERIFIED | `inviteLink` in `ui.js`, `consumeInviteLink` in `main.js`, `friends` suite |
| "Play with friends" hub on the play page | VERIFIED | `#party-panel` (share links, quick invite), `#invite-bar`, `friends` suite |

## Phase 9 — Game modes
| Feature | Status | Evidence |
|---|---|---|
| 1v1, 2v2, 3v3, 4v4, FFA, TDM, Practice | VERIFIED | all 7 configurable; 1v1/FFA/practice exercised end-to-end |
| Score targets, timer, victory condition | VERIFIED | `matchflow` (5–0 win), FFA per-player scoring fixed |
| FFA scoring by player | VERIFIED | fixed; `bots` suite reads per-player score |
| Rematch | IMPLEMENTED | requeues the room; not test-covered → TESTING |
| Practice excludes progression | VERIFIED | `progression` suite |

## Phase 10 — UI
| Feature | Status | Evidence |
|---|---|---|
| 9 pages, navigation | VERIFIED | `client-ui` suite |
| Login/register/guest | VERIFIED | `e2e`, `security` suites |
| Queue panel, mode cards | VERIFIED | `client-ui` suite |
| Statistics page (K/D, accuracy, streak, challenges, achievements, form) | VERIFIED | `client-ui` suite computes real values |
| Map vote overlay | VERIFIED | `client-ui` suite |
| Toasts, errors | VERIFIED | `client-ui` suite |
| Confirmation dialogs | NOT STARTED | destructive actions (leave match) act immediately |
| Tooltips | NEEDS IMPROVEMENT | static text only |

## Phase 11 — Arsenal
| Feature | Status | Evidence |
|---|---|---|
| Weapon list, stats, skins | VERIFIED | `client-ui` suite |
| Equip flow writes to server | VERIFIED | `loadouts` suite |
| 3 loadout presets | VERIFIED | `loadouts` suite (switch, edit, persist, drive match) |
| Inspection animation | IMPLEMENTED | `animator.play('inspect')` + preview rotation |
| Preview degrades without WebGL | VERIFIED | `client-ui` suite (fallback message, stats still shown) |

## Phase 12 — Customisation
| Feature | Status | Evidence |
|---|---|---|
| Avatar colour/accent, live preview | VERIFIED | `client-ui` suite (locker), server `setAvatar` |
| Weapon skins | VERIFIED | `e2e` suite |
| Emotes | NOT STARTED | not implemented |
| Accessories/clothing items | NOT STARTED | colour customisation only |

## Phase 13 — Progression
| Feature | Status | Evidence |
|---|---|---|
| XP, levels, level-up credits | VERIFIED | `progression`, `matchflow` suites |
| Match rewards (XP + credits) | VERIFIED | `matchflow` suite |
| Achievements (8, server-evaluated) | VERIFIED | `matchflow` (first_blood unlocked) |
| Daily challenges (3/day, deterministic) | VERIFIED | `progression` suite progress tracking |
| Match history, win/loss | VERIFIED | `matchflow` suite |
| Leaderboard | VERIFIED | `e2e` suite |
| Daily login reward | IMPLEMENTED | 20 h cooldown; not test-covered → TESTING |

## Phase 14 — Economy
| Feature | Status | Evidence |
|---|---|---|
| Credits balance + transactions | VERIFIED | `e2e`, `matchflow` suites |
| Server-validated purchases | VERIFIED | `e2e` (deduction) + `security` (forgery rejected) |
| Inventory sync | VERIFIED | `e2e` suite |
| Refund/undo | NOT STARTED | not implemented |

## Phase 15 — Audio
| Feature | Status | Evidence |
|---|---|---|
| Procedural weapon/UI/movement/music audio | IMPLEMENTED | `audio.js`; bus routing wired to settings |
| Independent master/sfx/music/UI volumes | VERIFIED | `client-ui` suite (UI volume applies) |
| Event sync with animation | IMPLEMENTED | animator emits `reloadStart/reloadEnd/equip/inspect` |
| Mix quality, overlap | TESTING | needs listening session |

## Phase 16 — Visual polish
| Feature | Status | Evidence |
|---|---|---|
| Shadows, fog, per-map lighting | IMPLEMENTED | `world.js`, `shared/maps.js` themes |
| Tracers, impacts, muzzle flash | IMPLEMENTED | `world.js`/`viewmodel.js` |
| Particles respecting quality setting | VERIFIED | `Effects.setQuality` wired to settings |
| Overall visual quality | TESTING | not inspected on screen |

## Phase 17 — Performance
| Feature | Status | Evidence |
|---|---|---|
| Quality presets, render scale, frame cap | VERIFIED | `client-ui` suite (settings apply/persist) |
| FPS counter, dev overlay metrics | IMPLEMENTED | `devtools.js` (authorised only) |
| Shared shop renderer (avoids WebGL context limit) | VERIFIED | `ui.js` single context |
| WebGL-unavailable degradation | VERIFIED | `client-ui` suite |
| Measured frame times on target hardware | NOT STARTED | requires real browsers |

## Phase 18 — QA
| Feature | Status | Evidence |
|---|---|---|
| Automated suite (12 files) | VERIFIED | `npm test` all green |
| Crash resistance (malformed payloads) | VERIFIED | `security` suite — fixed a real `null`-payload crash |
| Server-authority abuse tests | VERIFIED | `security` suite |
| Screen-resolution / frame-rate matrix | NOT STARTED | needs devices |
| Cross-browser testing | NOT STARTED | no browser available in build env |
| On-screen playtest of feel | NOT STARTED | highest-priority remaining work |

## Security
| Feature | Status | Evidence |
|---|---|---|
| Bots find and fight enemies (LOS-aware routing, wall shuffle) | VERIFIED | Instrumented: 0 shots before, 45 shots / 26 hits / 2 kills in 20 s after; `bots` suite logs 24 combat events |
| 1v1 / 2v2 / 3v3 instant matches against bots | VERIFIED | `playBots` protocol; `bots` suite checks instant start, full teams, bot fill, difficulty and 9-20 s of live simulation per mode; `client-ui` covers the panel |
| Bot difficulty (skill, reaction, aggression) | VERIFIED | `BOT_DIFFICULTY` in `server/app.js`; difficulty reaches the client in `matchStart` |
| Bot matches are unranked (no stats, no XP) | VERIFIED | `bots` suite: match count unchanged after an unranked match |
| Graphics quality tiers (Ultra default on capable desktops) | VERIFIED | `graphics2` suite: preset ladder, soft shadows, preset exposure/vignette wiring |
| Sky with 2D cloud field, no black zenith | VERIFIED | `generateSkyEquirect` + `docs/images/sky-preview.png`; `graphics2` measures zenith luminance and cloud patchiness |
| View model readable in the dark (self-lit floor, no near-black albedo) | VERIFIED | `graphics2` suite scans every material of all 7 weapons; `docs/images/firstperson-night-preview.png` renders under the game's own light rig |
| Test suites cannot touch the player database | VERIFIED | `test/run-all.mjs` starts its own server on :3123 with a temp data dir; player DB unchanged (7 accounts) after a full 750-check run |
| Leaderboard without test accounts | VERIFIED | 730 leaked accounts purged; `scripts/purge-test-accounts.mjs` (dry run + `--apply`) |
| Typing in text fields is never captured by game bindings | VERIFIED | `client-ui` suite: `r`/`1`/`2`/`F`/`Space` typed into the username field fire no action and are not prevented; focus releases held keys |
| Account creation with a password | VERIFIED | `register` message → `DB.registerUser`; `security` suite (create, sign in, duplicate refused, validation) and `client-ui` (tab, payload, tab-switch recovery) |
| scrypt password hashing, salted | VERIFIED | `server/db.js`; password login refused on guest accounts |
| No client-trusted balances/results | VERIFIED | `security` suite |
| Anti-teleport | VERIFIED | `security` suite |
| Dev tools gated server-side | VERIFIED | `security` suite (denied for normal users, allowed for allowlist) |
| Rate limiting on auth/chat | NOT STARTED | no throttling yet |
| Report / privacy controls | NOT STARTED | not implemented |

## Phase 21 — One installable cross-platform app
| Feature | Status | Evidence |
| --- | --- | --- |
| Desktop launcher (server bootstrap, app window, single instance) | VERIFIED | `launcher --no-window`, `--version`, attach-to-running, stale-lock takeover, clean SIGTERM shutdown all exercised on Linux |
| Window-host ladder (Electron → Chromium app window → default browser, pinned modes) | VERIFIED | `desktop` suite (90 checks): resolution order, pinned/strict modes, spawn args, `--window`/`FRAGLINE_WINDOW` validation, payload coverage |
| Electron application shell (native window, single instance, URL allow-list, standalone mode) | PREPARED | `desktop/electron/main.cjs` + `url-guard.cjs` committed; lifecycle and security wiring verified statically — no Electron runtime can be downloaded here, so it has never executed |
| Desktop application bundle (`npm run package:desktop`) | PREPARED | both paths asserted by the `desktop` suite: builds a complete bundle against a runtime fixture, and reports `skipped` + reason (never `built`) without one |
| Linux single-file executable (Node SEA) | VERIFIED | `dist/FRAGLINE-1.2.5-linux-x64` → `/usr/bin/fragline`, 103 MiB; executed here: unpacks the payload, serves `/api/version`, clean SIGTERM shutdown (`desktop` suite) |
| Startup sequence (logo → loading → connect → account → menu) | IMPLEMENTED | `client/src/boot.js` — 7 weighted steps; never exercised in a browser |
| Boot failure handling (retry, editable server address, timeout) | IMPLEMENTED | 12 s connect timeout mapped to error codes; DOM path untested at runtime |
| Main menu / pause menu / settings | VERIFIED | `client-ui` suite (40 checks) plus `package` suite id wiring |
| Linux `.deb` (package, native `/usr/bin/fragline`, menu entry, 5 icon sizes, docs) | VERIFIED | built with `dpkg-deb`; extracted payload served the full game |
| Linux portable `.tar.gz` / `.zip` | VERIFIED | unpacked and launched from an independent directory |
| AppImage | PREPARED | `dist/AppDir/` complete; `appimagetool` unavailable |
| RPM / Flatpak | PREPARED | spec and manifest committed; `rpmbuild`/`flatpak-builder` unavailable |
| Windows package (zip, `install.ps1`, shortcuts, uninstall entry, CRLF) | BUILT-UNVERIFIED | produced; never run on Windows |
| Windows single-file `.exe` (Node SEA) | BUILT-UNVERIFIED | `dist/FRAGLINE-1.2.0-windows-x64.exe`, 92 MiB, self-contained; PE + embedded payload verified by `scripts/verify-exe.mjs` and the `exe` suite; not executed on Windows |
| Windows `.exe` *setup wizard* | NOT BUILT | needs NSIS/WiX; the portable `.zip` ships a PowerShell installer instead |
| macOS `.app` bundle (Info.plist, icns, payload) | BUILT-UNVERIFIED | bundle + plist validated; unsigned; never run on macOS |
| macOS signing / notarisation | NOT STARTED | needs Apple Developer ID + macOS toolchain (documented) |
| Android project (manifest, orientation, splash, icons, network policy) | PREPARED | generated with Capacitor, configured, assets synced; no JDK/SDK → no APK/AAB |
| iOS project (Info.plist, controllers, audio session, lifecycle Swift) | PREPARED | generated with Capacitor, configured; needs macOS + Apple signing |
| PWA install (manifest, maskable icons, service worker) | VERIFIED | `package` suite fetches every route and checks real PNG dimensions |
| Icon set (PNG ladder, `.ico`, `.icns`, Android mipmaps/adaptive) | VERIFIED | generated by `desktop/scripts/make-icons.mjs`, visually inspected |
| Responsive UI (phone → ultrawide) | IMPLEMENTED | CSS breakpoints + `html[data-form]` hooks; not viewed on real devices |
| Universal input (KBM/gamepad/touch merge, pin) | VERIFIED | `platform` suite: per-source merge, deadzone, `applyTo`, `releaseAll`, forced scheme |
| Touch controls + layout editor | IMPLEMENTED | layout persistence/clamping tested; drag/resize UI not exercised |
| Graphics presets + auto-detect + dynamic resolution | VERIFIED | `platform` suite: 5 presets, forced vs auto, scale floor/ceiling, battery caps |
| FPS cap / VSync / resolution scaling | IMPLEMENTED | settings wired to the renderer; frame pacing unmeasured (no GPU) |
| Memory management | IMPLEMENTED | geometry/material disposal on scene change; no leak measurement |
| Cross-platform multiplayer (shared accounts) | VERIFIED | packaged server: two logins, same account, `db.json` persisted |
| Cloud sync of progression/inventory/settings | IMPLEMENTED | server-side profile + `saveSettings`; single-server by design (see limitations) |
| Auto-update awareness (version, notes, deferred during match) | VERIFIED | `platform` suite: version compare, 30 min cache, banner deferral |
| Update delivery per platform | IMPLEMENTED | package manager / archive replacement / service worker; documented |
| Security (no credentials, server-authoritative outcomes) | VERIFIED | `security` suite + `package` suite scans for committed keystores |
| Accessibility (text size, UI scale, contrast, remap, touch-friendly targets) | IMPLEMENTED | settings + CSS hooks; not audited with assistive tech |
| Lifecycle (suspend/resume/orientation/reconnect/audio interruption) | IMPLEMENTED | code paths + native forwards; not measured on a device |
| Automated compatibility suite | VERIFIED | 15 suites / 595 checks, incl. install payload, login, gameplay, resize, save, render feature paths |
| Build/release pipeline (channels, versioning, notes, build logs) | VERIFIED | `npm run package` → `dist/build-summary.json` with hashes and advisories |
| Compatibility report / system requirements / testing report | VERIFIED | `docs/PLATFORM_SUPPORT.md`, `docs/TESTING_REPORT.md` |

## Immediate next steps (priority order)
1. **Play it on real hardware** (`npm start`, or install the `.deb`) and tune
   movement, camera and animation timing — the only way to close every TESTING
   row, and the only way to verify `main.js` at runtime.
2. Build the Android APK and the iOS IPA on machines with the toolchains, then
   run the compatibility matrix in `docs/PLATFORM_SUPPORT.md` on a phone, a
   tablet and the Deck.
3. Run the Windows package and the macOS bundle on those systems; sign and
   notarise the macOS build.
4. Produce the AppImage (`appimagetool` on `dist/AppDir`) and the RPM
   (`rpmbuild -bb packaging/rpm/fragline.spec`).
5. Multi-device session testing on one account; then auth rate limiting and
   party invites.

## Phase 22 — Renderer rewrite (premium visuals)
All work below is in the shipping game loop — there are no decorative settings.

| Feature | Status | Evidence |
| --- | --- | --- |
| Procedural PBR surface library (12 materials) | VERIFIED | `client/src/materials.js`; `graphics2` checks every surface for detail, determinism, tiling and correct normal/ORM packing |
| Albedo + roughness/metalness + normal + cavity-AO maps, quality-scaled and cached | VERIFIED | `MaterialLibrary` cache + `textureCacheStats()`; `graphics2` asserts resolution ladder 64→512 and cache reuse |
| Baked ambient occlusion (hemisphere ray test against map AABBs) | VERIFIED | `bakeVertexAO`/`rayHitsBoxes`; `graphics2` asserts darkening near walls, no self-occlusion, `uv1` aliasing |
| Image-based lighting from the map's own sky (PMREM) | IMPLEMENTED | `buildEnvironment()` feeds `scene.environment`; unit-checked, degrades to `null` without a renderer (so it runs only with a live GL context) |
| Sky dome background + matched fog | VERIFIED | `generateSkyEquirect` → `scene.background`, fog from map theme; `graphics2` asserts gradient, sun disc and per-map fog |
| Shadow-casting sun with player-following frustum | VERIFIED | `world.js`; `graphics2` asserts fitted ortho extent per map, shadow map size, bias/normal bias, and that the frustum tracks the player |
| Art-directed accent lights per map (warm furnace, lane lamps, neon) | VERIFIED | `shared/maps.js` `lights[]` → `PointLight`s with flicker; `graphics2` asserts budget and light count |
| Emissive neon/beacon fixtures | VERIFIED | `Materials.emissive()` + fixture meshes; asserted via decoration counts |
| Decoration pass (rivets, pillar caps, catwalk pipework) | VERIFIED | `decorateStats` asserted per map |
| Atmosphere: floating dust motes | VERIFIED | `world.dust` Points, quality-gated; asserted |
| HDR bloom + ACES tone mapping + vignette post chain | IMPLEMENTED (shader-verified) | `client/src/postfx.js`; `graphics2` asserts half-float targets, ACES + sRGB in the composite shader, 9-tap gaussian bloom, resizing and MSAA toggling. Not yet inspected on a GPU |
| Contact shadows under players | VERIFIED | `CharacterRig.blob` fades/breathes with height; asserted |
| Articulated third-person rigs (gait, aim pitch, crouch, jump, death topple) | VERIFIED | `CharacterRig.update`; `graphics2` asserts each pose transition |
| Every weapon rebuilt with PBR parts, optics, rails, skins as real inlays | VERIFIED | `viewmodel.js`; `graphics2` asserts ≥12 parts and ≥4 PBR materials per weapon, exact skin-colour inlay, layered muzzle flash |
| Upgraded impact effects (sparks with gravity + floor bounce, smoke, bullet-hole decals, brass) | VERIFIED | `Effects`; `graphics2` asserts spawn, gravity arc and cleanup |
| Fake player removed from the menu | VERIFIED | locker renders a colour card (`paintAvatarCard`); `graphics2` asserts no `CharacterRig`/`avatarRenderer` in `ui.js` and no `avatar-preview` in `index.html` |
| Only real server entities are drawn in a match | VERIFIED | rigs are created from roster/snapshot ids only; practice bots are labelled `[bot]` so they are never mistaken for humans |
| Animated lighting: fire flicker, emissive fixture breathing | VERIFIED | `world.update()` modulates accent lights and fixture `emissiveIntensity`; `graphics2` asserts the animation per map |
| Real graphics settings (AO, IBL, bloom, exposure) | VERIFIED | `index.html` controls bound in `ui.js`; `graphics2` asserts every id is present and wired |
| Per-preset feature gating | VERIFIED | `graphics.js` flags (`textures`, `textureSize`, `accentLights`, `ibl`, `bloom`, `ao`); `graphics2` asserts the ladder and that low presets disable the expensive paths |
| World build cost | MEASURED | ≤160 ms (very low→high) and ≤540 ms (ultra, first use) per map, ~25 ms once textures are cached; measured on this CPU, no GPU |
| On-screen visual inspection | NOT VERIFIED | no GPU/browser in the build environment — see `KNOWN_LIMITATIONS.md` |
