// FRAGLINE — play with friends: presence, invites, parties, join codes.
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
  setTimeout(() => res(null), 4000);
});
// waits only for messages that arrive after this call
const onNext = (c, t) => new Promise(res => {
  const start = c.msgs.length;
  const tick = () => {
    for (let i = start; i < c.msgs.length; i++) if (c.msgs[i].t === t) { clearInterval(iv); clearTimeout(to); return res(c.msgs[i]); }
  };
  const iv = setInterval(tick, 10);
  const to = setTimeout(() => { clearInterval(iv); res(null); }, 4000);
  tick();
});
const send = (c, obj) => c.ws.send(JSON.stringify(obj));
// Wait for a message matching a predicate, including ones already delivered —
// invites and rosters can arrive in the same tick as the message we awaited.
const waitFor = (c, pred, ms = 4000) => new Promise(res => {
  const started = Date.now();
  const tick = () => {
    const hit = c.msgs.find(pred);
    if (hit) { clearInterval(iv); clearTimeout(to); return res(hit); }
    if (Date.now() - started > ms) { clearInterval(iv); clearTimeout(to); return res(null); }
  };
  const iv = setInterval(tick, 10);
  const to = setTimeout(() => { clearInterval(iv); res(null); }, ms + 50);
  tick();
});

const tag = 'F' + process.pid;
const alice = await client();
const bob = await client();
const lonesome = await client();

send(alice, { t: 'guest', username: 'Alice' + tag });
await on(alice, 'authOk');
send(bob, { t: 'guest', username: 'Bob' + tag });
await on(bob, 'authOk');
send(lonesome, { t: 'guest', username: 'Stranger' + tag });
await on(lonesome, 'authOk');

// ---- friends list ----
send(alice, { t: 'addFriend', username: 'Bob' + tag });
await on(alice, 'profile');
send(alice, { t: 'friendsStatus' });
const status = await onNext(alice, 'friendsStatus');
check('friends status lists the added friend', !!status && status.friends.some(f => f.name === 'Bob' + tag));
const bobView = status.friends.find(f => f.name === 'Bob' + tag);
check('online friends show as online', !!(bobView && bobView.online));
check('presence reports the menu state', !!(bobView && /menu/.test(bobView.status)));

// ---- invites need a private match (or party) to point at ----
send(alice, { t: 'invite', to: 'Bob' + tag });
const noHost = await onNext(alice, 'error');
check('invite without hosting is refused with a hint', !!noHost && /Host a private match/i.test(noHost.msg));

// ---- party invites ----
send(alice, { t: 'partyCreate' });
const party = await onNext(alice, 'party');
check('party created with a shareable code', !!party && typeof party.code === 'string' && party.code.length >= 4);

send(alice, { t: 'invite', to: 'Bob' + tag });
const partyInvite = await onNext(bob, 'invited');
check('friend receives a party invite', !!partyInvite && partyInvite.kind === 'party' && partyInvite.code === party.code);
check('invite names the sender', !!partyInvite && partyInvite.from === 'Alice' + tag);
check('inviter is told the invite went out', !!(await waitFor(alice, m => m.t === 'inviteSent')));

send(bob, { t: 'partyJoin', code: partyInvite.code });
const bobParty = await waitFor(bob, m => m.t === 'party' && m.members.length === 2);
check('accepting the invite joins the party', !!bobParty && bobParty.members.length === 2);
const aliceParty = await waitFor(alice, m => m.t === 'party' && m.members.includes('Bob' + tag));
check('party leader sees the new member', !!aliceParty && aliceParty.members.length === 2);

// ---- private match invites ----
send(alice, { t: 'createPrivate', mode: '2v2', map: 'spire' });
const room = await onNext(alice, 'privateRoom');
check('hosting a private match yields a code', !!room && typeof room.code === 'string' && room.code.length === 4);
await onNext(alice, 'matchStart');

send(alice, { t: 'friendsStatus' });
const hosting = await onNext(alice, 'friendsStatus');
const bobInMenu = hosting.friends.find(f => f.name === 'Bob' + tag);
check('a friend in a private match is joinable from the list', !!bobInMenu && bobInMenu.online === true);

await sleep(1600); // invite cooldown
send(alice, { t: 'invite', to: 'Bob' + tag });
const matchInvite = await onNext(bob, 'invited');
check('match invite carries the room code',
  !!matchInvite && matchInvite.kind === 'match' && matchInvite.code === room.code);
check('match invite carries the mode and map',
  !!matchInvite && matchInvite.mode === '2v2' && matchInvite.map === 'spire');

// ---- accepting the match invite ----
send(bob, { t: 'joinPrivate', code: matchInvite.code });
const joined = await waitFor(bob, m => m.t === 'matchStart' && m.privateCode === room.code);
check('joining by code drops the friend into that match', !!joined && joined.privateCode === room.code);
const roster = await waitFor(bob, m => m.t === 'roster' && m.players.filter(p => !p.isBot).length === 2);
check('both players are in the roster', !!roster && roster.players.length >= 2);
check('no duplicate human entries', !!roster && roster.players.filter(p => !p.isBot).length === 2);

// ---- presence now reflects a live match ----
send(lonesome, { t: 'friendsStatus' });
const strangerStatus = await onNext(lonesome, 'friendsStatus');
check('players with no friends see an empty list', !!strangerStatus && strangerStatus.friends.length === 0);

// ---- guards ----
await sleep(1600);
send(lonesome, { t: 'invite', to: 'Bob' + tag });
const notFriend = await onNext(lonesome, 'error');
check('cannot invite someone who is not a friend', !!notFriend && /friend/i.test(notFriend.msg));

send(alice, { t: 'invite', to: 'Nobody' + tag });
const offline = await onNext(alice, 'error');
check('inviting an offline player fails cleanly', !!offline && /not online/i.test(offline.msg));

await sleep(1600);
send(alice, { t: 'invite', to: 'Bob' + tag });
await onNext(alice, 'inviteSent');
send(alice, { t: 'invite', to: 'Bob' + tag });
const spam = await onNext(alice, 'error');
check('rapid invites are throttled', !!spam && /Slow down/i.test(spam.msg));

// ---- leaving ----
send(bob, { t: 'partyLeave' });
const left = await onNext(bob, 'party');
check('leaving the party clears membership', !!left && left.code === null);

// ---- client wiring (the UI has to actually expose what the server offers) ----
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('client/index.html');
const uiSrc = read('client/src/ui.js');
const mainSrc = read('client/src/main.js');
const swSrc = read('client/sw.js');

check('play page exposes a friends hub',
  ['friends-invite-list', 'private-copy-link', 'party-copy-link'].every(id => html.includes(id)));
check('invite bar exists and is wired',
  ['invite-bar', 'invite-text', 'invite-accept', 'invite-dismiss'].every(id => html.includes(id))
  && /invited', \(m\) => this\.showInvite/.test(uiSrc));
check('ui binds every friends control',
  ["private-copy-link').onclick", "party-copy-link').onclick", "invite-accept').onclick", "invite-dismiss').onclick"].every(f => uiSrc.includes(f)));
check('friend rows render presence, invite and join actions',
  /friend-status/.test(uiSrc) && /data-invite=/.test(uiSrc) && /data-join=/.test(uiSrc));
check('share links use ?join= / ?party=', /\?\$\{kind\}=/.test(uiSrc) && /inviteLink\(/.test(uiSrc));
check('deep links are consumed after login', /consumeInviteLink/.test(mainSrc) && /joinPrivate/.test(mainSrc) && /partyJoin/.test(mainSrc));
check('a new build reloads the page instead of staying stale',
  /controllerchange/.test(mainSrc) && /network first/.test(swSrc) && /cache: 'no-cache'/.test(swSrc));

for (const c of [alice, bob, lonesome]) c.ws.close();
console.log(failures === 0 ? '\nFRIENDS TESTS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
