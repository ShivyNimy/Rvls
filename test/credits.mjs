// FRAGLINE credits test — the economy that makes skins reachable.
//
// Pure logic, no network and no real save file: the DB module is pointed at a
// temporary directory before it is imported, then the reward rules are applied
// directly. This is the suite that answers "where do the 350 credits come from?"
// — a new player starts at 500, and a bot-only player still earns credits.
import fs from 'fs';
import os from 'os';
import path from 'path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-credits-'));
process.env.FRAGLINE_DATA_DIR = tmp;

const { applyMatchResult } = await import('../server/progression.js');
const { createUser, xpForLevel } = await import('../server/db.js');

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};

const result = (kills, won, practice) => ({
  won, kills, deaths: 3, headshots: 0, shotsFired: 100, shotsHit: 20,
  bestStreak: kills, mode: 'Team Deathmatch', practice,
});

const { user } = createUser('CreditsProbe', 'hunter2hunter2');
check('a new account starts with 500 credits', user.stats.credits === 500, String(user.stats.credits));

// ---------------- skin prices ----------------
// price = 200 + 150 * tier (server/app.js, buySkin), five skins per weapon
const VAULT = 5;
const prices = Array.from({ length: VAULT }, (_, i) => 200 + i * 150);
check('VK-7 skin tiers cost 200 / 350 / 500 / 650 / 800', prices.join(',') === '200,350,500,650,800', prices.join(','));
check('the 350-credit skin is affordable from the starting balance', prices[1] <= user.stats.credits);
check('the 500-credit skin is affordable from the starting balance', prices[2] <= user.stats.credits);

// ---------------- a bot match pays, but does not rank ----------------
const before = { ...user.stats };
const practice = applyMatchResult(user, result(6, true, true));
check('a won bot match pays credits', practice.credits > 0, String(practice.credits));
check('bot-match credits follow the reduced practice rate', practice.credits === Math.min(150, 5 + 6 * 5 + 20), String(practice.credits));
check('credits are added to the balance', user.stats.credits === before.credits + practice.credits);
check('practice never grants XP', practice.xp === 0 && user.stats.xp === before.xp);
check('practice never counts a match', user.stats.matches === before.matches);
check('practice never changes K/D', user.stats.kills === before.kills && user.stats.deaths === before.deaths);
check('practice never grants a win', user.stats.wins === before.wins);
check('the practice reward is recorded in the ledger',
  user.transactions.at(-1).type === 'earn' && user.transactions.at(-1).amount === practice.credits);

const cap = applyMatchResult(user, result(60, true, true));
check('bot-match credits are capped, so farming cannot outrun real matches', cap.credits === 150, String(cap.credits));

// ---------------- a real match pays more ----------------
const real = applyMatchResult(user, result(10, true, false));
check('a real win pays 15 + 9·kills + 40', real.credits === Math.min(300, 15 + 10 * 9 + 40), String(real.credits));
check('a real match counts', user.stats.matches === before.matches + 1);
check('a real match grants XP', real.xp > 0);
check('credits per match are capped at 300', applyMatchResult(user, result(80, true, false)).credits === 300);

// ---------------- level-ups pay ----------------
const levelUser = createUser('LevelProbe', 'hunter2hunter2').user;
levelUser.stats.level = 1;
levelUser.stats.xp = xpForLevel(1) - 1;   // one XP from level 2
const beforeLevel = levelUser.stats.credits;
const lvl = applyMatchResult(levelUser, result(30, true, false));
const newLevel = levelUser.stats.level;
let bonus = 0;
for (let L = 2; L <= newLevel; L++) bonus += 150 * L;
const extras = [...lvl.achievements, ...lvl.challenges].reduce((a, r) => a + r.reward, 0);
check('a level-up is detected', lvl.leveled && newLevel > 1, `level ${newLevel}, leveled=${lvl.leveled}`);
check('a level-up pays 150 × new level', levelUser.stats.credits === beforeLevel + lvl.credits + bonus + extras,
  `${levelUser.stats.credits} vs ${beforeLevel}+${lvl.credits}+${bonus}+${extras}`);
check('achievements and challenges pay into the same balance', lvl.achievements.length + lvl.challenges.length > 0);

// ---------------- the numbers the site quotes ----------------
// The download page states these to players; keep it honest if they change.
const site = fs.readFileSync(path.join('site', 'index.html'), 'utf8');
check('the site quotes the 200/350/500/650 tier prices', /200, 350, 500 and 650/.test(site));
check('the site quotes the 500-credit starting balance', /start with <strong>500<\/strong>/.test(site));
check('the site says bot matches pay credits', /[Bb]ot matches pay the same credits/.test(site));
check('the site quotes the daily bonus', /daily bonus is \+250/.test(site));

// ---------------- the server routes finished bot matches through these rules ----------------
// A unit test proves the rule; this proves the rule is actually reached when a
// practice match ends, instead of the old `if (!practice && p.userId)` guard
// that skipped bot matches entirely.
const app = fs.readFileSync(path.join('server', 'app.js'), 'utf8');
check('endMatch applies rewards to every player with an account, practice included', /if \(p\.userId\) \{/.test(app));
check('endMatch passes the practice flag into the reward rules', /practice,?\s*\n?\s*\}\);/.test(app) || /practice,\s*$|practice,\n/m.test(app));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'CREDITS PASSED' : `${failures} CREDITS CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
