# FRAGLINE

A competitive, browser-based first-person shooter with an authoritative Node.js
server. Original branding, original maps, original weapon models and fully
synthesised audio — no third-party game assets, no copied code.

```
npm install
npm start            # http://localhost:3000
npm test             # 12 automated suites (client + server)
```

Requires Node 18+. The server hosts the client and the WebSocket match service
on the same port, so there is nothing else to configure.

## What it is

- **Movement-first gunplay** — acceleration-based strafing, sprint with weapon
  lower, crouch, slide, air control, step-up and landing dip, all frame-rate
  independent.
- **Centralised animation state machine** — one controller owns priority,
  interruption, blending and timing for every weapon state (idle, equip,
  unequip, fire, melee, reload, inspect, sprint, ADS), with additive recoil,
  sway, breathing and bob layers. Each weapon has its own timings and recoil
  personality rather than a shared animation reused everywhere.
- **7 weapons** across 6 categories: VK-7 carbine, Wasp-9 SMG, Mule-12 shotgun,
  Longbow .50 sniper, P9 sidearm, Hornet M9 machine pistol, combat knife.
- **3 original maps** — Foundry (industrial), Dusk Yards (desert), Spire
  (vertical three-lane arena) — with map voting before every match.
- **7 modes** — 1v1, 2v2, 3v3, 4v4, Free For All, Team Deathmatch, Practice.
- **Private matches** with shareable 4-character codes.
- **Progression** — XP/levels, achievements, deterministic daily challenges,
  match history, leaderboards; practice mode affects nothing.
- **Economy** — server-validated credits, weapon skins, transaction history.
- **Full settings** — sensitivity, ADS sensitivity, FOV, invert Y, crosshair
  colour/size/gap, HUD scale and toggles, quality presets, render scale, frame
  cap, fullscreen, four independent audio buses, rebindable keys.

## Architecture in one line

The client predicts and renders; the server decides damage, ammo, score,
rewards and currency. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the
authority table, message flow and extension guides.

## Honest status

Every feature is tracked in [`docs/FEATURE_STATUS.md`](docs/FEATURE_STATUS.md)
with one of NOT STARTED / IN DEVELOPMENT / IMPLEMENTED / TESTING / VERIFIED.

Automated coverage is real: 12 suites cover collision, raycasts, the animation
state machine, map validation, DOM/UI wiring in jsdom, auth, matchmaking, map
voting, private matches, loadouts, progression rewards, a full match to its
victory condition, bot navigation on every map, and server-authority abuse
(teleports, forged balances, malformed payloads, dev-tool access).

**Not yet verified:** on-screen feel. No browser was available in the build
environment, so camera comfort, animation polish and audio mix still need a
real play session. Those items are marked TESTING, not VERIFIED.

## Controls (default)

`WASD` move · `Shift` sprint · `Space` jump · `C` crouch/slide · `LMB` fire ·
`RMB` aim · `R` reload · `F` inspect · `1/2/3` primary/secondary/melee ·
`Esc` release mouse · `F3` diagnostics (developer accounts only).

## Developer access

Set `FRAGLINE_DEV_USERS=name1,name2` on the server. Those accounts receive the
`dev` flag and can open the F3 diagnostics overlay and request server metrics;
nobody else can. `FRAGLINE_VOTE_MS` shortens the map-vote window for testing.
