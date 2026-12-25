# GoalStream — website (ftb_fe)

React + Vite + Tailwind. The website only — all data comes from the
backend (**ftb_be**) at the URL in `.env`.

## Run

```bash
npm install
npm run dev          # http://localhost:5173
```

The backend must be running (`npm run dev` in `ftb_be`, port 3000).

## Point it at a backend

`.env`:

```
VITE_API_URL=http://localhost:3000
```

`src/lib/config.ts` is the only code that reads it. Change the value and
restart `npm run dev` (or rebuild). For production, copy
`.env.production.example` to `.env.production`, set your real API URL, then:

```bash
npm run build        # → dist/  (static files: host on any web server / CDN)
npm run preview      # try the build locally on http://localhost:4173
```

The backend must allow the website's address in its `CORS_ORIGINS`
(ftb_be/.env), e.g. `CORS_ORIGINS=http://localhost:5173,https://goalstream.example.com`.

## Production hardening

A production build (`npm run build`) ships with:

- no source maps, no `console.*` output, hashed file names only (`vite.config.ts`);
- right-click, DevTools / view-source / save shortcuts, text selection and
  image dragging blocked, React DevTools detached (`src/lib/protect.ts`) —
  form fields and `/admin` are left alone. `npm run dev` is unaffected;
- the admin console in its own chunk that public visitors never download.

The browser always shows the requests a page makes (DevTools → Network), so
the server makes those worthless to copy: public payloads never name the data
provider, stream links are handed out only under the daily watch limit, and
each IP is capped at `RATE_LIMIT_PER_MIN` (ftb_be/.env).

On the public server also set, in ftb_be/.env: `CORS_ORIGINS=https://<your site>`,
`CORS_ALLOW_LAN=false`, and `TRUST_PROXY=true` when behind nginx / Cloudflare.
Serving the site and the API from one domain (the proxy sends `/api` and
`/socket.io` to the backend) lets you set `VITE_API_URL=` empty, so no second
server address appears anywhere.

## Admin console

`/admin` is part of this website (admins only). Create an admin account from
the backend: `npm run seed:admin` in `ftb_be`.


## Cleaning 
Remove-Item -Recurse -Force node_modules, dist -ErrorAction SilentlyContinue