# GoalStream

Live football scores, fixtures for every league, highlights, news and live match streams, on the web ([goalstream.pro](https://goalstream.pro)) and in an Android app. Admins run everything from a console on the website: users and their access, ads, app releases, streams, support tickets and security.

This repository holds every part of it:

| Folder | What it is | Built with |
|---|---|---|
| [`ftb_be/`](ftb_be/README.md) | **API**: accounts, watch limits, admin console API, live feed over Socket.IO | Node 22, Express, Socket.IO, MySQL 8 |
| [`ftb_fe/`](ftb_fe/README.md) | **Website** and **admin console**, served as static files | React 19, Vite, Tailwind |
| [`ftb_app/`](ftb_app/README.md) | **Mobile app** for Android (Google Play and a direct APK) | Flutter |
| [`honeypot/`](honeypot/README.md) | **Decoy server** that records attackers; runs on its own machine | Node (no dependencies), Cowrie |
| `launch-evidence/` | Launch checklist evidence, test logs, runbooks | — |

```mermaid
flowchart LR
  user([Visitors]) --> cf[Cloudflare]
  app([Android app]) --> cf
  cf --> caddy[Caddy on the server]
  caddy -- static files --> fe[ftb_fe/dist]
  caddy -- /api, Socket.IO --> be[ftb_be API<br/>127.0.0.1 only]
  be --> db[(MySQL)]
  be --> feed[RapidAPI fixtures feed]
  hp[honeypot server] -- signed events --> be
```

Match data is never stored: it comes from the RapidAPI feed. MySQL holds only people and activity (accounts, sessions, limits, favourites, statistics, the admin audit log, settings).

## Run it on your computer

You need **Node 22**, **MySQL 8**, and for the app the **Flutter SDK** (3.38+) with Android Studio.

1. **Database:** open `ftb_be/database/schema.sql` in MySQL Workbench and run it. It's safe to run again; the API also applies it on every start.
2. **API**, on http://localhost:3000:
   ```bash
   cd ftb_be
   cp .env.example .env            # fill in DB_* and RAPIDAPI_KEY at least
   npm ci --ignore-scripts
   npm run dev
   ```
3. **Website**, on http://localhost:5173:
   ```bash
   cd ftb_fe
   cp .env.example .env            # VITE_API_URL=http://localhost:3000
   npm ci --ignore-scripts
   npm run dev
   ```
4. **Your admin account:** sign up on the website, then run `CALL make_admin('your_username');` in Workbench, and sign out and in again.
5. **App** (optional):
   ```bash
   cd ftb_app
   flutter pub get
   flutter run --flavor direct     # API_BASE_URL in ftb_app/.env (10.0.2.2:3000 for the emulator)
   ```

To try the site from a phone on your Wi-Fi, use `npm run dev:lan` (website) and `HOST=0.0.0.0` (API). Only at home, never on a server.

## Everyday commands

| Where | Command | Does |
|---|---|---|
| `ftb_be` | `npm run dev` / `npm test` / `npm run lint` | run with reload, all tests, type check |
| `ftb_be` | `npm run build` | build `dist/server.cjs` for production |
| `ftb_be` | `npm run env:seal` / `env:open` / `env:check` | encrypt, decrypt or check the settings file |
| `ftb_fe` | `npm run dev` / `npm run lint` | run with reload, type check |
| `ftb_fe` | `npm run build` | static site into `dist/` (pages, sitemap, iPhone profile) |
| `ftb_app` | `flutter build appbundle --release --flavor play` | Google Play bundle |
| `ftb_app` | `flutter build apk --release --flavor direct` | website APK with in-app updates |
| `honeypot` | `node --test honeypot.test.mjs` | attack every fake service and check the records |

## Production

One Ubuntu server behind Cloudflare:

- **Website:** built files in `ftb_fe/dist`, served by **Caddy** (`ftb_fe/deploy/`). There is no website process; the Vite dev server is never used on a server.
- **API:** the `goalstream-api` **systemd** service, running as the unprivileged user `goalstream` in a sandbox, and listening on 127.0.0.1 only (`ftb_be/deploy/`).
- **Settings:** encrypted (`.env.enc`). The key is a systemd credential bound to that machine.
- **Firewall:** only SSH, web (Cloudflare's addresses only) and mail.

| Task | Command (on the server) |
|---|---|
| First-time setup | `sudo bash ftb_be/deploy/install-server.sh --apply`, then `sudo bash ftb_be/deploy/firewall.sh --apply --cloudflare-only` |
| Update the API | `bash deploy/update.sh` in `ftb_be`, as `goalstream` |
| Update the website | `bash deploy/update.sh` in `ftb_fe`, as `goalstream`, then `sudo bash deploy/sign-profile.sh` |
| Install or change Caddy | `sudo bash ftb_fe/deploy/deploy-caddy.sh --apply` |
| Refresh Cloudflare's ranges (monthly) | `sudo bash ftb_fe/deploy/update-cloudflare-ips.sh --install` |
| Back up | daily at 03:15 by the `goalstream-backup` timer (installed by `install-server.sh`); needs `BACKUP_KEY`. Copy `ftb_be/backups/` off the server. Run one now: `sudo systemctl start goalstream-backup` |

Step-by-step: **[ftb_be/deploy/SECURITY.md](ftb_be/deploy/SECURITY.md)**, the server and security runbook, and **[launch-evidence/docs/LAUNCH_RUNBOOK.md](launch-evidence/docs/LAUNCH_RUNBOOK.md)** for launch day, match days, rollback and incidents.

## Security rules

The server was broken into in December 2026 through a public Vite dev server running as root. These rules keep that from happening again:

1. **Never commit secrets.** `.env`, `.env.enc`, `*.key`, keystores and `ftb_be/data/` are ignored; keep it that way. Use the `.env.example` files as templates.
2. **Install packages with `--ignore-scripts`,** and only from the lockfile (`npm ci`). The deploy scripts also check `node_modules` for known backdoor markers.
3. **Never run a dev server on a server,** and never run app code as root.
4. **Keep this repository private.** It contains the security runbook and the design of the attacker traps.
5. **Report problems privately** to the contact in `ftb_fe/public/.well-known/security.txt`, not in issues.

Each part has its own protections, documented with it:
- **Admin access:** None / View / Edit per section of the console.
- **Admin sign-in:** an emailed code is required.
- **Bait and the honeypot:** decoys that catch attackers ([`honeypot/`](honeypot/README.md)).

## Documentation

- [`ftb_be/README.md`](ftb_be/README.md): API setup, email, roles and watch limits, app releases, ads, API reference (`ftb_be/openapi.yaml`)
- [`ftb_fe/README.md`](ftb_fe/README.md): website, production hardening, admin console
- [`ftb_app/README.md`](ftb_app/README.md): app setup, release channels, signing, Google Play
- [`honeypot/README.md`](honeypot/README.md): the decoy server
- [`ftb_be/deploy/SECURITY.md`](ftb_be/deploy/SECURITY.md): server setup, encrypted settings, Cloudflare, incident checks
- [`launch-evidence/docs/`](launch-evidence/docs/): launch runbook, Play Store submission, pentest report
