# FRAGLINE — Architecture

FRAGLINE is a browser-based competitive FPS. A Three.js client renders and
predicts locally; a Node.js WebSocket server is the single source of truth for
damage, ammunition, scoring, progression and currency.

```
Browser client (Three.js)                      Node server (ws)
┌──────────────────────────────┐   JSON msgs  ┌────────────────────────────┐
│ main.js  orchestrator        │◀────────────▶│ index.js  rooms + tick loop│
│  ├ player.js   movement/cam  │              │  ├ combat validation       │
│  ├ animator.js weapon states │              │  ├ matchmaking + map vote  │
│  ├ viewmodel.js 3D models    │              │  ├ bots                    │
│  ├ materials.js  PBR + IBL   │              │  ├ progression.js          │
│  ├ postfx.js     bloom/ACES  │              │  ├ combat + room tick      │
│  ├ world.js  maps/rigs/FX    │              │  └ db.js  persistence      │
│  ├ hud.js    combat feedback │              └────────────────────────────┘
│  ├ ui.js     menus/arsenal   │
│  ├ audio.js  procedural SFX  │                     shared/ (both sides)
│  ├ net.js    transport       │                     ├ weapons.js  stats
│  └ devtools.js diagnostics   │                     ├ maps.js     geometry
└──────────────────────────────┘                     └ physics.js  collision
```

## Authority model

| Data | Owner | Notes |
|---|---|---|
| Player position | client, sanity-checked | server rejects steps > `sprintSpeed*0.12+1.2` per 50 ms tick (anti-teleport) |
| Aim direction | client | server requires the shot vector within ~30° of reported aim (`dot > 0.86`) |
| Damage, headshots, spread | **server** | client sends a direction only; server re-rolls pellets |
| Ammo, reload timing | **server** | fire-rate and reload gating enforced server-side |
| Score, match result | **server** | clients receive `state` snapshots, never compute outcomes |
| XP, credits, achievements, challenges | **server** | `progression.js` evaluates after each match |
| Inventory / purchases | **server** | price validated from `shared/weapons.js`, never from the client |
| Settings, keybinds, cosmetics | client-owned, mirrored to server | cosmetic only, cannot affect simulation |

## Message flow (a typical match)

1. `guest` / `auth` → `authOk` (profile, challenges, achievements, `dev` flag).
2. `queue` → `queueStatus`; matchmaking loop re-evaluates every second.
3. Queue fills (or fill window expires, bots top up) → `mapVote` with 3 options.
4. `voteMap` → `mapVoteUpdate` per vote → majority wins → `matchStart` + `roster`.
5. Client `input` (20 Hz) / `shoot` / `reload` / `switch`.
6. Server broadcasts `state` snapshots at 20 Hz (positions, hp, score, timer).
7. Server replies `ammo`, `hit`, `hurt`, `kill`, `dryfire`, `respawn`.
8. Win condition → `matchEnd` (results, rewards) + fresh `profile`.

## Rendering pipeline (phase 22)

```
map data (shared/maps.js)                per-frame
  boxes[] + lights[] + sky/fog     ┌──────────────────────────────────────┐
        │                          │ world.update(dt, playerPos)          │
        ▼                          │   sun follows the player (1 shadow)  │
  materials.js                     │   accent light flicker              │
  ├ generateSurface() × 12  ──▶ shared texture cache (kind:seed:size)     │
  ├ MaterialLibrary.get()   ──▶ MeshStandardMaterial (albedo/orm/normal)  │
  ├ bakeVertexAO()          ──▶ vertex colours + uv1 alias                │
  └ buildEnvironment()      ──▶ PMREM → scene.environment                 │
        │                          │                                      │
        ▼                          ▼                                      │
  world.js buildWorld()  ──▶ group: ground, boxes, props, dust, lights    │
                                                                          │
  camera + viewmodel.js ──▶ scene ──▶ postfx.js ──▶ canvas                │
                                      ├ sceneRT (half float, MSAA)        │
                                      ├ bright pass (threshold + knee)    │
                                      ├ 2× separable gaussian (half res)  │
                                      └ composite: bloom + ACES + sRGB    │
                                        + vignette (bloom presets only)   │
```

* **Materials** — `MaterialLibrary` generates tileable albedo/ORM/normal sets
  from value-noise fields, packs AO/roughness/metalness into one ORM texture,
  and caches both textures (module level, shared across matches) and materials
  (per recipe+options). Resolution follows the preset: 64 px on Very Low up to
  512 px for ground surfaces on Ultra; small props get half, weapon materials a
  quarter.
* **Ambient occlusion** — `bakeVertexAO` fires a cosine-weighted ray fan from
  every vertex against the map's collision boxes (the box owning the mesh is
  excluded) and writes the result into vertex colours, which multiply the
  albedo. Real contact darkening in corners, no per-frame cost.
* **Lighting** — one shadow-casting directional sun whose ortho frustum is
  re-centred on the player every frame (so shadow texels stay small), a
  hemisphere light for sky/ground bounce, a small ambient lift, and up to five
  art-directed point lights per map with optional fire flicker.
* **Post processing** — `postfx.js` is self-contained (no `three/examples`
  imports) so it works against the vendored build: HDR target → bright pass →
  two gaussian iterations → composite with ACES tone mapping, exposure and
  vignette. Tone mapping lives in exactly one place: the composite shader when
  bloom is on, the renderer when it is off.
* **Quality gating** — every expensive path is a flag in `graphics.js`
  (`shadows`, `shadowMapSize`, `textures`, `textureSize`, `accentLights`, `ibl`,
  `bloom`, `ao`, `particles`, `antialias`). Changing a preset rebuilds the world
  visuals and reconfigures post processing without touching the match state.

## Client subsystems

- **player.js** — acceleration/deceleration, sprint, crouch, slide, air control,
  step-up, per-state camera FOV, bob, lean, landing dip, recoil recovery. All
  integration is delta-time based, so behaviour is frame-rate independent.
- **animator.js** — priority-based state machine (`idle`, `equip`, `unequip`,
  `shoot`, `melee`, `reload`, `inspect`, `sprint`, `adsIdle`, `adsIn`). Each
  state declares priority + duration; conflicting states are refused rather
  than layered. Transitions blend from the previous pose; recoil, sway,
  breathing and bob are additive layers on top.
- **viewmodel.js** — procedural weapon geometry per weapon (7 kits), muzzle
  flash sprites; no external art assets.
- **world.js** — builds map geometry from `shared/maps.js`, articulated
  character rigs (procedural locomotion, aim pitch, death), tracer/impact FX.
- **hud.js** — crosshair (customisable), hitmarkers, kill feed, score/timer,
  HP/ammo, damage vignette, banners, respawn overlay.
- **ui.js** — login, navigation, mode select, queue, party, private matches,
  map vote overlay, arsenal (3D preview + stats + skins), locker, shop, friends,
  profile, statistics, leaderboard, settings (graphics/audio/controls/gameplay).
- **audio.js** — everything is synthesised with WebAudio: per-weapon shots,
  reloads, footsteps, jumps, landings, hits, UI clicks, menu music. Four buses
  (master/sfx/music/ui) so volume settings are independent.
- **devtools.js** — F3 overlay (frame pacing, draw calls, network counters,
  animation state, player state). Only enabled when the server marks the
  account as a developer.

### Platform layer (client)

These modules are what turn the client into an installable app. They wrap the
game rather than being imported by it, except for `input.js`.

- **platform.js** — platform/shell/form-factor/hardware-tier detection, safe
  insets, input-scheme choice, `html[data-*]` hooks for CSS.
- **graphics.js** — five quality presets, `recommendPreset`/`resolvePreset`,
  `DynamicResolution` (render-scale governor), battery-mode caps.
- **input.js** — one manager merging keyboard/mouse, gamepad and touch into a
  single `move`/`fire`/`look` state, with per-source timestamps so the active
  scheme can change mid-session. `applyTo(player)` writes `analogMove`,
  `virtual.*` and `adsHeld`.
- **touch.js** — virtual stick, look-drag surface, action buttons and the
  drag/resize layout editor; layout persists as fractions of the viewport.
- **boot.js** — weighted startup steps (display → graphics → data → audio →
  network → account → ready) driving one progress bar, with a connect timeout,
  retry and an editable server address.
- **net.js** — WebSocket transport, server-URL resolution
  (injected config → `?server=` → saved → same origin), reconnect with
  exponential backoff, and a `state` machine (`idle|connecting|open|
  reconnecting|failed|closed`).
- **lifecycle.js** — suspend/resume from visibility, blur, pagehide, network
  and audio-session events, plus native events forwarded by the mobile shells.
- **updates.js** — `/api/version` polling (30 min cache), version comparison,
  banner deferred while a match is live.

`main.js` composes all of it: it owns the renderer, the loop, the pause menu
and the banners, and it is the only place that talks to the DOM shell.

### Shells

- **desktop/launcher.mjs** — starts the server in-process, resolves the player
  data directory, opens the application window at `/launch` through the
  window-host ladder (`desktop/window-host.mjs`: Electron shell → Chromium app
  window → default browser), holds a health-verified single-instance lock, and
  shuts the server down when the window closes.
- **desktop/electron/main.cjs** — the Electron application shell: single
  instance, sandboxed window with no node integration, a loopback-only URL
  allow-list (`desktop/electron/url-guard.cjs`), external links handed to the
  OS browser, and a standalone mode that boots the launcher itself.
- **desktop/web/launcher.{html,css,js}** — the pre-game screen: live server
  status, account name, server address, release notes, hardware compatibility
  report, cache repair and settings reset.
- **mobile/** — Capacitor projects (Android + iOS) that bundle `client/` as
  their web assets; `scripts/build-mobile.mjs` assembles the bundle and injects
  `window.fraglineConfig` (native flag + saved server address).

## Server subsystems

- **Room** — owns players, score, timer, spawn rotation, enemies-of logic.
- **Combat** — `handleShoot` validates rate, reload state, vectors, aim
  alignment; raycasts the world then every enemy; applies distance falloff,
  headshot multipliers, pellets; awards score; checks win condition.
- **Bots** — waypoint roaming with enemy hunting, skill-scaled aim error,
  burst fire, strafing, reloading. Bots fill queues and private matches.
- **Matchmaking** — per-mode queues, 6 s fill window, party cohesion, map vote
  phase, then bot top-up.
- **progression.js** — achievements (8), daily challenges (deterministic per
  UTC day, 3 per day), XP curve, credit rewards, match history. Practice mode
  is explicitly excluded.
- **db.js** — JSON file store, debounced writes, scrypt password hashing,
  guest accounts, 3 loadout presets, skins, friends, transactions.

## Playing with friends

Three layers, all server-authoritative:

1. **Presence.** The client asks `friendsStatus`; the server replies with one row
   per friend — `online`, a human `status` string ("in the menu", "in a private
   match — Spire"), the friend's `privateCode` / `partyCode` and a `canJoin`
   flag. It is polled when the friends or play page opens and whenever the
   profile changes, so the list follows the world without a push channel.
2. **Invites.** `invite { to, kind }` resolves a join code — the sender's private
   match if one is running, otherwise their party — and pushes `invited` to the
   target (`from`, `kind`, `code`, `mode`, `map`) plus `inviteSent` back to the
   sender. Guards: the target must be a friend, must be online, and invites are
   throttled to one per 1.5 s. A party joining also toasts the existing members.
3. **Join codes and links.** The same codes power `joinPrivate` / `partyJoin`.
   The UI turns them into links (`?join=CODE`, `?party=CODE`) that `main.js`
   consumes once after login and strips from the URL.

Tests: `test/friends.mjs` (presence, party invite/join/leave, private-match
invite, throttling, permission guards) plus static wiring checks that the DOM,
`ui.js`, `main.js` and the service worker still agree with each other.

## Adding a map

Append a new object to `MAP_LIST` in `shared/maps.js` with `boxes`, `spawns.A`,
`spawns.B`, `spawns.FFA`, `waypoints`, and a lighting theme. No other code
changes are required — map voting, bot navigation, collision and rendering all
read from that data. `npm test` validates every map automatically.

## Adding a weapon

Add an entry to `WEAPONS` in `shared/weapons.js` (damage, falloff, fire rate,
pellets, spread, recoil, reload timings, animation personality, skin colours).
Add a matching procedural kit in `client/src/viewmodel.js` and a sound voice in
`client/src/audio.js`. Combat, ammo, HUD and server validation pick it up from
the shared config.
