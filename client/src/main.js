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
import { buildWeaponModel, buildMuzzleFlash, fireMuzzleFlash, updateMuzzleFlash } from './viewmodel.js';
import { buildWorld, CharacterRig, Effects } from './world.js';
import { HUD } from './hud.js';
import { UI, DEFAULT_SETTINGS, DEFAULT_KEYBINDS } from './ui.js';
import { DevTools } from './devtools.js';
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
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  alive: true, locked: false,
  snapshots: [], lastSnapshot: null,
  matchEndData: null,
  inputTimer: 0,
};

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}

// ---------------- graphics quality ----------------
const QUALITY = {
  low:    { pixelRatio: 0.75, shadows: false, particles: 0.5, shadowSize: 512 },
  medium: { pixelRatio: 1,    shadows: true,  particles: 0.8, shadowSize: 1024 },
  high:   { pixelRatio: 2,    shadows: true,  particles: 1,   shadowSize: 2048 },
};
function applyGraphics() {
  const q = QUALITY[settings.quality] || QUALITY.high;
  const pr = Math.min(devicePixelRatio, q.pixelRatio) * (settings.renderScale || 1);
  renderer.setPixelRatio(Math.max(0.5, pr));
  renderer.shadowMap.enabled = settings.shadows !== false && q.shadows;
  renderer.shadowMap.type = settings.quality === 'low' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  renderer.shadowMap.needsUpdate = true;
  resize();
  document.getElementById('fps-counter').classList.toggle('hidden', !settings.showFps);
  if (G.effects) G.effects.setQuality(settings.particles === false ? 0 : q.particles);
}
addEventListener('resize', resize);
resize();
applyGraphics();
addEventListener('fragline-settings', () => applyGraphics());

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
  if (G.world) scene.remove(G.world.group);
  G.world = buildWorld(scene, G.map, settings);
  G.effects = new Effects(scene, settings);
  G.effects.setQuality(settings.particles === false ? 0 : (QUALITY[settings.quality] || QUALITY.high).particles);
  // player
  G.player = new PlayerController(camera, settings, keybinds);
  G.player.reset(m.spawn, 0);
  G.player.onStep = (run) => audio.footstep(run);
  G.player.onJump = () => audio.jump();
  G.player.onLand = (v) => audio.land();
  G.player.onSlide = () => audio.slide();
  // weapon rig
  if (G.weaponRig) scene.remove(G.weaponRig);
  G.weaponRig = new THREE.Group();
  camera.add(G.weaponRig);
  scene.add(camera);
  G.muzzle = buildMuzzleFlash();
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
  equipWeaponModel('primary', true);
  const enemyCol = parseInt((settings.enemyColor || '#ff6b6b').slice(1), 16);
  for (const rig of G.rigs.values()) rig.setName(rig.nameText, rig.team === G.team && !G.ffa ? '#7dd87d' : settings.enemyColor || '#ff9aa5');
  G.player.bobEnabled = settings.bob !== false;
  hud.setMode(m.mode.toUpperCase());
  hud.setRespawn(false);
  hud.setReloading(false);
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
  G.weaponRig.add(model);
  G.animator.setWeapon(weapon);
  if (G.player) G.player.adsZoom = weapon.adsZoom;
  if (!instant) G.animator.play('equip');
  // muzzle position per weapon length
  G.muzzle.position.set(0, 0.02, weapon.id === 'longbow' ? -0.72 : weapon.id === 'knife' ? -0.35 : -0.5);
  updateHUDWeapon();
}

function updateHUDWeapon() {
  const s = G.slots[G.activeSlot];
  const weapon = getWeapon(s.weapon);
  hud.setWeapon(weapon.name, s.mag, s.reserve,
    Object.entries(G.slots).map(([slot, v]) => ({ slot, label: v.label, name: getWeapon(v.weapon).name })),
    G.activeSlot);
}

net.on('roster', (m) => {
  for (const p of m.players) {
    if (p.id === G.yourId) continue;
    if (!G.rigs.has(p.id)) {
      const rig = new CharacterRig(0x3a6ea5, 0xd8d8d8, p.team);
      rig.setName(p.name, p.team === G.team && !G.ffa ? '#7dd87d' : '#ff9aa5');
      scene.add(rig.group);
      G.rigs.set(p.id, rig);
    }
  }
});

net.on('authOk', (m) => { devtools.setAuthorized(!!m.dev); });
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
      rig = new CharacterRig(p.avatar?.color ?? 0x3a6ea5, p.avatar?.accent ?? 0xd8d8d8, p.team);
      rig.setName(p.name, p.team === G.team && !G.ffa ? '#7dd87d' : '#ff9aa5');
      scene.add(rig.group);
      G.rigs.set(p.id, rig);
    }
    // interpolate toward snapshot
    rig.target = p;
  }
});

net.on('ammo', (m) => {
  const s = G.slots[G.activeSlot];
  if (s && s.weapon === m.weapon) { s.mag = m.mag; s.reserve = m.reserve; updateHUDWeapon(); }
});
net.on('reloading', () => { G.reloading = true; hud.setReloading(true); });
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
  ui.$('me-title').textContent = m.practice ? 'PRACTICE COMPLETE' : won ? 'VICTORY' : 'DEFEAT';
  ui.$('me-title').style.color = won ? 'var(--good)' : 'var(--danger)';
  ui.$('me-score').textContent = `Final score ${m.score.A} — ${m.score.B}`;
  ui.$('me-rewards').textContent = m.practice ? 'Practice — no rewards' : `+${me?.xp || 0} XP • +${me?.credits || 0} ◈`;
  ui.$('me-table').innerHTML = `<tr><th>Player</th><th>K</th><th>D</th></tr>` +
    m.results.sort((a, b) => b.kills - a.kills).map(r =>
      `<tr${r.id === G.yourId ? ' style="color:var(--accent2);font-weight:700"' : ''}><td>${r.name}${r.isBot ? ' (bot)' : ''}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`).join('');
  ui.$('match-end').classList.remove('hidden');
  if (won) audio.victory(); else audio.defeat();
  net.send({ t: 'getProfile' });
});
ui.$('me-rematch').onclick = () => { net.send({ t: 'rematch' }); ui.$('match-end').classList.add('hidden'); };
ui.$('me-leave').onclick = () => leaveMatch();
function leaveMatch() {
  net.send({ t: 'leaveMatch' });
  G.state = 'menu';
  ui.$('screen-game').classList.remove('active');
  ui.$('screen-app').classList.add('active');
  ui.$('match-end').classList.add('hidden');
  ui.showPage('home');
  audio.startMusic();
}
net.on('leftMatch', () => {});

// ---------------- pointer lock ----------------
function showClickToPlay() { ui.$('click-to-play').classList.remove('hidden'); }
ui.$('click-to-play').onclick = () => canvas.requestPointerLock();
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === canvas;
  if (G.state === 'playing') ui.$('click-to-play').classList.toggle('hidden', G.locked);
});
document.addEventListener('mousemove', (e) => {
  if (!G.locked || G.state !== 'playing' || !G.alive) return;
  G.player.look(e.movementX, e.movementY);
});
document.addEventListener('mousedown', (e) => {
  if (!G.locked || G.state !== 'playing' || !G.alive) return;
  if (e.button === 0) G.firing = true;
  if (e.button === 2) G.player.adsHeld = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) G.firing = false;
  if (e.button === 2) G.player.adsHeld = false;
});
document.addEventListener('contextmenu', e => e.preventDefault());

// ---------------- keyboard ----------------
document.addEventListener('keydown', (e) => {
  if (G.state !== 'playing') return;
  G.player.keys.add(e.code);
  if (!G.alive) return;
  if (e.code === keybinds.reload) startReload();
  if (e.code === keybinds.inspect) G.animator.play('inspect');
  if (e.code === keybinds.slot1) switchSlot('primary');
  if (e.code === keybinds.slot2) switchSlot('secondary');
  if (e.code === keybinds.slot3) switchSlot('melee');
});
document.addEventListener('keyup', (e) => G.player.keys.delete(e.code));

function switchSlot(slot) {
  if (slot === G.activeSlot || G.reloading) return;
  G.activeSlot = slot;
  G.firing = false;
  G.animator.play('unequip');
  setTimeout(() => { if (G.state === 'playing') equipWeaponModel(slot); }, getWeapon(G.slots[slot].weapon).anim.unequip * 1000);
  net.send({ t: 'switch', slot });
}
function startReload() {
  const s = G.slots[G.activeSlot];
  const w = getWeapon(s.weapon);
  if (w.melee || s.mag >= w.magSize || s.reserve <= 0 || G.reloading) return;
  G.reloading = true;
  hud.setReloading(true);
  G.animator.play('reload');
  net.send({ t: 'reload' });
  setTimeout(() => { G.reloading = false; hud.setReloading(false); }, w.reloadTime * 1000);
}

// ---------------- combat (client prediction + server authority) ----------------
function tryFire(dt) {
  if (!G.firing || !G.alive || G.reloading) return;
  const s = G.slots[G.activeSlot];
  const weapon = getWeapon(s.weapon);
  const now = performance.now();
  const interval = 60000 / weapon.fireRate;
  if (now - G.lastShot < interval) return;
  // can't fire while sprinting
  if (G.player.sprinting) return;
  if (!weapon.melee && s.mag <= 0) { audio.dryFire(); G.firing = false; startReload(); return; }
  G.lastShot = now;
  if (!weapon.melee) { s.mag--; updateHUDWeapon(); }

  // spread direction (visual + sent; server re-rolls authoritatively)
  const spread = G.player.ads > 0.5 ? weapon.spreadAds : weapon.spreadHip;
  const dir = G.player.aimDir();
  dir.x += (Math.random() - 0.5) * spread * 2;
  dir.y += (Math.random() - 0.5) * spread * 2;
  dir.z += (Math.random() - 0.5) * spread * 2;
  dir.normalize();
  const origin = G.player.eyePos();

  // tracer endpoint (local raycast for visuals only)
  const hit = raycastWorld(origin, dir, G.map.boxes, weapon.range);
  const end = hit ? origin.clone().add(dir.clone().multiplyScalar(hit.dist)) : origin.clone().add(dir.clone().multiplyScalar(weapon.range));
  G.effects.tracer(origin.clone().add(dir.clone().multiplyScalar(0.5)), end);
  if (hit) G.effects.impact(end);

  // feedback
  audio.shoot(weapon.id);
  fireMuzzleFlash(G.muzzle);
  G.animator.addRecoil(weapon.recoil * 0.35);
  G.animator.play('shoot');
  G.player.addRecoilKick(weapon.recoil * 0.5);
  if (weapon.melee) G.animator.play('melee');

  net.send({ t: 'shoot', weapon: weapon.id, origin: { x: origin.x, y: origin.y, z: origin.z }, dir: { x: dir.x, y: dir.y, z: dir.z }, ads: G.player.ads > 0.5 });
}

// ---------------- input sync ----------------
setInterval(() => {
  if (G.state !== 'playing' || !G.player) return;
  net.send({
    t: 'input',
    pos: { x: G.player.pos.x, y: G.player.pos.y, z: G.player.pos.z },
    yaw: G.player.yaw, pitch: G.player.pitch,
    vel: { x: G.player.vel.x, y: G.player.vel.y, z: G.player.vel.z },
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

  // fps counter
  fpsAccum += dt; fpsFrames++;
  if (fpsAccum >= 0.5) {
    fpsValue = Math.round(fpsFrames / fpsAccum);
    fpsAccum = 0; fpsFrames = 0;
    const el = document.getElementById('fps-counter');
    if (el && settings.showFps) el.textContent = `${fpsValue} FPS`;
  }

  if (G.state === 'playing' && G.player) {
    const s = G.slots[G.activeSlot];
    const weapon = getWeapon(s.weapon);
    if (G.alive) {
      G.player.update(dt, G.map.boxes, weapon.moveSpeed);
      tryFire(dt);
      G.animator.update(dt, {
        speed: G.player.speed2D(), grounded: G.player.grounded,
        ads: G.player.ads, sprinting: G.player.sprinting,
        mouseDX: G.player.mouseDX, mouseDY: G.player.mouseDY,
      });
      hud.setState(G.player.state + (G.player.ads > 0.5 ? ' • ADS' : ''));
    }
    updateMuzzleFlash(G.muzzle, dt);
    // remote rigs interpolation
    for (const rig of G.rigs.values()) {
      if (!rig.target) continue;
      const t = rig.target;
      rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, t.pos.x, 12, dt);
      rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, t.pos.y, 12, dt);
      rig.group.position.z = THREE.MathUtils.damp(rig.group.position.z, t.pos.z, 12, dt);
      rig.update(dt, { pos: rig.group.position, yaw: t.yaw, pitch: t.pitch, vel: t.vel, alive: t.alive, crouch: false });
    }
    G.effects.update(dt);
    hud.update(dt);
    devtools.update(dt, {
      player: G.player, animator: G.animator,
      extra: `room ${G.mode} • map ${G.map.id} • alive ${G.alive}`,
    });
    renderer.render(scene, camera);
  } else {
    // menu previews
    ui.renderPreview(dt);
    ui.renderAvatar(dt);
    devtools.update(dt, {});
    renderer.render(scene, camera);
  }
}
loop();

// ---------------- diagnostics wiring ----------------
net.hooks.recv = () => devtools.countRecv();
net.hooks.sent = () => devtools.countSent();

// ---------------- boot ----------------
net.connect();
