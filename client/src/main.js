// ============================================================
// FRAGLINE — game orchestrator
// Owns the render loop, pointer lock, combat prediction,
// weapon management, snapshot interpolation, match flow.
// ============================================================
import * as THREE from 'three';
import { Net } from './net.js';
import { AudioEngine } from './audio.js';
import { PlayerController } from './player.js';
import { Animator } from './animator.js';
import { buildWeaponModel, buildMuzzleFlash, setMuzzleLightPermanent, fireMuzzleFlash, updateMuzzleFlash } from './viewmodel.js';
import { buildWorld, CharacterRig, Effects } from './world.js';
import { PostFX } from './postfx.js';
import { HUD } from './hud.js';
import { UI, DEFAULT_SETTINGS, DEFAULT_KEYBINDS } from './ui.js';
import { DevTools } from './devtools.js';
import { InputManager } from './input.js';
import { TouchControls } from './touch.js';
import { Lifecycle } from './lifecycle.js';
import { BootSequence } from './boot.js';
import { UpdateChecker } from './updates.js';
import { capabilities, applyPlatformClasses, detectInputScheme, isMobilePlatform } from './platform.js';
import { PRESETS, PRESET_ORDER, resolvePreset, DynamicResolution, recommendPreset } from './graphics.js';
import { getWeapon } from '../../shared/weapons.js';
import { getMap } from '../../shared/maps.js';
import { raycastWorld } from '../../shared/physics.js';

// ---------------- persistent settings ----------------
const settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('fragline-settings') || '{}') };
const keybinds = { ...DEFAULT_KEYBINDS, ...JSON.parse(localStorage.getItem('fragline-keybinds') || '{}') };

// ---------------- core ----------------
const net = new Net();
const audio = new AudioEngine();
const canvas = document.getElementById('game-canvas');
const caps = capabilities();
applyPlatformClasses(caps);

// antialiasing is decided by the graphics preset (mobile GPUs dislike MSAA)
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobilePlatform(caps.platform), powerPreference: 'high-performance' });
} catch (err) {
  document.body.innerHTML = '<div class="fatal"><h1>FRAGLINE</h1><p>This device could not create a WebGL context, so the game cannot render. Try updating your graphics drivers or enabling hardware acceleration.</p></div>';
  throw err;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
// tone mapping is either done by the renderer (no post) or by the composite
// pass (bloom on), never both
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
const postfx = new PostFX(renderer, { bloom: false });
const dynRes = new DynamicResolution({});
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, 16 / 9, 0.05, 400);

const hud = new HUD(settings);
const devtools = new DevTools({ renderer, settings });
addEventListener('fragline-settings', () => hud.buildCrosshair());
const ui = new UI(net, audio, settings, keybinds, {
  onEnterGame: () => startMatchFlow(),
  onLogout: () => location.reload(),
});

// ---------------- game state ----------------
const G = {
  state: 'menu', // menu | playing | ended
  room: null, map: null, world: null,
  player: null, animator: null, weaponRig: null, muzzle: null,
  rigs: new Map(), // id -> CharacterRig
  effects: null,
  yourId: null, team: null, mode: null, ffa: false,
  slots: {}, activeSlot: 'primary',
  firing: false, lastShot: 0, reloading: false,
  burstLeft: 0, burstLockUntil: 0, triggerReleased: true, shotBloom: 0,
  alive: true, locked: false, paused: false,
  snapshots: [], lastSnapshot: null,
  matchEndData: null,
  inputTimer: 0,
  tabHeld: false,
};

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  const dbs = renderer.getDrawingBufferSize(new THREE.Vector2());
  postfx.setSize(dbs.x, dbs.y);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}

// ---------------- graphics quality (5 presets + auto + dynamic res) ----------------
let activePreset = null;
let worldSignature = null;

function worldSettings() {
  const preset = activePreset?.preset || PRESETS.medium;
  return { ...settings, __preset: preset };
}

function qualitySignature() {
  const preset = activePreset?.preset || PRESETS.medium;
  return [activePreset?.key, preset.textureSize, preset.accentLights, settings.shadows !== false,
    settings.particles !== false, settings.ambientOcclusion !== false, settings.ibl !== false].join('|');
}

function buildWorldForMap() {
  if (!G.map) return;
  if (G.world) { G.world.dispose(); G.world = null; }
  G.world = buildWorld(scene, G.map, worldSettings(), renderer);
  worldSignature = qualitySignature();
}

// changing quality rebuilds the visual world (texture budget, shadow map,
// light count, post processing) without touching the match simulation
function rebuildWorldForQuality() {
  if (!G.map || !G.world) return;
  if (qualitySignature() === worldSignature) return;
  buildWorldForMap();
}

function renderFrame() {
  if (postfx.enabled) postfx.render(scene, camera);
  else renderer.render(scene, camera);
}

function applyGraphics() {
  const { key, preset, auto } = resolvePreset(settings, caps);
  activePreset = { key, preset, auto };
  const battery = settings.battery === true;
  const pr = Math.max(0.45, Math.min(devicePixelRatio, preset.pixelRatio) * (settings.renderScale || 1));
  renderer.setPixelRatio(pr);
  renderer.shadowMap.enabled = settings.shadows !== false && preset.shadows && !battery;
  renderer.shadowMap.type = (key === 'verylow' || key === 'low' || battery)
    ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  renderer.shadowMap.needsUpdate = true;
  dynRes.configure({
    targetFps: battery ? 30 : preset.targetFps,
    minScale: 0.55,
    maxScale: 1,
    baseDpr: pr,
    enabled: settings.dynamicRes !== false && preset.dynamicScale && !battery,
  });
  dynRes.scale = 1;
  dynRes.apply(renderer);
  resize();
  const fpsEl = document.getElementById('fps-counter');
  if (fpsEl) fpsEl.classList.toggle('hidden', !settings.showFps);
  if (G.effects) G.effects.setQuality(settings.particles === false || battery ? 0 : preset.particles);
  // post processing: HDR bloom + ACES tone mapping (real, preset gated)
  const useBloom = preset.bloom === true && settings.bloom !== false && !battery;
  // Ultra ships its own filmic grade; lower tiers keep the neutral one.
  const exposure = settings.exposure ?? preset.exposure ?? 1;
  postfx.configure({
    bloom: useBloom,
    bloomStrength: (preset.bloomStrength ?? 0.45) * (settings.bloomScale ?? 1),
    exposure,
    vignette: settings.vignette === false ? 0 : (preset.vignette ?? 0.26),
  });
  postfx.setSamples(preset.antialias ? 4 : 0);
  renderer.toneMapping = useBloom ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  rebuildWorldForQuality();
  document.documentElement.dataset.quality = auto ? `auto:${key}` : key;
  ui?.showDetectedHardware?.(caps);
}

addEventListener('resize', resize);
resize();
addEventListener('fragline-settings', () => applyGraphics());

// ---------------- input (keyboard, mouse, touch, gamepad) ----------------
const PLATFORM_LOCKED = window.fraglineNative?.lockScheme || null;   // desktop shell can pin a scheme
const input = new InputManager({
  keybinds, settings, canvas,
  onAction: (action, down) => handleAction(action, down),
  onLook: (dx, dy) => {
    if (G.state !== 'playing' || !G.alive || G.paused) return;
    if (!G.player) return;
    G.player.look(dx, dy);
  },
  onSchemeChange: () => {
    const scheme = effectiveScheme();
    document.documentElement.dataset.scheme = scheme;
    syncTouchVisibility(scheme);
  },
});

const touch = new TouchControls({
  input, settings,
  onAction: (action, down) => handleAction(action, down),
});

// Any settings change (from the main menu, the pause menu or a synced profile)
// can switch the control scheme or toggle touch controls: re-apply both.
window.addEventListener('fragline-settings', () => {
  syncTouchVisibility();
  if (G.player) input.applyTo(G.player);
});

// The settings panel can pin a scheme ("Touch", "Mouse + keyboard",
// "Controller"); otherwise the live scheme from InputManager wins.
function effectiveScheme() {
  const forced = settings.scheme;
  if (forced === 'touch' || forced === 'gamepad' || forced === 'kbm') return forced;
  return input.scheme;
}

function syncTouchVisibility(scheme = effectiveScheme()) {
  const wanted = settings.touchControls === 'on' ? true
    : settings.touchControls === 'off' ? false
    : scheme === 'touch';
  if (wanted !== touch.enabled) touch.setEnabled(wanted);
  notifyScene();
}

function notifyScene() {
  // scene offset so the ELEMENT_FIRE buttons never cover the weapon model
  const el = document.getElementById('hud');
  if (el) el.dataset.touch = touch.enabled ? '1' : '0';
}

function handleAction(action, down) {
  if (G.state !== 'playing' || !G.alive || G.paused) return;
  if (!down) return;
  switch (action) {
    case 'reload': startReload(); break;
    case 'inspect': G.animator?.play('inspect'); break;
    case 'slot1': switchSlot('primary'); break;
    case 'slot2': switchSlot('secondary'); break;
    case 'slot3': switchSlot('melee'); break;
    case 'swap': {
      const order = ['primary', 'secondary', 'melee'];
      const next = order[(order.indexOf(G.activeSlot) + 1) % order.length];
      switchSlot(next);
      break;
    }
    default: break;  // jump/crouch/sprint are held states, handled by the player
  }
}

// ---------------- application lifecycle ----------------
const lifecycle = new Lifecycle({
  audio, net,
  onPause: (reason) => {
    G.paused = true;
    input.releaseAll();
    if (G.state === 'playing') {
      document.exitPointerLock?.();
      showPause(reason);
    }
  },
  onResume: (reason) => {
    if (G.state !== 'playing') { G.paused = false; return; }
    // staying paused until the player taps Resume is safer mid-match on mobile
    if (isMobilePlatform(caps.platform)) return;
    G.paused = false;
    hidePause();
    syncTouchVisibility();
  },
  onOrientation: () => { resize(); },
  onNetworkChange: (state) => {
    if (state === 'offline') showConnBanner('You are offline — the match will pause until the network returns.');
    if (state === 'online') hideConnBanner();
  },
});

// ---------------- updates ----------------
const updates = new UpdateChecker({
  el: {
    banner: document.getElementById('update-banner'),
    text: document.getElementById('update-text'),
    notes: document.getElementById('update-notes'),
  },
  getInMatch: () => G.state === 'playing',
});

// ---------------- match lifecycle ----------------
function startMatchFlow() {
  ui.$('screen-app').classList.remove('active');
  ui.$('screen-game').classList.add('active');
  ui.$('match-end').classList.add('hidden');
  G.state = 'playing';
  audio.stopMusic();
  resize();
}

net.on('matchStart', (m) => {
  G.mode = m.mode; G.yourId = m.yourId; G.team = m.team;
  G.ffa = m.mode === 'ffa';
  G.map = getMap(m.map);
  buildWorldForMap();
  if (G.effects) G.effects.dispose();
  G.effects = new Effects(scene, settings);
  G.effects.setQuality(settings.particles === false || settings.battery ? 0 : (activePreset?.preset.particles ?? 1));
  // player
  G.player = new PlayerController(camera, settings, keybinds);
  G.player.reset(m.spawn, 0);
  G.player.onStep = (run) => audio.footstep(run);
  G.player.onJump = () => audio.jump();
  G.player.onLand = (v) => audio.land();
  G.player.onSlide = () => audio.slide();
  // weapon rig
  if (G.weaponRig) { camera.remove(G.weaponRig); }
  G.weaponRig = new THREE.Group();
  camera.add(G.weaponRig);
  scene.add(camera);
  // A soft lamp riding with the camera: the first-person weapon always reads,
  // even when the player faces away from the sun and the wall behind is dark.
  if (!G.viewLight) {
    G.viewLight = new THREE.DirectionalLight(0xfff0da, 0.6);
    G.viewLight.position.set(0.6, 1.0, 0.8);
    G.viewLight.target.position.set(0, 0, -1);
    G.viewLight.castShadow = false;
    camera.add(G.viewLight);
    camera.add(G.viewLight.target);
  }
  G.muzzle = buildMuzzleFlash();
  setMuzzleLightPermanent(G.muzzle);
  G.weaponRig.add(G.muzzle);
  G.animator = new Animator(G.weaponRig, (ev) => {
    if (ev === 'reloadStart') audio.reloadStart();
    if (ev === 'reloadEnd') audio.reloadEnd();
    if (ev === 'equip') audio.equip();
    if (ev === 'inspect') audio.inspect();
  });
  // loadout
  const loadout = net.profile.loadout;
  G.slots = {
    primary: { weapon: loadout.primary, mag: getWeapon(loadout.primary).magSize, reserve: getWeapon(loadout.primary).reserve, label: '1' },
    secondary: { weapon: loadout.secondary, mag: getWeapon(loadout.secondary).magSize, reserve: getWeapon(loadout.secondary).reserve, label: '2' },
    melee: { weapon: loadout.melee, mag: Infinity, reserve: Infinity, label: '3' },
  };
  G.activeSlot = 'primary';
  G.alive = true; G.reloading = false; G.firing = false;
  G.burstLeft = 0; G.burstLockUntil = 0; G.triggerReleased = true; G.shotBloom = 0;
  equipWeaponModel('primary', true);
  // pre-compile all scene/viewmodel shaders once at match start so the first shot never stutters
  try { renderer.compile(scene, camera); } catch {}
  const enemyCol = parseInt((settings.enemyColor || '#ff6b6b').slice(1), 16);
  for (const rig of G.rigs.values()) rig.setName(rig.nameText, rig.team === G.team && !G.ffa ? '#7dd87d' : settings.enemyColor || '#ff9aa5');
  G.player.bobEnabled = settings.bob !== false;
  hud.setMode(m.mode.toUpperCase());
  hud.setRespawn(false);
  hud.setReloading(false);
  hud.setScope(0);
  updateHUDWeapon();
  // clear old rigs
  for (const rig of G.rigs.values()) scene.remove(rig.group);
  G.rigs.clear();
  showClickToPlay();
});

function equipWeaponModel(slot, instant = false) {
  const s = G.slots[slot];
  const weapon = getWeapon(s.weapon);
  // remove old model
  for (let i = G.weaponRig.children.length - 1; i >= 0; i--) {
    const c = G.weaponRig.children[i];
    if (c !== G.muzzle) G.weaponRig.remove(c);
  }
  const skinColor = weapon.skinColors[net.profile.loadout.skin % weapon.skinColors.length];
  const model = buildWeaponModel(weapon.id, skinColor);
  // measure the model so the muzzle flash sits on the real barrel tip
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  G.weaponRig.add(model);
  G.animator.setWeapon(weapon);
  if (G.player) {
    G.player.adsZoom = weapon.adsZoom;
    G.player.weaponScoped = !!weapon.scoped;
  }
  G.weaponRig.visible = true;
  hud.setScope(0);
  if (!instant) G.animator.play('equip');
  setMuzzleLightPermanent(G.muzzle);
  G.muzzle.position.set(0, bounds.max.y - 0.012, bounds.min.z + 0.015);
  G.muzzle.scale.setScalar(weapon.melee ? 0.4 : 1);
  updateHUDWeapon();
}

function updateHUDWeapon() {
  const s = G.slots[G.activeSlot];
  const weapon = getWeapon(s.weapon);
  hud.setWeapon(weapon.name, s.mag, s.reserve,
    Object.entries(G.slots).map(([slot, v]) => ({ slot, label: v.label, name: getWeapon(v.weapon).name })),
    G.activeSlot, weapon.magSize);
}

// Every rig in the scene belongs to a player the server is actually
// simulating. Practice bots are marked so nobody mistakes them for humans.
function nameColorFor(p) {
  if (p.isBot) return '#9fb4c9';
  return p.team === G.team && !G.ffa ? '#7dd87d' : '#ff9aa5';
}
function labelFor(p) {
  return p.isBot ? `${p.name} [bot]` : p.name;
}

net.on('roster', (m) => {
  for (const p of m.players) {
    if (p.id === G.yourId) continue;
    if (!G.rigs.has(p.id)) {
      const rig = new CharacterRig(0x3a6ea5, 0xd8d8d8, p.team, { isBot: p.isBot });
      rig.setName(labelFor(p), nameColorFor(p));
      scene.add(rig.group);
      G.rigs.set(p.id, rig);
    }
  }
});

net.on('authOk', (m) => {
  devtools.setAuthorized(!!m.dev);
  consumeInviteLink();
});

// Invite links: /?join=CODE opens that private match, /?party=CODE joins a party.
// The code is consumed once and stripped from the URL so a reload does not
// re-join. If joining fails the server replies with an error toast.
function consumeInviteLink() {
  let params;
  try { params = new URLSearchParams(location.search); } catch { return; }
  const join = (params.get('join') || '').trim().toUpperCase();
  const party = (params.get('party') || '').trim().toUpperCase();
  if (!join && !party) return;
  try { history.replaceState({}, '', location.pathname); } catch { /* file: or sandboxed */ }
  if (join) {
    net.send({ t: 'joinPrivate', code: join });
    ui.toast(`Joining match ${join}…`);
  } else {
    net.send({ t: 'partyJoin', code: party });
    ui.toast(`Joining party ${party}…`);
  }
}
net.on('devMetrics', (m) => { devtools.serverMetrics = m; });
net.on('state', (m) => {
  G.lastSnapshot = m;
  devtools.countSnapshot();
  if (G.ffa && m.score._ffa) {
    const mine = m.score._ffa.find(e => e.pid === G.yourId);
    hud.setScore(mine ? mine.s : 0, m.score.A || 0, true);
  } else {
    hud.setScore(m.score.A || 0, m.score.B || 0, G.ffa);
  }
  hud.setTimer(m.timeLeft);
  for (const p of m.players) {
    if (p.id === G.yourId) {
      hud.setHp(p.hp);
      G.alive = p.alive;
      hud.setRespawn(!p.alive);
      continue;
    }
    let rig = G.rigs.get(p.id);
    if (!rig) {
      rig = new CharacterRig(p.avatar?.color ?? 0x3a6ea5, p.avatar?.accent ?? 0xd8d8d8, p.team, { isBot: p.isBot });
      rig.setName(labelFor(p), nameColorFor(p));
      scene.add(rig.group);
      G.rigs.set(p.id, rig);
    } else if (p.isBot !== rig.isBot) {
      rig.isBot = !!p.isBot;
      rig.setName(labelFor(p), nameColorFor(p));
    }
    // interpolate toward snapshot
    rig.target = p;
  }
});

net.on('ammo', (m) => {
  const s = G.slots[G.activeSlot];
  if (s && s.weapon === m.weapon) { s.mag = m.mag; s.reserve = m.reserve; updateHUDWeapon(); }
});
net.on('reloading', (m) => { G.reloading = true; hud.setReloading(true, m?.duration || 2.0); });
net.on('shot', (m) => {
  if (m.id === G.yourId) return;
  const rig = G.rigs.get(m.id);
  if (rig) rig.triggerShoot();
  if (m.origin && Array.isArray(m.ends) && G.effects) {
    for (const end of m.ends) {
      G.effects.tracer(m.origin, end, 0xffd27a);
    }
  }
});
net.on('hit', (m) => { hud.hitmarker(m.killed); audio.hit(m.headshot); if (m.killed) audio.kill(); });
net.on('hurt', () => { hud.damageFlash(); audio.hurt(); });
net.on('kill', (m) => {
  hud.killfeed(m.killerName, m.victimName, getWeapon(m.weapon).name, m.headshot);
  if (m.killer === G.yourId) hud.banner(m.headshot ? 'HEADSHOT!' : 'ELIMINATED', '#ffb347', 1200);
});
net.on('dryfire', () => audio.dryFire());
net.on('respawn', (m) => {
  if (G.player) { G.player.reset(m.pos, G.player.yaw); G.alive = true; hud.setRespawn(false); }
  const s = G.slots[G.activeSlot];
  const w = getWeapon(s.weapon);
  s.mag = w.magSize; s.reserve = w.reserve;
  updateHUDWeapon();
});
net.on('matchEnd', (m) => {
  G.state = 'ended';
  G.matchEndData = m;
  document.exitPointerLock?.();
  const me = m.results.find(r => r.id === G.yourId);
  const won = me?.won;
  const practiceLabel = m.unranked ? 'UNRANKED MATCH' : 'PRACTICE COMPLETE';
  ui.$('me-title').textContent = m.practice ? (won ? `${practiceLabel} — WIN` : `${practiceLabel} — LOSS`) : won ? 'VICTORY' : 'DEFEAT';
  ui.$('me-title').style.color = won ? 'var(--good)' : 'var(--danger)';
  ui.$('me-score').textContent = `Final score ${m.score.A} — ${m.score.B}`;
  ui.$('me-rewards').textContent = m.practice
    ? (m.unranked ? `Unranked vs bots (${m.difficulty || 'veteran'}) — no rewards, no stats` : 'Practice — no rewards')
    : `+${me?.xp || 0} XP • +${me?.credits || 0} ◈`;
  ui.$('me-table').innerHTML = `<tr><th>Player</th><th>K</th><th>D</th></tr>` +
    m.results.sort((a, b) => b.kills - a.kills).map(r =>
      `<tr${r.id === G.yourId ? ' style="color:var(--accent2);font-weight:700"' : ''}><td>${r.name}${r.isBot ? ' (bot)' : ''}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`).join('');
  ui.$('match-end').classList.remove('hidden');
  if (won) audio.victory(); else audio.defeat();
  updates.refreshAfterMatch();   // deferred update prompt appears now, never mid-match
  net.send({ t: 'getProfile' });
});
ui.$('me-rematch').onclick = () => { net.send({ t: 'rematch' }); ui.$('match-end').classList.add('hidden'); };
ui.$('me-leave').onclick = () => leaveMatch();
function leaveMatch() {
  net.send({ t: 'leaveMatch' });
  G.state = 'menu';
  G.paused = false;
  hidePause();
  touch?.setEditing?.(false);
  ui.$('screen-game').classList.remove('active');
  ui.$('screen-app').classList.add('active');
  ui.$('match-end').classList.add('hidden');
  ui.showPage('home');
  audio.startMusic();
}
net.on('leftMatch', () => {});

// ---------------- pointer lock (desktop only) ----------------
function showClickToPlay() {
  if (effectiveScheme() === 'touch') return;   // touch players do not need a mouse lock
  ui.$('click-to-play').classList.remove('hidden');
}
ui.$('click-to-play').onclick = () => {
  canvas.requestPointerLock?.();
  audio.init();
};
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === canvas;
  if (G.state === 'playing') ui.$('click-to-play').classList.toggle('hidden', G.locked);
});

// keyboard/mouse/touch/gamepad all arrive through InputManager now.

function switchSlot(slot) {
  if (slot === G.activeSlot || G.reloading) return;
  G.burstLeft = 0;
  G.activeSlot = slot;
  G.animator.play('unequip');
  setTimeout(() => { if (G.state === 'playing') equipWeaponModel(slot); }, getWeapon(G.slots[slot].weapon).anim.unequip * 1000);
  net.send({ t: 'switch', slot });
}
function startReload() {
  const s = G.slots[G.activeSlot];
  const w = getWeapon(s.weapon);
  if (w.melee || s.mag >= w.magSize || s.reserve <= 0 || G.reloading) return;
  G.burstLeft = 0;
  G.reloading = true;
  hud.setReloading(true, w.reloadTime);
  G.animator.play('reload');
  net.send({ t: 'reload' });
  setTimeout(() => { G.reloading = false; hud.setReloading(false); }, w.reloadTime * 1000);
}

// surface normal of the box face a shot landed on (for impact decals)
function hitNormal(box, point) {
  const n = new THREE.Vector3();
  if (!box) return n.set(0, 1, 0);
  const dx = (box.w / 2) - Math.abs(point.x - box.x);
  const dyTop = (box.y + box.h) - point.y;
  const dyBottom = point.y - box.y;
  const dz = (box.d / 2) - Math.abs(point.z - box.z);
  const min = Math.min(dx, dz, Math.min(dyTop, dyBottom));
  if (min === dx) n.set(Math.sign(point.x - box.x), 0, 0);
  else if (min === dz) n.set(0, 0, Math.sign(point.z - box.z));
  else n.set(0, dyTop < dyBottom ? 1 : -1, 0);
  return n;
}

// ---------------- combat (client prediction + server authority) ----------------
function tryFire(dt) {
  if (!input.fire) G.triggerReleased = true;
  if (!G.alive || G.reloading || G.paused) { G.burstLeft = 0; return; }
  if (G.player.sprinting) { G.burstLeft = 0; return; }

  const s = G.slots[G.activeSlot];
  const weapon = getWeapon(s.weapon);
  const now = performance.now();
  const interval = 60000 / weapon.fireRate;

  const continueBurst = G.burstLeft > 0;
  if (!continueBurst) {
    if (!input.fire) return;
    if (!weapon.auto && !G.triggerReleased) return;
    if (now < G.burstLockUntil) return;
  }
  if (now - G.lastShot < interval) return;

  if (!weapon.melee && s.mag <= 0) {
    G.burstLeft = 0;
    audio.dryFire();
    input.kbm.fire = false;
    input.touch.fire = false;
    startReload();
    return;
  }

  G.lastShot = now;
  G.triggerReleased = false;
  if (continueBurst) {
    G.burstLeft--;
    if (G.burstLeft === 0) G.burstLockUntil = now + (weapon.burstCooldown || 0.34) * 1000;
  } else if (weapon.burst > 1) {
    G.burstLeft = weapon.burst - 1;
  }

  if (!weapon.melee) { s.mag--; updateHUDWeapon(); }
  G.shotBloom = Math.min(18, G.shotBloom + 4 + (weapon.recoil || 0.5) * 4);

  const spread = G.player.ads > 0.5 ? weapon.spreadAds : weapon.spreadHip;
  const aim = G.player.aimDir();
  const origin = G.player.eyePos();
  const pellets = weapon.pellets || 1;
  const muzzleOrigin = G.muzzle ? G.muzzle.getWorldPosition(new THREE.Vector3()) : origin.clone().add(aim.clone().multiplyScalar(0.5));

  for (let p = 0; p < pellets; p++) {
    const dir = aim.clone();
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread * 2;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    const hit = raycastWorld(origin, dir, G.map.boxes, weapon.range);
    const end = hit ? origin.clone().add(dir.clone().multiplyScalar(hit.dist)) : origin.clone().add(dir.clone().multiplyScalar(weapon.range));
    G.effects.tracer(muzzleOrigin, end);
    if (hit) {
      const n = hitNormal(hit.box, end);
      const impactColor = hit.box.t === 'metal' || hit.box.t === 'container' ? 0xfff0b0 : 0xffb060;
      G.effects.impact(end, impactColor, n);
    }
  }
  if (!weapon.melee && G.muzzle) {
    G.effects.muzzleSmoke(muzzleOrigin, aim.clone().multiplyScalar(-1));
    G.effects.shell(muzzleOrigin.clone().add(new THREE.Vector3(0.05, -0.02, 0.08)), aim);
  }

  // feedback
  audio.shoot(weapon.id);
  fireMuzzleFlash(G.muzzle);
  G.animator.addRecoil(weapon.recoil * 0.35);
  G.animator.play('shoot');
  G.player.addRecoilKick(weapon.recoil * 0.5);
  if (weapon.melee) G.animator.play('melee');

  net.send({ t: 'shoot', weapon: weapon.id, origin: { x: origin.x, y: origin.y, z: origin.z }, dir: { x: aim.x, y: aim.y, z: aim.z }, ads: G.player.ads > 0.5 });
}

// ---------------- scoreboard toggle (Tab) ----------------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Tab' && G.state === 'playing' && !G.paused) {
    e.preventDefault();
    G.tabHeld = true;
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Tab') G.tabHeld = false;
});

// ---------------- input sync ----------------
setInterval(() => {
  if (G.state !== 'playing' || !G.player) return;
  net.send({
    t: 'input',
    pos: { x: G.player.pos.x, y: G.player.pos.y, z: G.player.pos.z },
    yaw: G.player.yaw, pitch: G.player.pitch,
    vel: { x: G.player.vel.x, y: G.player.vel.y, z: G.player.vel.z },
    crouch: !!G.player.crouch,
  });
}, 50);

// ---------------- main loop ----------------
let lastT = performance.now();
let fpsAccum = 0, fpsFrames = 0, fpsValue = 0;
let lastRenderT = 0;
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  // frame cap: skip rendering while inside the cap window (input still processes)
  const cap = settings.fpsCap || 0;
  if (cap > 0) {
    const minDelta = 1000 / cap - 1.5;
    if (now - lastRenderT < minDelta) return;
  }
  lastRenderT = now;

  // dynamic resolution keeps frame pacing on weak hardware
  if (G.state === 'playing' && !G.paused) dynRes.update(dt, renderer);

  // fps counter
  fpsAccum += dt; fpsFrames++;
  if (fpsAccum >= 0.5) {
    fpsValue = Math.round(fpsFrames / fpsAccum);
    fpsAccum = 0; fpsFrames = 0;
    const el = document.getElementById('fps-counter');
    if (el && settings.showFps) el.textContent = `${fpsValue} FPS`;
  }

  input.update(dt);

  if (G.state === 'playing' && G.player && !G.paused) {
    const s = G.slots[G.activeSlot];
    const weapon = getWeapon(s.weapon);
    if (G.alive) {
      input.applyTo(G.player);
      G.player.update(dt, G.map.boxes, weapon.moveSpeed);
      tryFire(dt);
      const mdx = G.player.lastMouseDX || 0;
      const mdy = G.player.lastMouseDY || 0;
      G.player.lastMouseDX *= Math.exp(-22 * dt);
      G.player.lastMouseDY *= Math.exp(-22 * dt);
      G.animator.update(dt, {
        speed: G.player.speed2D(),
        grounded: G.player.grounded,
        ads: G.player.ads,
        sprinting: G.player.sprinting,
        strafe: G.player.strafe || 0,
        velY: G.player.vel.y,
        mouseDX: mdx,
        mouseDY: mdy,
      });

      // sniper scope optics & viewmodel cull
      const scopeAlpha = weapon.scoped ? Math.max(0, Math.min(1, (G.player.ads - 0.52) / 0.32)) : 0;
      hud.setScope(scopeAlpha);
      if (G.weaponRig) G.weaponRig.visible = scopeAlpha < 0.72;

      // dynamic crosshair bloom (shrinks cleanly with ADS, opens when running/jumping/firing)
      G.shotBloom = Math.max(0, G.shotBloom - 34 * dt);
      const speedSpread = Math.min(12, G.player.speed2D() * 1.4) + (G.player.grounded ? 0 : 7);
      const adsShrink = 1 - G.player.ads * 0.78;
      hud.setSpread((speedSpread + G.shotBloom) * adsShrink - G.player.ads * 2);

      hud.setState(G.player.state + (G.player.ads > 0.5 ? ' • ADS' : ''));
    } else {
      hud.setScope(0);
      if (G.weaponRig) G.weaponRig.visible = true;
    }
    hud.setScoreboard(G.tabHeld && G.lastSnapshot?.players, G.lastSnapshot?.players || [], G.yourId, G.mode?.toUpperCase());
    updateMuzzleFlash(G.muzzle, dt);
    // remote rigs interpolation
    for (const rig of G.rigs.values()) {
      if (!rig.target) continue;
      const t = rig.target;
      if (t.weapon) rig.setWeaponType(t.weapon);
      rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, t.pos.x, 12, dt);
      rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, t.pos.y, 12, dt);
      rig.group.position.z = THREE.MathUtils.damp(rig.group.position.z, t.pos.z, 12, dt);
      rig.update(dt, { pos: rig.group.position, yaw: t.yaw, pitch: t.pitch, vel: t.vel, alive: t.alive, crouch: !!t.crouch });
    }
    if (G.world) G.world.update(dt, G.player ? G.player.pos : null);
    G.effects.update(dt);
    hud.update(dt);
    devtools.update(dt, {
      player: G.player, animator: G.animator,
      extra: `room ${G.mode} • map ${G.map.id} • alive ${G.alive}`,
    });
    renderFrame();
  } else if (G.state === 'playing' && G.paused) {
    hud.setScoreboard(false);
    // paused mid-match: hold the last frame, no simulation, no menu previews
    renderFrame();
  } else {
    // menu previews (weapon showcase only — no player stand-ins)
    if (G.world) G.world.update(dt, null);
    ui.renderPreview(dt);
    devtools.update(dt, {});
    renderFrame();
  }
}
loop();

// ---------------- diagnostics wiring ----------------
net.hooks.recv = () => devtools.countRecv();
net.hooks.sent = () => devtools.countSent();


// ============================================================
// Application shell: boot sequence, pause menu, banners, PWA
// ============================================================

function $(id) { return document.getElementById(id); }

function showPause(reason) {
  const el = $('pause-menu');
  if (!el || G.state !== 'playing') return;
  $('pause-reason').textContent = reason === 'hidden'
    ? 'The game was paused when the app lost focus.'
    : reason === 'audio' ? 'Paused by an audio interruption.'
    : 'Paused.';
  el.classList.remove('hidden');
  syncPauseControls();
}

function hidePause() {
  $('pause-menu')?.classList.add('hidden');
}

function resumeGame() {
  hidePause();
  G.paused = false;
  touch.setEditing(false);
  if (G.state === 'playing' && input.scheme !== 'touch') canvas.requestPointerLock?.();
  audio.init();
}

function syncPauseControls() {
  const s = settings;
  const set = (id, v) => { const el = $(id); if (el) el.value = v; };
  set('pause-sens', s.sens);
  set('pause-fov', s.fov);
  set('pause-quality', s.quality || 'auto');
  set('pause-vol', s.volMaster);
  const lbl = (id, txt) => { const el = $(id); if (el) el.textContent = txt; };
  lbl('pause-sens-v', Number(s.sens).toFixed(2));
  lbl('pause-fov-v', s.fov);
  lbl('pause-vol-v', `${Math.round(s.volMaster * 100)}%`);
  const fps = $('pause-fps'); if (fps) fps.checked = !!s.showFps;
  const bat = $('pause-battery'); if (bat) bat.checked = !!s.battery;
}

const persistSettings = () => {
  try { localStorage.setItem('fragline-settings', JSON.stringify(settings)); } catch {}
  ui.applySettings();
  applyGraphics();
};

function bindPause() {
  $('pause-resume').onclick = () => resumeGame();
  $('hud-pause').onclick = () => { if (G.state === 'playing') showPause('manual'); };
  const onChange = () => persistSettings();
  for (const id of ['pause-sens', 'pause-fov', 'pause-vol']) {
    $(id).oninput = () => {
      const key = id === 'pause-sens' ? 'sens' : id === 'pause-fov' ? 'fov' : 'volMaster';
      settings[key] = parseFloat($(id).value);
      syncPauseControls();
      onChange();
    };
  }
  $('pause-quality').onchange = () => { settings.quality = $('pause-quality').value; onChange(); };
  $('pause-fps').onchange = () => { settings.showFps = $('pause-fps').checked; onChange(); };
  $('pause-battery').onchange = () => {
    settings.battery = $('pause-battery').checked;
    if (settings.battery && settings.quality === 'auto') settings.quality = 'auto';
    onChange();
  };
  $('pause-touch-layout').onclick = () => { touch.showEditor(); };
  $('pause-touch-toggle').onclick = () => {
    settings.touchControls = touch.enabled ? 'off' : 'on';
    persistSettings();
    syncTouchVisibility();
    if (!touch.enabled) hidePause();
  };
  $('pause-leave').onclick = () => { hidePause(); G.paused = false; leaveMatch(); };
}

// ---------- connection banners ----------
function showConnBanner(text) {
  const b = $('conn-banner');
  if (!b) return;
  $('conn-text').textContent = text;
  b.classList.remove('hidden');
}
function hideConnBanner() { $('conn-banner')?.classList.add('hidden'); }

net.on('disconnected', () => showConnBanner('Connection lost — reconnecting…'));
net.on('reconnecting', (m) => showConnBanner(`Connection lost — retrying (${m.attempt}/${m.max})…`));
net.on('reconnected', () => {
  hideConnBanner();
  // re-authenticate so the account stays attached to the new socket
  const name = net.profile?.username;
  if (name) net.send({ t: 'guest', username: name });
  updates.check(true);
});
net.on('reconnectFailed', () => {
  showConnBanner('Cannot reach the server.');
  $('conn-retry').textContent = 'Retry now';
});
net.on('connectFailed', (e) => showConnBanner(`Cannot reach ${e?.url || 'the server'}`));
$('conn-retry').onclick = () => { net.reconnectNow(); };

// ---------- update banner ----------
$('update-dismiss').onclick = () => updates.hide();
$('update-reload').onclick = () => { updates.hide(); location.reload(); };

// ---------- PWA install ----------
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (!localStorage.getItem('fragline-install-dismissed')) $('install-banner')?.classList.remove('hidden');
});
$('install-dismiss').onclick = () => {
  $('install-banner')?.classList.add('hidden');
  try { localStorage.setItem('fragline-install-dismissed', '1'); } catch {}
};
$('install-btn').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  try { await installPrompt.userChoice; } catch {}
  installPrompt = null;
  $('install-banner')?.classList.add('hidden');
};
window.addEventListener('appinstalled', () => {
  $('install-banner')?.classList.add('hidden');
  try { localStorage.setItem('fragline-install-dismissed', '1'); } catch {}
});

// ---------- boot sequence ----------
const boot = new BootSequence({
  net, settings,
  el: {
    screen: $('screen-boot'),
    bar: $('boot-fill'),
    label: $('boot-label'),
    detail: $('boot-detail'),
    pct: $('boot-pct'),
    error: $('boot-error'),
    retry: $('boot-retry'),
    serverRow: $('boot-server-row'),
    serverInput: $('boot-server'),
  },
  onReady: ({ caps: detected, graphics }) => {
    bootCaps = detected;
    ui.showDetectedHardware?.(detected);
    $('screen-boot').classList.remove('active');
    $('screen-login').classList.add('active');
    applyGraphics();
    syncTouchVisibility(detectInputScheme(detected));
    updates.check(true);
    // service worker: makes the installed app work offline and start fast
    registerServiceWorker();
  },
  onFatal: (err) => console.warn('[fragline] startup failed:', err?.message),
});

let bootCaps = caps;

$('boot-retry').onclick = () => {
  net.close();
  boot.retry();
};
$('boot-server-apply').onclick = () => {
  const value = $('boot-server').value.trim();
  if (!value) return;
  net.setServer(value);
  net.close();
  boot.retry();
};

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;
  // Native shells (Android/iOS) bundle the client inside the app, so a service
  // worker would only risk serving stale assets after an app update.
  if (window.fraglineConfig && window.fraglineConfig.native) return;

  // A new worker taking control means new code is on disk. Reload so the
  // running page uses it — but never in the middle of a match.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A first install claims the page immediately; that page was served from
    // the network, so there is nothing stale to reload away from.
    if (reloading || !hadController) return;
    if (G.state === 'playing') {
      ui.toast?.('Update ready — it applies after this match');
      return;
    }
    reloading = true;
    location.reload();
  });

  navigator.serviceWorker.register('/sw.js').then((reg) => {
    // force a check for a new worker on every load
    reg.update?.().catch(() => {});
    if (reg.waiting) reg.waiting.postMessage('skip-waiting');
    if (!hadController) return; // first install: nothing to reload for
  }).catch((err) => {
    console.warn('[fragline] service worker unavailable:', err.message);
  });
}

// ---- settings events from the UI ----
addEventListener('fragline-settings', () => {
  applyGraphics();
  syncTouchVisibility();
  hud.buildCrosshair();
});
addEventListener('fragline-touch-layout', () => touch.showEditor());
addEventListener('fragline-touch-reset', () => touch.resetLayout());

// ---------------- boot ----------------
bindPause();
boot.run();

