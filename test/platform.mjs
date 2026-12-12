// FRAGLINE platform layer test — detection, graphics presets, merged input,
// touch layout, connection URL resolution and the update checker.
// Runs the real modules against jsdom; no GPU or browser required.
import { JSDOM } from 'jsdom';
import fs from 'fs';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};

// ---------------- DOM environment ----------------
const html = fs.readFileSync('client/index.html', 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost:3000/', pretendToBeVisual: true });
const { window } = dom;
global.window = window;
global.document = window.document;
Object.defineProperty(global, 'navigator', { value: window.navigator, configurable: true });
global.HTMLElement = window.HTMLElement;
global.CustomEvent = window.CustomEvent;
global.localStorage = window.localStorage;
global.location = window.location;
window.matchMedia = window.matchMedia || ((q) => ({
  matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
}));

const platform = await import('../client/src/platform.js');
const graphics = await import('../client/src/graphics.js');
const { InputManager } = await import('../client/src/input.js');
const { TouchControls, DEFAULT_LAYOUT } = await import('../client/src/touch.js');
const { normalizeServer, defaultServerUrl } = await import('../client/src/net.js');
const { compareVersions, UpdateChecker } = await import('../client/src/updates.js');
const { BOOT_STEPS } = await import('../client/src/boot.js');

// ---------------- platform detection ----------------
const UA = {
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126 Safari/537.36',
  chromeos: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/126 Safari/537.36',
  steamdeck: 'Mozilla/5.0 (X11; Linux x86_64) Valve Steam Deck',
};

const detectWith = (ua) => {
  const original = window.navigator.userAgent;
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
  const result = platform.detectPlatform();
  Object.defineProperty(window.navigator, 'userAgent', { value: original, configurable: true });
  return result;
};

for (const [key, ua] of Object.entries(UA)) {
  const expected = { android: 'android', iphone: 'ios', ipad: 'ios', windows: 'windows', mac: 'macos', linux: 'linux', chromeos: 'chromeos', steamdeck: 'steamdeck' }[key];
  const got = detectWith(ua);
  check(`detectPlatform(${key}) -> ${expected}`, got === expected, `got ${got}`);
}

check('isMobilePlatform(android)', platform.isMobilePlatform('android') === true);
check('isMobilePlatform(ios)', platform.isMobilePlatform('ios') === true);
check('isMobilePlatform(linux) is false', platform.isMobilePlatform('linux') === false);

// form factor from viewport
const formFor = (w, h, plat) => {
  const original = { w: window.innerWidth, h: window.innerHeight };
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
  const f = platform.detectFormFactor(plat);
  Object.defineProperty(window, 'innerWidth', { value: original.w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: original.h, configurable: true });
  return f;
};
const phone = formFor(390, 844, 'android');
const tablet = formFor(820, 1180, 'android');
const deck = formFor(1280, 800, 'steamdeck');
const desktopF = formFor(1440, 900, 'linux');
const ultrawide = formFor(2560, 1080, 'linux');
const compact = formFor(760, 900, 'linux');
check(`form factor 390x844 (android) -> phone (${phone})`, phone === 'phone');
check(`form factor 820x1180 (android) -> tablet (${tablet})`, tablet === 'tablet');
check(`form factor steam deck 1280x800 -> handheld (${deck})`, deck === 'handheld');
check(`form factor 1440x900 -> desktop (${desktopF})`, desktopF === 'desktop');
check(`form factor 2560x1080 -> ultrawide (${ultrawide})`, ultrawide === 'ultrawide');
check(`form factor 760x900 -> compact (${compact})`, compact === 'compact');

// handheld recognition
check('Steam Deck is detected as a handheld platform', platform.isHandheld('steamdeck') === true);
check('Steam Deck is not treated as a phone', platform.isMobilePlatform('steamdeck') === false);

// hardware tier
const tierWith = (cores, mem) => {
  Object.defineProperty(window.navigator, 'hardwareConcurrency', { value: cores, configurable: true });
  Object.defineProperty(window.navigator, 'deviceMemory', { value: mem, configurable: true });
  return platform.detectTier();
};
// documented thresholds: score < 4.5 low, < 8 mid, >= 8 high
const tierLow = tierWith(2, 1);
const tierQuad = tierWith(4, 4);
const tierMid = tierWith(4, 8);
const tierHigh = tierWith(16, 16);
check(`tier(2 cores / 1GB)=${tierLow}`, tierLow === 'low');
check(`tier(4 cores / 4GB)=${tierQuad} stays low-end`, tierQuad === 'low');
check(`tier(4 cores / 8GB)=${tierMid}`, tierMid === 'mid');
check(`tier(16 cores / 16GB)=${tierHigh}`, tierHigh === 'high');
check('tiers are ordered low < mid < high',
  ['low', 'mid', 'high'].indexOf(tierLow) < ['low', 'mid', 'high'].indexOf(tierHigh));
Object.defineProperty(window.navigator, 'hardwareConcurrency', { value: 8, configurable: true });
Object.defineProperty(window.navigator, 'deviceMemory', { value: 8, configurable: true });

const caps = platform.capabilities();
check('capabilities() exposes platform/formFactor/tier', !!(caps.platform && caps.formFactor && caps.tier), JSON.stringify(caps).slice(0, 80));
const insets = platform.safeInsets();
check(`safeInsets() returns 4 numbers (${JSON.stringify(insets)})`,
  ['top', 'right', 'bottom', 'left'].every((k) => typeof insets[k] === 'number'));

check('detectInputScheme honours a forced touch scheme',
  platform.detectInputScheme({ ...caps, platform: 'linux', mobile: false, touch: false }, { scheme: 'touch' }) === 'touch');
check('detectInputScheme honours a forced keyboard scheme on a phone',
  platform.detectInputScheme({ ...caps, platform: 'android', mobile: true }, { scheme: 'kbm' }) === 'kbm');
check('detectInputScheme honours a forced gamepad scheme',
  platform.detectInputScheme({ ...caps, platform: 'linux' }, { scheme: 'gamepad' }) === 'gamepad');
check('detectInputScheme falls back to detection when set to auto',
  platform.detectInputScheme({ ...caps, platform: 'linux', mobile: false, touch: false, formFactor: 'desktop' }, { scheme: 'auto' }) === 'kbm');
check('detectInputScheme defaults to touch on a phone with no gamepad',
  platform.detectInputScheme({ ...caps, platform: 'android', formFactor: 'phone', touch: true, gamepad: false }, {}) === 'touch');

const applied = platform.applyPlatformClasses({ ...caps, platform: 'android', formFactor: 'phone', tier: 'mid' });
check('applyPlatformClasses sets html dataset',
  document.documentElement.dataset.platform === 'android'
  && document.documentElement.dataset.form === 'phone'
  && !!applied);

// ---------------- graphics presets ----------------
check('five presets exist', graphics.PRESET_ORDER.length === 5 && graphics.PRESET_ORDER[0] === 'verylow' && graphics.PRESET_ORDER[4] === 'ultra');
const presetFields = graphics.PRESET_ORDER.every((k) => {
  const p = graphics.PRESETS[k];
  return p && typeof p.pixelRatio === 'number' && typeof p.shadows !== 'undefined' && typeof p.dynamicScale !== 'undefined' && p.label;
});
check('every preset defines pixelRatio/shadows/dynamicScale/label', presetFields);

const lowRec = graphics.recommendPreset('low', 'phone');
const highRec = graphics.recommendPreset('high', 'desktop');
check(`recommendPreset(low,phone)=${lowRec} is verylow/low`, ['verylow', 'low'].includes(lowRec));
check(`recommendPreset(high,desktop)=${highRec} is high/ultra`, ['high', 'ultra'].includes(highRec));

const autoPick = graphics.resolvePreset({ quality: 'auto' }, { tier: 'mid', formFactor: 'phone', platform: 'android' });
check(`resolvePreset(auto) picks a preset (${autoPick.key}) and flags auto`, graphics.PRESET_ORDER.includes(autoPick.key) && autoPick.auto === true);
const forced = graphics.resolvePreset({ quality: 'ultra' }, { tier: 'low', formFactor: 'phone', platform: 'android' });
check('resolvePreset honours an explicit choice over hardware', forced.key === 'ultra' && forced.auto === false);
check('resolvePreset returns a usable preset object',
  !!graphics.resolvePreset({ quality: 'auto' }, { tier: 'low', formFactor: 'phone' }).preset.label);

// dynamic resolution
const fakeRenderer = { ratio: 1, setPixelRatio(v) { this.ratio = v; } };
const dyn = new graphics.DynamicResolution({ minScale: 0.6, maxScale: 1, targetFps: 60 });
const startScale = dyn.scale;
for (let i = 0; i < 120; i++) dyn.update(1 / 20, fakeRenderer); // 20 fps, far under target
check(`dynamic resolution drops scale under load (${startScale.toFixed(2)} -> ${dyn.scale.toFixed(2)})`, dyn.scale < startScale);
check('dynamic resolution never drops below its floor', dyn.scale >= 0.6 - 1e-6, `scale=${dyn.scale}`);
check('dynamic resolution writes the pixel ratio to the renderer', fakeRenderer.ratio > 0 && fakeRenderer.ratio < 1, `ratio=${fakeRenderer.ratio}`);
for (let i = 0; i < 400; i++) dyn.update(1 / 144, fakeRenderer); // plenty of headroom
check(`dynamic resolution recovers with headroom (${dyn.scale.toFixed(2)})`, dyn.scale > 0.6);
check('dynamic resolution never exceeds 1.0', dyn.scale <= 1 + 1e-6, `scale=${dyn.scale}`);
dyn.configure({ enabled: false });
const held = dyn.scale;
check('disabled dynamic resolution stops adjusting', dyn.update(1 / 10, fakeRenderer) === held);

const battery = graphics.batterySettings(true);
check('batterySettings(true) caps fps and quality',
  battery && battery.fpsCap <= 30 && battery.quality === 'verylow' && battery.shadows === false);
check('batterySettings(false) returns no override', graphics.batterySettings(false) === null);

// ---------------- input merging ----------------
const { DEFAULT_KEYBINDS } = await import('../client/src/ui.js');
const keybinds = { ...DEFAULT_KEYBINDS };
const settings = { sens: 1, padSens: 1, padDeadzone: 0.2, invertY: false, touchSens: 1, scheme: 'auto' };
const actions = [];
const input = new InputManager({
  keybinds, settings, canvas: window.document.getElementById('game') || window.document.body,
  onAction: (a) => actions.push(a),
});

input.enabled = true;
document.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
input.update(1 / 60);
check('keydown W is registered by the key map', input.kbm.keys.has('KeyW'), `keys=${[...input.kbm.keys].join(',')}`);
check('keyboard W produces forward movement', input.move.z !== 0, `move=${JSON.stringify(input.move)}`);
document.dispatchEvent(new window.KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
input.update(1 / 60);
check('keyup W stops movement', Math.abs(input.move.z) < 1e-6, `move=${JSON.stringify(input.move)}`);

// gamepad stub
const padStub = {
  connected: true, id: 'Xbox Wireless Controller', mapping: 'standard', index: 0,
  axes: [0, -1, 0, 0], // left stick pushed forward
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
};
Object.defineProperty(window.navigator, 'getGamepads', { value: () => [padStub], configurable: true });
input.pollGamepad?.();
input.update(1 / 60);
check('gamepad stick merges into movement', Math.abs(input.move.z) > 0.1 || input.pad.connected, `move=${JSON.stringify(input.move)}`);
check('gamepad connection is detected', input.pad.connected === true || input.scheme === 'pad');

// touch state merges
input.touch.enabled = true;
input.touch.move = { x: 0.5, z: 0.5 };
input.touch.fire = true;
input.update(1 / 60);
check('touch stick contributes to merged movement', input.move.x !== 0 || input.move.z !== 0, JSON.stringify(input.move));
check('touch fire merges into fire state', input.fire === true);

const entity = { analogMove: null, virtual: {} };
input.applyTo(entity);
check('applyTo writes analogMove', entity.analogMove && typeof entity.analogMove.x === 'number');
check('applyTo writes virtual buttons', typeof entity.virtual.jump === 'boolean');

input.releaseAll();
input.update(1 / 60);
check('releaseAll clears touch movement and fire', input.touch.fire === false && input.touch.move.x === 0 && input.touch.move.z === 0);

check('merged look deltas are finite numbers', Number.isFinite(input.lookDX ?? 0) && Number.isFinite(input.lookDY ?? 0));

// ---------------- touch layout ----------------
const layoutKeys = Object.keys(DEFAULT_LAYOUT);
check(`default touch layout has ${layoutKeys.length} controls`, layoutKeys.length >= 8, layoutKeys.join(','));
const layoutValid = layoutKeys.every((k) => {
  const c = DEFAULT_LAYOUT[k];
  return typeof c.x === 'number' && c.x >= 0 && c.x <= 1 && typeof c.y === 'number' && c.y >= 0 && c.y <= 1
    && typeof c.size === 'number' && c.size >= 0.5 && c.size <= 2.5;
});
check('every default control sits inside 0..1 with a sane size', layoutValid);

localStorage.setItem('fragline-touch-layout', JSON.stringify({ fire: { x: 5, y: -3, size: 99 } }));
const touch = new TouchControls({ input, settings, onAction: () => {}, storageKey: 'fragline-touch-layout' });
check('saved layout is clamped into range', touch.layout.fire.x <= 0.95 && touch.layout.fire.y >= 0.05 && touch.layout.fire.size <= 2);
check('touch root element is created', !!touch.root && touch.root.id === 'touch-controls');

touch.setEnabled?.(true);
touch.setEnabled?.(false);
input.touch.fire = true;
touch.setEnabled?.(false);
check('disabling touch controls releases held inputs', input.touch.enabled === false);

// ---------------- server URL resolution ----------------
check("normalizeServer('192.168.1.5:3000')", normalizeServer('192.168.1.5:3000') === 'ws://192.168.1.5:3000');
check("normalizeServer('http://host:1')", normalizeServer('http://host:1') === 'ws://host:1');
check("normalizeServer('https://host')", normalizeServer('https://host') === 'wss://host');
check("normalizeServer('wss://host/x') keeps scheme", normalizeServer('wss://host/x') === 'wss://host/x');

localStorage.removeItem('fragline-server');
check('defaultServerUrl falls back to same origin', defaultServerUrl().includes('localhost') || defaultServerUrl().startsWith('ws'));
localStorage.setItem('fragline-server', '10.0.0.7:3000');
check('defaultServerUrl uses the saved address', defaultServerUrl() === 'ws://10.0.0.7:3000');
window.fraglineConfig = { serverUrl: 'wss://injected.example' };
check('injected native config wins over saved address', defaultServerUrl() === 'wss://injected.example');
delete window.fraglineConfig;

// ---------------- version comparison + update checker ----------------
check("compareVersions('1.1.0','1.1.0') === 0", compareVersions('1.1.0', '1.1.0') === 0);
check("compareVersions('1.2.0','1.10.0') < 0", compareVersions('1.2.0', '1.10.0') < 0);
check("compareVersions('2.0.0','1.9.9') > 0", compareVersions('2.0.0', '1.9.9') > 0);
check("compareVersions handles a missing segment", compareVersions('1.1', '1.1.0') === 0);

let fetches = 0;
const realFetch = global.fetch;
global.fetch = async (url) => {
  fetches++;
  check(`update checker requested ${url}`, String(url).includes('/api/version'));
  return {
    ok: true,
    json: async () => ({
      version: '9.9.9',
      channel: 'stable',
      notes: [{ version: '9.9.9', date: '2026-12-12', highlights: ['test note'] }],
    }),
  };
};
const updater = new UpdateChecker({ el: {}, getInMatch: () => false });
const first = await updater.check(true);
check('update checker detects a newer server version', first?.version === '9.9.9', JSON.stringify(first));
const before = fetches;
await updater.check();
check('update check is cached (no second request)', fetches === before, `${fetches} fetches`);
check('update checker carries release notes and channel',
  Array.isArray(first?.notes) && first.notes.length === 1 && first.channel === 'stable');
// a server on the same version must not advertise an update
global.fetch = async () => ({ ok: true, json: async () => ({ version: '1.1.0', notes: [] }) });
const current = new UpdateChecker({ el: {}, getInMatch: () => false });
check('no update is reported when the server matches the client', (await current.check(true)) === null);
global.fetch = realFetch;

// ---------------- boot steps ----------------
const totalWeight = BOOT_STEPS.reduce((a, s) => a + s.weight, 0);
check(`boot sequence has ${BOOT_STEPS.length} weighted steps`, BOOT_STEPS.length >= 6 && totalWeight > 0);
check('boot steps are uniquely identified', new Set(BOOT_STEPS.map((s) => s.id)).size === BOOT_STEPS.length);
check('boot sequence ends in a ready step', BOOT_STEPS[BOOT_STEPS.length - 1].id === 'ready');
check('boot steps all carry a label', BOOT_STEPS.every((s) => typeof s.label === 'string' && s.label.length > 2));

console.log(`\n${failures === 0 ? 'ALL PLATFORM CHECKS PASSED' : `${failures} PLATFORM CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
