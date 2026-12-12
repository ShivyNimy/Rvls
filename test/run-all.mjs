// FRAGLINE — runs every test suite in order and reports a summary.
import { spawnSync, spawn } from 'node:child_process';
import net from 'node:net';

// Is a server already listening on 3000? If not, start one with a short
// map-vote window so the suites run quickly, and shut it down afterwards.
function portOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    sock.setTimeout(400);
    sock.on('connect', () => { sock.destroy(); resolve(true); });
    sock.on('timeout', () => { sock.destroy(); resolve(false); });
    sock.on('error', () => resolve(false));
  });
}

let server = null;
if (await portOpen(3000)) {
  console.log('note: reusing the server already listening on :3000.');
  console.log('      dev-only checks need it started with FRAGLINE_DEV_USERS=devtest.');
} else {
  console.log('starting test server…');
  server = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: '3000', FRAGLINE_VOTE_MS: '1200', FRAGLINE_DEV_USERS: 'devtest' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 100));
    if (await portOpen(3000)) break;
  }
  if (await portOpen(3000)) {
  console.log('note: reusing the server already listening on :3000.');
  console.log('      dev-only checks need it started with FRAGLINE_DEV_USERS=devtest.');
} else {
    console.error('test server failed to start');
    process.exit(1);
  }
}
const shutdown = () => { if (server) server.kill('SIGTERM'); };
process.on('exit', shutdown);
process.on('SIGINT', () => { shutdown(); process.exit(130); });

const suites = [
  'static.mjs', 'physics.mjs', 'maps.mjs', 'client-ui.mjs', 'platform.mjs',
  'e2e.mjs', 'voting.mjs', 'private.mjs', 'friends.mjs', 'loadouts.mjs',
  'progression.mjs', 'matchflow.mjs', 'bots.mjs', 'graphics2.mjs', 'exe.mjs',
  'security.mjs', 'package.mjs',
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
