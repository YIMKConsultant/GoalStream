# GoalStream — Launch & Operations Runbook

Covers checklist items LCH-02…20, CMS-06/07, API-05, PERF-11/12, GP-21/22, HND-13.
Fill the names and phone numbers in section 0 before launch week.

## 0. People

| Role | Name | Phone / chat |
|---|---|---|
| Product owner (decides Go / No-Go, rollback) | | |
| Release manager (runs this runbook) | | |
| Backend / web on-call | | |
| Android on-call | | |
| Rights & takedown owner (copyright@goalstream.pro) | | |
| Support inbox owner (support@ / privacy@ goalstream.pro) | | |

War-room channel for launch week: ________ (open 24 h before launch, kept 72 h after).

## 1. Release candidate record (LCH-03)

| Part | Version | Where it came from |
|---|---|---|
| Website | build id in `dist/sw.js` (`const BUILD`) | `ftb_fe` CI artefact `dist` |
| API | `API_VERSION` in `ftb_be/server.ts` (reported by `GET /api/health`) | `ftb_be` CI |
| Android (Play) | versionName / versionCode from `ftb_app/pubspec.yaml` (1.1.0 → 10100) | `ftb_app` CI, tag `v1.1.0`, `app-play-release.aab` |
| Android (APK) | same version | same tag, `app-direct-release.apk` (upload in Admin → App) |

All three point at production: the app's `.env` in CI (`APP_ENV_FILE` secret) must have
`API_BASE_URL=https://api.goalstream.pro` — the CI job refuses an http address.

## 2. Before launch day

**T-10 … T-7**
- Code freeze at T-7: only Critical fixes, each re-tested (LCH-02).
- Play Console: upload the `.aab` to **Production** with **Managed publishing ON**, so approval does not publish it (GP-22, LCH-04).
- Answer review questions within 24 h. If Play rejects, the website launches alone and the app follows (LCH-05).

**T-2 … T-1**
- Production `.env` on the API server — check every line:
  - `CORS_ORIGINS=https://goalstream.pro` (no `*`, no localhost); `CORS_ALLOW_LAN` unset or `false`
  - `TRUST_PROXY=true` (behind Caddy), `RATE_LIMIT_PER_MIN=300`
  - `ALERT_EMAIL=` the on-call addresses; SMTP set and tested
  - `BACKUP_KEY=` set, and the same key stored in the password manager
- `caddy validate --config /etc/caddy/Caddyfile` then `caddy reload`. DNS for `www.goalstream.pro` must exist first (the Caddyfile redirects it).
- Remove test data and test accounts; review who has the admin role (LCH-07):
  `SELECT username, role, admin_permissions FROM users WHERE role <> 'user';`
- Run a backup and a restore drill (section 7). Keep the drill output.
- Smoke test on production as an internal user (LCH-08): home, live, a match, a stream, sign up, sign in, favourites, delete account, highlights, news, /privacy, /delete-account.
- Go / No-Go meeting: all Critical items Done or approved N/A (LCH-09).

## 3. Launch day order (LCH-10)

1. **API first** (it works with the old website and old apps): `cd ftb_be && npm ci && npm run build`, then restart the API process (e.g. `pm2 reload goalstream-api`). Same port (PORT in `.env`, 3000), nothing else on the server changes. Check `curl http://127.0.0.1:3000/api/health` → `{"ok":true,"version":"1.1.0"…}`.
2. **Website**: `cd ftb_fe && npm ci && npm run build` (with `VITE_API_URL=https://api.goalstream.pro` in `ftb_fe/.env`), then
   - `sudo bash deploy/deploy-caddy.sh` — checks only, changes nothing; must end with "All checks passed"
   - `sudo bash deploy/deploy-caddy.sh --apply` — backs up `/etc/caddy`, installs, reloads Caddy with no downtime, tests the website, API, live socket and www, and **rolls back by itself** if the website or API fails
   - undo at any time: `sudo bash deploy/deploy-caddy.sh --rollback`

   This also moves the website off the Vite dev server (today's live site serves its source code) onto the built files. The old dev process can be stopped once the new site is confirmed.
3. Android: Play Console → Publishing overview → **Send for publishing** with a **5 %** staged rollout.
4. Website: set `VITE_PLAY_STORE_URL=https://play.google.com/store/apps/details?id=com.goalstream.app`, rebuild, deploy — the "Get it on Google Play" button and the Android app strip appear (LCH-11).
5. Upload the same version's APK in Admin → App for the direct channel.
6. Announce (social, email) only after 1–5 are checked.

Avoid launching during a big live match unless the load test has covered it (LCH-01).

## 4. Watching the launch (LCH-13/14, MON)

Keep open: Play Console → Android vitals; Admin → Overview (online now) and Activity (API calls, Crashes);
the uptime monitor; the server log (`pm2 logs goalstream-api`). Alerts arrive by email (server/monitor.ts):
feed failures, more than 2 % server errors, more than 20 crashes an hour.

Staged rollout (GP-21): 5 % → 20 % (after 24 h) → 50 % (48 h) → 100 % (day 5–7), each step only if healthy.

## 5. Rollback triggers and steps (LCH-15/16, API-05)

Roll back when **any** of these holds for 15 minutes:
- crash-free users < 99 % or ANR rate > 0.47 % (Android vitals) — or many new groups in Admin → Crashes
- API 5xx > 2 % (alert email "ALERT: errors")
- stream starts failing for more than 5 % of tries, or the feed alert does not clear within 30 minutes

| Part | How to roll back | Time |
|---|---|---|
| Android (Play) | Play Console → Release → **Halt rollout**. Fix, raise versionCode, upload, resume. | minutes |
| Android (APK) | Admin → App → make the previous version live again | 1 minute |
| Website | `mv dist dist.bad && mv dist.prev dist` (Caddy serves it at once) | 1 minute |
| API | `git checkout <previous tag> && npm ci && npm run build && pm2 reload goalstream-api` — the schema is additive, so the previous API runs on the new database | 5 minutes |
| Risky feature | Admin → Settings: switch ads off, maintenance mode on, stream links off per match (Admin → Streams) | seconds |

Rehearse the website and API rollback on staging before launch and write down how long it took.

## 6. Match day checklist (CMS-06)

- The morning: `GET /api/health` and `/api/status` OK; RapidAPI quota in Admin → API calls is healthy.
- One hour before a big match: open the match page, check streams appear, check the highlight of yesterday's match plays.
- During: watch Admin → Overview; if the feed alert fires, the site keeps showing the last scores with their update time — check the RapidAPI key in Admin → Settings.
- After: look at Admin → Crashes and support tickets.

## 7. Backups (PERF-11, SEC-18)

- Daily at 03:15: `node scripts/backup.mjs` (cron line in the script's header). Encrypted with `BACKUP_KEY`, 14 days kept.
- Copy `backups/` off the server every day (rclone/rsync to another provider).
- **RPO** 24 h (daily backup). **RTO** about 10 minutes.
- Restore: stop the API, `node scripts/restore.mjs backups/<file>.gsbak`, start the API.
- Restore drill monthly into a scratch database: `node scripts/restore.mjs <file> --db goalstream_drill --data-dir ../drill` and compare row counts (see the drill evidence log).

## 8. Takedown procedure (RIGHT-07, LEG-05)

Owner: the rights & takedown owner (section 0). Target: act within **48 hours** of a valid notice (the time promised on /copyright).

1. Acknowledge the notice within one working day from copyright@goalstream.pro.
2. Check it has the elements listed on /copyright.
3. Remove the material: a stream in Admin → Streams (switch the link off, or remove a manually added one); a news source by taking its feed out of NEWS_FEEDS (Admin → Settings or `.env`); a highlight channel by taking it out of HIGHLIGHT_CHANNELS (Admin → Settings or `.env`).
4. Reply to the sender with what was removed and when. Keep the notice and the reply for 3 years.
5. A source with repeated valid notices is removed permanently.

## 9. Incidents and data breaches (PRIV-13)

1. Contain (maintenance mode, revoke keys in Admin → Settings, rotate `JWT_SECRET` — this signs everyone out).
2. Within 72 hours of learning of a personal-data breach, notify the regulator where required (UK ICO; Malaysia PDP Commissioner) and, if people are at high risk, tell them.
3. Write down what happened, what data, how many people, what was done.

## 10. Hotfix path (LCH-18)

Fix on a branch → CI green → tag `v1.1.1` → CI builds the signed `.aab` → Play Console upload to Production
(request an expedited review only for a crash or security fix) → staged rollout as in section 4.

## 11. Season rollover (DATA-12)

The data provider supplies new seasons, promoted and relegated teams automatically. At each new season:
check Leagues shows the new competitions and their logos;
re-run `npm run build` of the website so new competitions get prerendered pages and sitemap entries.
