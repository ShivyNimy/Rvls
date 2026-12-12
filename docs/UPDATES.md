# FRAGLINE — updates

## Release notes — 1.2.7

### The leaderboard now only lists players who have played

The board sorted *every* account by level, so any account that had signed in
once — including the dozens of throwaway accounts the test and bot probes left
behind on the dev server — showed up as a level-1 row with 0 kills. On screen
that is indistinguishable from a fake player, which is exactly what it looked
like.

* `DB.leaderboard()` filters to `stats.matches > 0` before sorting, so a name
  only appears once a match has actually been finished.
* `scripts/purge-test-accounts.mjs` learned the names the recent probes used
  (`Team2v2*`, `Team3v3*`, `TeamBot1v1*`, `PB1v1*`, `Bot*`, `NoStats*`,
  `Stats*`, `Cred*`, `Probe*`) and exports its matcher so it can be tested.
  Its main body is now guarded, so importing it no longer rewrites anything.
* The dev databases were cleaned with it: 46 rows removed from the launcher
  database (8 real accounts kept), 254 from `server/data`. Backups are written
  next to the JSON before anything is removed.
* `test/leaderboard.mjs` (new) asserts the board skips zero-match accounts,
  keeps real players, sorts and caps correctly, and that the cleanup script
  removes test rows while keeping real ones.

## Release notes — 1.2.6

### The download site

A standalone website now lives in `site/`. It is plain HTML, CSS and one small
script — no bundler, no fonts or assets from anybody else's server — and it
sells nothing, because there is nothing to sell.

```bash
node scripts/build-site.mjs     # copy dist/ builds + renders, write downloads.json
node scripts/serve-site.mjs     # http://localhost:4000
```

* `scripts/build-site.mjs` reads `dist/build-summary.json` (what
  `scripts/build-all.mjs` actually produced), copies those files into
  `site/downloads/`, hashes each one and writes `site/downloads.json`. The page
  renders its cards **from that manifest**, so a button can only exist if the
  file exists, with the size and sha256 of the bytes on disk.
* `scripts/serve-site.mjs` is a small static server: correct MIME types,
  `Content-Disposition: attachment`, `HEAD`, and HTTP range requests so a 92 MB
  installer can resume.
* The page states the real run instructions per platform: SmartScreen
  *More info → Run anyway* on Windows, `apt install ./…deb` on Linux, Gatekeeper
  on macOS, plus the launcher flags (`--no-window`, `--port`, `--selftest`,
  `--version`).
* `site/vercel.json` is included so the folder can be deployed as a static site
  as-is. `site/downloads/` and `site/downloads.json` are generated and
  git-ignored, exactly like `dist/` — regenerate them before deploying.
* Verified by `test/site.mjs`: every manifest entry is checked against the file
  on disk (size and sha256), the page is checked for external requests, and the
  server is driven over real HTTP (200 / 206 / 404 / 405, traversal attempts).

### Credits: practice now pays

Bot matches used to pay nothing at all. That left a player who only plays bots
with a 500-credit starting balance and no way to grow it, so the 500 and 650
skins were unreachable without an online match.

* `applyMatchResult` now settles practice matches instead of returning early:
  `credits = min(150, 5 + kills·5 + (won ? 20 : 5))`.
* Ranked rewards are unchanged and still better: `min(300, 15 + kills·9 +
  (won ? 40 : 10))`, daily +250, level-up `150 × new level`, achievements
  50–600, challenges 100–200.
* Practice still never touches wins, losses, kills, deaths, XP, achievements,
  challenges or the leaderboard — `test/credits.mjs` asserts every one of those.

## Release notes — 1.2.5

### Play 1v1 / 2v2 / 3v3 against bots
The play page has a **Play against bots** panel: pick a team size (1v1, 2v2 or
3v3), a difficulty (Recruit, Veteran, Elite) and press Start. The match begins
immediately — no queue, no map vote, bots filling both teams around you — on
the map chosen in the map row.

* `playBots {mode, difficulty, map}` on the server; `startMatch` grew an options
  argument (`difficulty`, `unranked`).
* Difficulty is real: it sets bot skill, reaction time and how hard they push
  (`BOT_DIFFICULTY`: recruit 0.34 / veteran 0.62 / elite 0.88, reaction 320 /
  190 / 110 ms).
* **These matches are unranked on purpose.** Bots never touch your wins, kills
  or XP — the end screen says `UNRANKED MATCH — WIN/LOSS` and the results table
  still shows the scoreboard. Farming bots must not move anybody up the
  leaderboard. *(1.2.6: practice does pay credits, at a reduced rate — see
  below.)*
* The queue panel now says what it always did: bots fill empty slots after a
  few seconds, so a match always starts.

### Bots actually fight now
Measured, not guessed: with instrumentation on the server, bots were *thinking*
70 times per five seconds, had two enemies each, and fired **zero** shots — the
line-of-sight check rejected every target. Two causes:

* Bot navigation picked the nearest waypoint to the enemy, which put two bots on
  opposite faces of the same container, a metre apart, with a wall between them.
  Waypoints are now scored by whether they can *see* the enemy (a raycast from
  the waypoint to the target), so bots route around cover instead of into it.
* Walking into a wall ground them to a halt. A blocked step now flips the strafe
  and re-routes sideways.
* Aim error was a fixed 11–19° regardless of range, and bursts were long. At
  close quarters that was a miss machine; error now scales down to 0.8–3° by
  skill, bursts are shorter and follow-ups come sooner.

Result on the same 20 s Foundry FFA: 0 shots / 0 kills → **45 shots, 26 hits,
2 kills**, and the `bots` suite went from 1–2 combat events to 24.

### Graphics
* **Ultra is the default on a capable desktop** (High on mid, Medium on low;
  phones stay conservative). Ultra now also asks for a wider shadow penumbra
  and a slightly stronger filmic grade (`shadowRadius`, `exposure`, `vignette`),
  and `applyGraphics()` reads `preset.exposure` / `preset.vignette` instead of
  hard-coding them.
* **Sky rework.** The "clouds" were a single sine ring wrapped around the dome,
  which read as regular squiggles. They are now a seamless 2D value-noise field
  laid out in angle/elevation space, tinted by the sun. Foundry and Spire also
  got their near-black zeniths lifted, so the sky is a sky instead of a void
  (`docs/images/sky-preview.png` renders all three directly from the generator).
* **Sand no longer glitters.** The ground recipe was dominated by per-texel
  noise, which at 10 m tiling turned into a salt flat. Grain is now clustered
  and low-amplitude, with dunes and wind ripples carrying the large-scale look.

## Previous release — 1.2.4

* **The weapon was a black silhouette.** On a dusk map the first-person model
  had no light of its own: the sun was behind it, so every surface collapsed to
  near-black and the gun read as a cut-out with two sticks poking out. Every
  view-model material now carries a self-lit floor (`emissive = albedo × 0.34`)
  and a lifted albedo palette, so map lighting only decides the *shading* — the
  silhouette, the material separation and the gloves stay readable everywhere.
  Rubber detail (grip texture, ports, vents) moved from 0.09 to 0.17 albedo;
  the whole palette moved up about a stop.
* **Real arms instead of sticks.** The old cuff was a flared cone pointing at
  the lens — end-on it read as a lampshade. Arms are now straight wrist-thick
  sleeves that leave the bottom of the frame, with the glove sitting on the
  weapon above them. The VK-7's stock is a solid buffer tube with a comb and
  butt pad instead of a 14 mm rod.
* **New hip poses.** All seven weapons are presented slightly more to the side
  and a little further from the lens, so the stock no longer fills the corner
  of the screen and the arms can leave the frame cleanly.
* **Verification.** `scripts/render-previews.mjs` can now render with the
  *game's* light rig (`firstperson-night-preview.png`) instead of studio light,
  and `--solo <weapon>` writes a 1440×810 close-up for reviewing hands.
* **No more fake players on the leaderboard.** The test suites were talking to
  whatever server was on :3000 — during a dev session, the *player* database —
  so hundreds of throwaway accounts (Flow2291, Prog2291, VoteA2291 …) showed up
  in the rankings and in friend search. `test/run-all.mjs` now always starts its
  own server on :3123 with a temporary data directory, and
  `scripts/purge-test-accounts.mjs` cleans what already leaked (dry run by
  default, `--apply` to write, with a timestamped backup).

## Previous release — 1.2.3

* **Fixed: you could not type the letter `r`.** The game's key bindings listen
  on the whole document, and `r` is bound to reload, so every `r` typed into the
  username/password fields fired a reload *and* called `preventDefault()` — the
  character never reached the box. The same applied to `1`, `2`, `3` (weapon
  slots), `F` (inspect), `Space` (jump) and `Ctrl` (crouch), so plenty of names
  and passwords were untypeable.
  Text fields now own the keyboard: keystrokes in an `input`, `textarea`,
  `select` or contenteditable never become game input. Browser defaults are
  only swallowed while the mouse is captured (an actual match), so `r` still
  reloads in game.
* **Fixed: focusing a field left you walking.** Held movement keys are released
  when focus moves into a text field, instead of the player running off while
  you type.
* `InputManager.enabled` is now a real, initialised flag instead of `undefined`
  that happened to read as "enabled".

## Previous release — 1.2.2

* **Fixed: "Account not found. Create one first." when creating an account.**
  The Create Account tab sent the same sign-in message as the Sign In tab, so
  the server only ever tried to *log in* — a brand-new name could never be
  registered, and the button appeared to do nothing but fail. There is now a
  real `register` path: it validates the username (3–16 letters, numbers, `_`)
  and the password (4+ characters), refuses to take over an existing name, and
  signs you straight in. Guests created with the Guest tab are untouched and
  still refuse password sign-in (so nobody can claim one).
* **No more dead end.** If you try to sign in with a name that does not exist,
  the form moves itself to Create Account, keeps what you typed, and tells you
  to pick a password. A wrong password on a real account stays on Sign In.
* The button and hint text now follow the selected tab ("Enter FRAGLINE" /
  "Create Account" / "Play as Guest"), so the form never looks like it does one
  thing while doing another.

Version 1.2.2; protocol and save data are unchanged.

## Previous release — 1.2.1

* **The weapon no longer floats.** Every weapon now has gloved hands: the
  strong hand wraps the pistol grip, the support hand holds the fore-end (or
  cups the grip on the pistols), with a cuff and wrist so the pose reads as
  held rather than hovering. The resting hip pose also gained a few degrees of
  yaw, pitch and roll, so you see the side of the receiver instead of a barrel
  pointing dead away from you.
* **Field of view means what players think it means.** The setting was fed to
  three.js as a *vertical* angle, so the default "90" was 90° vertical —
  roughly 121° horizontal, a fisheye that shrank the view model into the
  corner. It is now a horizontal field of view, converted through the aspect
  ratio (90 → ~59° vertical on 16:9). The view model was repositioned to match.
* **Choose your map.** The play page has a map row: *Any map* (the lobby votes,
  as before) or a specific map. Pick one and the match starts on it directly —
  no vote screen, no waiting. If two players pick different maps, the vote runs
  with both choices on the ballot, so nobody's pick is silently dropped. The
  private-match panel also has a map selector now instead of always using a
  random one.
* New offline preview renderer output: `docs/images/firstperson-preview.png`
  shows every weapon at the in-game hip pose through the same 90° horizontal
  field of view, which is how the framing above was checked without a browser.

Version 1.2.1; protocol and save data are unchanged.

## Previous release — 1.2.0

* **Play with friends.** The play page now has a friends hub: it lists your
  friends with live presence ("in the menu", "in a private match — Spire"), lets
  you invite any online friend in one click, and shows a "Join" button next to
  friends who are hosting a private match you can drop into. Invites arrive in a
  bar at the top of the screen (accept or dismiss, 30 s expiry) and a toast
  confirms the ones you send.
* **Shareable links.** "Copy match link" and "Copy party link" put
  `?join=CODE` / `?party=CODE` on your clipboard; opening that link logs in and
  drops straight into the match or party. The code is consumed once and stripped
  from the URL, so a reload does not rejoin.
* **Brighter, deeper scene.** The generated sky was being written to an sRGB
  texture without encoding, which made the sky *and* the image-based lighting
  about three times too dark — the root cause of metals reading as black
  silhouettes. Fixed, plus a bounced fill light opposite the sun, a brighter
  palette lift for map surfaces, a camera-mounted view light so the weapon is
  always readable, and a rebalanced default exposure (1.8).
* **Smoother animation.** Weapon animation now sub-steps long frames (up to four
  1/90 s steps) instead of jumping a whole frame's phase, each state has its own
  blend time (a shot blends in 30 ms, a reload 160 ms), and remote players turn
  along the shortest path with damping instead of snapping. Walk cycles use an
  eased gait amplitude, so starting and stopping a run no longer pops.
* **You get new builds immediately.** The service worker was cache-first for
  application code, which is why an older client could keep rendering an old
  scene after an update. It is now network-first for HTML/JS/CSS (cache only as
  an offline fallback) and reloads the page when a new worker takes over — unless
  you are mid-match, in which case it waits and tells you.

* **A real Windows .exe.** `FRAGLINE-1.2.0-windows-x64.exe` is a single 92 MiB
  file: a genuine `node.exe` with the whole game injected by Node's SEA
  generator. Double-click, no Node install, no setup wizard, no loose files —
  it unpacks itself to `%LOCALAPPDATA%` on first run and opens the app window.
  It is unsigned, so SmartScreen will ask once.

Version 1.2.0; protocol and save data are unchanged.

## Previous release — 1.1.0 (renderer rewrite, phase 22)

Shipped on the same `1.1.0` data version; no protocol or save changes.

* **Real materials.** Every surface in the game is generated at load from noise
  fields: albedo, roughness/metalness (ORM) and normal maps, with contact
  ambient occlusion baked into the geometry. Metals, painted steel, containers,
  timber, asphalt, grating, concrete, tile and sand all behave differently.
* **Real lighting.** The sky is generated per map and pre-filtered into an
  environment map, so metals reflect the level's own sky. One shadow-casting
  sun follows the player for crisp contact shadows, and each map has its own
  accent lights (foundry fire, lane lamps, neon lanes, spire beacon) with fire
  flicker.
* **Post processing on High/Ultra.** HDR bloom on emissive and bright
  highlights, ACES tone mapping with an exposure control, and a soft vignette.
* **Every weapon rebuilt.** All seven models now have anodised receivers,
  gunmetal barrels and bolts, polymer furniture, glass optics, skin inlays and
  layered muzzle flash with light spill.
* **Atmosphere and effects.** Drifting dust, sparks that bounce off the floor,
  bullet-hole decals, drifting smoke and ejected brass.
* **The fake player is gone.** The locker no longer renders a stand-in soldier;
  players are only drawn when the server actually has a player in the match, and
  practice bots are labelled `[bot]` so they are never mistaken for humans.

## How the client learns about a new version

1. `GET /api/version` returns `{ version, protocol, minClient, channel, notes,
   updatedAt }` from `shared/app-info.js`.
2. `client/src/updates.js` compares it with the running `APP_VERSION` using
   `compareVersions()` (numeric, segment-wise; `1.2.0 < 1.10.0`).
3. Only a **strictly newer** version produces a banner. Results are cached for
   30 minutes, so a busy server is not polled.
4. **A live match is never interrupted.** While `getInMatch()` is true the
   banner is suppressed; the update is remembered and shown on the results
   screen (`updates.refreshAfterMatch()`).

The banner shows the version and up to three highlights, offers *Reload* and
*Dismiss*, and dismissing hides it for the session.

## How each platform actually updates

| Platform | Mechanism | In-game banner |
| --- | --- | --- |
| Browser / PWA | service worker (`client/sw.js`) serves the cached shell, fetches fresh files in the background, and `skipWaiting` on demand | yes, plus the browser's own update prompt |
| Linux `.deb` | `apt`/`dpkg` from your package source — install the newer `.deb` over the old one | yes |
| Linux portable | download the newer archive and unpack it | yes |
| Windows | run `install.ps1` from the newer zip; it replaces the program files | yes |
| macOS | replace `FRAGLINE.app` | yes |
| Android / iOS shell | OS store update where published; the bundled web assets ship inside the app | suppressed (`fraglineConfig.native` skips the service worker) |

**Player data is never touched by an update.** Accounts, XP, currency,
inventory and match history live in the server's `db.json`, which is outside
every package directory and outside the app bundle. Updating replaces program
files only. The launcher migrates an older in-repo database into the user data
directory once, if one exists.

## Recovery when an update goes wrong

* **Launcher screen → Maintenance → Clear cached files** — deletes service
  worker caches and unregisters the worker, then reloads the current build.
* **Launcher screen → Maintenance → Reset settings** — restores graphics,
  audio, control and touch-layout defaults. Progress and inventory are
  server-side and untouched.
* **Rollback on Linux** — install the previous `.deb` (`apt install
  ./fragline_1.0.0_amd64.deb`); on portable builds, unpack the older archive
  next to the new one.
* **Protocol mismatch** — if the server reports a different `protocol` than the
  client, the boot screen explains it instead of hanging, and the launcher logs
  the mismatch at startup.

## Release process this repo expects

1. Bump `APP_VERSION` (and `PROTOCOL_VERSION` / `DATA_VERSION` if needed) in
   `shared/app-info.js`, and prepend an entry to `RELEASE_NOTES`.
2. `npm test` — the `package` suite fails if `package.json` disagrees with
   `shared/app-info.js`.
3. `npm run package` — writes `dist/` plus `dist/build-summary.json` with the
   sha256 of every artifact.
4. Publish the artifacts, keep the report with them, and point players at
   `docs/INSTALL.md`.

## Verified vs. not verified

Verified in this environment: version comparison, 30-minute cache, banner
suppression during a match, `/api/version` contents, service worker cache
versioning, cache clearing, settings reset, launcher log records.

Not verified here: an actual browser performing a live service-worker swap
(no browser is available), `apt` upgrading a real installation (no root), and
app-store update flows for Android/iOS (no toolchains). These follow the
platforms' documented mechanisms; no bespoke updater pretends to replace them.
