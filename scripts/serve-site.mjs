// ============================================================
// FRAGLINE — serve the download site
//
//   node scripts/serve-site.mjs [--port 4000]
//
// A tiny static file server for site/. It exists so the page can be opened on
// this machine (and on a phone on the same network) without any tooling, and so
// the 92 MB installer can be downloaded with a normal HTTP GET.
//
// Binds 0.0.0.0 so the sandbox preview can reach it.
// ============================================================
import { createServer } from 'node:http';
import { createReadStream, statSync, existsSync } from 'node:fs';
import { join, resolve, extname, normalize } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SITE = join(ROOT, 'site');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const PORT = Number(arg('--port', process.env.PORT || 4000));
const HOST = arg('--host', '0.0.0.0');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.deb': 'application/vnd.debian.binary-package',
  '.dmg': 'application/x-apple-diskimage',
};

function resolvePath(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  const full = join(SITE, clean === '/' ? 'index.html' : clean);
  if (!full.startsWith(SITE)) return null;      // path traversal guard
  return full;
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    return res.end('method not allowed');
  }
  const file = resolvePath(req.url || '/');
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('not found');
  }
  const stat = statSync(file);
  const type = MIME[extname(file).toLowerCase()] || 'application/octet-stream';
  const download = /\.(exe|zip|deb|gz|dmg)$/i.test(file);
  const headers = {
    'content-type': type,
    'cache-control': download ? 'public, max-age=300' : 'no-cache',
    'accept-ranges': 'bytes',
    'x-content-type-options': 'nosniff',
  };
  if (download) headers['content-disposition'] = `attachment; filename="${file.split('/').pop()}"`;

  // range requests, so a download can resume and the browser can stream it
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Number(m[2]) : stat.size - 1;
      if (start >= stat.size || end >= stat.size || start > end) {
        res.writeHead(416, { 'content-range': `bytes */${stat.size}` });
        return res.end();
      }
      res.writeHead(206, {
        ...headers,
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'content-length': end - start + 1,
      });
      if (req.method === 'HEAD') return res.end();
      return createReadStream(file, { start, end }).pipe(res);
    }
  }

  res.writeHead(200, { ...headers, 'content-length': stat.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`FRAGLINE site: http://localhost:${PORT}`);
  console.log(`  serving ${SITE}`);
  console.log('  downloads are streamed from site/downloads/ (range requests supported)');
});
