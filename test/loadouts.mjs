// FRAGLINE loadout preset tests — presets must persist and drive gameplay.
import WebSocket from 'ws';
const URL = process.env.FRAGLINE_WS || 'ws://localhost:3000';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); if (!c) failures++; };
function client() {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL);
    const c = { ws, msgs: [], handlers: {} };
    ws.on('message', d => { const m = JSON.parse(d); c.msgs.push(m); (c.handlers[m.t] || []).forEach(f => f(m)); });
    ws.on('open', () => resolve(c));
    ws.on('error', e => { console.error(e.message); process.exit(1); });
  });
}
const on = (c, t) => new Promise(res => {
  const f = c.msgs.find(m => m.t === t);
  if (f) return res(f);
  (c.handlers[t] = c.handlers[t] || []).push(res);
});
// wait for a message that arrives *after* this call (ignores stale ones)
const onNext = (c, t) => new Promise(res => {
  const start = c.msgs.length;
  const check = () => {
    for (let i = start; i < c.msgs.length; i++) if (c.msgs[i].t === t) { clearInterval(iv); return res(c.msgs[i]); }
  };
  const iv = setInterval(check, 10);
  check();
});

const name = 'Lo' + process.pid;
const a = await client();
a.ws.send(JSON.stringify({ t: 'guest', username: name }));
const auth = await on(a, 'authOk');
check('account has 3 loadout presets', Array.isArray(auth.profile.loadouts) && auth.profile.loadouts.length === 3);
check('presets have distinct names', new Set(auth.profile.loadouts.map(l => l.name)).size === 3);
check('presets have distinct primaries', new Set(auth.profile.loadouts.map(l => l.primary)).size >= 2);
check('active preset defaults to index 0', auth.profile.loadoutIndex === 0);

// switch to the marksman preset
const p2p = onNext(a, 'profile');
a.ws.send(JSON.stringify({ t: 'selectLoadout', index: 2 }));
const p2 = await p2p;
check('preset switch applied', p2.profile.loadoutIndex === 2);
check('active loadout follows preset', p2.profile.loadout.primary === p2.profile.loadouts[2].primary);

// edit only the active preset
const p3p = onNext(a, 'profile');
a.ws.send(JSON.stringify({ t: 'setLoadout', loadout: { secondary: 'wasp9' } }));
const p3 = await p3p;
check('edit writes to active preset', p3.profile.loadouts[2].secondary === 'wasp9');
check('other presets untouched', p3.profile.loadouts[0].secondary === 'p9');

// persisted across a reconnect
const b = await client();
b.ws.send(JSON.stringify({ t: 'guest', username: name }));
const auth2 = await on(b, 'authOk');
check('presets persist across sessions', auth2.profile.loadouts[2].secondary === 'wasp9');
check('selected index persists', auth2.profile.loadoutIndex === 2);

// the active preset must drive the in-match weapon
b.ws.send(JSON.stringify({ t: 'queue', mode: 'practice' }));
const vote = await on(b, 'mapVote');
b.ws.send(JSON.stringify({ t: 'voteMap', map: vote.options[0].id }));
const start = await on(b, 'matchStart');
await sleep(200);
b.ws.send(JSON.stringify({ t: 'switch', slot: 'primary' }));
await sleep(150);
const ammo = b.msgs.filter(m => m.t === 'ammo').pop();
check('match uses the active preset weapon', ammo.weapon === auth2.profile.loadout.primary);
const expectedMag = (await import('../shared/weapons.js')).getWeapon(ammo.weapon).magSize;
check('magazine matches the weapon spec', ammo.mag === expectedMag);
b.ws.send(JSON.stringify({ t: 'leaveMatch' }));

// invalid index is clamped, not accepted blindly
const p4p = onNext(b, 'profile');
b.ws.send(JSON.stringify({ t: 'selectLoadout', index: 99 }));
const p4 = await p4p;
check('out-of-range preset index clamped', p4.profile.loadoutIndex === 2);

await sleep(200);
console.log(failures === 0 ? '\nLOADOUT TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
