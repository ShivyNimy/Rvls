// FRAGLINE full match flow: play a 1v1 to the score target and verify
// server-side rewards, stats, match history, achievements and challenges.
import WebSocket from 'ws';
import { getMap } from '../shared/maps.js';
import { raycastWorld } from '../shared/physics.js';

const URL = process.env.FRAGLINE_WS || 'ws://localhost:3000';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); if (!c) failures++; };

function client() {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL);
    const c = { ws, msgs: [], handlers: {} };
    ws.on('message', (d) => { const m = JSON.parse(d); c.msgs.push(m); (c.handlers[m.t] || []).forEach(f => f(m)); });
    ws.on('open', () => resolve(c));
  });
}
const on = (c, t) => new Promise(res => {
  const f = c.msgs.find(m => m.t === t);
  if (f) return res(f);
  (c.handlers[t] = c.handlers[t] || []).push(res);
});
// waits for a message that arrives after this call (ignores stale ones)
const onNext = (c, t) => new Promise(res => {
  const start = c.msgs.length;
  const check = () => {
    for (let i = start; i < c.msgs.length; i++) if (c.msgs[i].t === t) { clearInterval(iv); return res(c.msgs[i]); }
  };
  const iv = setInterval(check, 10);
  check();
});

const latestState = (c) => c.msgs.filter(m => m.t === 'state').pop();

const ua = 'Flow' + process.pid, ub = 'FlowB' + process.pid;
const a = await client(), b = await client();
a.ws.send(JSON.stringify({ t: 'guest', username: ua }));
const authA = await on(a, 'authOk');
b.ws.send(JSON.stringify({ t: 'guest', username: ub }));
await on(b, 'authOk');
const before = authA.profile.stats;

const startP = onNext(a, 'matchStart');
const startBP = onNext(b, 'matchStart');
a.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));
await sleep(200);
b.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));
const start = await startP;
const startB = await startBP;
check('match started', !!start && !!startB);
const boxes = getMap(start.map).boxes;

let cur = { ...start.spawn };
let kills = 0;

async function moveAndShoot(target) {
  // pick a clear-LOS firing position around the target
  let spot = null;
  for (const r of [8, 10, 12, 14]) {
    for (let k = 0; k < 16 && !spot; k++) {
      const ang = (k / 16) * Math.PI * 2;
      const px = target.x + Math.cos(ang) * r, pz = target.z + Math.sin(ang) * r;
      const eye = { x: px, y: target.y + 1.62, z: pz };
      const dx = target.x - px, dz = target.z - pz, d = Math.hypot(dx, dz);
      const dir = { x: dx / d, y: (target.y + 1.1 - eye.y) / d, z: dz / d };
      if (!raycastWorld(eye, dir, boxes, d)) spot = { pos: { x: px, y: target.y, z: pz }, eye, dir };
    }
    if (spot) break;
  }
  if (!spot) return false;
  // walk in legal steps
  const steps = Math.max(1, Math.ceil(Math.hypot(spot.pos.x - cur.x, spot.pos.z - cur.z) / 2));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const pos = { x: cur.x + (spot.pos.x - cur.x) * t, y: cur.y, z: cur.z + (spot.pos.z - cur.z) * t };
    a.ws.send(JSON.stringify({ t: 'input', pos, yaw: 0, pitch: 0, vel: { x: 0, y: 0, z: 0 } }));
    await sleep(45);
  }
  cur = { ...spot.pos };
  const dx = target.x - spot.pos.x, dz = target.z - spot.pos.z;
  const yaw = Math.atan2(-dx, -dz);
  a.ws.send(JSON.stringify({ t: 'input', pos: cur, yaw, pitch: 0, vel: { x: 0, y: 0, z: 0 } }));
  await sleep(60);
  for (let i = 0; i < 40; i++) {
    a.ws.send(JSON.stringify({ t: 'shoot', weapon: 'vk7', origin: spot.eye, dir: spot.dir, ads: true }));
    await sleep(95);
    if (a.msgs.some(m => m.t === 'kill')) return true;
  }
  return false;
}

const deadline = Date.now() + 120000;
while (Date.now() < deadline && !a.msgs.some(m => m.t === 'matchEnd')) {
  const s = latestState(a);
  if (!s) { await sleep(100); continue; }
  const me = s.players.find(p => p.id === start.yourId);
  const foe = s.players.find(p => p.id === startB.yourId);
  if (!me || !foe) { await sleep(100); continue; }
  if (!foe.alive || !me.alive) { await sleep(200); continue; }
  const killsBefore = a.msgs.filter(m => m.t === 'kill').length;
  await moveAndShoot(foe.pos);
  const killsAfter = a.msgs.filter(m => m.t === 'kill').length;
  if (killsAfter > killsBefore) kills = killsAfter;
  await sleep(200);
}

const end = a.msgs.find(m => m.t === 'matchEnd');
check('match reached its victory condition', !!end);
if (end) {
  check(`win at ${end.score.A}-${end.score.B} for target 5`, Math.max(end.score.A, end.score.B) >= 5 || end.winner);
  const mine = end.results.find(r => r.name === ua);
  check('my result awarded xp', mine.xp > 0);
  check('my result awarded credits', mine.credits > 0);
  check('I was credited with kills', mine.kills >= 1);
  const foeRes = end.results.find(r => r.name === ub);
  check('opponent recorded deaths', foeRes.deaths >= 1);
  check('winner flag set', mine.won === true);
}
await sleep(300);
const prof = a.msgs.filter(m => m.t === 'profile').pop();
check('fresh profile pushed after match', !!prof);
if (prof) {
  const s = prof.profile.stats;
  check('stats.matches incremented', s.matches === before.matches + 1);
  check('stats.wins incremented', s.wins === before.wins + 1);
  check('stats.kills incremented', s.kills > before.kills);
  check('shotsFired tracked', s.shotsFired > 0);
  check('shotsHit tracked', s.shotsHit > 0);
  check('accuracy sane', s.shotsHit <= s.shotsFired);
  check('first_blood achievement unlocked', !!prof.profile.achievements.first_blood);
  check('match history recorded', prof.profile.recent.length > 0 && prof.profile.recent[0].result === 'WIN');
  check('credits increased', s.credits > before.credits);
  check('challenge progress advanced', prof.challenges.list.some(c => c.progress > 0));
}
console.log(failures === 0 ? '\nMATCH FLOW TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
