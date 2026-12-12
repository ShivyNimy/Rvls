# FRAGLINE — known limitations

Anything here is a real, current limitation. If a line is missing, the
corresponding claim was verified (see `docs/TESTING_REPORT.md`).

## First-person arms and field of view (1.2.1)

1. **The hands have been seen only through the offline renderer.** The gloved
   hands, the cuff and the new hip presentation pose are checked numerically
   (every weapon has hands that overlap the weapon and are hand-sized — see the
   `graphics2` suite) and visually through a software rasteriser that projects
   the real view-model meshes through the same 90° horizontal field of view
   (`docs/images/firstperson-preview.png`). That catches framing and proportion
   errors, not how the lighting and smooth skinning feel in motion.
2. **The hands do not animate independently.** They are rigid children of the
   weapon model, so they follow recoil, reloads and sprints with it. There is no
   separate left-hand IK that reaches for the magazine during a reload.
3. **The field-of-view change alters the feel of the game.** FOV 90 is now a
   horizontal angle (~59° vertical on 16:9) rather than 90° vertical; the
   default was effectively a 121° horizontal fisheye before. Players who had
   tuned their FOV to compensate should set it again.

## The Windows single-file executable

1. **It has never been executed on Windows.** This build host runs Linux and has
   no Windows machine and no Wine, so `dist/FRAGLINE-1.2.0-windows-x64.exe` is
   verified structurally instead: valid x64 PE32+ image, `NODE_SEA_BLOB`
   resource byte-identical to the generated blob, embedded payload decompressed
   and checked file by file, and the *same* build path was executed on Linux
   where the single-file binary started the server and played a full match.
   A first run on real Windows is still required.
2. **It is unsigned.** Windows SmartScreen will show "Windows protected your
   PC" the first time (More info → Run anyway). Signing needs a code-signing
   certificate, which this environment does not have.
3. **First launch unpacks ~2.5 MiB.** The payload is written to
   `%LOCALAPPDATA%\FRAGLINE\app\<version>` once per version; later launches
   reuse it. Player data lives beside it in `%LOCALAPPDATA%\FRAGLINE\data`.
4. **The exe is a server, so a console window stays open.** It prints the URL
   and serves the game; closing the window stops the server. Use
   `FRAGLINE.exe --no-window` if you want to keep it running from a script.

## Updates and caching

1. **App code is fetched from the network on every load.** The service worker
   (`fragline-v1.2.0`) now uses network-first for HTML/JS/CSS and only falls back
   to the cache when the network fails (icons and the web manifest stay
   cache-first). A reload during a live match is deferred until the match ends so
   an update never interrupts a round; you get a toast instead.
2. **A stale tab can survive until it reloads.** If a tab is left open across a
   deploy it keeps running the old bundle until you reload or navigate — the
   worker cannot swap code under a running page. `controllerchange`, `reg.update()`
   on each load and a `skip-waiting` post make that reload automatic as soon as
   you return to the menu.

## Play with friends

1. **Invites need an open socket.** Invites are delivered to a connected client
   only; there is no push notification or offline inbox, so a friend who is not
   online is reported as offline instead of being queued.
2. **Invites are rate limited** to one every 1.5 s per player, to keep a spammy
   client from filling another player's screen.
3. **Share links carry the code in the query string** (`?join=CODE`,
   `?party=CODE`). The code is consumed once and stripped from the URL, so a
   reload does not rejoin. Anyone holding the link can join, exactly like the
   code itself — share it the same way you would share the code.

## Rendering (phase 22)

1. **The new renderer has never been looked at on a screen.** This build
   environment has no GPU and no browser, so bloom, IBL, PBR materials and
   shadow behaviour are verified by code-path tests and shader inspection
   (`graphics2` suite), not by eye. Textures and weapon silhouettes were
   inspected offline (the weapon models through a small software rasteriser
   written for the purpose), which catches proportion and UV errors but not
   GPU shader behaviour. A first real session is still required.
2. **Image-based lighting needs a GL context.** `buildEnvironment()` returns
   `null` when PMREM is unavailable (WebGL1 fallback, headless tests); the
   renderer then keeps the hemisphere and ambient lights, so nothing breaks but
   metals lose their sky reflections.
3. **Bloom is off below the High preset.** On Medium and lower the frame is
   rendered straight to the canvas with ACES tone mapping. Enabling the toggle
   on a low preset has no effect, by design — that is the preset, not a broken
   switch.
4. **Only one shadow-casting light.** The sun casts shadows; accent lights
   (furnace, lanes, neon) do not, to keep the frame budget. Their glow still
   lights geometry and emissive fixtures bloom.
5. **Texture generation costs a one-time hitch.** Up to ~540 ms on Ultra (first
   map of a session) and ~160 ms on High; later matches reuse the shared
   texture cache (~25 ms). It happens on the match-start transition.
6. **Surfaces are procedural, not scanned.** All maps are generated from
   noise fields at load: original work, no third-party texture assets, but they
   read as clean stylised materials rather than photogrammetry.
7. **Weapon materials are shared per skin colour.** Changing skin rebuilds the
   model from cached materials; there is no per-instance material animation
   (e.g. animated wear or heat glow on the barrel).
8. **No background texture streaming.** Surfaces are generated eagerly the
   first time a material needs them and then cached for the session; there is no
   progressive upload or async worker, so the first map of a session pays the
   generation cost up front.
9. **No screen-space reflections, no SSAO.** Ambient occlusion is baked into
   vertex colours at build time; there is no per-frame SSAO pass, and
   reflections come from the sky environment map only.

## Platform & packaging

1. **No Electron/Tauri desktop shell.** Both need a ~100 MB prebuilt binary
   from `release-assets.githubusercontent.com`, unreachable from this build
   environment. The launcher opens a Chromium *app window* instead. If no
   Chromium-family browser is installed, it falls back to the default browser
   and the window has browser chrome.
2. **No Windows `.exe` installer.** The Windows package is a zip plus
   `install.ps1` (copies, creates shortcuts, registers in *Apps & features*).
   A compiled setup needs NSIS/WiX, and a single-file exe needs a bundled
   `node.exe` (`--with-runtime` accepts one if you supply it).
3. **Windows and macOS packages are built but never executed** on those
   operating systems. Treat them as untested until someone runs them.
4. **The macOS bundle is unsigned and not notarised.** Gatekeeper warns;
   see `docs/BUILD.md` for the signing steps that require an Apple Developer ID.
5. **No AppImage, RPM binary or Flatpak bundle.** `dist/AppDir/` is complete
   for `appimagetool`, the RPM spec and Flatpak manifest are provided, but none
   of those tools exist in this environment.
6. **No APK/AAB and no IPA.** Capacitor projects are generated, populated and
   configured; a JDK + Android SDK, or macOS + Xcode + an Apple Developer
   account, are required to produce them.
7. **Packages need Node.js 20+** on the machine that runs the server. Bundling
   a Node runtime is possible for Windows (`--with-runtime`) but the Linux and
   macOS packages use the system `node`.

## Rendering & performance

8. **The game has never rendered a frame in this environment.** No GPU, no
   browser. Frame rate, visual quality, animation smoothness and dynamic
   resolution behaviour are unmeasured here.
9. **WebGL 1 fallback is a degraded path**, not an equal path: no dynamic
   resolution, reduced effects. It exists so a machine without WebGL 2 can
   still play.
10. **Hardware tier detection is heuristic** (cores, `deviceMemory`, GPU
    string, DPR, mobile penalty). It picks a starting preset; the player can
    override it. Devices reporting no `deviceMemory` are assumed to have 4 GB.
11. **Steam Deck and handheld PCs are detected, not tuned.** There is no
    per-device profile; battery mode and the presets are the only levers.

## Input

12. **Controller support relies on the standard gamepad mapping.** Non-standard
    pads are usable only through the remap UI, and button-name display falls
    back to generic labels.
13. **Touch controls are not visually customisable** beyond position and size
    (no per-button art). The editor covers drag, resize and reset.
14. **Rebinding covers keyboard and mouse.** Gamepad remapping is stored
    (`settings.padMap`) and applied, but its UI is limited to sensitivity and
    deadzone.

## Networking & data

15. **Single-server topology.** One Node process owns accounts and matches.
    There is no sharding, no cross-server party join, and no server browser.
16. **Persistence is a JSON file** (`db.json`) with debounced writes. It is
    correct for a LAN or community server, not for thousands of concurrent
    accounts.
17. **No cloud save across separate servers.** Progression lives on the server
    you played on; joining a different host means a different account store.
18. **Internet play needs TLS terminated in front of the server.** The client
    honours `wss://`; the packaged server itself speaks plain `ws://` and
    trusts the reverse proxy for certificates.
19. **Android/iOS reach LAN servers over cleartext** because the packaged app
    declares that policy (`network_security_config.xml`,
    `NSAllowsLocalNetworking`). Internet play should still use `wss://`.
20. **No anti-cheat beyond server authority.** The server decides damage,
    ammo, score, currency and rewards, and rejects impossible input, but there
    is no kernel-level anti-cheat and none is claimed.

## Session & lifecycle

21. **Reconnection resumes the session, not a live match.** A dropped
    connection during a match rejoins the lobby; the match keeps running
    without you.
22. **Two devices on one account are not tested.** Server-side operations are
    serialised per account, but concurrent-device behaviour (simultaneous
    purchases, simultaneous queues) is unproven.
23. **iOS audio session handling is written but not compiled**: `.playback`
    category plus interruption forwarding in `AppDelegate.swift`.

## Content & scope

24. **Three maps, seven modes, seven weapons, eight achievements, three loadout
    presets.** New content is data-driven but not included.
25. **No voice chat, no text chat moderation, no friend invites across
    servers.** Parties work within one server via match codes.
26. **UI text is English only**, and the only layout direction exercised is
    LTR.

## Verification gaps (the important ones)

27. `client/src/main.js` has never executed in a browser. It passes syntax
    checks, its imports resolve, and every DOM id it touches exists — but its
    boot-to-menu path is unverified at runtime.
28. No live service-worker update swap, no `apt` upgrade of a real install, no
    app-store update flow, no multi-device sync test.

## First-person arms (1.2.4)

The hands and arms are built from primitives (boxes, cylinders, spheres) — no
skeletal mesh, no animation of individual fingers. They read as gloved hands
gripping the weapon at gameplay distance, but a close look shows the finger
segments as separate blocks, and the support arm is a short sleeve stub rather
than a full forearm. Judged only through the software rasteriser
(`scripts/render-previews.mjs`): there is no GPU browser in the build
environment, so the in-engine result has not been seen directly.

## Graphics verification (1.2.5)

The sky, the surface textures and the view model are rendered offline
(`scripts/render-previews.mjs` → `sky-preview.png`, `materials-preview.png`,
`firstperson-*.png`) and checked numerically by the `graphics2` suite. There is
no GPU browser in the build environment, so **in-engine** appearance — tone
mapping, bloom, soft shadow quality, the interaction of IBL with fog — has not
been seen directly, only reasoned about from the presets. If a preset looks
wrong on real hardware, the numbers in `client/src/graphics.js` are the place to
change it, and the offline renders will not catch it.

## Bots and match statistics (1.2.5, credits changed in 1.2.6)

Bot matches are unranked by design: no wins, kills or XP are recorded. That keeps
the leaderboard honest. Since 1.2.6 they do pay credits, at a reduced rate
(`min(150, 5 + 5·kills + win bonus)`, against `min(300, 15 + 9·kills + win
bonus)` for a real match), so skins are reachable without an online opponent.
Achievements, daily challenges and level-ups still require ranked play.

Measured, not assumed: on Foundry a practice match sees roughly one bot kill
every 15–20 s, and bots need ~40 s to close a 160 m spawn separation before
they engage. A 1v1 to five eliminations therefore takes a few minutes. A
scripted client that walks to the enemy and fires landed 3 eliminations in
150 s; no automated probe has driven a full practice match to its end screen,
so the payout was verified in `test/credits.mjs` at the reward function and
asserted to be reachable from `endMatch` in `server/app.js`, not by playing a
whole bot match to completion in CI.

## Download site (1.2.6)

`site/` is verified structurally and over HTTP by `test/site.mjs`, but — like the
game itself — it has not been looked at in a real browser (none in the build
environment). Layout, contrast and mobile breakpoints are unverified visually.

Deployment: `site/vercel.json` is ready for a static deploy, but
`site/downloads/` and `site/downloads.json` are generated and git-ignored, so a
git-based Vercel build would publish a page with no downloads. Deploy with the
build present (`node scripts/build-site.mjs` then upload `site/`), or host the
installers elsewhere and point the manifest at them. No deployment was attempted
from this environment: the largest artifact is a 92 MB `.exe`, which is past
what the connected deployment tool can upload as a file payload.
