// FRAGLINE map validation: every map must be structurally sound.
import { MAP_LIST } from '../shared/maps.js';
import { collide, raycastWorld } from '../shared/physics.js';

let failures = 0;
const check = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); if (!c) failures++; };

for (const map of MAP_LIST) {
  const boxes = map.boxes;
  const tag = `[${map.id}]`;

  check(`${tag} has id/name/theme`, !!map.id && !!map.name && !!map.theme);
  check(`${tag} has geometry`, boxes.length >= 20);
  check(`${tag} has A/B/FFA spawn sets`,
    Array.isArray(map.spawns.A) && Array.isArray(map.spawns.B) && Array.isArray(map.spawns.FFA));
  check(`${tag} has 8+ spawns per team`, map.spawns.A.length >= 8 && map.spawns.B.length >= 8);
  check(`${tag} has waypoints for bots`, map.waypoints.length >= 12);

  // no malformed colliders
  const bad = boxes.filter(b => ![b.x, b.y, b.z, b.w, b.h, b.d].every(Number.isFinite) || b.w <= 0 || b.h <= 0 || b.d <= 0);
  check(`${tag} colliders are well formed`, bad.length === 0);

  // spawns must not be buried inside geometry
  let buried = [];
  for (const team of ['A', 'B', 'FFA']) {
    for (const s of map.spawns[team]) {
      const pos = { x: s[0], y: s[1], z: s[2] };
      const before = { ...pos };
      collide(pos, boxes);
      // being pushed a lot means we started inside a box
      const moved = Math.hypot(pos.x - before.x, pos.z - before.z);
      if (moved > 1.2) buried.push(`${team}(${s.join(',')})`);
    }
  }
  check(`${tag} no spawn inside geometry${buried.length ? ': ' + buried.join(' ') : ''}`, buried.length === 0);

  // spawns within bounds
  const lim = (map.bounds || 70) + 1;
  const oob = [];
  for (const team of ['A', 'B', 'FFA']) for (const s of map.spawns[team]) {
    if (Math.abs(s[0]) > lim || Math.abs(s[2]) > lim) oob.push(`${team}(${s[0]},${s[2]})`);
  }
  check(`${tag} spawns inside playable bounds${oob.length ? ': ' + oob.join(' ') : ''}`, oob.length === 0);

  // waypoints must provide spread across the playfield (not clumped in one corner)
  const xs = map.waypoints.map(w => w[0]), zs = map.waypoints.map(w => w[2]);
  const spreadX = Math.max(...xs) - Math.min(...xs);
  const spreadZ = Math.max(...zs) - Math.min(...zs);
  check(`${tag} waypoints span the map (${spreadX.toFixed(0)}x${spreadZ.toFixed(0)})`, spreadX > 50 && spreadZ > 50);
  const heights = new Set(map.waypoints.map(w => Math.round(w[1])));
  check(`${tag} waypoints include elevation (${[...heights].join('/')})`, heights.size >= 2);

  // team spawn areas are far apart (no instant spawn-camping)
  const ax = map.spawns.A.reduce((s, p) => s + p[0], 0) / map.spawns.A.length;
  const bx = map.spawns.B.reduce((s, p) => s + p[0], 0) / map.spawns.B.length;
  check(`${tag} team spawns separated (${Math.abs(ax - bx).toFixed(0)}m)`, Math.abs(ax - bx) >= 40);
}
console.log(failures === 0 ? '\nMAP VALIDATION PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
