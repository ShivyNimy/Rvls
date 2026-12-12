// FRAGLINE map voting test
import WebSocket from 'ws';
const URL = 'ws://localhost:3000';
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


const a = await client(), b = await client();
a.ws.send(JSON.stringify({ t: 'guest', username: 'VoteA' + process.pid }));
await on(a, 'authOk');
b.ws.send(JSON.stringify({ t: 'guest', username: 'VoteB' + process.pid }));
await on(b, 'authOk');

a.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));
b.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));

const voteA = await on(a, 'mapVote');
const voteB = await on(b, 'mapVote');
check('both players receive the vote prompt', !!voteA && !!voteB);
check('multiple map options offered', voteA.options.length >= 2);
check('options carry names', voteA.options.every(o => typeof o.name === 'string' && o.name.length));
check('vote deadline in the future', voteA.endsAt > Date.now());

// invalid map id is ignored
a.ws.send(JSON.stringify({ t: 'voteMap', map: 'does_not_exist' }));
await sleep(120);
check('invalid vote ignored (no match started)', !a.msgs.some(m => m.t === 'matchStart'));

// both vote for the same map (register waits before triggering the vote)
const startAP = onNext(a, 'matchStart');
const startBP = onNext(b, 'matchStart');
const target = voteA.options[1].id;
a.ws.send(JSON.stringify({ t: 'voteMap', map: target }));
b.ws.send(JSON.stringify({ t: 'voteMap', map: target }));
const upd = await on(a, 'mapVoteUpdate');
check('live vote counts broadcast', upd.counts[target] >= 1);

const startA = await startAP;
const startB = await startBP;
check('match starts after votes', !!startA && !!startB);
check('majority map chosen', startA.map === target && startB.map === target);

// a second round: split votes resolve after the timer
const c1 = await client(), c2 = await client();
c1.ws.send(JSON.stringify({ t: 'guest', username: 'VoteC' + process.pid }));
await on(c1, 'authOk');
c2.ws.send(JSON.stringify({ t: 'guest', username: 'VoteD' + process.pid }));
await on(c2, 'authOk');
const v2P = onNext(c1, 'mapVote');
c1.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));
c2.ws.send(JSON.stringify({ t: 'queue', mode: '1v1' }));
const v2 = await v2P;
const s2P = onNext(c1, 'matchStart');
c1.ws.send(JSON.stringify({ t: 'voteMap', map: v2.options[0].id }));
c2.ws.send(JSON.stringify({ t: 'voteMap', map: v2.options[v2.options.length - 1].id }));
const s2 = await s2P;
check('split vote still resolves to an offered map', v2.options.some(o => o.id === s2.map));
check('no hanging vote state (match started)', !!s2);

a.ws.send(JSON.stringify({ t: 'leaveMatch' }));
b.ws.send(JSON.stringify({ t: 'leaveMatch' }));
c1.ws.send(JSON.stringify({ t: 'leaveMatch' }));
c2.ws.send(JSON.stringify({ t: 'leaveMatch' }));
await sleep(150);

console.log(failures === 0 ? '\nVOTING TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
