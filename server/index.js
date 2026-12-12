// ============================================================
// FRAGLINE — server CLI entry point
// The actual server lives in server/app.js so it can also be
// embedded (desktop launcher, offline mode, tests).
// ============================================================
import { startServer } from './app.js';

const port = Number(process.env.PORT || 3000);
const devUsers = (process.env.FRAGLINE_DEV_USERS || '').split(',').map(s => s.trim()).filter(Boolean);
const voteMs = Number(process.env.FRAGLINE_VOTE_MS || 8000);

startServer({ port, devUsers, voteMs })
  .then((handle) => console.log(`FRAGLINE server listening on :${handle.port}`))
  .catch((err) => {
    console.error(`[fragline] failed to start server on port ${port}: ${err.message}`);
    process.exit(1);
  });

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { process.exit(0); });
}
