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
modeCard.click();
check('clicking a mode sends a queue request', net.sent.some(m => m.t === 'queue'));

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

// --- friends ---
ui.showPage('friends');
check('friends list rendered', window.document.getElementById('friend-list').innerHTML.includes('Buddy'));

console.log(failures === 0 ? '\nCLIENT UI TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
