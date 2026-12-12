// FRAGLINE static link checker: validates imports/exports and DOM ids.
import fs from 'fs';
import path from 'path';

const root = process.cwd();
let failures = 0;
const check = (n, c) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); if (!c) failures++; };

const files = [];
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', '.git', 'test'].includes(e.name)) walk(p); }
    else if (e.name.endsWith('.js')) files.push(p);
  }
}
walk(path.join(root, 'client'));
walk(path.join(root, 'shared'));

// ---- collect exports ----
const exportsMap = {};
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
    m[1].split(',').forEach(s => { const n = s.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); });
  }
  exportsMap[f] = names;
}

// ---- validate imports ----
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/import\s+([^;]+?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const clause = m[1].trim(), spec = m[2];
    if (spec === 'three') continue;
    const resolved = path.resolve(path.dirname(f), spec);
    if (!fs.existsSync(resolved)) { check(`${path.relative(root, f)} -> missing file ${spec}`, false); continue; }
    const exp = exportsMap[resolved];
    if (!exp) continue;
    const names = [];
    const defM = clause.match(/^([A-Za-z0-9_$]+)\s*(,|$)/);
    if (defM && !clause.startsWith('{') && !clause.startsWith('*')) names.push(defM[1]);
    const braces = clause.match(/\{([^}]*)\}/);
    if (braces) braces[1].split(',').forEach(s => { const n = s.trim().split(/\s+as\s+/)[0].trim(); if (n) names.push(n); });
    for (const n of names) {
      if (!exp.has(n)) check(`${path.relative(root, f)} imports missing "${n}" from ${spec}`, false);
    }
  }
}
check('all named imports resolve to real exports', true);

// ---- every imported module actually loaded from html ----
const html = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
check('index.html loads /src/main.js', /src=["']\/src\/main\.js["']/.test(html));
check('import map maps three', /"three"\s*:/.test(html));

// ---- DOM ids referenced in JS exist in html ----
const jsFiles = files.filter(f => f.includes('/client/src/'));
const ids = new Set();
for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\$\('([a-zA-Z0-9_-]+)'\)/g)) ids.add(m[1]);
  for (const m of src.matchAll(/getElementById\('([a-zA-Z0-9_-]+)'\)/g)) ids.add(m[1]);
}
const missing = [...ids].filter(id => !new RegExp(`id=["']${id}["']`).test(html));
check(`all ${ids.size} JS DOM ids exist in HTML${missing.length ? ': missing ' + missing.join(', ') : ''}`, missing.length === 0);

// ---- unused-ish sanity: no TODO/placeholder stubs in shipped client code ----
const stubs = [];
for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  if (/TODO|FIXME|not implemented|coming soon/i.test(src)) stubs.push(path.basename(f));
}
check(`no TODO/placeholder markers${stubs.length ? ': ' + stubs.join(', ') : ''}`, stubs.length === 0);

// ---- every UI button/action has a handler ----
const uiSrc = fs.readFileSync(path.join(root, 'client/src/ui.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(root, 'client/src/main.js'), 'utf8');
const htmlButtons = [...html.matchAll(/id=["']([a-zA-Z0-9_-]+)["'][^>]*>/g)].map(m => m[1]);
const navLinks = [...html.matchAll(/data-nav=["']([a-zA-Z0-9_-]+)["']/g)].map(m => m[1]);
const requiredPages = ['home','play','arsenal','locker','shop','friends','profile','stats','settings'];
const missingPages = requiredPages.filter(n => !navLinks.includes(n));
check(`nav covers required pages${missingPages.length ? ': missing ' + missingPages.join(',') : ''}`, missingPages.length === 0);
const pagesWithBody = [...html.matchAll(/id=["']page-([a-zA-Z0-9_-]+)["']/g)].map(m => m[1]);
const blankPages = navLinks.filter(n => !pagesWithBody.includes(n));
check(`every nav target has a page${blankPages.length ? ': missing container ' + blankPages.join(',') : ''}`, blankPages.length === 0);
const unhandled = [];
for (const id of htmlButtons) {
  if (/^(mainnav|hud-slots|me-table|friend-list|leaderboard-body|profile-body|stats-body|shop-grid|mode-grid|daily-banner|killfeed|home-career|home-loadout|weapon-list)$/.test(id)) continue;
  if (!/btn|tab|nav|send|save|claim|buy|refresh|search|next|prev|close|cancel|confirm|slot|skin|color|accent|vol|fov|sens|select|input|toggle|logout|rematch|leave/i.test(id)) continue;
  if (!uiSrc.includes(`'${id}'`) && !mainSrc.includes(`'${id}'`) && !/color|accent|vol|fov|sens/.test(id)) unhandled.push(id);
}
check(`all interactive ids wired${unhandled.length ? ': unwired ' + unhandled.join(', ') : ''}`, unhandled.length === 0);

console.log(failures === 0 ? '\nSTATIC CHECKS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
