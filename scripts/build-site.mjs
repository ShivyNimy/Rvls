// ============================================================
// FRAGLINE — build the download site
//
//   node scripts/build-site.mjs
//
// Reads what `scripts/build-all.mjs` actually produced (dist/build-summary.json),
// copies those artifacts into site/downloads/, hashes them, copies the review
// renders into site/img/, and writes site/downloads.json.
//
// The page renders its download cards from that manifest, so it can never list
// a file that is not on disk or show a stale size/hash.
// ============================================================
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, statSync, rmSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = resolve(import.meta.dirname, '..');
const SITE = join(ROOT, 'site');
const DIST = join(ROOT, 'dist');
const OUT_DL = join(SITE, 'downloads');
const OUT_IMG = join(SITE, 'img');

// Public hosting: `--base-url https://host/path` (or FRAGLINE_DOWNLOAD_BASE)
// writes absolute URLs into the manifest instead of copying 129 MB into site/.
// The installers then live wherever they are published (GitHub Releases), and
// the page itself is a few kilobytes that any static host can serve.
// `--from-release owner/repo` builds the manifest from the published GitHub
// release instead of dist/: the size and sha256 then describe the files people
// actually download, not whatever this machine happened to build.
const relArg = process.argv.indexOf('--from-release');
const RELEASE_REPO = relArg > 0 ? process.argv[relArg + 1] : process.env.FRAGLINE_RELEASE_REPO || '';
const tagArg = process.argv.indexOf('--tag');
const RELEASE_TAG = tagArg > 0 ? process.argv[tagArg + 1] : 'latest';

const baseArg = process.argv.indexOf('--base-url');
const BASE_URL = (baseArg > 0 ? process.argv[baseArg + 1] : process.env.FRAGLINE_DOWNLOAD_BASE || '').replace(/\/$/, '');

const ARTIFACT_KINDS = [
  { match: /\.exe$/, kind: 'exe', platform: 'windows' },
  { match: /windows.*\.zip$/, kind: 'zip', platform: 'windows' },
  { match: /\.deb$/, kind: 'deb', platform: 'linux' },
  { match: /\.tar\.gz$/, kind: 'tar.gz', platform: 'linux' },
  { match: /linux.*\.zip$/, kind: 'zip', platform: 'linux' },
  { match: /macos.*\.zip$/, kind: 'zip', platform: 'macos' },
  { match: /\.dmg$/, kind: 'dmg', platform: 'macos' },
];

const IMAGES = [
  ['firstperson-vk7.png', 'firstperson-vk7.png'],
  ['firstperson-night-preview.png', 'firstperson-night-preview.png'],
  ['firstperson-preview.png', 'firstperson-preview.png'],
  ['weapons-preview.png', 'weapons-preview.png'],
  ['sky-preview.png', 'sky-preview.png'],
];

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

let summary = null;
if (RELEASE_REPO) {
  const api = RELEASE_TAG === 'latest'
    ? `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`
    : `https://api.github.com/repos/${RELEASE_REPO}/releases/tags/${RELEASE_TAG}`;
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'fragline-site-build' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(api, { headers });
  if (!res.ok) {
    console.error(`release lookup failed: ${res.status} ${res.statusText} (${api})`);
    process.exit(1);
  }
  summary = await res.json();
} else {
  const summaryPath = join(DIST, 'build-summary.json');
  if (!existsSync(summaryPath)) {
    console.error('no dist/build-summary.json — run `node scripts/build-all.mjs` first (or pass --from-release owner/repo)');
    process.exit(1);
  }
  summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
}
const version = RELEASE_REPO ? String(summary.tag_name || '').replace(/^v/, '') : summary.version;

rmSync(OUT_DL, { recursive: true, force: true });
if (!BASE_URL) mkdirSync(OUT_DL, { recursive: true });
mkdirSync(OUT_IMG, { recursive: true });

const artifacts = [];
if (RELEASE_REPO) {
  for (const asset of summary.assets || []) {
    const meta = ARTIFACT_KINDS.find(k => k.match.test(asset.name));
    if (!meta) continue;
    const digest = String(asset.digest || '');
    if (!digest.startsWith('sha256:')) { console.warn(`skip (hub gave no sha256): ${asset.name}`); continue; }
    artifacts.push({
      file: asset.name,
      kind: meta.kind,
      platform: meta.platform,
      size: asset.size,
      sha256: digest.slice('sha256:'.length),
      // /releases/latest/download/<name> survives new releases
      path: `${BASE_URL}/${asset.name}` || asset.browser_download_url,
      signed: false,
    });
  }
}
for (const entry of RELEASE_REPO ? [] : summary.artifacts || []) {
  const src = join(ROOT, entry.file);
  if (!existsSync(src)) { console.warn(`skip (missing): ${entry.file}`); continue; }
  const file = basename(src);
  const meta = ARTIFACT_KINDS.find(k => k.match.test(file));
  if (!meta) continue;
  if (BASE_URL) {
    // nothing is copied: the manifest points at the published file
    artifacts.push({
      file,
      kind: meta.kind,
      platform: meta.platform,
      size: statSync(src).size,
      sha256: sha256(src),
      path: `${BASE_URL}/${file}`,
      signed: false,
    });
    continue;
  }
  const dest = join(OUT_DL, file);
  copyFileSync(src, dest);
  const size = statSync(dest).size;
  artifacts.push({
    file,
    kind: meta.kind,
    platform: meta.platform,
    size,
    sha256: sha256(dest),
    path: `downloads/${file}`,
    signed: false,
  });
}
artifacts.sort((a, b) => a.size - b.size);

// review renders -> site/img (favicon cropped from the icon set if present)
let copiedImages = 0;
for (const [src, dest] of IMAGES) {
  const from = join(ROOT, 'docs/images', src);
  if (!existsSync(from)) { console.warn(`skip image (missing): ${src}`); continue; }
  copyFileSync(from, join(OUT_IMG, dest));
  copiedImages++;
}
const icon = join(ROOT, 'client/icons/icon-192.png');
if (existsSync(icon)) {
  copyFileSync(icon, join(OUT_IMG, 'favicon.png'));
} else if (existsSync(join(OUT_IMG, 'firstperson-vk7.png'))) {
  // fall back to the hero render rather than shipping a broken favicon link
  copyFileSync(join(OUT_IMG, 'firstperson-vk7.png'), join(OUT_IMG, 'favicon.png'));
}

const manifest = {
  app: 'FRAGLINE',
  version,
  builtAt: RELEASE_REPO ? (summary.published_at || new Date().toISOString()) : (summary.builtAt || new Date().toISOString()),
  source: RELEASE_REPO ? `github-release:${RELEASE_REPO}@${summary.tag_name}` : 'dist',
  artifacts,
};
writeFileSync(join(SITE, 'downloads.json'), JSON.stringify(manifest, null, 2) + '\n');

const totalMb = artifacts.reduce((a, b) => a + b.size, 0) / (1024 * 1024);
console.log(`site: ${artifacts.length} builds, ${totalMb.toFixed(1)} MB, ${copiedImages} images, v${version}` +
  (BASE_URL ? ` (links -> ${BASE_URL})` : ''));
for (const a of artifacts) console.log(`  ${a.file.padEnd(38)} ${(a.size / 1048576).toFixed(2)} MB  ${a.sha256.slice(0, 16)}…`);
if (!artifacts.some(a => a.kind === 'exe')) {
  console.error('warning: no Windows .exe in the manifest — the main download button will fall back');
}
