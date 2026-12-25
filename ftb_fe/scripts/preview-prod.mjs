/**
 * Serves the production build (dist/) the way deploy/site.caddy does, for
 * checking it before a deploy when Caddy is not installed locally:
 *
 *   npm run build && node scripts/preview-prod.mjs [port=5173]
 *
 * The response headers are read from deploy/site.caddy itself, so what is
 * tested here is what production sends. Two local-only changes, because
 * this runs on plain http next to an http API: `upgrade-insecure-requests`
 * is dropped from the CSP, connect-src also allows http:/ws: and img-src /
 * media-src also allow http: (ad images come from the local API). HSTS is
 * sent but browsers ignore it on http, as they should.
 *
 * Routing mirrors the Caddyfile: trailing slash → 308, files as they are,
 * /page → page.html, /match/* /news/* /league/* /teams/* /admin/* →
 * spa.html, anything else → 404.html with status 404.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.argv[2] || 5173);

const caddy = fs.readFileSync(path.join(root, 'deploy', 'site.caddy'), 'utf8');
const block = caddy.slice(caddy.indexOf('\theader {'), caddy.indexOf('\t}', caddy.indexOf('\theader {')));
const headers = {};
for (const line of block.split('\n').slice(1)) {
  const m = /^\s+([A-Za-z-]+)\s+(?:"(.*)"|(\S+))\s*$/.exec(line);
  if (m) headers[m[1]] = m[2] ?? m[3];
}
headers['Content-Security-Policy'] = headers['Content-Security-Policy']
  .replace(/;\s*upgrade-insecure-requests/, '')
  .replace("connect-src 'self' https: wss:", "connect-src 'self' https: wss: http: ws:")
  .replace("img-src 'self' data: blob: https:", "img-src 'self' data: blob: https: http:")
  .replace("media-src 'self' blob: https:", "media-src 'self' blob: https: http:");

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.mobileconfig': 'application/x-apple-aspen-config', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.mp4': 'video/mp4',
};
const SPA = /^\/(match|news|league|teams)\/|^\/admin(\/|$)/;
const exists = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (p.length > 1 && p.endsWith('/')) {
    res.writeHead(308, { Location: p.slice(0, -1) + url.search }).end();
    return;
  }
  let file = path.join(dist, p);
  let status = 200;
  if (!file.startsWith(dist)) { res.writeHead(400).end(); return; }
  if (exists(file)) { /* the file itself */ }
  else if (exists(`${file}.html`)) file = `${file}.html`;
  else if (p === '/') file = path.join(dist, 'index.html');
  else if (SPA.test(p)) file = path.join(dist, 'spa.html');
  else { file = path.join(dist, '404.html'); status = 404; }
  const ext = path.extname(file);
  res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream');
  res.setHeader('Cache-Control',
    p.startsWith('/assets/') ? 'public, max-age=31536000, immutable'
      : p === '/sw.js' ? 'no-cache'
        : p.startsWith('/.well-known/') ? 'public, max-age=3600'
          : 'public, max-age=0, must-revalidate');
  let body = fs.readFileSync(file);
  if (/gzip/.test(req.headers['accept-encoding'] ?? '') && /\.(html|js|css|json|txt|xml|webmanifest)$/.test(ext)) {
    body = zlib.gzipSync(body);
    res.setHeader('Content-Encoding', 'gzip');
  }
  res.writeHead(status).end(req.method === 'HEAD' ? undefined : body);
}).listen(port, () => console.log(`[preview] dist/ on http://localhost:${port} with the headers of deploy/site.caddy`));
