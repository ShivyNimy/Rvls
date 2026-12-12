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
check(`multiple maps exercised (${[...seen].join(', ')})`, seen.size >= 2);
check(`bots actively fight (${totalCombat} combat events)`, totalCombat >= 3);

console.log(failures === 0 ? '\nBOT NAVIGATION PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
