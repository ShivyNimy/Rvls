// ============================================================
// FRAGLINE — remove accounts created by the test suites
//
// The suites used to run against whatever server was listening on :3000, which
// for a dev session is the *player* database. Hundreds of throwaway accounts
// (Flow2291, Prog2291, VoteA2291, AliceF2291, A1868 …) ended up on the
// leaderboard and in friend search.
//
// test/run-all.mjs now starts its own server with a temp data directory, so
// nothing new can leak in. This script cleans up what already did.
//
//   node scripts/purge-test-accounts.mjs            # report only (dry run)
//   node scripts/purge-test-accounts.mjs --apply    # rewrite db.json
//
// Stop the game server first: it holds the database in memory and would write
// its copy back over the cleaned file.
// ============================================================
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DATA_DIR } from '../server/db.js';

const DB_PATH = join(process.env.FRAGLINE_DATA_DIR || DATA_DIR, 'db.json');
const apply = process.argv.includes('--apply');

// Prefixes the suites put in front of a pid (or a random tail). Matched exactly
// or followed by a letter/digit run, so a real player called "Flow" survives.
// Prefixes taken literally from the suites: every one is a `name + pid` (or
// name + tag) literal in test/*.mjs. A real player called "Flow" survives,
// because the prefix only matches when something is appended to it.
const TEST_PREFIXES = [
  // <prefix><process.pid>
  'Flow', 'FlowB', 'Prog', 'Sec', 'Alive', 'VoteA', 'VoteB', 'VoteC', 'VoteD',
  'Bogus', 'Short', 'Signup', 'Fast', 'Pick', 'BadPickA', 'BadPickB',
  'MixA', 'MixB', 'OneA', 'OneB', 'Bot', 'Guest', 'Host', 'A', 'B', 'C', 'F',
  // <prefix><tag>
  'Alice', 'Bob', 'Stranger',
  // literal names used by single tests
  'DevTest', 'TesterA', 'TesterB', 'TesterC', 'Tester', 'dbg', 'dv', 'ai',
  'Probe', 'ProbeA',   // probes used by graphics/static suites if they ever log in
];

const digitsSuffix = /^(?:[A-Za-z]{1,3})?\d{3,}$/;   // A1868, B2423, Prog2187x is handled below

export function isTestAccount(user) {
  const name = String(user.username || '');
  // "Prog2187x" / "Bogus19576": prefix + digits, optionally closed with x
  const stem = name.replace(/\d+x?$/i, '');
  if (stem !== name && TEST_PREFIXES.some((p) => stem.toLowerCase() === p.toLowerCase())) return true;
  // "A1868" / "C2423": one or two letters then a long number
  if (/^[A-Za-z]{1,2}\d{3,}$/.test(name)) return true;
  // suites that use a bare prefix as the name itself
  if (TEST_PREFIXES.some((p) => p.length > 4 && name.toLowerCase() === p.toLowerCase())) return true;
  // "<prefix><millis>" style probes (dbg1797050923224)
  if (/^(?:dbg|dv|ai)\d{6,}$/i.test(name)) return true;
  // friends suite: AliceF<millis>, BobF<millis>, StrangerF<millis>; signup probes: Reg<pid>
  if (/^(?:AliceF|BobF|StrangerF|Reg|Signup)\d+$/i.test(name)) return true;
  // bot-match probes: Team2v2<pid>, Team3v3<pid>, TeamBot1v1<pid>, PB2v2<pid>, NoStats<pid>
  if (/^(?:TeamBot|Team|PB)\d[vV]\d+$/i.test(name)) return true;
  if (/^NoStats\d+$/i.test(name)) return true;
  // combat probes: Stats<pid>, Cred<pid>, Probe/Idle/Shot/Ffa<word>
  if (/^Stats\d{3,}$/i.test(name)) return true;
  if (/^(?:Idle|Shot|Ffa|Cred)Probe\d*$/i.test(name)) return true;
  return false;
}

// Exported matcher, guarded main: `test/leaderboard.mjs` imports isTestAccount
// without the script rewriting anything.
function run() {
  if (!existsSync(DB_PATH)) {
    console.log(`no database at ${DB_PATH}`);
    process.exit(0);
  }

  const raw = JSON.parse(readFileSync(DB_PATH, 'utf8'));
  const users = Object.values(raw.users || {});
  const junk = users.filter(isTestAccount);
  const kept = users.filter((u) => !isTestAccount(u));

  console.log(`database : ${DB_PATH}`);
  console.log(`accounts : ${users.length}`);
  console.log(`test made: ${junk.length}`);
  console.log(`keeping  : ${kept.length}`);

  if (junk.length) {
    console.log('\nremoving (first 12): ' + junk.slice(0, 12).map((u) => u.username).join(', '));
    console.log('keeping   (all): ' + (kept.map((u) => u.username).join(', ') || '(none)'));
  }

  if (!apply) {
    console.log('\ndry run — nothing written. Re-run with --apply to clean the database.');
    process.exit(0);
  }

  const backup = `${DB_PATH}.backup-${Date.now()}`;
  copyFileSync(DB_PATH, backup);
  raw.users = {};
  raw.byName = {};
  for (const u of kept) {
    raw.users[u.id] = u;
    raw.byName[u.username.toLowerCase()] = u.id;
  }
  // drop dangling references to removed accounts
  for (const u of Object.values(raw.users)) {
    if (Array.isArray(u.friends)) u.friends = u.friends.filter((id) => raw.users[id]);
    if (Array.isArray(u.recent)) u.recent = u.recent.slice(-20);
  }
  writeFileSync(DB_PATH, JSON.stringify(raw));
  console.log(`\nremoved ${junk.length} accounts, kept ${kept.length}.`);
  console.log(`backup: ${backup}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
