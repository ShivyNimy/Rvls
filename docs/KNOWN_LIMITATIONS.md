# FRAGLINE — known limitations

Anything here is a real, current limitation. If a line is missing, the
corresponding claim was verified (see `docs/TESTING_REPORT.md`).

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
