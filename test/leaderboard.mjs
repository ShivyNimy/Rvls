// FRAGLINE leaderboard / data-hygiene test.
//
// The failure this suite exists for: a leaderboard full of throwaway accounts
// (Team2v227099, Bot281500, A1868 …) that nobody ever played a match with. They
// are not "fake players" invented by the server — they are real rows left by
// test and probe runs — but on screen they look exactly the same, so both the
// board and the cleanup script are checked here.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-board-'));
process.env.FRAGLINE_DATA_DIR = tmp;

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};

// ---------------- fixture: a mix of real players and test leftovers ----------------
const user = (username, stats = {}) => ({
  id: username.toLowerCase(), username, salt: 'x', passHash: null, created: Date.now(),
  stats: { wins: 0, losses: 0, kills: 0, deaths: 0, matches: 0, xp: 0, level: 1, credits: 500, ...stats },
  loadouts: [], loadoutIndex: 0, loadout: {}, ownedSkins: {}, avatar: {}, settings: null,
  friends: [], recent: [], transactions: [], lastDaily: 0, achievements: {},
});

const players = [
  user('Aura', { matches: 1, wins: 1, kills: 5, deaths: 2, level: 2 }),
  user('Shiv', { matches: 3, wins: 2, kills: 9, deaths: 4, level: 3 }),
  user('lkl', { matches: 1, wins: 1, kills: 5, deaths: 3, level: 2 }),
  user('0_0', { matches: 0 }),
  user('Team2v227099', { created: 1 }),   // left by the bot-match probes
  user('PB1v127367', { created: 1 }),
  user('Bot281500', { created: 1 }),      // level 1, never played
  user('A1868', { created: 1 }),
];
const fixture = { users: Object.fromEntries(players.map(u => [u.id, u])), byName: {} };
fs.writeFileSync(path.join(tmp, 'db.json'), JSON.stringify(fixture));

// ---------------- leaderboard ----------------
const DB = await import('../server/db.js');
const board = DB.leaderboard();

check('throwaway accounts with no match never reach the leaderboard',
  !board.some(e => ['0_0', 'Team2v227099', 'PB1v127367', 'Bot281500', 'A1868'].includes(e.username)),
  board.map(e => e.username).join(', '));
check('players who finished a match are all listed',
  ['Aura', 'Shiv', 'lkl'].every(n => board.some(e => e.username === n)), board.map(e => e.username).join(', '));
check('the board is ordered by level, then wins, then kills',
  board[0].username === 'Shiv' && board[1].level === 2 && board[1].wins === 1);
check('rows carry what the table draws', ['username', 'level', 'wins', 'kills', 'kd'].every(k => k in board[0]),
  JSON.stringify(board[0]));
check('K/D is kills over deaths, not kills when there are no deaths',
  board.find(e => e.username === 'Aura').kd === 2.5 && board.find(e => e.username === 'lkl').kd === 1.67,
  JSON.stringify(board.map(e => [e.username, e.kd])));
// the cap needs its own DB (the module loads its data once per process)
const bigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-board25-'));
const big = { users: {}, byName: {} };
for (let i = 0; i < 40; i++) big.users['p' + i] = user('Player' + i, { matches: 1, level: 1 + (i % 5) });
fs.writeFileSync(path.join(bigDir, 'db.json'), JSON.stringify(big));
const capped = spawnSync(process.execPath, ['-e', `
  const { leaderboard } = await import('./server/db.js');
  console.log(leaderboard().length);
`.replace(/\n/g, ' ')], { env: { ...process.env, FRAGLINE_DATA_DIR: bigDir }, encoding: 'utf8' });
check('the board is capped at 25 rows', Number(capped.stdout.trim()) === 25, `${capped.stdout.trim()} ${capped.stderr.slice(0, 120)}`);
fs.rmSync(bigDir, { recursive: true, force: true });

// ---------------- cleanup script ----------------
const { isTestAccount } = await import('../scripts/purge-test-accounts.mjs');

const junkNames = ['Team2v227099', 'Team3v327126', 'TeamBot1v128150', 'PB2v227367', 'NoStats28150',
  'Bot281500', 'A1868', 'Prog2187x', 'Stats29198', 'Probe29101', 'Signup19576'];
const realNames = ['Aura', 'Shiv', 'lkl', '0_0', 'Aue', 'DarkKnight', 'xXProXx', 'Sniper99', 'Team', 'Bot'];
for (const n of junkNames) check(`cleanup recognises the throwaway account ${n}`, isTestAccount({ username: n }));
for (const n of realNames) check(`cleanup keeps the real account ${n}`, !isTestAccount({ username: n }));

const before = JSON.parse(fs.readFileSync(path.join(tmp, 'db.json'), 'utf8'));
const run = spawnSync(process.execPath, ['scripts/purge-test-accounts.mjs', '--apply'], {
  env: { ...process.env, FRAGLINE_DATA_DIR: tmp }, encoding: 'utf8',
});
check('the cleanup script runs against the data directory it is given', run.status === 0, run.stderr?.slice(0, 200));
const after = JSON.parse(fs.readFileSync(path.join(tmp, 'db.json'), 'utf8'));
const names = Object.values(after.users).map(u => u.username).sort();
check('the cleanup removes the test rows and keeps the players',
  names.join(',') === '0_0,Aura,Shiv,lkl', names.join(','));
check('the cleanup keeps byName consistent', Object.keys(after.byName).length === Object.keys(after.users).length);
check('the cleanup writes a backup before touching anything',
  fs.readdirSync(tmp).some(f => f.startsWith('db.json.backup-')));

// The live player database must never be the one a test suite wrote to.
check('a test data directory is not the player database',
  !tmp.includes('.local/share/fragline') && !tmp.endsWith('server/data'));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'LEADERBOARD PASSED' : `${failures} LEADERBOARD CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
