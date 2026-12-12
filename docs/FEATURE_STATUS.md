# FRAGLINE — Feature status

Statuses: **NOT STARTED** · **IN DEVELOPMENT** · **IMPLEMENTED** · **TESTING** ·
**VERIFIED** · **NEEDS IMPROVEMENT**

> **Verification method.** "VERIFIED" means an automated test in `test/`
> exercises the behaviour and passes. Suites: `static`, `physics`, `maps`,
> `client-ui`, `e2e`, `voting`, `private`, `loadouts`, `progression`,
> `matchflow`, `bots`, `security` (`npm test`).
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
| Party system | IMPLEMENTED | party cohesion in matchmaking; not covered by a test → TESTING |
| Private matches with codes | VERIFIED | `private` suite (create, join, full, invalid) |
| Latency handling | IMPLEMENTED | snapshot interpolation + client prediction; needs real-network test |
| Reconnection | NOT STARTED | disconnect drops the player from the room |
| Friend invites to matches | NOT STARTED | friends list only |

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
| scrypt password hashing, salted | VERIFIED | `server/db.js`; password login refused on guest accounts |
| No client-trusted balances/results | VERIFIED | `security` suite |
| Anti-teleport | VERIFIED | `security` suite |
| Dev tools gated server-side | VERIFIED | `security` suite (denied for normal users, allowed for allowlist) |
| Rate limiting on auth/chat | NOT STARTED | no throttling yet |
| Report / privacy controls | NOT STARTED | not implemented |

## Immediate next steps (priority order)
1. **Play it in a browser** (`npm start`, open port 3000) and tune movement,
   camera and animation timing — the only way to close every TESTING row.
2. Cross-browser/resolution pass; record frame times.
3. Reconnection + disconnect handling.
4. Emotes and cosmetic accessories.
5. Party-based friend invites; confirmation dialogs; auth rate limiting.
