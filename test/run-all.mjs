// FRAGLINE — runs every test suite in order and reports a summary.
import { spawnSync, spawn } from 'node:child_process';
import net from 'node:net';

// The suites create hundreds of accounts, matches and parties. They must never
// touch the player database in ~/.local/share/fragline, so this runner always
// starts its OWN server on a spare port with a throwaway data directory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function portOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    sock.setTimeout(400);
    sock.on('connect', () => { sock.destroy(); resolve(true); });
    sock.on('timeout', () => { sock.destroy(); resolve(false); });
    sock.on('error', () => resolve(false));
  });
}

const TEST_PORT = Number(process.env.FRAGLINE_TEST_PORT || 3123);
if (await portOpen(TEST_PORT)) {
  console.error(`port ${TEST_PORT} is already in use — stop that server or set FRAGLINE_TEST_PORT`);
  process.exit(1);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fragline-test-'));
console.log(`starting test server on :${TEST_PORT} (data in ${dataDir})`);
const server = spawn(process.execPath, ['server/index.js'], {
  env: {
    ...process.env,
    PORT: String(TEST_PORT),
    FRAGLINE_DATA_DIR: dataDir,
    FRAGLINE_VOTE_MS: '1200',
    FRAGLINE_DEV_USERS: 'devtest',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stderr.on('data', (d) => process.stderr.write(d));
for (let i = 0; i < 80; i++) {
  await new Promise(r => setTimeout(r, 100));
  if (await portOpen(TEST_PORT)) break;
}
if (!(await portOpen(TEST_PORT))) {
  console.error('test server failed to start');
  process.exit(1);
}
// every suite talks to this server, not to whatever the player has open
process.env.FRAGLINE_WS = `ws://127.0.0.1:${TEST_PORT}`;
process.env.FRAGLINE_TEST_URL = `http://127.0.0.1:${TEST_PORT}`;

const shutdown = () => {
  if (server) server.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
};
process.on('exit', shutdown);
process.on('SIGINT', () => { shutdown(); process.exit(130); });

const suites = [
  'static.mjs', 'physics.mjs', 'maps.mjs', 'client-ui.mjs', 'platform.mjs',
  'e2e.mjs', 'voting.mjs', 'private.mjs', 'friends.mjs', 'loadouts.mjs',
  'progression.mjs', 'matchflow.mjs', 'bots.mjs', 'graphics2.mjs', 'exe.mjs',
  'security.mjs', 'package.mjs', 'credits.mjs', 'site.mjs', 'leaderboard.mjs',
];
let failed = 0;
const results = [];
for (const s of suites) {
  process.stdout.write(`\n──────── ${s} ────────\n`);
  const r = spawnSync(process.execPath, [`test/${s}`], { stdio: 'inherit', timeout: 180000 });
  const ok = r.status === 0;
  if (!ok) failed++;
  results.push({ suite: s, ok });
}
console.log('\n════════ SUMMARY ════════');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.suite}`);
console.log(failed === 0 ? '\nALL SUITES PASSED' : `\n${failed} SUITE(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
