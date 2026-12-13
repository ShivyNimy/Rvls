// ============================================================
// FRAGLINE — authoritative game server
// HTTP static host + WebSocket match server.
// Server owns: accounts, matchmaking, damage, ammo, score,
// progression rewards. Clients never decide outcomes.
// ============================================================
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { WEAPONS, getWeapon } from '../shared/weapons.js';
import { getMap, MAP_LIST } from '../shared/maps.js';
import { PLAYER, collide, tryStepUp, raycastWorld, raycastPlayer, clamp } from '../shared/physics.js';
import * as DB from './db.js';
import * as PROG from './progression.js';
import { APP_INFO } from '../shared/app-info.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DEFAULT_PORT = Number(process.env.PORT || 3000);
let runtime = { port: DEFAULT_PORT, voteMs: Number(process.env.FRAGLINE_VOTE_MS || 8000) };
// developer accounts are authorised by an explicit server-side allowlist;
// clients can never grant themselves access
const DEV_USERS = new Set((process.env.FRAGLINE_DEV_USERS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
export function configure({ devUsers = [], voteMs = 8000 } = {}) {
  for (const u of devUsers) DEV_USERS.add(String(u).trim().toLowerCase());
  runtime.voteMs = voteMs;
}

// ---------------- static file host ----------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const http = createServer((req, res) => {
  let p = req.url.split('?')[0];
  if (p === '/') p = '/index.html';
  // ---------------- API ----------------
  if (p.startsWith('/api/')) {
    const json = (obj, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify(obj));
    };
    if (p === '/api/version') return json(APP_INFO);
    if (p === '/api/health') return json({ ok: true, uptime: Math.round(process.uptime()), rooms: rooms.size, clients: clients.size });
    if (p === '/api/config') return json({
      version: APP_INFO.version, protocol: APP_INFO.protocol,
      voteMs: runtime.voteMs, modes: Object.keys(MODES),
      maps: MAP_LIST.map(m => ({ id: m.id, name: m.name })),
    });
    return json({ error: 'unknown endpoint' }, 404);
  }
  let file = null;
  if (p.startsWith('/vendor/')) file = join(ROOT, 'node_modules/three/build', p.slice(8));
  else if (p.startsWith('/shared/')) file = join(ROOT, 'shared', p.slice(8));
  else if (p.startsWith('/src/')) file = join(ROOT, 'client/src', p.slice(5));
  else if (p.startsWith('/css/')) file = join(ROOT, 'client/css', p.slice(5));
  else if (p === '/index.html') file = join(ROOT, 'client/index.html');
  else if (p === '/manifest.webmanifest') file = join(ROOT, 'client/manifest.webmanifest');
  else if (p === '/sw.js') file = join(ROOT, 'client/sw.js');
  else if (p.startsWith('/icons/')) file = join(ROOT, 'client/icons', p.slice(7));
  else if (p === '/launch' || p === '/launch.html') file = join(ROOT, 'desktop/web/launcher.html');
  else if (p.startsWith('/desktop/')) file = join(ROOT, 'desktop/web', p.slice(9));
  if (!file || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  const ext = extname(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' || ext === '.js' ? 'no-cache' : 'public, max-age=3600',
    'Service-Worker-Allowed': '/',
  });
  res.end(readFileSync(file));
});

// ---------------- game modes ----------------
const MODES = {
  '1v1': { name: '1v1 Duel', size: 1, teams: 2, scoreTarget: 5, time: 300, ffa: false },
  '2v2': { name: '2v2 Team Duel', size: 2, teams: 2, scoreTarget: 15, time: 360, ffa: false },
  '3v3': { name: '3v3 Team Battle', size: 3, teams: 2, scoreTarget: 25, time: 420, ffa: false },
  '4v4': { name: '4v4 Team Battle', size: 4, teams: 2, scoreTarget: 30, time: 480, ffa: false },
  'ffa': { name: 'Free For All', size: 8, teams: 0, scoreTarget: 15, time: 360, ffa: true },
  'tdm': { name: 'Team Deathmatch', size: 5, teams: 2, scoreTarget: 40, time: 480, ffa: false },
  'practice': { name: 'Practice', size: 3, teams: 2, scoreTarget: 9999, time: 600, ffa: false },
};
// Bot skill drives aim error, reaction time and how hard they push. A match
// started through `playBots` picks one of these instead of the random default.
const BOT_DIFFICULTY = {
  recruit: { label: 'Recruit', skill: 0.34, reaction: 320, aggression: 0.55 },
  veteran: { label: 'Veteran', skill: 0.62, reaction: 190, aggression: 0.8 },
  elite: { label: 'Elite', skill: 0.88, reaction: 110, aggression: 1 },
};
const BOT_NAMES = ['Vex', 'Rook', 'Nova', 'Juno', 'Kade', 'Mira', 'Onyx', 'Pax', 'Sable', 'Talon', 'Wren', 'Zeph', 'Ivy', 'Dusk', 'Rune', 'Echo'];
const BOT_WEAPONS = ['vk7', 'viper', 'wasp9', 'striker', 'mule12', 'warden', 'kestrel', 'longbow', 'spectre'];

// ---------------- connection / session state ----------------
const clients = new Map(); // ws -> session
const queues = new Map(); // mode -> [session]
const parties = new Map(); // code -> { leader, members:Set<session> }
let matchSeq = 0;

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(room, obj, except = null) {
  for (const p of room.players.values()) {
    if (p.ws && p.ws !== except) send(p.ws, obj);
  }
}

// ---------------- match room ----------------
class Room {
  constructor(mode, mapId) {
    this.id = 'm' + (++matchSeq);
    this.mode = mode;
    this.cfg = MODES[mode];
    this.map = getMap(mapId);
    this.difficulty = null;   // set for bot matches started from the Bots panel
    this.unranked = false;    // true when the match is you vs bots (no stats)
    this.players = new Map(); // id -> player state
    this.score = { A: 0, B: 0 };
    this.timeLeft = this.cfg.time;
    this.state = 'live';
    this.tick = 0;
    this.spawnIdx = { A: 0, B: 0, FFA: 0 };
  }
  spawnFor(team) {
    const list = this.cfg.ffa ? this.map.spawns.FFA : this.map.spawns[team];
    const i = this.spawnIdx[team]++ % list.length;
    const s = list[i];
    return { x: s[0], y: s[1], z: s[2] };
  }
  addPlayer(session, team, isBot = false, botName = null) {
    const user = session?.user;
    const id = isBot ? 'bot' + Math.random().toString(36).slice(2, 8) : session.id;
    const loadout = user?.loadout || { primary: 'vk7', secondary: 'p9', melee: 'knife', skin: 0 };
    const slots = {
      primary: { weapon: loadout.primary, mag: getWeapon(loadout.primary).magSize, reserve: getWeapon(loadout.primary).reserve },
      secondary: { weapon: loadout.secondary, mag: getWeapon(loadout.secondary).magSize, reserve: getWeapon(loadout.secondary).reserve },
      melee: { weapon: loadout.melee, mag: Infinity, reserve: Infinity },
    };
    const p = {
      id, name: isBot ? botName : user.username, userId: user?.id || null,
      ws: isBot ? null : session.ws, isBot, team,
      pos: this.spawnFor(team), vel: { x: 0, y: 0, z: 0 },
      yaw: 0, pitch: 0, crouch: false, hp: 100, alive: true, respawnAt: 0,
      slots, slot: 'primary', lastShot: 0, reloadUntil: 0, reloadSlot: null,
      kills: 0, deaths: 0, skin: loadout.skin || 0,
      headshots: 0, shotsFired: 0, shotsHit: 0, streak: 0, bestStreak: 0,
      avatar: user?.avatar || { color: 0x3a6ea5, accent: 0xd8d8d8 },
      bot: isBot ? {
        wp: null, thinkAt: 0, burst: 0, burstPause: 0, strafe: 1, jumpAt: 0,
        skill: this.difficulty
          ? BOT_DIFFICULTY[this.difficulty].skill * (0.92 + Math.random() * 0.16)
          : 0.45 + Math.random() * 0.4,
        reaction: this.difficulty ? BOT_DIFFICULTY[this.difficulty].reaction : 240,
        aggression: this.difficulty ? BOT_DIFFICULTY[this.difficulty].aggression : 0.7,
      } : null,
      lastInputAt: Date.now(),
    };
    this.players.set(id, p);
    return p;
  }
  enemiesOf(p) {
    const out = [];
    for (const q of this.players.values()) {
      if (q.id === p.id || !q.alive) continue;
      if (!this.cfg.ffa && q.team === p.team) continue;
      out.push(q);
    }
    return out;
  }
}

const rooms = new Map();
const privateRooms = new Map(); // code -> room
function privateCode() {
  let c;
  do { c = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (privateRooms.has(c));
  return c;
}

// ---------------- combat (server-authoritative) ----------------
function damageAt(weapon, dist) {
  if (dist <= weapon.falloffStart) return weapon.damage;
  if (dist >= weapon.falloffEnd) return weapon.damage * 0.45;
  const t = (dist - weapon.falloffStart) / (weapon.falloffEnd - weapon.falloffStart);
  return weapon.damage * (1 - 0.55 * t);
}

function handleShoot(room, shooter, msg) {
  if (!shooter.alive || room.state !== 'live') return;
  const slot = shooter.slots[shooter.slot];
  const weapon = getWeapon(slot.weapon);
  const now = Date.now();
  const interval = 60000 / weapon.fireRate;
  if (now - shooter.lastShot < interval * 0.85) return; // rate limit
  if (shooter.reloadUntil > now) return;
  if (!weapon.melee && slot.mag <= 0) { if (shooter.ws) send(shooter.ws, { t: 'dryfire' }); return; }
  shooter.lastShot = now;

  const origin = msg.origin, dir = msg.dir;
  if (!origin || !dir || !isFinite(origin.x + origin.y + origin.z + dir.x + dir.y + dir.z)) return;
  const dLen = Math.hypot(dir.x, dir.y, dir.z);
  if (dLen < 0.5 || dLen > 1.5) return;
  dir.x /= dLen; dir.y /= dLen; dir.z /= dLen;

  // validate shot direction is plausibly aligned with reported aim
  const aim = { x: -Math.sin(shooter.yaw) * Math.cos(shooter.pitch), y: Math.sin(shooter.pitch), z: -Math.cos(shooter.yaw) * Math.cos(shooter.pitch) };
  const dot = aim.x * dir.x + aim.y * dir.y + aim.z * dir.z;
  if (dot < 0.86) return; // >~30deg off aim = rejected

  if (!weapon.melee) slot.mag--;

  const worldHit = raycastWorld(origin, dir, room.map.boxes, weapon.range);
  const worldDist = worldHit ? worldHit.dist : weapon.range;

  if (weapon.melee) {
    // melee: nearest enemy within range & cone
    let best = null, bestD = weapon.range;
    for (const e of room.enemiesOf(shooter)) {
      const dx = e.pos.x - origin.x, dy = (e.pos.y + 1) - origin.y, dz = e.pos.z - origin.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < bestD && (dx * dir.x + dy * dir.y + dz * dir.z) / (d || 1) > 0.5) { best = e; bestD = d; }
    }
    if (best) applyDamage(room, shooter, best, weapon.damage, false, weapon);
    broadcast(room, { t: 'shot', id: shooter.id, weapon: slot.weapon }, shooter.ws);
    if (shooter.ws) send(shooter.ws, { t: 'ammo', mag: slot.mag, reserve: slot.reserve, weapon: slot.weapon });
    return;
  }

  // pellets: server rolls each pellet with weapon spread around dir
  shooter.shotsFired = (shooter.shotsFired || 0) + weapon.pellets;
  const ends = [];
  for (let i = 0; i < weapon.pellets; i++) {
    const spread = msg.ads ? weapon.spreadAds : weapon.spreadHip;
    const d = perturbDir(dir, spread);
    const wHit = raycastWorld(origin, d, room.map.boxes, weapon.range);
    const wDist = wHit ? wHit.dist : weapon.range;
    let best = null, bestDist = wDist, bestHead = false;
    for (const e of room.enemiesOf(shooter)) {
      const hit = raycastPlayer(origin, d, e, weapon.range);
      if (hit && hit.dist < bestDist) { best = e; bestDist = hit.dist; bestHead = hit.head; }
    }
    ends.push({
      x: +(origin.x + d.x * bestDist).toFixed(2),
      y: +(origin.y + d.y * bestDist).toFixed(2),
      z: +(origin.z + d.z * bestDist).toFixed(2),
    });
    if (best) {
      shooter.shotsHit = (shooter.shotsHit || 0) + 1;
      const dmg = damageAt(weapon, bestDist) * (bestHead ? weapon.headshotMult : 1);
      applyDamage(room, shooter, best, dmg, bestHead, weapon);
    }
  }
  broadcast(room, {
    t: 'shot', id: shooter.id, weapon: slot.weapon,
    origin: { x: +origin.x.toFixed(2), y: +origin.y.toFixed(2), z: +origin.z.toFixed(2) },
    ends,
  }, shooter.ws);
  if (shooter.ws) send(shooter.ws, { t: 'ammo', mag: slot.mag, reserve: slot.reserve, weapon: slot.weapon });
}

function perturbDir(dir, spread) {
  const rx = (Math.random() * 2 - 1) * spread, ry = (Math.random() * 2 - 1) * spread, rz = (Math.random() * 2 - 1) * spread;
  const d = { x: dir.x + rx, y: dir.y + ry, z: dir.z + rz };
  const l = Math.hypot(d.x, d.y, d.z) || 1;
  return { x: d.x / l, y: d.y / l, z: d.z / l };
}

function applyDamage(room, attacker, victim, dmg, headshot, weapon) {
  if (!victim.alive) return;
  victim.hp -= dmg;
  if (attacker.ws) send(attacker.ws, { t: 'hit', targetId: victim.id, damage: Math.round(dmg), headshot, killed: victim.hp <= 0 });
  if (victim.ws) send(victim.ws, { t: 'hurt', fromId: attacker.id, damage: Math.round(dmg), headshot });
  if (victim.hp <= 0) {
    victim.alive = false; victim.hp = 0; victim.deaths++; victim.respawnAt = Date.now() + 3000;
    attacker.kills++;
    victim.streak = 0;
    if (headshot) attacker.headshots++;
    attacker.streak = (attacker.streak || 0) + 1;
    attacker.bestStreak = Math.max(attacker.bestStreak || 0, attacker.streak);
    if (room.cfg.ffa) room.score[attacker.id] = (room.score[attacker.id] || 0) + 1;
    else room.score[attacker.team]++;
    broadcast(room, { t: 'kill', killer: attacker.id, killerName: attacker.name, victim: victim.id, victimName: victim.name, weapon: weapon.id, headshot, score: room.score });
    checkMatchEnd(room);
  }
}

function checkMatchEnd(room) {
  if (room.state !== 'live') return;
  const target = room.cfg.scoreTarget;
  let winner = null;
  if (room.cfg.ffa) {
    for (const [pid, s] of Object.entries(room.score)) if (s >= target) winner = pid;
  } else if (room.score.A >= target) winner = 'A';
  else if (room.score.B >= target) winner = 'B';
  if (winner) endMatch(room, winner);
}

function endMatch(room, winner) {
  room.state = 'ended';
  const practice = room.mode === 'practice' || room.unranked;
  const results = [];
  for (const p of room.players.values()) {
    const won = room.cfg.ffa ? p.id === winner : p.team === winner;
    let xp = 0, credits = 0, unlocked = [], completed = [], leveled = false;
    if (!practice && p.userId) {
      const u = DB.getUser(p.userId);
      if (u) {
        // authoritative progression: stats, xp, credits, achievements, challenges
        const r = PROG.applyMatchResult(u, {
          won, kills: p.kills, deaths: p.deaths, headshots: p.headshots || 0,
          shotsFired: p.shotsFired || 0, shotsHit: p.shotsHit || 0,
          bestStreak: p.bestStreak || 0, mode: MODES[room.mode].name, practice,
        });
        xp = r.xp; credits = r.credits; unlocked = r.achievements; completed = r.challenges; leveled = r.leveled;
        DB.save();
      }
    }
    results.push({
      id: p.id, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths,
      won, xp, credits, isBot: p.isBot, unlocked, completed, leveled,
    });
  }
  broadcast(room, {
    t: 'matchEnd', winner, score: room.score, results, mode: room.mode, map: room.map.id,
    practice, unranked: !!room.unranked, difficulty: room.difficulty,
  });
  // push fresh profiles (level/credits/achievements may have changed)
  for (const p of room.players.values()) {
    if (!p.ws || !p.userId) continue;
    const u = DB.getUser(p.userId);
    if (u) send(p.ws, { t: 'profile', profile: DB.publicProfile(u), challenges: PROG.challengeSummary(u), achievements: PROG.achievementSummary(u) });
  }
  if (room.privateCode) privateRooms.delete(room.privateCode);
  setTimeout(() => { rooms.delete(room.id); }, 5000);
}

// ---------------- bots ----------------
function botThink(room, bot) {
  const b = bot.bot;
  const now = Date.now();
  if (now < b.thinkAt) return;
  const reaction = b.reaction ?? 240;
  b.thinkAt = now + reaction * (0.6 + Math.random() * 0.8);
  const enemies = room.enemiesOf(bot);
  // find visible enemy
  let visible = null, visDist = 1e9;
  const eye = { x: bot.pos.x, y: bot.pos.y + PLAYER.eye, z: bot.pos.z };
  for (const e of enemies) {
    const dx = e.pos.x - bot.pos.x, dy = (e.pos.y + 1.2) - eye.y, dz = e.pos.z - bot.pos.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > 90 || d >= visDist) continue;
    const dir = { x: dx / d, y: dy / d, z: dz / d };
    if (!raycastWorld(eye, dir, room.map.boxes, d)) { visible = e; visDist = d; }
  }
  if (visible) {
    b.target = visible;
    // face enemy with skill-based error (tighter as skill rises)
    const dx = visible.pos.x - bot.pos.x, dz = visible.pos.z - bot.pos.z;
    // Aim error is angular, so at close range it has to shrink or two bots can
    // stand 2 m apart and never land a shot.
    const aimErr = Math.max(0.008, 0.115 - b.skill * 0.10);
    bot.yaw = Math.atan2(-dx, -dz) + (Math.random() - 0.5) * aimErr;
    bot.pitch = clamp(Math.atan2((visible.pos.y + 1.2) - eye.y, Math.hypot(dx, dz)), -0.4, 0.4);
    // strafe
    if (Math.random() < 0.3) b.strafe = Math.random() < 0.5 ? -1 : 1;
    // fire bursts
    if (b.burst <= 0) b.burst = 4 + Math.floor(Math.random() * 6);
    if (b.burstPause <= 0 && visDist < 70) {
      const slot = bot.slots[bot.slot];
      const weapon = getWeapon(slot.weapon);
      if (slot.mag <= 0) { startReload(room, bot); }
      else {
        const dir = { x: -Math.sin(bot.yaw) * Math.cos(bot.pitch), y: Math.sin(bot.pitch), z: -Math.cos(bot.yaw) * Math.cos(bot.pitch) };
        handleShoot(room, bot, { origin: eye, dir, ads: true });
        b.burst--; if (b.burst <= 0) b.burstPause = 260 + Math.random() * 620;
      }
    }
    if (b.burstPause > 0) b.burstPause -= 120;
    // keep some distance
    const pushRange = 10 + 18 * (b.aggression ?? 0.7);
    b.moveTarget = visDist > pushRange ? { x: visible.pos.x, y: visible.pos.y, z: visible.pos.z } : null;
    if (visDist < 8) b.moveTarget = { x: bot.pos.x - dx, y: bot.pos.y, z: bot.pos.z - dz };
  } else {
    b.target = null;
    // hunt: head toward the nearest living enemy most of the time, so bots
    // actually converge and fight instead of wandering aimlessly
    let hunt = null, huntDist = 1e9;
    for (const e of enemies) {
      const d = Math.hypot(e.pos.x - bot.pos.x, e.pos.z - bot.pos.z);
      if (d < huntDist) { hunt = e; huntDist = d; }
    }
    if (hunt) {
      // Route through the waypoint that actually sits between us and the
      // enemy: walking straight at a wall is why bot fights used to start so
      // late on the big maps.
      const d = Math.hypot(hunt.pos.x - bot.pos.x, hunt.pos.z - bot.pos.z);
      if (d < 14) {
        b.moveTarget = { x: hunt.pos.x, y: hunt.pos.y, z: hunt.pos.z };
      } else {
        let best = null, bestScore = Infinity;
        for (const w of room.map.waypoints) {
          const toBot = Math.hypot(w[0] - bot.pos.x, w[2] - bot.pos.z);
          const toEnemy = Math.hypot(hunt.pos.x - w[0], hunt.pos.z - w[2]);
          let score = toBot + toEnemy * 0.9;
          // Prefer a waypoint that can actually see the enemy. Without this,
          // two bots converge on opposite faces of the same container, stand a
          // metre apart and never exchange a shot.
          const wy = (w[1] ?? 0) + PLAYER.eye;
          const ex = hunt.pos.x - w[0], ey = (hunt.pos.y + 1.2) - wy, ez = hunt.pos.z - w[2];
          const ed = Math.hypot(ex, ey, ez) || 1;
          if (raycastWorld({ x: w[0], y: wy, z: w[2] }, { x: ex / ed, y: ey / ed, z: ez / ed }, room.map.boxes, ed)) {
            score *= 1.8;      // line of sight blocked from there
          }
          if (score < bestScore) { bestScore = score; best = w; }
        }
        b.wp = best ? { x: best[0], y: best[1], z: best[2] } : null;
        b.moveTarget = b.wp || { x: hunt.pos.x, y: hunt.pos.y, z: hunt.pos.z };
      }
      b.rushing = d > 14;
    } else {
      // nobody alive to hunt: patrol the waypoints
      if (!b.wp || Math.hypot(b.wp.x - bot.pos.x, b.wp.z - bot.pos.z) < 3) {
        const wps = room.map.waypoints;
        const w = wps[Math.floor(Math.random() * wps.length)];
        b.wp = { x: w[0], y: w[1], z: w[2] };
      }
      b.moveTarget = b.wp;
      b.rushing = false;
    }
  }
}

function botMove(room, bot, dt) {
  const b = bot.bot;
  let mx = 0, mz = 0;
  if (b.moveTarget) {
    const dx = b.moveTarget.x - bot.pos.x, dz = b.moveTarget.z - bot.pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= 0.5) {
      const speed = PLAYER.walkSpeed * (b.rushing ? 1.18 : 0.95);
      mx = (dx / d) * speed;
      mz = (dz / d) * speed;
      if (b.target) { // strafe perpendicular
        mx += (-dz / d) * b.strafe * speed * 0.5;
        mz += (dx / d) * b.strafe * speed * 0.5;
      }
      bot.yaw = Math.atan2(-mx, -mz);
    }
  }
  bot.vel.x = mx; bot.vel.z = mz;
  const beforeX = bot.pos.x, beforeZ = bot.pos.z;
  bot.pos.x += mx * dt;
  bot.pos.z += mz * dt;
  bot.vel.y -= PLAYER.gravity * dt;
  bot.pos.y += bot.vel.y * dt;

  const groundY = collide(bot.pos, room.map.boxes, PLAYER.radius, PLAYER.height, bot.vel);
  const grounded = groundY !== null || bot.pos.y <= 0.001;
  if (mx !== 0 || mz !== 0) {
    const moved = Math.hypot(bot.pos.x - beforeX, bot.pos.z - beforeZ);
    const wanted = Math.hypot(mx, mz) * dt;
    if (wanted > 0.02 && moved < wanted * 0.35) {
      // try stepping onto a low crate first, otherwise sidestep around obstacle
      const stepH = grounded ? tryStepUp(bot.pos, mx, mz, dt, room.map.boxes) : 0;
      if (stepH > 0) {
        bot.pos.y += stepH;
      } else {
        b.strafe = -(b.strafe || 1);
        if (b.moveTarget) {
          const px = -(b.moveTarget.z - bot.pos.z), pz = b.moveTarget.x - bot.pos.x;
          const pl = Math.hypot(px, pz) || 1;
          b.moveTarget = { x: bot.pos.x + px / pl * 6 + (b.strafe * 2), y: bot.pos.y, z: bot.pos.z + pz / pl * 6 };
        }
      }
    }
  }
  if (Math.random() < 0.01 && grounded) bot.vel.y = PLAYER.jumpVel;
}

function startReload(room, p) {
  const slot = p.slots[p.slot];
  const weapon = getWeapon(slot.weapon);
  if (weapon.melee || slot.mag >= weapon.magSize || slot.reserve <= 0) return;
  p.reloadUntil = Date.now() + weapon.reloadTime * 1000;
  p.reloadSlot = p.slot;
  if (p.ws) send(p.ws, { t: 'reloading', weapon: slot.weapon, duration: weapon.reloadTime });
}

// ---------------- matchmaking ----------------
function enqueue(session, mode, mapPick = null) {
  if (!queues.has(mode)) queues.set(mode, []);
  const q = queues.get(mode);
  if (!q.includes(session)) q.push(session);
  session.queuedMode = mode;
  // Optional map choice: when every human in the queue picked the same map we
  // start it directly (no vote). Anything else falls back to the vote, with
  // the picked maps offered first.
  session.mapPick = mapPick && MAP_LIST.some(m => m.id === mapPick) ? mapPick : null;
  send(session.ws, { t: 'queueStatus', mode, position: q.length });
  tryStartMatch(mode);
}

// Matchmaking runs on a fixed cadence: every queue is re-evaluated each
// second, so an under-filled queue always starts (with bots) once its
// players have waited out the fill window. No one-shot timers.
const matchmakerTimer = setInterval(() => {
  for (const mode of queues.keys()) tryStartMatch(mode);
}, 1000);
matchmakerTimer.unref?.();

function tryStartMatch(mode) {
  const q = queues.get(mode) || [];
  const cfg = MODES[mode];
  const total = cfg.ffa ? cfg.size : cfg.size * 2;
  const humans = q.filter(s => s.ws.readyState === 1);
  if (humans.length === 0) return;
  const now = Date.now();
  const waited = now - (humans[0].queuedAt || now);
  const full = humans.length >= total;
  if (!full && waited < 6000 && mode !== 'practice') return;
  // take up to total humans
  const taken = humans.slice(0, total);
  for (const s of taken) { q.splice(q.indexOf(s), 1); s.queuedMode = null; }
  // An explicit map choice wins outright when everyone agrees (the common case
  // is a solo player against bots). Mixed picks go to a vote instead.
  const picks = taken.map(s => s.mapPick).filter(Boolean);
  const agreed = picks.length === taken.length && picks.every(p => p === picks[0]) ? picks[0] : null;
  if (agreed) {
    for (const s of taken) s.mapPick = null;
    startMatch(mode, taken, agreed);
    return;
  }
  beginMatch(mode, taken, picks);
}


// ---------------- map voting ----------------
// When a queue fills, players see 3 candidate maps and vote. Bots abstain.
const pendingVotes = new Map(); // roomKey -> vote
let voteSeq = 0;
const voteWindowMs = () => runtime.voteMs;

function beginMatch(mode, humans, picks = []) {
  if (humans.length === 0) return;
  // Everyone's own choice is always on the ballot; the rest of the slots are
  // filled at random so the vote still has alternatives.
  const wanted = [...new Set(picks)].map(id => MAP_LIST.find(m => m.id === id)).filter(Boolean);
  const rest = [...MAP_LIST].filter(m => !wanted.includes(m)).sort(() => Math.random() - 0.5);
  const options = [...wanted, ...rest].slice(0, Math.min(3, MAP_LIST.length));
  const vote = {
    id: 'v' + (++voteSeq), mode, humans, options,
    votes: new Map(), // session -> mapId
    endsAt: Date.now() + voteWindowMs(), resolved: false,
  };
  pendingVotes.set(vote.id, vote);
  for (const s of humans) {
    s.voteId = vote.id;
    send(s.ws, {
      t: 'mapVote', voteId: vote.id, endsAt: vote.endsAt, mode,
      options: options.map(m => ({ id: m.id, name: m.name, desc: m.desc || '' })),
    });
  }
  scheduleVoteResolve(vote);
}

function castVote(session, mapId) {
  const vote = pendingVotes.get(session.voteId);
  if (!vote || vote.resolved) return;
  if (!vote.options.some(m => m.id === mapId)) return;
  if (!vote.humans.includes(session)) return;
  vote.votes.set(session, mapId);
  const counts = {};
  for (const [s2, mid] of vote.votes) { counts[mid] = (counts[mid] || 0) + 1; if (s2.ws) send(s2.ws, { t: 'mapVoteUpdate', voteId: vote.id, counts }); }
  if (vote.votes.size >= vote.humans.length) scheduleVoteResolve(vote, 350);
}

function scheduleVoteResolve(vote, delay = null) {
  const wait = delay !== null ? delay : Math.max(0, vote.endsAt - Date.now());
  setTimeout(() => resolveVote(vote), wait);
}

function resolveVote(vote) {
  if (vote.resolved) return;
  vote.resolved = true;
  pendingVotes.delete(vote.id);
  // tally: majority wins, ties broken randomly among the top maps
  const counts = new Map();
  let lead = 0;
  for (const mid of vote.votes.values()) { const c = (counts.get(mid) || 0) + 1; counts.set(mid, c); if (c > lead) lead = c; }
  let pool = [...vote.options].map(m => m.id);
  if (lead > 0) pool = [...counts.entries()].filter(([, c]) => c === lead).map(([mid]) => mid);
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  const humans = vote.humans.filter(s => s.ws.readyState === 1 && !s.room);
  for (const s of humans) { s.voteId = null; s.mapPick = null; if (s.queuedMode) s.queuedMode = null; }
  if (humans.length === 0) return;
  startMatch(vote.mode, humans, chosen);
}

const BOT_MATCH_MODES = ['1v1', '2v2', '3v3', '4v4', 'tdm'];

function startMatch(mode, humans, forcedMap, opts = {}) {
  const cfg = MODES[mode];
  const mapId = forcedMap || MAP_LIST[Math.floor(Math.random() * MAP_LIST.length)].id;
  const room = new Room(mode, mapId);
  rooms.set(room.id, room);
  if (opts.difficulty && BOT_DIFFICULTY[opts.difficulty]) room.difficulty = opts.difficulty;
  // A match played against bots never counts for stats: farming bots must not
  // move anybody up the leaderboard.
  room.unranked = !!opts.unranked;
  const total = cfg.ffa ? cfg.size : cfg.size * 2;
  // assign teams (party members stay together)
  const assigned = new Map();
  const teamCounts = { A: 0, B: 0 };
  const pickTeam = (s) => {
    if (cfg.ffa) return 'FFA';
    // party cohesion
    if (s.party) {
      const party = parties.get(s.party);
      if (party) for (const m of party.members) if (assigned.has(m)) return assigned.get(m);
    }
    return teamCounts.A <= teamCounts.B ? 'A' : 'B';
  };
  for (const s of humans) {
    const team = pickTeam(s);
    assigned.set(s, team);
    if (!cfg.ffa) teamCounts[team]++;
    const p = room.addPlayer(s, team);
    s.room = room; s.playerId = p.id;
    send(s.ws, {
      t: 'matchStart', matchId: room.id, mode, map: mapId, team, spawn: p.pos, yourId: p.id, players: [],
      difficulty: room.difficulty, unranked: room.unranked,
    });
  }
  // fill with bots
  const need = total - humans.length;
  const usedNames = new Set([...room.players.values()].map(p => p.name));
  for (let i = 0; i < need; i++) {
    const team = cfg.ffa ? 'FFA' : (teamCounts.A <= teamCounts.B ? 'A' : 'B');
    if (!cfg.ffa) teamCounts[team]++;
    let name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
    while (usedNames.has(name)) name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)] + Math.floor(Math.random() * 9);
    usedNames.add(name);
    const slot = BOT_WEAPONS[Math.floor(Math.random() * BOT_WEAPONS.length)];
    const botSession = { user: { username: name, loadout: { primary: slot, secondary: 'p9', melee: 'knife', skin: Math.floor(Math.random() * 5) }, avatar: { color: Math.floor(Math.random() * 0xffffff), accent: 0x222222 } } };
    room.addPlayer(botSession, team, true, name);
  }
  // tell everyone the roster
  const roster = [...room.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, isBot: p.isBot }));
  broadcast(room, { t: 'roster', players: roster });
}

// ---------------- server tick ----------------
const tickTimer = setInterval(() => {
  for (const room of rooms.values()) {
    if (room.state !== 'live') continue;
    room.tick++;
    room.timeLeft -= 0.05;
    if (room.timeLeft <= 0) {
      let winner = 'A';
      if (room.cfg.ffa) { let best = -1; for (const [pid, s] of Object.entries(room.score)) if (s > best) { best = s; winner = pid; } }
      else winner = room.score.A >= room.score.B ? 'A' : 'B';
      endMatch(room, winner);
      continue;
    }
    const now = Date.now();
    for (const p of room.players.values()) {
      // respawn
      if (!p.alive && now >= p.respawnAt) {
        p.alive = true; p.hp = 100; p.pos = room.spawnFor(p.team);
        p.slots.primary.mag = getWeapon(p.slots.primary.weapon).magSize;
        p.slots.primary.reserve = getWeapon(p.slots.primary.weapon).reserve;
        p.slots.secondary.mag = getWeapon(p.slots.secondary.weapon).magSize;
        p.slots.secondary.reserve = getWeapon(p.slots.secondary.weapon).reserve;
        if (p.ws) send(p.ws, { t: 'respawn', pos: p.pos });
      }
      // reload completion
      if (p.reloadUntil && now >= p.reloadUntil) {
        const slot = p.slots[p.reloadSlot];
        const weapon = getWeapon(slot.weapon);
        const need = weapon.magSize - slot.mag;
        const take = Math.min(need, slot.reserve);
        slot.mag += take; slot.reserve -= take;
        p.reloadUntil = 0;
        if (p.ws) send(p.ws, { t: 'ammo', mag: slot.mag, reserve: slot.reserve, weapon: slot.weapon });
      }
      if (p.isBot) { botThink(room, p); botMove(room, p, 0.05); }
      // position sanity for humans: clamp into bounds
      p.pos.x = clamp(p.pos.x, -room.map.bounds, room.map.bounds);
      p.pos.z = clamp(p.pos.z, -room.map.bounds, room.map.bounds);
    }
    // snapshot
    const players = [...room.players.values()].map(p => ({
      id: p.id, name: p.name, team: p.team, isBot: p.isBot,
      pos: { x: +p.pos.x.toFixed(2), y: +p.pos.y.toFixed(2), z: +p.pos.z.toFixed(2) },
      yaw: +p.yaw.toFixed(3), pitch: +p.pitch.toFixed(3),
      vel: { x: +p.vel.x.toFixed(2), y: +p.vel.y.toFixed(2), z: +p.vel.z.toFixed(2) },
      hp: Math.ceil(p.hp), alive: p.alive, crouch: !!p.crouch, slot: p.slot,
      weapon: p.slots[p.slot].weapon, skin: p.skin, avatar: p.avatar,
      kills: p.kills, deaths: p.deaths,
    }));
    // FFA: score keyed by player id; client derives "you vs leader"
    let scoreView = room.score;
    if (room.cfg.ffa) {
      const entries = Object.entries(room.score).sort((a, b) => b[1] - a[1]);
      scoreView = { A: entries.length ? entries[0][1] : 0, B: 0, _ffa: entries.map(([pid, s]) => ({ pid, s })) };
    }
    broadcast(room, { t: 'state', tick: room.tick, timeLeft: Math.ceil(room.timeLeft), score: scoreView, players });
  }
}, 50);
tickTimer.unref?.();

// ---------------- websocket handling ----------------
// Live sessions by username, so friends can be invited and watched.
function findSession(username) {
  const needle = String(username || '').toLowerCase();
  for (const s of clients.values()) {
    if (s.user && !s.room && s.user.username.toLowerCase() === needle) return s;
  }
  // a player already in a match is still reachable for invites
  for (const s of clients.values()) {
    if (s.user && s.user.username.toLowerCase() === needle) return s;
  }
  return null;
}

// What a friend looks like to someone browsing their list.
function friendView(session, name) {
  const live = findSession(name);
  const view = { name, online: !!live, status: 'offline', privateCode: null, partyCode: null, mode: null };
  if (!live) return view;
  view.partyCode = live.party || null;
  if (live.room && live.room.private) {
    view.privateCode = live.room.privateCode;
    view.mode = live.room.mode;
    view.status = 'in a private match';
  } else if (live.room) {
    view.status = `in a ${live.room.mode} match`;
  } else if (live.queuedMode) {
    view.status = 'in queue';
  } else {
    view.status = 'in the menu';
  }
  view.canJoin = !!view.privateCode;
  return view;
}

const wss = new WebSocketServer({ server: http });
let sessSeq = 0;

wss.on('connection', (ws) => {
  const session = { id: 's' + (++sessSeq), ws, user: null, room: null, playerId: null, queuedMode: null, queuedAt: 0, party: null, lastInput: null };
  clients.set(ws, session);

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return; // harden against junk payloads
    const t = msg.t;
    if (typeof t !== 'string') return;

    if (t === 'auth') {
      const r = msg.password ? DB.verifyUser(msg.username, msg.password) : DB.createUser(msg.username, null);
      if (r.error) return send(ws, { t: 'error', msg: r.error });
      session.user = r.user;
      return send(ws, { t: 'authOk', profile: DB.publicProfile(r.user), challenges: PROG.challengeSummary(r.user), achievements: PROG.achievementSummary(r.user), dev: DEV_USERS.has(r.user.username.toLowerCase()) });
    }
    if (t === 'register') {
      const r = DB.registerUser(msg.username, msg.password);
      if (r.error) return send(ws, { t: 'error', msg: r.error });
      session.user = r.user;
      return send(ws, { t: 'authOk', created: true, profile: DB.publicProfile(r.user), challenges: PROG.challengeSummary(r.user), achievements: PROG.achievementSummary(r.user), dev: DEV_USERS.has(r.user.username.toLowerCase()) });
    }
    if (t === 'guest') {
      const r = DB.guestLogin(msg.username);
      if (r.error) return send(ws, { t: 'error', msg: r.error });
      session.user = r.user;
      return send(ws, { t: 'authOk', profile: DB.publicProfile(r.user), challenges: PROG.challengeSummary(r.user), achievements: PROG.achievementSummary(r.user), dev: DEV_USERS.has(r.user.username.toLowerCase()) });
    }
    if (!session.user) return send(ws, { t: 'error', msg: 'Not logged in' });

    switch (t) {
      case 'queue': {
        if (session.room) return send(ws, { t: 'error', msg: 'Leave current match first' });
        session.queuedAt = Date.now();
        // party: queue whole party
        if (session.party) {
          const party = parties.get(session.party);
          if (party) for (const m of party.members) if (m.ws.readyState === 1 && !m.room) { m.queuedAt = Date.now(); enqueue(m, msg.mode, msg.map); }
          break;
        }
        enqueue(session, msg.mode, msg.map);
        break;
      }
      // Instant unranked match against bots, filling both teams. This is the
      // "2v2/3v3 with bots" path: no queue, no map vote, no waiting.
      case 'playBots': {
        if (session.room) return send(ws, { t: 'error', msg: 'Leave your current match first' });
        const mode = BOT_MATCH_MODES.includes(msg.mode) ? msg.mode : '2v2';
        const difficulty = BOT_DIFFICULTY[msg.difficulty] ? msg.difficulty : 'veteran';
        const map = MAP_LIST.some(m => m.id === msg.map) ? msg.map : MAP_LIST[Math.floor(Math.random() * MAP_LIST.length)].id;
        startMatch(mode, [session], map, { difficulty, unranked: true });
        break;
      }
      case 'createPrivate': {
        if (session.room) return send(ws, { t: 'error', msg: 'Leave your current match first' });
        if (!MODES[msg.mode]) return send(ws, { t: 'error', msg: 'Unknown mode' });
        startMatch(msg.mode, [session], msg.map || null);
        const room = session.room;
        room.privateCode = privateCode();
        room.private = true;
        privateRooms.set(room.privateCode, room);
        send(ws, { t: 'privateRoom', code: room.privateCode, mode: msg.mode, map: room.map.id });
        break;
      }
      case 'joinPrivate': {
        const code = String(msg.code || '').toUpperCase().trim();
        const room = privateRooms.get(code);
        if (!room) return send(ws, { t: 'error', msg: 'No private match with that code' });
        if (room.state !== 'live') return send(ws, { t: 'error', msg: 'That match has finished' });
        const total = room.cfg.ffa ? room.cfg.size : room.cfg.size * 2;
        const humans = [...room.players.values()].filter(p => !p.isBot).length;
        if (humans >= total) return send(ws, { t: 'error', msg: 'Private match is full' });
        if (session.room) return send(ws, { t: 'error', msg: 'Leave your current match first' });
        // put the joiner on the emptier side
        let team = 'A';
        if (!room.cfg.ffa) {
          let a = 0, b = 0;
          for (const p of room.players.values()) p.team === 'A' ? a++ : b++;
          team = a <= b ? 'A' : 'B';
        } else team = 'FFA';
        // clear a bot slot on that team so the match stays the intended size
        const botSlot = [...room.players.values()].find(p => p.isBot && p.team === team);
        const spawn = botSlot ? { ...botSlot.pos } : room.spawnFor(team);
        if (botSlot) room.players.delete(botSlot.id);
        const p = room.addPlayer(session, team);
        p.pos = spawn;
        session.room = room; session.playerId = p.id;
        send(session.ws, {
          t: 'matchStart', matchId: room.id, mode: room.mode, map: room.map.id,
          team, spawn: p.pos, yourId: p.id, players: [], privateCode: room.privateCode,
        });
        const roster = [...room.players.values()].map(q => ({ id: q.id, name: q.name, team: q.team, isBot: q.isBot }));
        broadcast(room, { t: 'roster', players: roster });
        broadcast(room, { t: 'toast', msg: `${session.user.username} joined the private match` });
        break;
      }
      case 'voteMap': { castVote(session, msg.map); break; }
      case 'leaveQueue': {
        const q = queues.get(session.queuedMode || '');
        if (q) { const i = q.indexOf(session); if (i >= 0) q.splice(i, 1); }
        session.queuedMode = null;
        send(ws, { t: 'queueStatus', mode: null });
        break;
      }
      case 'partyCreate': {
        const code = Math.random().toString(36).slice(2, 7).toUpperCase();
        parties.set(code, { leader: session, members: new Set([session]) });
        session.party = code;
        send(ws, { t: 'party', code, members: [session.user.username] });
        break;
      }
      case 'partyJoin': {
        const party = parties.get((msg.code || '').toUpperCase());
        if (!party) return send(ws, { t: 'error', msg: 'Party not found' });
        if (party.members.size >= 4) return send(ws, { t: 'error', msg: 'Party is full' });
        party.members.add(session); session.party = msg.code.toUpperCase();
        for (const m of party.members) send(m.ws, { t: 'party', code: session.party, members: [...party.members].map(x => x.user.username) });
        for (const m of party.members) {
          if (m !== session) send(m.ws, { t: 'toast', msg: `${session.user.username} joined the party` });
        }
        break;
      }
      case 'partyLeave': {
        if (session.party) {
          const party = parties.get(session.party);
          if (party) { party.members.delete(session); if (party.members.size === 0) parties.delete(session.party); }
          session.party = null;
        }
        send(ws, { t: 'party', code: null, members: [] });
        break;
      }
      case 'input': {
        const room = session.room; if (!room) break;
        const p = room.players.get(session.playerId); if (!p) break;
        // validate movement speed (anti-teleport)
        const np = msg.pos;
        if (!np || !isFinite(np.x + np.y + np.z)) break;
        const dx = np.x - p.pos.x, dy = np.y - p.pos.y, dz = np.z - p.pos.z;
        const dist = Math.hypot(dx, dy, dz);
        const maxStep = PLAYER.sprintSpeed * 0.12 + 1.2; // per 50ms tick + slack
        if (dist > maxStep && p.alive) break; // teleport attempt ignored
        p.pos = { x: np.x, y: np.y, z: np.z };
        p.yaw = msg.yaw; p.pitch = msg.pitch;
        p.vel = msg.vel || { x: 0, y: 0, z: 0 };
        p.crouch = !!msg.crouch;
        p.lastInputAt = Date.now();
        break;
      }
      case 'shoot': {
        const room = session.room; if (!room) break;
        const p = room.players.get(session.playerId); if (!p) break;
        handleShoot(room, p, msg);
        break;
      }
      case 'reload': {
        const room = session.room; if (!room) break;
        const p = room.players.get(session.playerId); if (!p) break;
        startReload(room, p);
        break;
      }
      case 'switch': {
        const room = session.room; if (!room) break;
        const p = room.players.get(session.playerId); if (!p) break;
        if (['primary', 'secondary', 'melee'].includes(msg.slot)) {
          p.slot = msg.slot; p.reloadUntil = 0;
          const s = p.slots[msg.slot];
          send(ws, { t: 'ammo', mag: s.mag, reserve: s.reserve, weapon: s.weapon, slot: msg.slot });
        }
        break;
      }
      case 'rematch': {
        const room = session.room; if (!room) break;
        // requeue everyone in room who wants rematch
        const mode = room.mode;
        for (const p of room.players.values()) if (p.ws) {
          const s = [...clients.values()].find(c => c.ws === p.ws);
          if (s) { s.room = null; s.queuedAt = Date.now(); enqueue(s, mode); }
        }
        break;
      }
      case 'leaveMatch': {
        const room = session.room;
        if (room) {
          const p = room.players.get(session.playerId);
          if (p) { room.players.delete(p.id); if (room.players.size === 0) rooms.delete(room.id); }
          session.room = null;
        }
        send(ws, { t: 'leftMatch' });
        break;
      }
      case 'getProfile': send(ws, { t: 'profile', profile: DB.publicProfile(session.user), challenges: PROG.challengeSummary(session.user), achievements: PROG.achievementSummary(session.user) }); break;
      case 'devMetrics': {
        if (!DEV_USERS.has(session.user.username.toLowerCase())) return send(ws, { t: 'error', msg: 'Not authorised' });
        const mem = process.memoryUsage();
        send(ws, {
          t: 'devMetrics',
          uptime: Math.round(process.uptime()),
          rooms: rooms.size,
          clients: clients.size,
          queues: [...queues.entries()].map(([m, q]) => ({ mode: m, size: q.length })),
          rssMb: +(mem.rss / 1048576).toFixed(1),
          heapMb: +(mem.heapUsed / 1048576).toFixed(1),
          users: DB.allUsers().length,
        });
        break;
      }
      case 'getStats': {
        send(ws, {
          t: 'stats', profile: DB.publicProfile(session.user),
          challenges: PROG.challengeSummary(session.user),
          achievements: PROG.achievementSummary(session.user),
        });
        break;
      }
      case 'getLeaderboard': send(ws, { t: 'leaderboard', entries: DB.leaderboard() }); break;
      case 'friendsStatus': {
        const friends = (session.user.friends || []).map(f => friendView(session, f));
        send(ws, { t: 'friendsStatus', friends });
        break;
      }
      case 'invite': {
        // Invite a friend to the private match (or party) you are in.
        if (Date.now() - (session.lastInviteAt || 0) < 1500) {
          return send(ws, { t: 'error', msg: 'Slow down a moment' });
        }
        const target = findSession(msg.to);
        if (!target || target === session) return send(ws, { t: 'error', msg: 'That friend is not online' });
        if (!(session.user.friends || []).some(f => f.toLowerCase() === String(msg.to).toLowerCase())) {
          return send(ws, { t: 'error', msg: 'Add them as a friend first' });
        }
        let kind = msg.kind === 'party' ? 'party' : 'match';
        let code = null;
        if (kind === 'party') {
          code = session.party;
          if (!code) kind = 'match';
        }
        if (kind === 'match') {
          code = session.room && session.room.private ? session.room.privateCode : null;
          if (!code) {
            // no private match yet: invite them to the party instead
            if (session.party) { kind = 'party'; code = session.party; }
          }
        }
        if (!code) return send(ws, { t: 'error', msg: 'Host a private match first, then invite' });
        session.lastInviteAt = Date.now();
        send(target.ws, {
          t: 'invited', from: session.user.username, kind, code,
          mode: kind === 'match' ? session.room?.mode : null,
          map: kind === 'match' ? session.room?.map?.id : null,
        });
        send(ws, { t: 'inviteSent', to: target.user.username, kind });
        break;
      }
      case 'addFriend': {
        const target = DB.findUser(msg.username || '');
        if (!target) return send(ws, { t: 'error', msg: 'Player not found' });
        if (target.id === session.user.id) return send(ws, { t: 'error', msg: 'Cannot add yourself' });
        if (!session.user.friends.includes(target.username)) session.user.friends.push(target.username);
        DB.save();
        send(ws, { t: 'profile', profile: DB.publicProfile(session.user) });
        break;
      }
      case 'removeFriend': {
        session.user.friends = session.user.friends.filter(f => f !== msg.username);
        DB.save();
        send(ws, { t: 'profile', profile: DB.publicProfile(session.user) });
        break;
      }
      case 'buySkin': {
        const weapon = getWeapon(msg.weapon);
        const idx = msg.skinIndex;
        if (idx < 0 || idx >= weapon.skinColors.length) return send(ws, { t: 'error', msg: 'Invalid skin' });
        const owned = session.user.ownedSkins[msg.weapon] || [];
        if (owned.includes(idx)) { session.user.loadout.skin = idx; DB.save(); return send(ws, { t: 'profile', profile: DB.publicProfile(session.user) }); }
        const price = 200 + idx * 150;
        if (session.user.stats.credits < price) return send(ws, { t: 'error', msg: 'Not enough credits' });
        DB.addCredits(session.user, -price, `${weapon.name} skin ${idx + 1}`);
        owned.push(idx); session.user.ownedSkins[msg.weapon] = owned;
        session.user.loadout.skin = idx;
        DB.save();
        send(ws, { t: 'profile', profile: DB.publicProfile(session.user) });
        break;
      }
      case 'setLoadout': {
        DB.ensureLoadouts(session.user);
        const L = msg.loadout;
        const active = session.user.loadouts[session.user.loadoutIndex];
        if (L.primary && WEAPONS[L.primary]) active.primary = L.primary;
        if (L.secondary && WEAPONS[L.secondary]) active.secondary = L.secondary;
        if (L.melee && WEAPONS[L.melee]) active.melee = L.melee;
        if (typeof L.skin === 'number') active.skin = L.skin;
        if (typeof L.loadoutIndex === 'number') {
          const i = Math.max(0, Math.min(session.user.loadouts.length - 1, L.loadoutIndex | 0));
          session.user.loadoutIndex = i;
        }
        session.user.loadout = session.user.loadouts[session.user.loadoutIndex];
        DB.save();
        send(ws, { t: 'profile', profile: DB.publicProfile(session.user) });
        break;
      }
      case 'selectLoadout': {
        DB.ensureLoadouts(session.user);
        const i = Math.max(0, Math.min(session.user.loadouts.length - 1, (msg.index | 0)));
        session.user.loadoutIndex = i;
        session.user.loadout = session.user.loadouts[i];
        DB.save();
        send(ws, { t: 'profile', profile: DB.publicProfile(session.user) });
        break;
      }
      case 'setAvatar': {
        if (msg.avatar && typeof msg.avatar.color === 'number') session.user.avatar = { color: msg.avatar.color, accent: msg.avatar.accent ?? 0xd8d8d8 };
        DB.save();
        send(ws, { t: 'profile', profile: DB.publicProfile(session.user) });
        break;
      }
      case 'saveSettings': session.user.settings = msg.settings; DB.save(); break;
      case 'claimDaily': {
        const now = Date.now();
        if (now - session.user.lastDaily > 20 * 3600 * 1000) {
          session.user.lastDaily = now;
          DB.addCredits(session.user, 250, 'Daily reward');
          send(ws, { t: 'profile', profile: DB.publicProfile(session.user) });
          send(ws, { t: 'toast', msg: 'Daily reward: +250 credits' });
        } else send(ws, { t: 'error', msg: 'Daily reward not ready yet' });
        break;
      }
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    const q = queues.get(session.queuedMode || '');
    if (q) { const i = q.indexOf(session); if (i >= 0) q.splice(i, 1); }
    if (session.party) {
      const party = parties.get(session.party);
      if (party) { party.members.delete(session); if (party.members.size === 0) parties.delete(session.party); }
    }
    if (session.room) {
      const room = session.room;
      const p = room.players.get(session.playerId);
      if (p) { room.players.delete(p.id); if (room.players.size === 0) rooms.delete(room.id); }
    }
  });
});

// ---------------- lifecycle ----------------
export async function startServer(options = {}) {
  configure({ devUsers: options.devUsers || [], voteMs: options.voteMs ?? runtime.voteMs });
  const port = options.port ?? DEFAULT_PORT;
  const host = options.host || '0.0.0.0';
  await new Promise((resolve, reject) => {
    const onError = (err) => { http.removeListener('listening', onListen); reject(err); };
    const onListen = () => { http.removeListener('error', onError); resolve(); };
    http.once('error', onError);
    http.once('listening', onListen);
    http.listen(port, host);
  });
  const address = http.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  let stopped = false;
  const handle = {
    port: actualPort,
    host,
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`,
    http,
    wss,
    rooms,
    clients,
    async stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(matchmakerTimer);
      clearInterval(tickTimer);
      for (const client of wss.clients) { try { client.terminate(); } catch {} }
      await new Promise((resolve) => wss.close(() => resolve()));
      await new Promise((resolve) => http.close(() => resolve()));
    },
  };
  return handle;
}

// run directly (node server/index.js) rather than being imported
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  startServer({ port: DEFAULT_PORT })
    .then((h) => console.log(`FRAGLINE server listening on :${h.port}`))
    .catch((err) => { console.error('[fragline] failed to start:', err.message); process.exit(1); });
}
