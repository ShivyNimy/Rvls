# FRAGLINE

A competitive first-person shooter with an authoritative Node.js server, shipped
as **one installable app** for desktop, phones and tablets — not a website.
Original branding, original maps, original weapon models and fully synthesised
audio; no third-party game assets, no copied code.

```
npm install
npm start            # http://localhost:3000  (server + client)
npm run package      # build every artifact this machine can produce -> dist/
npm test             # 20 automated suites, ~865 checks
```

Requires Node 20+. The server hosts the client and the WebSocket match service
on the same port. One project, one codebase; the platform layer (launcher,
window, PWA, mobile shells) wraps the same client — see
[`docs/PLATFORM_SUPPORT.md`](docs/PLATFORM_SUPPORT.md).

## Get it from the download site

`site/` is a standalone download page for this repository — the same thing the
installers are, in the browser: version, size and sha256 of every build, and
what to click on each platform.

```bash
npm run site:build     # copy dist/ builds + preview renders, write site/downloads.json
npm run site           # http://localhost:4000
```

`scripts/build-site.mjs` reads `dist/build-summary.json`, so the page can only
list files that were actually built; `scripts/serve-site.mjs` is a small static
server (range requests included, so a 92 MB download can resume). Deploying it is
a static upload — `site/vercel.json` is ready; regenerate the downloads first,
because `site/downloads/` is generated and git-ignored.

## Install it

| You have | Use |
| --- | --- |
| Ubuntu / Debian / Mint | `dist/FRAGLINE-1.1.0-linux-x64.deb` → `apt install ./…` then run `fragline` |
| Any Linux | portable `.tar.gz` / `.zip` → `./bin/fragline` |
| Windows 10/11 | `.zip` → right-click `install.ps1` → Run with PowerShell |
| macOS 11+ | `FRAGLINE.app` from the `.zip` (unsigned — see the docs) |
| Android / iPhone / iPad | open the server URL → *Install app* / *Add to Home Screen* |

Details, including Steam Deck and Chromebook, are in
[`docs/INSTALL.md`](docs/INSTALL.md); building is in
[`docs/BUILD.md`](docs/BUILD.md).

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
- **One app, many devices** — a native launcher (server bootstrap + chrome-free
  app window), an installable PWA with offline app shell, and Capacitor shells
  for Android/iOS that wrap the identical client.
- **Universal input** — keyboard/mouse, controller and touch are merged in one
  manager with per-source state; the scheme is auto-detected and can be pinned.
  Touch controls are repositionable and resizable from an in-game editor.
- **Adaptive graphics** — five presets (Very Low → Ultra), hardware tier
  detection, dynamic resolution tied to a target frame rate, a battery mode,
  and a frame-rate cap.
- **Lifecycle-aware** — suspend/resume on minimise, background and rotation,
  audio-interruption handling, automatic reconnect with backoff, and a startup
  sequence with weighted progress, a connect timeout and a retry path.

## Architecture in one line

The client predicts and renders; the server decides damage, ammo, score,
rewards and currency. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the
authority table, message flow and extension guides.

## Honest status

Every feature is tracked in [`docs/FEATURE_STATUS.md`](docs/FEATURE_STATUS.md)
with one of NOT STARTED / IN DEVELOPMENT / IMPLEMENTED / TESTING / VERIFIED.

Automated coverage is real: **15 suites / 595 checks** cover collision,
raycasts, the animation state machine, map validation, DOM/UI wiring in jsdom,
platform detection, graphics presets and dynamic resolution, merged input,
touch layout persistence, auth, matchmaking, map voting, private matches,
loadouts, progression rewards, a full match to its victory condition, bot
navigation on every map, server-authority abuse (teleports, forged balances,
malformed payloads, dev-tool access), and — end to end — the PWA manifest,
icons, service worker, launcher wiring, Linux package contents, macOS bundle
and Windows package.

**Verified in this environment:** the Linux `.deb` and portable archives build
*and run* — the packaged server serves the whole game, accepts logins and
persists accounts. The launcher starts, stops cleanly, and attaches to an
already-running instance. See [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md).

**Not verified:** on-screen feel, and execution on Windows, macOS, Android and
iOS. No GPU or browser exists here, and those platforms' toolchains are absent,
so camera comfort, animation polish and audio mix still need a real play
session, and the non-Linux packages have never been executed. Those items are
marked TESTING, not VERIFIED. Known gaps are listed in
[`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md).

## Controls (default)

`WASD` move · `Shift` sprint · `Space` jump · `C` crouch/slide · `LMB` fire ·
`RMB` aim · `R` reload · `F` inspect · `1/2/3` primary/secondary/melee ·
`Esc` release mouse · `F3` diagnostics (developer accounts only).

Controller: left stick move, right stick look, RT fire, LT aim, A jump,
B crouch, L3 sprint, X reload, Y swap. Touch: left stick, right-half drag to
look, on-screen fire/aim/jump/crouch/sprint/reload/swap — all movable and
resizable from the pause menu (*Edit touch layout*).

## Developer access

Set `FRAGLINE_DEV_USERS=name1,name2` on the server. Those accounts receive the
`dev` flag and can open the F3 diagnostics overlay and request server metrics;
nobody else can. `FRAGLINE_VOTE_MS` shortens the map-vote window for testing.
