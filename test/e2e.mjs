// FRAGLINE end-to-end smoke test: auth -> queue -> match -> combat -> rewards
import WebSocket from 'ws';

const URL = process.env.FRAGLINE_WS || 'ws://localhost:3000';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
  if (!cond) failures++;
}

function client(name) {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL);
    const c = { ws, name, msgs: [], handlers: {} };
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      c.msgs.push(m);
      (c.handlers[m.t] || []).forEach(f => f(m));
    });
    ws.on('open', () => resolve(c));
  });
}
const on = (c, t) => new Promise(res => {
  const found = c.msgs.find(m => m.t === t);
  if (found) return res(found);
  c.handlers[t] = c.handlers[t] || [];
  c.handlers[t].push(res);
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


const a = await client('A');
const b = await client('B');

// auth
a.ws.send(JSON.stringify({ t: 'guest', username: 'A' + process.pid }));
const authA = await on(a, 'authOk');
check('guest auth A', !!authA.profile);
b.ws.send(JSON.stringify({ t: 'guest', username: 'B' + process.pid }));
const authB = await on(b, 'authOk');
check('guest auth B', !!authB.profile);

// queue both for 1v1 (bots fill nothing in 1v1... size 1 => total 2, both humans)
const msAP = onNext(a, 'matchStart');
const msBP = onNext(b, 'matchStart');
a.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));
b.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));
const msA = await msAP;
const msB = await msBP;
check('match started for both', !!msA && !!msB);
check('different teams', msA.team !== msB.team);
check('same map', msA.map === msB.map);

// roster + state snapshots
const roster = await on(a, 'roster');
check('roster has 2 players', roster.players.length === 2);
const state = await on(a, 'state');
check('state snapshot received', state.players.length === 2 && state.timeLeft > 0);

// A sends input + shoots at B's position (server validates)
const bState = state.players.find(p => p.id === msB.yourId);
a.ws.send(JSON.stringify({ t: 'input', pos: msA.spawn, yaw: 0, pitch: 0, vel: { x: 0, y: 0, z: 0 } }));
await sleep(100);
// aim A at B: compute yaw/pitch toward B
const dx = bState.pos.x - msA.spawn.x, dz = bState.pos.z - msA.spawn.z;
const dist = Math.hypot(dx, dz);
const yaw = Math.atan2(-dx, -dz);
const eye = { x: msA.spawn.x, y: msA.spawn.y + 1.62, z: msA.spawn.z };
const dir = { x: dx / dist, y: ((bState.pos.y + 1) - eye.y) / dist, z: dz / dist };
a.ws.send(JSON.stringify({ t: 'input', pos: msA.spawn, yaw, pitch: 0, vel: { x: 0, y: 0, z: 0 } }));
await sleep(60);
a.ws.send(JSON.stringify({ t: 'shoot', weapon: 'vk7', origin: eye, dir, ads: false }));
const ammo = await on(a, 'ammo');
check('ammo decremented after shot', ammo.mag === 29);

// reload
a.ws.send(JSON.stringify({ t: 'reload' }));
const rel = await on(a, 'reloading');
check('reload started', !!rel);
await sleep(2300);
const ammo2 = a.msgs.filter(m => m.t === 'ammo').pop();
check('reload refilled mag', ammo2.mag === 30);

// switch weapon
a.ws.send(JSON.stringify({ t: 'switch', slot: 'secondary' }));
await sleep(120);
const ammo3 = a.msgs.filter(m => m.t === 'ammo').pop();
check('switch to secondary', ammo3.weapon === 'p9');

// profile + leaderboard + shop purchase
a.ws.send(JSON.stringify({ t: 'getProfile' }));
const prof = await on(a, 'profile');
check('profile has credits', typeof prof.profile.stats.credits === 'number');
a.ws.send(JSON.stringify({ t: 'buySkin', weapon: 'vk7', skinIndex: 1 }));
await sleep(150);
const prof2 = a.msgs.filter(m => m.t === 'profile').pop();
check('skin purchased', (prof2.profile.ownedSkins.vk7 || []).includes(1));
check('credits deducted', prof2.profile.stats.credits === prof.profile.stats.credits - 350);

a.ws.send(JSON.stringify({ t: 'getLeaderboard' }));
const lb = await on(a, 'leaderboard');
check('leaderboard works', Array.isArray(lb.entries));

// practice mode with bots
const c = await client('C');
c.ws.send(JSON.stringify({ t: 'guest', username: 'C' + process.pid }));
await on(c, 'authOk');
c.ws.send(JSON.stringify({ t: 'queue', mode: 'practice' }));
const msC = await onNext(c, 'matchStart');
check('practice match started', !!msC);
const rosterC = await on(c, 'roster');
check('practice has bots', rosterC.players.some(p => p.isBot));
await sleep(1500);
const states = c.msgs.filter(m => m.t === 'state');
check('bots simulate (snapshots flowing)', states.length >= 5);
const botMoved = states.some(s => s.players.some(p => p.isBot && (Math.abs(p.pos.x) > 0.1 || Math.abs(p.pos.z) > 0.1)));
check('bots move', botMoved);

// leave
a.ws.send(JSON.stringify({ t: 'leaveMatch' }));
b.ws.send(JSON.stringify({ t: 'leaveMatch' }));
c.ws.send(JSON.stringify({ t: 'leaveMatch' }));
await sleep(200);

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
