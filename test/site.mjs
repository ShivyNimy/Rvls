// FRAGLINE download-site test — the page, its manifest, and the local server.
//
// The point of this suite is to catch the failure mode that makes a download
// page useless: a button that points at a file which is not there, or a size /
// sha256 that no longer matches the build. When the site has been built
// (site/downloads.json + site/downloads/), every entry is verified byte for
// byte. On a fresh clone neither exists, so only the structural checks run.
import fs from 'fs';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import { spawn } from 'child_process';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};

const SITE = 'site';
const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(SITE, 'style.css'), 'utf8');
const js = fs.readFileSync(path.join(SITE, 'site.js'), 'utf8');

// ---------------- page structure ----------------
check('index.html is a complete document', /^<!doctype html>/i.test(html.trim()) && /<\/html>\s*$/.test(html));
check('page loads its own stylesheet and script', /href="style\.css"/.test(html) && /src="site\.js"/.test(html));
check('page declares a viewport', /<meta name="viewport"[^>]*width=device-width/.test(html));
check('download section exists', /id="download-list"/.test(html));
check('checksum table exists', /id="hash-body"/.test(html));
check('hero download button exists', /id="hero-download"/.test(html));

const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const referenced = new Set([...js.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]));
const missingIds = [...referenced].filter(id => !ids.has(id));
check('every element site.js looks up is in the page', missingIds.length === 0, missingIds.join(', '));

// ---------------- self-contained, no external requests ----------------
// A download page that cannot load without a CDN is a download page that can be
// broken by someone else's outage.
const externals = [
  ...html.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g),
  ...css.matchAll(/url\((https?:\/\/[^)]+)\)/g),
  ...css.matchAll(/@import\s+(?:url\()?['"]?(https?:\/\/[^)'"]+)/g),
  ...js.matchAll(/fetch\(\s*['"](https?:\/\/[^'"]+)/g),
].map(m => m[1]);
check('no external fonts, scripts or trackers', externals.length === 0, externals.join(', '));
check('stylesheet is not empty', css.length > 2000, `${css.length} bytes`);
const absolute = [
  ...html.matchAll(/(?:src|href)="(\/[^"#][^"]*)"/g),
  ...js.matchAll(/fetch\(\s*['"](\/[^'"]+)/g),
].map(m => m[1]);
check('all asset URLs are relative (works in a subfolder)', absolute.length === 0, absolute.join(', '));

// ---------------- run instructions ----------------
check('explains how to run on Windows', /\.exe/.test(html) && /SmartScreen/i.test(html));
check('mentions the "More info → Run anyway" path', /More info/i.test(html) && /Run anyway/i.test(html));
check('explains the Linux package', /\.deb/.test(html) || /apt install/i.test(html));
check('explains macOS Gatekeeper', /macOS/i.test(html) && /(Gatekeeper|Open Anyway|right-click)/i.test(html));
check('documents the launcher flags', /--no-window/.test(html) && /--selftest/.test(html) && /--version/.test(html));

// ---------------- manifest ----------------
const manifestPath = path.join(SITE, 'downloads.json');
const haveBuild = fs.existsSync(manifestPath);
let manifest = null;
if (haveBuild) {
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    check('manifest parses and has a version', typeof manifest.version === 'string' && /^\d+\.\d+\.\d+$/.test(manifest.version), manifest.version);
    check('manifest has artifacts', Array.isArray(manifest.artifacts) && manifest.artifacts.length > 0);
    check('manifest has a build timestamp', !Number.isNaN(Date.parse(manifest.builtAt)));

    let bad = 0, kinds = new Set(), platforms = new Set();
    for (const a of manifest.artifacts || []) {
      const file = path.join(SITE, 'downloads', a.file);
      if (!fs.existsSync(file)) { console.log(`  missing file: ${a.file}`); bad++; continue; }
      const bytes = fs.readFileSync(file);
      if (bytes.length !== a.size) { console.log(`  size mismatch: ${a.file} ${bytes.length} != ${a.size}`); bad++; }
      const digest = crypto.createHash('sha256').update(bytes).digest('hex');
      if (digest !== a.sha256) { console.log(`  sha256 mismatch: ${a.file}`); bad++; }
      if (a.path !== `downloads/${a.file}`) { console.log(`  bad path: ${a.path}`); bad++; }
      kinds.add(a.kind); platforms.add(a.platform);
    }
    check('every listed build exists with the published size and sha256', bad === 0);
    check('manifest covers Windows, Linux and macOS', ['windows', 'linux', 'macos'].every(p => platforms.has(p)), [...platforms].join(', '));
    check('manifest ships a single-file Windows .exe', kinds.has('exe'));
    const exe = manifest.artifacts.find(a => a.kind === 'exe');
    check('the .exe is the real installer, not a stub', exe && exe.size > 50 * 1024 * 1024, exe ? `${(exe.size / 1048576).toFixed(1)} MB` : 'none');
    check('artifact names carry the version', manifest.artifacts.every(a => a.file.includes(manifest.version)));

    // The page must not hard-code a filename: names change every release.
    const hardcoded = /FRAGLINE-\d+\.\d+\.\d+-[a-z0-9-]+\.(exe|zip|deb|gz)/.test(html);
    check('page does not hard-code an artifact filename', !hardcoded);
  } catch (err) {
    check('manifest parses', false, err.message);
  }
} else {
  console.log('SKIP  manifest checks — site not built yet (node scripts/build-site.mjs)');
}
check('page degrades gracefully without a manifest', /builds are not published/i.test(js));

// ---------------- images ----------------
const imgDir = path.join(SITE, 'img');
const imgs = fs.existsSync(imgDir) ? fs.readdirSync(imgDir) : [];
const htmlImages = [...html.matchAll(/src="img\/([^"]+)"/g)].map(m => m[1]);
const missingImages = htmlImages.filter(f => !imgs.includes(f));
check('every image the page shows exists', haveBuild ? missingImages.length === 0 : true, missingImages.join(', '));
check('no image is empty', imgs.every(f => fs.statSync(path.join(imgDir, f)).size > 1000));

// ---------------- the local server ----------------
const PORT = 4700 + Math.floor(Math.random() * 200);
const srv = spawn(process.execPath, ['scripts/serve-site.mjs', '--port', String(PORT)], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function request(pathname, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: pathname, method, headers }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

try {
  let up = false;
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    try { await request('/'); up = true; break; } catch { /* not listening yet */ }
  }
  check('local server starts', up);

  if (up) {
    const index = await request('/');
    check('serves index.html at /', index.status === 200 && /text\/html/.test(index.headers['content-type']));
    check('index.html served is the file on disk', index.body.equals(fs.readFileSync(path.join(SITE, 'index.html'))));

    const style = await request('/style.css');
    check('serves the stylesheet', style.status === 200 && /text\/css/.test(style.headers['content-type']));

    const script = await request('/site.js');
    check('serves site.js', script.status === 200 && /javascript/.test(script.headers['content-type']));

    const nope = await request('/does-not-exist');
    check('unknown paths are 404', nope.status === 404);

    const traversal = await request('/../../package.json');
    check('path traversal stays inside site/', traversal.status === 200 ? !/fragline-server/.test(traversal.body.toString()) : traversal.status === 404);

    const head = await request('/', 'HEAD');
    check('HEAD is answered without a body', head.status === 200 && head.body.length === 0);

    const post = await request('/', 'POST');
    check('non-GET methods are rejected', post.status === 405);

    if (haveBuild && manifest.artifacts.length) {
      const a = manifest.artifacts[0];
      const full = await request(`/downloads/${a.file}`);
      check('serves a build with an attachment header', full.status === 200 && /attachment/.test(full.headers['content-disposition'] || ''));
      check('served bytes match the manifest size', full.body.length === a.size);

      const part = await request(`/downloads/${a.file}`, 'GET', { range: 'bytes=0-1023' });
      check('supports range requests (resumable downloads)', part.status === 206 && part.body.length === 1024);
      check('range response carries content-range', /^bytes 0-1023\//.test(part.headers['content-range'] || ''));
    }
  }
} finally {
  srv.kill('SIGTERM');
}

console.log(`\n${failures === 0 ? 'SITE PASSED' : `${failures} SITE CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
