// FRAGLINE bot navigation test: bots must actually roam each map and fight.
import WebSocket from 'ws';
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

// Run several FFA rounds so different maps get exercised.
const seen = new Set();
let totalCombat = 0;
for (let round = 0; round < 3; round++) {
  const a = await client();
  a.ws.send(JSON.stringify({ t: 'guest', username: 'Bot' + process.pid + round }));
  await on(a, 'authOk');
  a.ws.send(JSON.stringify({ t: 'queue', mode: 'ffa' }));
  const vote = await on(a, 'mapVote');
  const pick = vote.options.find(o => !seen.has(o.id)) || vote.options[0];
  const mapId = pick.id;
  a.ws.send(JSON.stringify({ t: 'voteMap', map: mapId }));
  const start = await on(a, 'matchStart');
  await sleep(150);
  const tracked = new Map(); // botId -> {min,max,dist,last}
  // Sample a fixed number of snapshots rather than a fixed wall-clock window:
  // on a loaded machine the server ticks slower, and a pure time bound would
  // measure how busy the box was instead of how far the bots walked.
  const SNAPSHOTS = 80;
  const t0 = Date.now();
  let sampled = 0;
  let patrol = 0;
  while (sampled < SNAPSHOTS && Date.now() - t0 < 45000) {
    await sleep(120);
    // patrol toward the middle of the map so bots can actually find us
    patrol += 0.28;
    const px = Math.cos(patrol) * 26, pz = Math.sin(patrol) * 26;
    a.ws.send(JSON.stringify({ t: 'input', pos: { x: px, y: 0, z: pz }, yaw: patrol, pitch: 0, vel: { x: 0, y: 0, z: 0 } }));
    const s = a.msgs.filter(m => m.t === 'state').pop();
    if (!s) continue;
    sampled++;
    for (const p of s.players) {
      if (p.id === start.yourId) continue;
      if (!tracked.has(p.id)) tracked.set(p.id, { minX: p.pos.x, maxX: p.pos.x, minZ: p.pos.z, maxZ: p.pos.z, dist: 0, last: { ...p.pos }, alive: true });
      const t = tracked.get(p.id);
      t.minX = Math.min(t.minX, p.pos.x); t.maxX = Math.max(t.maxX, p.pos.x);
      t.minZ = Math.min(t.minZ, p.pos.z); t.maxZ = Math.max(t.maxZ, p.pos.z);
      if (p.alive && t.alive) t.dist += Math.hypot(p.pos.x - t.last.x, p.pos.z - t.last.z);
      t.last = { ...p.pos }; t.alive = p.alive;
    }
  }
  const bots = [...tracked.values()];
  const roamers = bots.filter(b => b.dist > 8).length;
  const spread = bots.filter(b => (b.maxX - b.minX) > 6 || (b.maxZ - b.minZ) > 6).length;
  seen.add(start.map);
  check(`[${start.map}] bots spawned (${bots.length})`, bots.length >= 5);
  check(`[${start.map}] bots roam (${roamers}/${bots.length} moved >8m)`, roamers >= Math.ceil(bots.length * 0.6));
  check(`[${start.map}] bots cover ground (${spread}/${bots.length} explored)`, spread >= Math.ceil(bots.length * 0.5));

  // combat must actually happen: bots shoot each other or the player
  const kills = a.msgs.filter(m => m.t === 'kill').length;
  const hurt = a.msgs.filter(m => m.t === 'hurt').length;
  const hits = a.msgs.filter(m => m.t === 'hit').length;
  totalCombat += kills + hurt + hits;
  console.log(`      ${start.map}: ${kills} kills, ${hurt} shots taken, ${hits} hits dealt`);
  a.ws.send(JSON.stringify({ t: 'leaveMatch' }));
  await sleep(200);
}
// ---- instant team matches against bots (2v2 / 3v3) ----
console.log('\n— team matches vs bots —');
for (const [mode, diff, perTeam] of [['2v2', 'veteran', 2], ['3v3', 'elite', 3], ['1v1', 'recruit', 1]]) {
  const c = await client();
  c.ws.send(JSON.stringify({ t: 'guest', username: 'TeamBot' + mode + process.pid }));
  await on(c, 'authOk');
  const t0 = Date.now();
  c.ws.send(JSON.stringify({ t: 'playBots', mode, difficulty: diff, map: 'foundry' }));
  const start = await on(c, 'matchStart');
  const roster = await on(c, 'roster');
  const startedIn = Date.now() - t0;
  const teams = {};
  for (const p of roster.players) teams[p.team] = (teams[p.team] || 0) + 1;
  check(`${mode}: starts instantly (${startedIn} ms, no queue or vote)`, startedIn < 1500);
  check(`${mode}: both teams are full (${JSON.stringify(teams)})`,
    teams.A === perTeam && teams.B === perTeam);
  check(`${mode}: the empty slots are bots (${roster.players.filter(p => p.isBot).length})`,
    roster.players.filter(p => p.isBot).length === perTeam * 2 - 1);
  check(`${mode}: the difficulty reaches the client (${start.difficulty})`, start.difficulty === diff);
  check(`${mode}: the match is unranked`, start.unranked === true);

  // the bots have to actually play: they must roam, and the match must run
  const wait = mode === '3v3' ? 20000 : 9000;
  await sleep(wait);
  const states = c.msgs.filter(m => m.t === 'state').length;
  const frames = c.msgs.filter(m => m.t === 'state');
  const track = new Map();
  for (const f of frames) {
    for (const p of f.players) {
      if (!p.isBot) continue;
      const e = track.get(p.id) || { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      e.minX = Math.min(e.minX, p.pos.x); e.maxX = Math.max(e.maxX, p.pos.x);
      e.minZ = Math.min(e.minZ, p.pos.z); e.maxZ = Math.max(e.maxZ, p.pos.z);
      track.set(p.id, e);
    }
  }
  const roamed = [...track.values()].filter(e => (e.maxX - e.minX) > 4 || (e.maxZ - e.minZ) > 4).length;
  const combat = c.msgs.filter(m => m.t === 'kill' || m.t === 'hurt' || m.t === 'hit').length;
  check(`${mode}: the server simulates the match (${states} state frames)`, states > 60);
  check(`${mode}: every bot roams the map (${roamed}/${track.size})`, roamed === track.size);
  if (mode === '3v3') {
    check(`3v3: the team fight produces combat (${combat} events in ${wait / 1000}s)`, combat >= 1);
  }
  c.ws.send(JSON.stringify({ t: 'leaveMatch' }));
  await sleep(150);
  c.ws.close();
}

// an unranked bot match must not touch the player's record
{
  const a = await client();
  a.ws.send(JSON.stringify({ t: 'guest', username: 'NoStats' + process.pid }));
  const auth = await on(a, 'authOk');
  const before = auth.profile.stats.matches;
  a.ws.send(JSON.stringify({ t: 'playBots', mode: '2v2', difficulty: 'veteran', map: 'foundry' }));
  await on(a, 'matchStart');
  await sleep(600);
  a.ws.send(JSON.stringify({ t: 'leaveMatch' }));
  await sleep(300);
  a.ws.send(JSON.stringify({ t: 'getProfile' }));
  const after = await on(a, 'profile');
  check('an unranked bot match does not add to your match count',
    after.profile.stats.matches === before);
  a.ws.close();
}

check(`multiple maps exercised (${[...seen].join(', ')})`, seen.size >= 2);
check(`bots actively fight (${totalCombat} combat events)`, totalCombat >= 3);

console.log(failures === 0 ? '\nBOT NAVIGATION PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
