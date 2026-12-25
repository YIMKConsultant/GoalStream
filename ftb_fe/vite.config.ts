import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { makeWebClip, WEB_CLIP_FILE, WEB_CLIP_TYPE } from './scripts/web-clip.mjs';

// The dev and preview servers are for THIS computer only. They are never the
// public website — production serves the built dist/ through Caddy
// (deploy/update.sh). A public Vite dev server running as root is how the
// server was broken into in Dec 2026 (../ftb_be/deploy/SECURITY.md).
//
// They listen on 127.0.0.1 and answer only localhost / IP addresses (Vite's
// default host check). To try the site from a phone on your Wi-Fi run
// `npm run dev:lan` (vite --host 0.0.0.0) — at home only, never on a server.
const devHost = '127.0.0.1';

/**
 * /goalstream.mobileconfig — the iPhone Home Screen profile (scripts/web-clip.mjs)
 * — for when Vite itself answers the site, e.g. Caddy → reverse_proxy → this
 * port. iOS only offers the install when the file comes with WEB_CLIP_TYPE,
 * which Vite would never send on its own.
 *   dev:     made for the address the page was opened on (Host and
 *            X-Forwarded-Proto from Caddy), signed when WEB_CLIP_CERT/KEY are set
 *   preview: the built dist/ file, as `npm run build` wrote it
 */
function webClipProfile(env: Record<string, string>): Plugin {
  const made = new Map<string, Promise<Buffer>>();   // site → profile; certificates don't change while running
  const send = (res: ServerResponse, body: Buffer) => {
    res.setHeader('Content-Type', WEB_CLIP_TYPE);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Length', body.length);
    res.end(body);
  };
  const isProfile = (req: IncomingMessage) => req.url?.split('?')[0] === `/${WEB_CLIP_FILE}`;
  return {
    name: 'goalstream-web-clip',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isProfile(req)) return next();
        const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() || 'http';
        const site = `${proto}://${req.headers.host}`;
        if (!made.has(site)) {
          made.set(site, makeWebClip({ site, cert: env.WEB_CLIP_CERT, key: env.WEB_CLIP_KEY }).then((p) => p.body));
        }
        made.get(site)!.then((body) => send(res, body), (err) => { made.delete(site); next(err); });
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isProfile(req)) return next();
        const file = path.resolve(__dirname, 'dist', WEB_CLIP_FILE);
        if (!fs.existsSync(file)) return next();
        send(res, fs.readFileSync(file));
      });
    },
  };
}

// The website only. It talks to the backend (ftb_be) at VITE_API_URL — see
// .env and src/lib/config.ts.
export default defineConfig(({ mode }) => {
  const production = mode === 'production';
  const env = { ...loadEnv(mode, __dirname, ''), ...process.env } as Record<string, string>;
  return {
    plugins: [react(), tailwindcss(), webClipProfile(env)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    // Production output gives nothing away: no source maps (the original
    // source stays private), no console output or debugger statements, no
    // license banners, and minified names. lib/protect.ts keeps its own
    // console warning by calling through a local.
    esbuild: production
      ? {
          drop: ['debugger'],
          pure: ['console.log', 'console.info', 'console.debug', 'console.trace', 'console.warn', 'console.error', 'console.table', 'console.dir'],
          legalComments: 'none',
        }
      : undefined,
    build: {
      sourcemap: false,
      minify: 'esbuild',
      // Hashed file names only — no module or folder names in the assets.
      rollupOptions: {
        output: {
          entryFileNames: 'assets/[hash].js',
          chunkFileNames: 'assets/[hash].js',
          assetFileNames: 'assets/[hash][extname]',
        },
      },
    },
    server: {
      port: 5173,
      host: devHost,
      // Vite only serves files from this project (never /@fs/ outside it).
      fs: { strict: true, deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**'] },
    },
    preview: {
      port: 4173,
      host: devHost,
    },
  };
});
