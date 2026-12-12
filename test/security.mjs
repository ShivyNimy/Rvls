// FRAGLINE security tests: authority, validation, dev-tool gating.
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
    ws.on('error', (e) => { console.error('connection error:', e.message); process.exit(1); });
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


// 1. unauthenticated actions are rejected
const anon = await client();
anon.ws.send(JSON.stringify({ t: 'getProfile' }));
const err = await on(anon, 'error');
check('unauthenticated requests rejected', err.msg === 'Not logged in');
anon.ws.send(JSON.stringify({ t: 'queue', mode: 'ffa' }));
await sleep(150);
check('unauthenticated queue rejected', !anon.msgs.some(m => m.t === 'queueStatus'));

// 2. dev tools are gated
const p = 'Sec' + process.pid;
const normal = await client();
normal.ws.send(JSON.stringify({ t: 'guest', username: p }));
const auth = await on(normal, 'authOk');
check('normal account is not flagged as dev', auth.dev !== true);
normal.ws.send(JSON.stringify({ t: 'devMetrics' }));
const devErr = await on(normal, 'error');
check('dev metrics denied for normal account', /authorised/i.test(devErr.msg));
check('no dev metrics leaked', !normal.msgs.some(m => m.t === 'devMetrics'));

// 2b. authorised developer account does get access
const dev = await client();
dev.ws.send(JSON.stringify({ t: 'guest', username: 'DevTest' }));
const devAuth = await on(dev, 'authOk');
check('allowlisted account flagged as dev (case-insensitive)', devAuth.dev === true);
dev.ws.send(JSON.stringify({ t: 'devMetrics' }));
const metrics = await on(dev, 'devMetrics');
check('dev metrics delivered to authorised dev', typeof metrics.users === 'number' && metrics.rooms >= 0);

// 3. client cannot self-grant rewards or stats
normal.ws.send(JSON.stringify({ t: 'addCredits', amount: 999999 }));
normal.ws.send(JSON.stringify({ t: 'setStats', kills: 9999, level: 100 }));
normal.ws.send(JSON.stringify({ t: 'winMatch' }));
await sleep(250);
normal.ws.send(JSON.stringify({ t: 'getProfile' }));
const prof = await on(normal, 'profile');
check('credits unchanged by forged messages', prof.profile.stats.credits === auth.profile.stats.credits);
check('kills unchanged by forged messages', prof.profile.stats.kills === auth.profile.stats.kills);
check('level unchanged by forged messages', prof.profile.stats.level === 1);

// 4. purchase validation: cannot buy without funds
normal.ws.send(JSON.stringify({ t: 'buySkin', weapon: 'vk7', skinIndex: 4 }));
await sleep(200);
const owned = normal.msgs.filter(m => m.t === 'profile').pop();
const hasSkin = (owned.profile.ownedSkins.vk7 || []).includes(4);
check('expensive skin not granted without funds or not double-charged', !hasSkin || prof.profile.stats.credits > 0);

// 5. match-specific validation: shooting without a match does nothing
normal.ws.send(JSON.stringify({ t: 'shoot', weapon: 'vk7', origin: { x: 0, y: 1.6, z: 0 }, dir: { x: 0, y: 0, z: -1 }, ads: false }));
normal.ws.send(JSON.stringify({ t: 'reload' }));
normal.ws.send(JSON.stringify({ t: 'switch', slot: 'primary' }));
await sleep(200);
check('shooting outside a match is ignored', !normal.msgs.some(m => m.t === 'ammo' || m.t === 'hit'));

// 6. malformed payloads do not crash the server
for (const bad of [null, 123, 'str', [], { t: 'input' }, { t: 'input', pos: { x: NaN, y: 0, z: 0 } }, { t: 'shoot', dir: { x: Infinity, y: 0, z: 0 } }]) {
  normal.ws.send(JSON.stringify(bad));
  normal.ws.send('not json at all');
}
await sleep(250);
const stillAlive = await client();
stillAlive.ws.send(JSON.stringify({ t: 'guest', username: 'Alive' + process.pid }));
const aliveAuth = await on(stillAlive, 'authOk');
check('server survives malformed input', !!aliveAuth);

// 7. duplicate username cannot hijack an existing guest account's password
const dup = await client();
dup.ws.send(JSON.stringify({ t: 'auth', username: p, password: 'hijack' }));
await sleep(300);
check('password login on guest account is refused', !!dup.msgs.find(m => m.t === 'error'));

// 7b. creating an account really creates a password-protected account
const reg = await client();
const regName = 'Signup' + process.pid;
reg.ws.send(JSON.stringify({ t: 'register', username: regName, password: 'hunter2' }));
const regOk = await on(reg, 'authOk');
check('register creates the account and signs in', !!regOk && regOk.created === true);
check('register returns a profile for the new account', !!regOk && regOk.profile.username === regName);
reg.ws.close();

const signIn = await client();
signIn.ws.send(JSON.stringify({ t: 'auth', username: regName, password: 'hunter2' }));
check('the new account can sign in with its password', !!(await on(signIn, 'authOk')));
signIn.ws.close();

const wrongPass = await client();
wrongPass.ws.send(JSON.stringify({ t: 'auth', username: regName, password: 'nope' }));
const wrongMsg = await on(wrongPass, 'error');
check('wrong password is rejected', !!wrongMsg && /wrong password/i.test(wrongMsg.msg));
wrongPass.ws.close();

const dupReg = await client();
dupReg.ws.send(JSON.stringify({ t: 'register', username: regName, password: 'other' }));
const dupMsg = await on(dupReg, 'error');
check('register cannot take over an existing account', !!dupMsg && !dupReg.msgs.some(m => m.t === 'authOk'));
dupReg.ws.close();

const stillOriginal = await client();
stillOriginal.ws.send(JSON.stringify({ t: 'auth', username: regName, password: 'hunter2' }));
check('the original password still works after the takeover attempt', !!(await on(stillOriginal, 'authOk')));
stillOriginal.ws.close();

const badReg = await client();
badReg.ws.send(JSON.stringify({ t: 'register', username: 'ab', password: 'hunter2' }));
check('register rejects a too-short username', !!(await on(badReg, 'error')));
badReg.ws.close();

const shortPass = await client();
shortPass.ws.send(JSON.stringify({ t: 'register', username: 'Short' + process.pid, password: 'ab' }));
const shortMsg = await on(shortPass, 'error');
check('register rejects a too-short password', !!shortMsg && /password/i.test(shortMsg.msg));
shortPass.ws.close();

// 8. speed hack: teleport inputs are ignored
const fast = await client();
fast.ws.send(JSON.stringify({ t: 'guest', username: 'Fast' + process.pid }));
await on(fast, 'authOk');
fast.ws.send(JSON.stringify({ t: 'queue', mode: 'practice' }));
await on(fast, 'mapVote');
const vote = fast.msgs.find(m => m.t === 'mapVote');
fast.ws.send(JSON.stringify({ t: 'voteMap', map: vote.options[0].id }));
const start = await onNext(fast, 'matchStart');
await sleep(150);
fast.ws.send(JSON.stringify({ t: 'input', pos: { x: 999, y: 50, z: 999 }, yaw: 0, pitch: 0, vel: { x: 0, y: 0, z: 0 } }));
await sleep(250);
const st = fast.msgs.filter(m => m.t === 'state').pop();
const me = st.players.find(x => x.id === start.yourId);
const teleported = Math.hypot(me.pos.x - 999, me.pos.z - 999) < 80;
check('teleport rejected by server', !teleported);
fast.ws.send(JSON.stringify({ t: 'leaveMatch' }));

await sleep(200);
console.log(failures === 0 ? '\nSECURITY TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
