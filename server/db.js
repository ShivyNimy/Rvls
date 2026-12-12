// ============================================================
// FRAGLINE — server persistence (JSON file store)
// Accounts, stats, progression, inventory, settings, friends.
// Passwords hashed with scrypt. All writes debounced to disk.
// ============================================================
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { scryptSync, randomBytes, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
// FRAGLINE_DATA_DIR lets packaged installs keep player data outside the
// (read-only, root-owned) application directory. Defaults to server/data.
export const DATA_DIR = process.env.FRAGLINE_DATA_DIR || join(__dirname, 'data');
const DB_PATH = join(DATA_DIR, 'db.json');

let db = { users: {}, byName: {} };
let saveTimer = null;

function load() {
  try {
    if (existsSync(DB_PATH)) db = JSON.parse(readFileSync(DB_PATH, 'utf8'));
  } catch { db = { users: {}, byName: {} }; }
}
load();

export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      mkdirSync(dirname(DB_PATH), { recursive: true });
      writeFileSync(DB_PATH, JSON.stringify(db));
    } catch (e) { console.error('[db] save failed', e.message); }
  }, 250);
}

function hashPass(password, salt) {
  return scryptSync(password, salt, 32).toString('hex');
}

export function createUser(username, password) {
  const key = username.toLowerCase();
  if (db.byName[key]) return { error: 'Username already taken' };
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) return { error: 'Username must be 3-16 letters, numbers or _' };
  const salt = randomBytes(16).toString('hex');
  const user = {
    id: randomUUID(), username, salt,
    passHash: password ? hashPass(password, salt) : null,
    created: Date.now(),
    stats: {
      wins: 0, losses: 0, kills: 0, deaths: 0, matches: 0, xp: 0, level: 1, credits: 500,
      headshots: 0, shotsFired: 0, shotsHit: 0, bestStreak: 0,
    },
    loadouts: [
      { name: 'Assault', primary: 'vk7', secondary: 'p9', melee: 'knife', skin: 0 },
      { name: 'Breacher', primary: 'mule12', secondary: 'hornet', melee: 'knife', skin: 0 },
      { name: 'Marksman', primary: 'longbow', secondary: 'p9', melee: 'knife', skin: 0 },
    ],
    loadoutIndex: 0,
    loadout: { primary: 'vk7', secondary: 'p9', melee: 'knife', skin: 0 },
    ownedSkins: {}, // weaponId -> [skinIndexes]
    avatar: { color: 0x3a6ea5, accent: 0xd8d8d8 },
    settings: null,
    friends: [],
    recent: [], // {mode, result, kills, deaths, date}
    transactions: [], // {type, amount, note, date}
    lastDaily: 0,
    achievements: {},
  };
  db.users[user.id] = user;
  db.byName[key] = user.id;
  save();
  return { user };
}

// Create a password-protected account. Separate from createUser() so the
// "Create Account" button cannot silently become a no-password guest record.
export function registerUser(username, password) {
  const name = String(username ?? '').trim();
  const pass = String(password ?? '');
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(name)) return { error: 'Username must be 3-16 letters, numbers or _' };
  if (pass.length < 4) return { error: 'Password must be at least 4 characters' };
  if (pass.length > 128) return { error: 'Password is too long' };
  if (db.byName[name.toLowerCase()]) return { error: 'That username is taken — sign in instead' };
  const r = createUser(name, pass);
  if (r.error) return r;
  return { user: r.user, created: true };
}

export function verifyUser(username, password) {
  const id = db.byName[username.toLowerCase()];
  if (!id) return { error: 'Account not found. Create one first.' };
  const user = db.users[id];
  if (!user.passHash) return { error: 'That account was created as a guest — use the Guest tab' };
  if (hashPass(password, user.salt) !== user.passHash) return { error: 'Wrong password' };
  return { user };
}

export function guestLogin(username) {
  const key = username.toLowerCase();
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) return { error: 'Username must be 3-16 letters, numbers or _' };
  let id = db.byName[key];
  if (!id) {
    const r = createUser(username, null);
    if (r.error) return r;
    return r;
  }
  return { user: db.users[id] };
}

export function getUser(id) { return db.users[id] || null; }
export function findUser(username) {
  const id = db.byName[username.toLowerCase()];
  return id ? db.users[id] : null;
}
export function allUsers() { return Object.values(db.users); }

// XP curve: level n requires 100 * n^1.5 cumulative-ish; simple per-level threshold
export function xpForLevel(level) { return Math.floor(120 * Math.pow(level, 1.6)); }

export function addXp(user, amount) {
  user.stats.xp += amount;
  let leveled = false;
  while (user.stats.xp >= xpForLevel(user.stats.level)) {
    user.stats.xp -= xpForLevel(user.stats.level);
    user.stats.level++;
    user.stats.credits += 150 * user.stats.level;
    leveled = true;
    user.transactions.push({ type: 'levelup', amount: 150 * user.stats.level, note: `Reached level ${user.stats.level}`, date: Date.now() });
  }
  save();
  return leveled;
}

export function addCredits(user, amount, note) {
  user.stats.credits = Math.max(0, user.stats.credits + amount);
  user.transactions.push({ type: amount >= 0 ? 'earn' : 'spend', amount, note, date: Date.now() });
  if (user.transactions.length > 60) user.transactions = user.transactions.slice(-60);
  save();
}

export function ensureLoadouts(user) {
  if (!Array.isArray(user.loadouts) || user.loadouts.length === 0) {
    user.loadouts = [{ ...(user.loadout || { primary: 'vk7', secondary: 'p9', melee: 'knife', skin: 0 }), name: 'Assault' }];
    for (const preset of [
      { name: 'Breacher', primary: 'mule12', secondary: 'hornet', melee: 'knife', skin: 0 },
      { name: 'Marksman', primary: 'longbow', secondary: 'p9', melee: 'knife', skin: 0 },
    ]) user.loadouts.push({ ...preset });
  }
  if (typeof user.loadoutIndex !== 'number' || user.loadoutIndex < 0 || user.loadoutIndex >= user.loadouts.length) user.loadoutIndex = 0;
  user.loadout = user.loadouts[user.loadoutIndex]; // active preset drives gameplay
  return user.loadouts;
}

export function publicProfile(user) {
  ensureLoadouts(user);
  // backfill fields for accounts created before these stats existed
  const s = user.stats;
  for (const k of ['headshots', 'shotsFired', 'shotsHit', 'bestStreak']) if (s[k] === undefined) s[k] = 0;
  return {
    id: user.id, username: user.username,
    stats: s, loadout: user.loadout, loadouts: user.loadouts, loadoutIndex: user.loadoutIndex, ownedSkins: user.ownedSkins,
    avatar: user.avatar, settings: user.settings, friends: user.friends,
    recent: user.recent.slice(-10).reverse(), transactions: user.transactions.slice(-15).reverse(),
    achievements: user.achievements, lastDaily: user.lastDaily,
  };
}

export function leaderboard() {
  return allUsers()
    // Only players who have actually finished a match. Throwaway sign-ins and
    // test accounts have a level and nothing else, and a board full of
    // level-1 / 0-kill names is exactly what "fake players" looks like.
    .filter(u => (u.stats.matches || 0) > 0)
    .map(u => ({ username: u.username, level: u.stats.level, wins: u.stats.wins, kills: u.stats.kills, kd: u.stats.deaths ? +(u.stats.kills / u.stats.deaths).toFixed(2) : u.stats.kills }))
    .sort((a, b) => (b.level - a.level) || (b.wins - a.wins) || (b.kills - a.kills))
    .slice(0, 25);
}
