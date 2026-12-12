// ============================================================
// FRAGLINE — progression: achievements, daily challenges, rewards
// All evaluation is server-side. Clients are never trusted with
// stats, rewards, or unlock decisions.
// ============================================================
import { xpForLevel } from './db.js';

// ---------------- achievements ----------------
// check(stats, ctx) -> boolean. Evaluated after every match.
export const ACHIEVEMENTS = [
  { id: 'first_blood', name: 'First Blood', desc: 'Score your first elimination', check: (s) => s.kills >= 1, reward: 50 },
  { id: 'sharpshooter', name: 'Sharpshooter', desc: 'Land 100 eliminations', check: (s) => s.kills >= 100, reward: 300 },
  { id: 'veteran', name: 'Veteran', desc: 'Complete 25 matches', check: (s) => s.matches >= 25, reward: 250 },
  { id: 'champion', name: 'Champion', desc: 'Win 10 matches', check: (s) => s.wins >= 10, reward: 500 },
  { id: 'headhunter', name: 'Headhunter', desc: 'Land 25 headshot eliminations', check: (s) => s.headshots >= 25, reward: 400 },
  { id: 'dead_eye', name: 'Dead Eye', desc: 'Reach 35% accuracy (min 200 shots)', check: (s) => (s.shotsHit / Math.max(1, s.shotsFired)) >= 0.35 && s.shotsFired >= 200, reward: 400 },
  { id: 'unstoppable', name: 'Unstoppable', desc: 'Get a 5 elimination streak', check: (s) => s.bestStreak >= 5, reward: 350 },
  { id: 'level_10', name: 'Rising Star', desc: 'Reach level 10', check: (s) => s.level >= 10, reward: 600 },
];

// ---------------- daily challenges ----------------
// Deterministic per UTC day; every player gets the same 3.
const CHALLENGE_POOL = [
  { id: 'kills', name: 'Get {n} eliminations', metric: 'kills', options: [5, 8, 12], reward: 120 },
  { id: 'headshots', name: 'Land {n} headshot eliminations', metric: 'headshots', options: [2, 3, 5], reward: 180 },
  { id: 'wins', name: 'Win {n} matches', metric: 'wins', options: [1, 2, 3], reward: 200 },
  { id: 'matches', name: 'Play {n} matches', metric: 'matches', options: [3, 4, 6], reward: 100 },
  { id: 'accuracy', name: 'Finish a match with 40%+ accuracy', metric: 'matchAcc', options: [0.4], reward: 150 },
  { id: 'streak', name: 'Reach a {n} elimination streak', metric: 'streak', options: [3, 4, 5], reward: 160 },
];

function dayKey(d = new Date()) { return d.toISOString().slice(0, 10); }
// small deterministic hash so the same day gives the same picks
function dayHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h); }

export function dailyChallenges() {
  const key = dayKey();
  const h = dayHash(key);
  const picks = [];
  const used = new Set();
  for (let i = 0; i < 3; i++) {
    let idx = (h + i * 7) % CHALLENGE_POOL.length;
    let guard = 0;
    while (used.has(idx) && guard++ < 20) idx = (idx + 1) % CHALLENGE_POOL.length;
    used.add(idx);
    const c = CHALLENGE_POOL[idx];
    const target = c.options[(h + i) % c.options.length];
    picks.push({
      id: `${key}:${c.id}`, metric: c.metric, target,
      name: c.name.replace('{n}', target), reward: c.reward,
      progress: 0, done: false,
    });
  }
  return { day: key, list: picks };
}

// ensure the user's challenge set matches today's; resets on new day
export function syncChallenges(user) {
  const today = dailyChallenges();
  if (!user.challenges || user.challenges.day !== today.day) {
    user.challenges = { day: today.day, list: today.list, claimed: [] };
    const d = new Date(); d.setUTCHours(0, 0, 0, 0);
    user.challengesStart = d.getTime();
  }
  return user.challenges;
}

// ---------------- match result application ----------------
// result: { won, kills, deaths, headshots, shotsFired, shotsHit, bestStreak, mode, practice }
export function applyMatchResult(user, result) {
  const out = { xp: 0, credits: 0, leveled: false, newLevel: user.stats.level, achievements: [], challenges: [] };
  if (result.practice) {
    // Practice never touches rank, K/D, XP, achievements or challenge progress —
    // but it does pay credits, at half rate and a lower cap. Without this a
    // player who only ever plays bots could never unlock a 350+ credit skin.
    const credits = Math.min(150, 5 + result.kills * 5 + (result.won ? 20 : 5));
    user.stats.credits += credits;
    out.credits = credits;
    user.transactions.push({ type: 'earn', amount: credits, note: `${result.mode} practice reward`, date: Date.now() });
    if (user.transactions.length > 60) user.transactions = user.transactions.slice(-60);
    return out;
  }

  const s = user.stats;
  s.matches++;
  s.kills += result.kills;
  s.deaths += result.deaths;
  s.headshots += result.headshots;
  s.shotsFired += result.shotsFired;
  s.shotsHit += result.shotsHit;
  s.bestStreak = Math.max(s.bestStreak || 0, result.bestStreak);
  if (result.won) s.wins++; else s.losses++;

  // rewards: base + performance, capped to prevent farming
  const xp = Math.min(400, 40 + result.kills * 18 + (result.won ? 60 : 15) + result.headshots * 6);
  const credits = Math.min(300, 15 + result.kills * 9 + (result.won ? 40 : 10));
  out.xp = xp; out.credits = credits;
  s.credits += credits;
  s.xp += xp;
  while (s.xp >= xpForLevel(s.level)) {
    s.xp -= xpForLevel(s.level);
    s.level++;
    s.credits += 150 * s.level;
    out.leveled = true;
    user.transactions.push({ type: 'levelup', amount: 150 * s.level, note: `Reached level ${s.level}`, date: Date.now() });
  }
  out.newLevel = s.level;
  user.transactions.push({ type: 'earn', amount: credits, note: `${result.mode} reward`, date: Date.now() });
  if (user.transactions.length > 60) user.transactions = user.transactions.slice(-60);

  // match history
  user.recent.push({ mode: result.mode, result: result.won ? 'WIN' : 'LOSS', kills: result.kills, deaths: result.deaths, date: Date.now() });
  if (user.recent.length > 30) user.recent = user.recent.slice(-30);

  // achievements
  for (const a of ACHIEVEMENTS) {
    if (user.achievements[a.id]) continue;
    if (a.check(s, result)) {
      user.achievements[a.id] = { unlocked: Date.now() };
      s.credits += a.reward;
      user.transactions.push({ type: 'achievement', amount: a.reward, note: a.name, date: Date.now() });
      out.achievements.push({ id: a.id, name: a.name, reward: a.reward });
    }
  }

  // daily challenges
  const ch = syncChallenges(user);
  const matchAcc = result.shotsFired ? result.shotsHit / result.shotsFired : 0;
  const metricNow = {
    kills: result.kills, headshots: result.headshots, wins: result.won ? 1 : 0,
    matches: 1, matchAcc, streak: result.bestStreak,
  };
  for (const c of ch.list) {
    if (c.done) continue;
    if (c.metric === 'accuracy' || c.metric === 'matchAcc') {
      // best single-match accuracy this session-day
      c.progress = Math.max(c.progress, matchAcc);
      if (matchAcc >= c.target) c.done = true;
    } else {
      c.progress += metricNow[c.metric] || 0;
      if (c.progress >= c.target) { c.progress = c.target; c.done = true; }
    }
    if (c.done && !(ch.claimed || []).includes(c.id)) {
      ch.claimed = ch.claimed || [];
      ch.claimed.push(c.id);
      s.credits += c.reward;
      user.transactions.push({ type: 'challenge', amount: c.reward, note: c.name, date: Date.now() });
      out.challenges.push({ id: c.id, name: c.name, reward: c.reward });
    }
  }

  return out;
}

export function challengeSummary(user) {
  const ch = syncChallenges(user);
  return { day: ch.day, list: ch.list };
}

export function achievementSummary(user) {
  return ACHIEVEMENTS.map(a => ({
    id: a.id, name: a.name, desc: a.desc, reward: a.reward,
    unlocked: !!user.achievements[a.id],
  }));
}
