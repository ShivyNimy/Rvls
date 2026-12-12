// FRAGLINE client UI test — runs the real ui.js against the real index.html
// inside jsdom. Verifies DOM wiring, navigation, profile/stat rendering and
// map-vote interaction without needing a GPU or browser.
import { JSDOM } from 'jsdom';
import fs from 'fs';

let failures = 0;
const check = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); if (!c) failures++; };

const html = fs.readFileSync('client/index.html', 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost:3000/', pretendToBeVisual: true });
const { window } = dom;

// --- minimal browser stubs ---
global.window = window;
global.document = window.document;
Object.defineProperty(global, 'navigator', { value: window.navigator, configurable: true });
global.CustomEvent = window.CustomEvent;
global.HTMLElement = window.HTMLElement;
global.localStorage = window.localStorage;
global.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 0);
window.AudioContext = class {
  constructor() { this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
  createGain() { return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  createOscillator() { return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
  createBuffer() { return { getChannelData: () => new Float32Array(64) }; }
  createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {} }; }
  createBiquadFilter() { return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() {} }; }
};
window.AudioContext = window.AudioContext || window.webkitAudioContext;

const { UI, DEFAULT_SETTINGS, DEFAULT_KEYBINDS } = await import('../client/src/ui.js');
const { AudioEngine } = await import('../client/src/audio.js');

// fake network that records outgoing messages
class FakeNet {
  constructor() { this.sent = []; this.handlers = {}; this.profile = null; }
  on(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); }
  send(o) { this.sent.push(o); }
  emit(t, m) { (this.handlers[t] || []).forEach(f => f(m)); }
}

const net = new FakeNet();
const audio = new AudioEngine();
const settings = { ...DEFAULT_SETTINGS };
const keybinds = { ...DEFAULT_KEYBINDS };
let enteredGame = 0;
const ui = new UI(net, audio, settings, keybinds, { onEnterGame: () => enteredGame++, onLogout: () => {} });

const profile = {
  id: 'u1', username: 'TestPilot',
  stats: {
    wins: 7, losses: 3, kills: 120, deaths: 60, matches: 10, xp: 40, level: 5,
    credits: 1234, headshots: 30, shotsFired: 400, shotsHit: 160, bestStreak: 6,
  },
  loadout: { primary: 'vk7', secondary: 'p9', melee: 'knife', skin: 0 },
  ownedSkins: {}, avatar: { color: 0x3a6ea5, accent: 0xd8d8d8 },
  settings: null, friends: ['Buddy'], recent: [{ mode: '1v1 Duel', result: 'WIN', kills: 5, deaths: 2, date: Date.now() }],
  transactions: [{ type: 'earn', amount: 120, note: 'Duel reward', date: Date.now() }],
  achievements: { first_blood: { unlocked: Date.now() } }, lastDaily: 0,
};

// --- auth flow ---
net.profile = profile;
net.emit('authOk', { profile, dev: false });
check('login screen swapped to app shell', window.document.getElementById('screen-app').classList.contains('active'));
check('username shown in topbar', window.document.getElementById('tb-name').textContent === 'TestPilot');
check('credits shown', window.document.getElementById('tb-credits').textContent.includes('1234'));
check('level shown', window.document.getElementById('tb-level').textContent.includes('5'));
check('leaderboard requested on login', net.sent.some(m => m.t === 'getLeaderboard'));

// --- navigation: every nav button opens a page ---
let navOk = true;
for (const btn of window.document.querySelectorAll('[data-nav]')) {
  const target = btn.dataset.nav;
  if (!window.document.getElementById('page-' + target)) { navOk = false; console.log('   missing page', target); continue; }
  if (btn.id) { /* button also acts as nav after handlers bound */ }
}
check('all nav targets exist', navOk);

// programmatic navigation
ui.showPage('stats');
check('stats page activated', window.document.getElementById('page-stats').classList.contains('active'));
check('stats page requests data', net.sent.some(m => m.t === 'getStats'));

ui.showPage('play');
check('play page activated', window.document.getElementById('page-play').classList.contains('active'));
check('mode cards rendered', window.document.querySelectorAll('#mode-grid > *').length >= 7);

// --- stats rendering with real numbers ---
ui.challenges = { day: '2026-12-12', list: [
  { id: 'c1', name: 'Get 5 eliminations', target: 5, progress: 3, done: false, reward: 120 },
  { id: 'c2', name: 'Win 1 match', target: 1, progress: 1, done: true, reward: 200 },
] };
ui.achievements = [
  { id: 'first_blood', name: 'First Blood', desc: 'First elimination', reward: 50, unlocked: true },
  { id: 'sharpshooter', name: 'Sharpshooter', desc: '100 eliminations', reward: 300, unlocked: false },
];
net.emit('stats', { profile, challenges: ui.challenges, achievements: ui.achievements });
const statsHtml = window.document.getElementById('stats-body').innerHTML;
check('stats shows K/D', statsHtml.includes('2.00'));
check('stats computes accuracy (40.0%)', statsHtml.includes('40.0%'));
check('stats computes headshot rate (25.0%)', statsHtml.includes('25.0%'));
check('stats computes win rate (70.0%)', statsHtml.includes('70.0%'));
check('stats lists challenges', statsHtml.includes('Get 5 eliminations'));
check('completed challenge marked', statsHtml.includes('challenge done'));
check('stats lists achievements', statsHtml.includes('Sharpshooter'));
check('unlocked achievement styled', statsHtml.includes('achv unlocked'));
check('achievement count shown', statsHtml.includes('1/2'));
check('recent form rendered', statsHtml.includes('form-chip win'));

// --- arsenal (WebGL is unavailable in jsdom: must degrade, not crash) ---
ui.showPage('arsenal');
check('arsenal lists weapons', window.document.querySelectorAll('#weapon-list > *').length >= 7);
check('arsenal degrades gracefully without WebGL', window.document.querySelectorAll('.preview-fallback').length === 1);
check('weapon stats still render', window.document.getElementById('wd-stats').innerHTML.length > 20);

// --- locker ---
ui.showPage('locker');
check('locker avatar controls present', !!window.document.getElementById('avatar-color'));
check('locker survives missing WebGL', !!window.document.getElementById('avatar-color').value);

// --- settings binding ---
ui.showPage('settings');
const fov = window.document.getElementById('set-fov');
fov.value = '100';
fov.dispatchEvent(new window.Event('input'));
check('FOV setting updates state', settings.fov === 100);
const cap = window.document.getElementById('set-fpscap');
cap.value = '60';
cap.dispatchEvent(new window.Event('change'));
check('frame cap setting applies', settings.fpsCap === 60);
const volUi = window.document.getElementById('set-vol-ui');
volUi.value = '0.5';
volUi.dispatchEvent(new window.Event('input'));
check('interface volume applies', Math.abs(settings.volUi - 0.5) < 1e-6);
check('settings persisted to localStorage', JSON.parse(window.localStorage.getItem('fragline-settings')).fpsCap === 60);
const kbRows = window.document.querySelectorAll('#keybind-list .kb-row');
check('keybind rows rendered', kbRows.length >= 10);

// --- queue flow ---
ui.showPage('play');
const modeCard = window.document.querySelector('#mode-grid > *');

// --- map choice: pick the map instead of letting the lobby vote ---
const mapCards = window.document.querySelectorAll('#map-pick .map-card');
check('map picker lists every map plus "any"', mapCards.length >= 4);
check('"any map" is the default', mapCards[0].classList.contains('selected'));
const pickTarget = mapCards[2];
const pickedId = pickTarget.dataset.map;
pickTarget.click();
check('picking a map highlights it', pickTarget.classList.contains('selected'));
check('picking a map clears the previous highlight', !mapCards[0].classList.contains('selected'));
check('map choice persists to settings',
  JSON.parse(window.localStorage.getItem('fragline-settings')).mapPreference === pickedId);

modeCard.click();
check('clicking a mode sends a queue request', net.sent.some(m => m.t === 'queue'));
const queueMsg = net.sent.filter(m => m.t === 'queue').pop();
check('the queue request carries the chosen map', queueMsg && queueMsg.map === pickedId);
check('queue panel names the chosen map',
  window.document.getElementById('queue-title').textContent.toLowerCase().includes(pickedId.slice(0, 4)),
  `title="${window.document.getElementById('queue-title').textContent}" picked=${pickedId}`);

// back to "any" and queue again: the request must not pin a map
mapCards[0].click();
check('choosing "any map" clears the preference',
  JSON.parse(window.localStorage.getItem('fragline-settings')).mapPreference === 'any');

// --- private match map selector ---
const privMap = window.document.getElementById('private-map');
check('private match has a map selector', privMap && privMap.options.length >= 3);
privMap.value = privMap.options[1].value;
window.document.getElementById('private-create').click();
const priv = net.sent.filter(m => m.t === 'createPrivate').pop();
check('hosting a private match sends the chosen map', priv && priv.map === privMap.options[1].value);

// --- map vote interaction ---
net.emit('mapVote', {
  voteId: 'v1', endsAt: Date.now() + 5000, mode: '1v1',
  options: [{ id: 'foundry', name: 'Foundry' }, { id: 'spire', name: 'Spire' }],
});
check('vote overlay visible', !window.document.getElementById('map-vote').classList.contains('hidden'));
const cards = window.document.querySelectorAll('#vote-options .vote-card');
check('vote options rendered', cards.length === 2);
cards[1].click();
check('vote sent to server', net.sent.some(m => m.t === 'voteMap' && m.map === 'spire'));
check('selected card highlighted', cards[1].classList.contains('selected'));
net.emit('mapVoteUpdate', { voteId: 'v1', counts: { spire: 2 } });
check('vote counts displayed', window.document.querySelector('[data-count="spire"]').textContent.includes('2'));

// --- entering the match hides overlays and notifies the game layer ---
net.emit('matchStart', { mode: '1v1', map: 'spire', yourId: 'me' });
check('game layer notified of match start', enteredGame === 1);
check('vote overlay hidden after start', window.document.getElementById('map-vote').classList.contains('hidden'));

// --- error/toast surface ---
net.emit('error', { msg: 'Party not found' });
check('errors surface to the player', window.document.body.textContent.includes('Party not found'));

// --- typing into a field must not be eaten by the game's key bindings ---
{
  const { InputManager } = await import('../client/src/input.js');
  const kb = { ...DEFAULT_KEYBINDS };
  const actions = [];
  const im = new InputManager({
    keybinds: kb, settings: { ...DEFAULT_SETTINGS },
    canvas: window.document.getElementById('game-canvas') || window.document.createElement('canvas'),
    onAction: (a, down) => actions.push(`${a}:${down}`),
  });

  const fire = (el, code, key) => {
    const ev = new window.KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  };

  const user = window.document.getElementById('login-user');
  user.value = '';
  const eaten = [];
  for (const [code, key] of [['KeyR', 'r'], ['Digit1', '1'], ['Digit2', '2'], ['KeyF', 'f'], ['Space', ' ']]) {
    if (fire(user, code, key)) eaten.push(key);
  }
  const typed = ['KeyR', 'Digit1', 'Digit2', 'KeyF', 'Space'];
  check('no keystroke is swallowed while a text field has focus', eaten.length === 0);
  check(`typing "r" in the username field works (${typed.length} keys checked)`, !eaten.includes('r'));
  check('typing does not fire weapon actions', actions.length === 0);
  check('the game never sees the typed keys', !im.kbm.keys.has('KeyR'));

  // ...but in a match (pointer captured) the same key is a game action
  actions.length = 0;
  im.kbm.locked = true;
  const canvas = im.canvas;
  const consumed = fire(canvas, 'KeyR', 'r');
  check('r still reloads during a match', actions.includes('reload:true'));
  check('r is swallowed from the browser during a match', consumed === true);
  im.kbm.locked = false;

  // focusing a field stops a held movement key instead of walking forever
  actions.length = 0;
  const keyDown = new window.KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true, cancelable: true });
  canvas.dispatchEvent(keyDown);
  im.kbm.keys.add('KeyW');
  user.focus();
  check('focusing a field releases held game keys', im.kbm.keys.size === 0);

  im.destroy?.();
  document.removeEventListener?.('keydown', () => {});
}

// --- account creation: the Create Account tab must actually register ---
const usernameField = window.document.getElementById('login-user');
const passField = window.document.getElementById('login-pass');
const loginBtn = window.document.getElementById('login-btn');

net.sent.length = 0;
window.document.getElementById('tab-login').click();
check('sign-in mode labels the button', loginBtn.textContent === 'Enter FRAGLINE');
check('sign-in hides nothing of the password field', passField.style.display !== 'none');
usernameField.value = 'NewPlayer';
passField.value = 'hunter2';
loginBtn.click();
check('signing in sends an auth request', net.sent.some(m => m.t === 'auth' && m.username === 'NewPlayer'));

net.sent.length = 0;
window.document.getElementById('tab-register').click();
check('create-account mode relabels the button', loginBtn.textContent === 'Create Account');
check('create-account explains itself',
  window.document.getElementById('login-hint').textContent.toLowerCase().includes('password'));
loginBtn.click();
check('creating an account sends a register request', net.sent.some(m => m.t === 'register' && m.username === 'NewPlayer' && m.password === 'hunter2'));
check('creating an account does not send a plain auth request', !net.sent.some(m => m.t === 'auth'));

net.sent.length = 0;
passField.value = 'ab';
loginBtn.click();
check('a too-short password is caught before sending', net.sent.length === 0);
check('a too-short password explains itself',
  window.document.getElementById('login-error').textContent.toLowerCase().includes('password'));

net.sent.length = 0;
passField.value = 'hunter2';
usernameField.value = 'a';
loginBtn.click();
check('a too-short username is caught before sending', net.sent.length === 0);

// the "Account not found" dead end now moves the player to Create Account
window.document.getElementById('tab-login').click();
usernameField.value = 'TypoUser';
passField.value = 'hunter2';
net.emit('error', { msg: 'Account not found. Create one first.' });
check('"account not found" switches to the create-account tab',
  window.document.getElementById('tab-register').classList.contains('active'));
check('the button follows the automatic switch', loginBtn.textContent === 'Create Account');
check('the username is kept after the switch', usernameField.value === 'TypoUser');
check('the player is told what to do',
  /no account/i.test(window.document.getElementById('login-error').textContent));

// a wrong password must NOT flip tabs — that account exists
window.document.getElementById('tab-login').click();
net.emit('error', { msg: 'Wrong password' });
check('a wrong password keeps you on sign in',
  window.document.getElementById('tab-login').classList.contains('active'));

// guest mode
window.document.getElementById('tab-guest').click();
net.sent.length = 0;
check('guest mode hides the password field', passField.style.display === 'none');
loginBtn.click();
check('guest mode sends a guest request', net.sent.some(m => m.t === 'guest'));
window.document.getElementById('tab-login').click();

// --- instant match vs bots (1v1 / 2v2 / 3v3) ---
{
  const startBtn = window.document.getElementById('bots-start');
  check('the play page offers an instant bots match', !!startBtn);
  net.sent.length = 0;
  window.document.querySelectorAll('.bot-mode').forEach(b => { if (b.dataset.botMode === '3v3') b.click(); });
  check('choosing 3v3 marks the button', window.document.querySelector('.bot-mode[data-bot-mode="3v3"]').classList.contains('active'));
  window.document.getElementById('bots-difficulty').value = 'elite';
  startBtn.click();
  const req = net.sent.find(m => m.t === 'playBots');
  check('starting a bots match sends the mode', !!req && req.mode === '3v3');
  check('starting a bots match sends the difficulty', !!req && req.difficulty === 'elite');
  check('starting a bots match sends the chosen map', !!req && 'map' in req);
  const modeCards = window.document.querySelectorAll('#mode-grid .mode-card').length;
  check(`the queue modes are still there alongside it (${modeCards})`, modeCards >= 6);
}

// --- friends ---
ui.showPage('friends');
check('friends list rendered', window.document.getElementById('friend-list').innerHTML.includes('Buddy'));

console.log(failures === 0 ? '\nCLIENT UI TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
