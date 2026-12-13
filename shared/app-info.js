// ============================================================
// FRAGLINE — shared application identity
// One source of truth for name, version and platform metadata.
// Consumed by the server (/api/version), the client update
// checker, the desktop launcher and the packaging scripts.
// ============================================================

export const APP_NAME = 'FRAGLINE';
export const APP_VERSION = '1.2.8';
export const PROTOCOL_VERSION = 1;           // bump when client/server messages change incompatibly
export const MIN_CLIENT_VERSION = '1.1.0';   // older clients are warned, not blocked
export const DATA_VERSION = 2;               // db.json schema version

export const RELEASE_CHANNEL = 'stable';

export const RELEASE_NOTES = [
  {
    version: '1.2.8',
    date: '2026-12-13',
    highlights: [
      'Full 14-weapon arsenal (VK-7, Viper, Wasp-9, Striker, Mule-12, Warden, Kestrel, Longbow, Spectre, P9, Hornet, Atlas, Knife, Talon) with procedural PBR geometry, distinct audio, 3-round burst, shotgun spread tracers, and sniper scope overlay',
      'Movement & world physics: smooth damped crouch with headroom clearance, ledge/curb step-up, ceiling/underhang collision, slide jump-out, coyote time, and balanced Foundry FFA spawns',
      'Visual & performance polish: shader pre-compilation at load, fabric viewmodel sleeves with dual-hand grips, zero-transmission scope lenses, dynamic resolution DPR clamping, dynamic spread crosshair, reload progress bar, and Tab scoreboard',
      'Arsenal & Shop category filters plus interactive 3D weapon preview orbit, paired with native Electron desktop hosting and single-file Windows .exe packaging',
    ],
  },
  {
    version: '1.2.5',
    date: '2026-12-12',
    highlights: [
      'Play 1v1 / 2v2 / 3v3 against bots instantly from the play page — pick a difficulty, press start, no queue and no map vote',
      'Graphics: capable desktops now default to Ultra (soft shadows, IBL, bloom, 2048 shadows, AA), with a filmic grade',
      'Sky rework: real patchy clouds instead of a sine-wave ring, and the night maps no longer have a black hole at the zenith',
      'Ground no longer glitters like a salt flat — sand is dunes, wind ripples and clustered grit',
    ],
  },
  {
    version: '1.2.4',
    date: '2026-12-12',
    highlights: [
      'The weapon no longer turns into a black silhouette on a dark map — every surface carries a self-lit floor, so the gun and the gloves read whatever the sun is doing',
      'Real arms behind the gloves: solid sleeves leaving the bottom of the frame instead of detached rods, plus a solid stock instead of a wire coat hanger',
      'No more fake players on the leaderboard: the test suites now run against their own throwaway server and database',
    ],
  },
  {
    version: '1.2.3',
    date: '2026-12-12',
    highlights: [
      'Typing works again: the letter "r", the digits 1-3, F and Space were being swallowed by the weapon bindings while a text field had focus',
      'Focusing a field also releases held movement keys, so you never walk away while typing',
    ],
  },
  {
    version: '1.2.2',
    date: '2026-12-12',
    highlights: [
      'Creating an account actually works — "Create Account" registers a password-protected account instead of trying to sign in',
      'If a sign-in says the account does not exist, the form switches to Create Account and keeps your username',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-12-12',
    highlights: [
      'The weapon is no longer floating: gloved hands grip it, with a resting pose that presents the receiver',
      'Field of view now means horizontal (90 = 90 wide) instead of a 121-degree fisheye, and the view model sits properly in frame',
      'Choose your map before you queue — your pick starts immediately instead of going to a vote',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-12',
    highlights: [
      'Play with friends: live presence, party hub, one-tap invites and shareable match links',
      'Brighter PBR scene: corrected image-based lighting, bounce fill light and rebalanced exposure',
      'Smoother animation: sub-stepped weapon animation, damped remote-player turning and eased gait',
      'New builds now reach you immediately — the service worker fetches app code from the network',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-12',
    highlights: [
      'Installable app: Linux package, portable archives, PWA install on mobile and desktop',
      'Touch controls with a drag-to-rearrange layout editor',
      'Gamepad support with remappable bindings',
      'Five graphics presets with automatic hardware detection and dynamic resolution',
      'Startup sequence with real loading steps and connection recovery',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-12',
    highlights: [
      'First playable build: three maps, seven weapons, seven modes',
      'Server-authoritative combat, progression, achievements and daily challenges',
      'Map voting, private matches, three loadout presets',
    ],
  },
];

// Platform identifiers used by the launcher, client and packaging scripts.
export const PLATFORM_IDS = [
  'web', 'linux', 'windows', 'macos', 'android', 'ios', 'chromeos', 'steamdeck',
];

export const APP_INFO = {
  name: APP_NAME,
  version: APP_VERSION,
  protocol: PROTOCOL_VERSION,
  minClient: MIN_CLIENT_VERSION,
  dataVersion: DATA_VERSION,
  channel: RELEASE_CHANNEL,
  notes: RELEASE_NOTES,
  updatedAt: '2026-12-13',
};
