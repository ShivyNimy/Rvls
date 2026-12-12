// FRAGLINE private match test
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
// waits for a message that arrives after this call (ignores stale ones)
const onNext = (c, t) => new Promise(res => {
  const start = c.msgs.length;
  const check = () => {
    for (let i = start; i < c.msgs.length; i++) if (c.msgs[i].t === t) { clearInterval(iv); return res(c.msgs[i]); }
  };
  const iv = setInterval(check, 10);
  check();
});


const host = await client(), guest = await client();
host.ws.send(JSON.stringify({ t: 'guest', username: 'Host' + process.pid }));
await on(host, 'authOk');
guest.ws.send(JSON.stringify({ t: 'guest', username: 'Guest' + process.pid }));
await on(guest, 'authOk');

host.ws.send(JSON.stringify({ t: 'createPrivate', mode: '2v2', map: 'spire' }));
const start = await onNext(host, 'matchStart');
const room = await on(host, 'privateRoom');
check('private match starts immediately', !!start);
check('chosen map honoured', start.map === 'spire');
check('host receives a join code', typeof room.code === 'string' && room.code.length === 4);
check('bots fill the private match', (await on(host, 'roster')).players.some(p => p.isBot));

guest.ws.send(JSON.stringify({ t: 'joinPrivate', code: room.code.toLowerCase() }));
const gStart = await onNext(guest, 'matchStart');
check('guest joins with lowercase code', !!gStart);
check('guest lands in the same match', gStart.matchId === start.matchId);
check('guest sees the private code', gStart.privateCode === room.code);
await sleep(300);
const st = host.msgs.filter(m => m.t === 'state').pop();
check('both humans in one room', st.players.filter(p => !p.isBot).length === 2);

const bogus = await client();
bogus.ws.send(JSON.stringify({ t: 'guest', username: 'Bogus' + process.pid }));
await on(bogus, 'authOk');
bogus.ws.send(JSON.stringify({ t: 'joinPrivate', code: 'ZZZZ' }));
const err = await on(bogus, 'error');
check('invalid code rejected', /No private match/i.test(err.msg));

host.ws.send(JSON.stringify({ t: 'leaveMatch' }));
guest.ws.send(JSON.stringify({ t: 'leaveMatch' }));
await sleep(200);
console.log(failures === 0 ? '\nPRIVATE MATCH TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
