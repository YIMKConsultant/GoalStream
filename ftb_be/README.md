# GoalStream — backend (ftb_be)

Express + Socket.IO + **MySQL**. Serves data to two separate clients by URL:

| Client | Folder | Points here via |
|---|---|---|
| Website | `ftb_fe` | `VITE_API_URL` in `ftb_fe/.env` |
| Mobile app | `ftb_app` | `API_BASE_URL` in `ftb_app/.env` |

MySQL stores **people and activity only**: accounts, sign-in sessions, security
history, daily watch limits and usage, favourites, daily statistics, admin audit
log and admin settings. Match data is never stored; it comes from RapidAPI.

## First-time setup

1. **Create the database in MySQL Workbench.** Open `database/schema.sql`
   (File → Open SQL Script) and run it (⚡). It creates the `goalstream`
   database, every table, the default limits and three helper procedures. It's
   safe to run again.
2. **Point the server at it.** In `.env`, set `DB_HOST`, `DB_PORT`, `DB_USER`,
   `DB_PASSWORD` and `DB_NAME` (see `.env.example`).
3. **Start the server.**
   ```bash
   npm install
   npm run dev          # http://localhost:3000  → {"name":"GoalStream API","ok":true}
   ```
4. **Create your admin.** There is no built-in admin account.
   - Sign up normally on the website or in the app.
   - Then run this in Workbench:
     ```sql
     USE goalstream;
     CALL make_admin('your_username');
     ```
   - Sign out and back in; the **Admin** link appears.

## Email codes and notices (SMTP)

Mail goes out over SMTP with a mailbox's own address and password. Set these in `.env`:

```
SMTP_HOST=mail.goalstream.tech
SMTP_PORT=587                      # 587 = STARTTLS, 465 = TLS from the start
SMTP_USER=noreply@goalstream.tech
SMTP_PASS=the mailbox password
# MAIL_FROM=noreply@goalstream.tech   optional; defaults to SMTP_USER
```

The mail server only accepts a From address that belongs to the mailbox you sign in with, so `MAIL_FROM` must be `SMTP_USER` or one of its aliases.

If `SMTP_HOST`, `SMTP_USER` or `SMTP_PASS` is empty, nothing is sent and the codes are printed in the server console instead, which is handy for local testing.

- **Sign-up.** Username, email and password → a 6-digit code is emailed. It's valid for 2 minutes, a new one can be sent after 30 s, and after 5 wrong tries the code stops working. The account is created only when the code is confirmed, and a welcome email follows. An email or username that's already used is refused straight away.
- **Forgot password.** Email → code → new password, typed twice. Afterwards the user is signed out everywhere and gets a "password changed" email.
- **Notices.** Emails also go out when:
  - a signed-in user changes their password;
  - an admin sets someone's password;
  - an account is disabled or re-enabled;
  - an account's role changes;
  - an admin creates an account (welcome).

## Roles and daily watch limits

| Role | Who | Daily limit |
|---|---|---|
| guest | no account; counted **per IP** (new tabs and browsers don't reset it) | `watch_limits.guest` (default 1) |
| user | free account | `watch_limits.user` (default 3) |
| superuser | paid account | `watch_limits.superuser` (default 10) |
| admin | runs the system | always unlimited |

- **What counts.** A limit counts *different matches opened per day*. Reopening a match you already opened today is free.
- **Limit values.** `-1` means unlimited, `0` means blocked (can't watch at all), and `n` means n matches per day.
- **Where to change them.** In the admin console (**Limits** page), or per account in **Users**, which sets a personal limit that overrides the role. From Workbench:
  ```sql
  UPDATE watch_limits SET daily_limit = 2 WHERE role = 'guest';
  CALL set_role('someone', 'superuser');     -- user | superuser | admin
  CALL set_user_limit('someone', 20);        -- NULL = back to the role's limit
  ```
- **When the day resets.** At midnight in `DAILY_RESET_TIMEZONE`.
- **When the limit is reached.** Stream links are refused **before** RapidAPI is called, so blocked viewers cost you nothing. Stream URLs never appear in lists or the live feed; only `GET /api/matches/:id/streams` hands them out.

## Configure (`.env`, see `.env.example`)

- `PORT`: the port the server listens on (default 3000).
- `CORS_ORIGINS`: websites allowed to call the API from a browser. The mobile app needs no entry.
- `DB_*`: the MySQL connection.
- `RAPIDAPI_KEY`, `FEED_REFRESH_SECONDS`, `RAPIDAPI_MAX_PAGES`, `LIVE_REFRESH_SECONDS`, `RAPIDAPI_FETCH`: the fixtures feed. Values saved on the website at `/admin/settings` override `.env`.
  - Only the server's scheduler calls RapidAPI (`server/rapidApi.ts`); pages, the app and background jobs read the stored copy, so more users never mean more calls.
  - Full list every `FEED_REFRESH_SECONDS` (default 900 = 96 times a day) × `RAPIDAPI_MAX_PAGES` pages of 20 (default 3), whether or not anyone is on the site.
  - Live scores every `LIVE_REFRESH_SECONDS` (default 60; 1 call for up to 20 live games), only while someone has the site or app open and a game is live or about to kick off.
  - A failed refresh is retried after 1, 2, 5, then 10 minutes. `RAPIDAPI_FETCH=false` never calls RapidAPI (use it on a developer's PC).
- `DAILY_RESET_TIMEZONE`, `TRUST_PROXY`, `RETENTION_DAYS`: the limits and data retention.
  - Admin → Activity and Admin → Ads show any window: the last 1 / 12 / 24 hours, 7 / 30 / 90 days (12 months for ads), or a custom start and end date and time (`server/timeRange.ts`). Visitors, peak online, API calls and ad counts are recorded per 5 minutes and kept `RETENTION_DAYS`; matches opened, viewing, refused plays and new accounts are read from the events themselves. A day-by-day window older than the 5-minute records uses the daily totals (kept for good), and the page says so.
  - Visitors are stored per 5 minutes as a keyed hash (`data/visitor-key`), never as an IP address. Keep `data/` with the server, as for `jwt-secret`.
  - Only set `TRUST_PROXY=true` behind nginx or Cloudflare. Otherwise the `X-Forwarded-For` header could be used to fake a guest's IP.
- `ADS_DIR` (default `data/ads`), `ADS_MAX_UPLOAD_MB` (default 50, at most 50): where ad banners are stored and how large one may be.
- `data/`: generated secrets (`jwt-secret`, `settings.key`). Keep this folder; it is not in git.

## Android app releases (in-app updates)

The app updates itself from here. On the website, **Admin → App**:

1. **Upload** the APK (`flutter build apk --release`). It is streamed to `APP_STORAGE_DIR/.incoming/` and read: package name, version, build code, minimum Android version and signing key. You see a checklist before anything changes:
   - the package must be the app's (`com.goalstream.app`);
   - the build code must be higher than every build published before (Android refuses anything else);
   - it must be signed, with the **same key** as the published builds (a different key is refused unless you tick *Override signing-key checks*); a debug key is a warning.
2. **Publish** with "What's new" notes, a **minimum supported build** (installs below it must update) and/or **Force update** (every older install must update). *Go live now* switches the previous build off in the same transaction; otherwise the build waits, switched off, in the history.
3. **History:** download any build, edit its notes and update rules, switch the live one off, **roll back** to an older one, or delete builds that aren't live.

A failed upload or publish never touches the live release. Unpublished uploads are removed after an hour.

Files: `data/apps/<app>/<version>/<app>-<version>.apk` (metadata in the `apps` and `app_versions` tables — never the binary). Every action is in the audit log (`app.*`).

**Behind nginx**, allow large uploads for the console:

```nginx
location /api/admin/apps/ {
    client_max_body_size 300m;
    proxy_request_buffering off;
    proxy_read_timeout 600s;
    proxy_pass http://127.0.0.1:3000;
}
```

## Ads (FTB's own)

FTB sells its ad space directly. Banners are uploaded, scheduled and served by this server only — there is no AdSense, AdMob, ad network or ad SDK anywhere in the website or the app. On the website, **Admin → Ads** (`/admin/ads`):

- **Campaigns:** create, edit, pause/activate and delete. Each one has a title, advertiser, internal notes, a banner, a destination URL, its placements, website / app / both, a priority (normal, high or max), and start / end dates. Search and filter by status, placement and device.
- **Banner:** PNG, JPEG, GIF or WebP (checked from the file's bytes; SVG is refused), up to `ADS_MAX_UPLOAD_MB`. It must be the placement's size or larger in the same shape (e.g. 640×100 for a 320×50 banner). One ad uses one size; book a second ad for another size. The editor previews it in its slot before you save.
- **Performance:** impressions, clicks and CTR per day, per placement, per device and per campaign.
- **Settings → Advertising:** the global switch (`ADS_ENABLED`), one switch per placement (`ADS_DISABLED_PLACEMENTS`) and the ad-free roles (`ADS_FREE_ROLES`, default `superuser,admin` — so admins check campaigns in the console, not on the site).

| Placement | Size | Where |
|---|---|---|
| `page_banner` | banner 320×50 | every page: top of every public page (website); above the tab bar and at the foot of every screen (app) |
| `live_match` | banner 320×50 | inside every live match card — Live page and "Live now" on home (website, app); campaigns take turns, so every live match shows one |
| `home_top` | banner 320×50 | under the featured match (website, app) |
| `home_mid` | rectangle 300×250 | home, between sections (website, app) |
| `match_above_player` | leaderboard 728×90 | match page, between the scoreboard and Watch (website, screens 768px+ wide) |
| `match_below_player` | rectangle 300×250 | below the player / Watch section (website, app) |
| `list_inline` | banner 320×50 | every 8 rows of the app's Leagues, Live and Upcoming lists |
| `sidebar` | rectangle 300×250 | the website's right rail, wide screens only |
| `site_footer` | leaderboard 728×90 | every public page, above the footer (website, screens 768px+ wide) |

An ad is shown only while ads are on, its placement is on, the viewer's role is not ad-free, it is active and inside its dates, it targets that device, and both its banner file and link are valid. When several share a slot, the slot switches every 20 seconds (while the page or app is on screen), dealing from a shuffled deck in which each campaign has as many cards as its priority's weight — normal 1, high 2, max 4. The order is random, but the shares are exact (a max campaign gets four turns for each of a normal one's), and a campaign never shows twice in a row while another can. Each ad shown is its own impression. The **pop-up** placement (320×480, or larger in the same 2:3 shape) opens over the page now and then: once per browser / phone every `ADS_POPUP_EVERY_SECONDS` (default 600; 5 to 86400), counted from when the last one was closed, a few seconds into a page or tab, never over a playing or full-screen video (in the app, only on the main tabs, never over a pushed screen or dialog), and it can be closed after `ADS_POPUP_CLOSE_AFTER_SECONDS` (default 3). Both are set in Admin → Settings → Advertising. Like every ad, it is not sent to the ad-free roles. A campaign never appears twice on one website page: a slot whose campaign is already shown takes the next one or stays empty, and the site-wide slots (`page_banner`, `site_footer`) give way to the page's own slots. In an app list, each slot gets a different campaign. Leaderboards are not shown on phones, where they would be too small to read. Every ad carries a small "AD" badge in its corner. Sign-in, sign-up, change password, the admin console and the video player never carry ads.

**Counting.** An impression is an ad at least half on screen for a second; a click goes through `/api/ads/:id/click`, which counts it and redirects. Repeats from the same address within 30 s (impressions) or 10 s (clicks), and known crawlers, are not counted. Counts are kept per ad / day / device / placement in `ad_stats`; no viewer or IP is stored.

Files: `data/ads/<sha256>.<ext>` (metadata in the `ads` table). Every change is in the audit log (`ad.*`). Empty slots can be outlined while laying out pages: `VITE_AD_PLACEHOLDERS=true` (website), `AD_PLACEHOLDERS=true` (app `.env`).

## Production

```bash
npm test          # ad system unit checks (no database needed)
npm run build     # → dist/server.cjs
npm start
```

## API

- **Public:** `GET /api/status`, `/api/matches?status=live|upcoming|all`, `/api/matches/:id`, `/api/leagues`, `/api/leagues/:id`, `/api/teams`, `/api/teams/:id`, `/api/search?q=`. Matches carry `streamCount`; `streams` is always `[]`.
- **Watching:** `GET /api/matches/:id/streams`
  - 200 returns the links;
  - 429 `{code:"DAILY_LIMIT_REACHED", limit, used, resets_at}`;
  - 403 `{code:"WATCH_BLOCKED"}`.
  - Related: `GET /api/watch/quota` and `POST /api/watch/ping` (`{match_id, seconds, session_id?}`).
- **Accounts:** `/api/auth/` `signup/start`, `signup/verify`, `password/forgot`, `password/verify`, `password/reset`, `login`, `logout`, `logout-all`, `me`, `change-password`, `sessions`.
- **Favourites** (signed in): `GET /api/me/favorites`, `PUT` or `DELETE /api/me/favorites/:matchId`, `POST /api/me/favorites/sync`.
- **Admin** (role admin): `/api/admin/` `stats`, `presence`, `users`, `users/:id`, `limits`, `analytics`, `audit`, `settings`, `apps`.
- **App updates** (public): `GET /api/app-version?app=goalstream` → the live build `{version_name, version_code, minimum_version_code, force_update, release_notes[], file_size, sha256, download_path, download_url}` (404 when nothing is live); `GET /api/apps` (the website's download page); `GET /api/apps/:app/download` (the live APK); `GET /api/downloads/:app/:version/:file` (a build, only while it is live). Downloads support `Range` (resume) and are limited per IP (`APP_DOWNLOADS_PER_15MIN`, default 120 per 15 min).
- **App releases** (admin): `/api/admin/apps`, `/apps/:app` (history), `PATCH /apps/:app`, `POST /apps/:app/uploads?name=` (raw APK body → review), `DELETE /apps/:app/uploads/:id`, `POST /apps/:app/versions` (publish), `PATCH|DELETE /apps/:app/versions/:id`, `GET /apps/:app/versions/:id/download`.
- **Ads** (public): `GET /api/ads?platform=web|app` → `{enabled, placements[], ads: {placement: [ad, …]}, popup: {every_seconds, every_minutes, close_after_seconds}}` for this viewer, in a weighted-random order (each ad carries its `weight`: 1 / 2 / 4); `GET /api/ads/placement/:placement?platform=` (one placement); `GET /api/ads/media/:id?v=` (a running ad's banner, cached for good); `GET /api/ads/:id/click?platform=&placement=` (counts, then redirects); `POST /api/ads/impressions` `{platform, items: [{id, placement}]}` (at most 50). Counts are written to `ad_stats` every 10 s.
- **Ads** (admin): `GET|POST /api/admin/ads` (list with `?q=&status=&placement=&platform=` / create), `GET|PUT|DELETE /api/admin/ads/:id`, `PATCH /api/admin/ads/:id/status` `{active}`, `POST /api/admin/ads/upload?name=` (raw image body), `GET /api/admin/ads/:id/media`, `GET /api/admin/ads/stats?days=&ad_id=`.
- **Live feed:** Socket.IO `feed:update`. Clients report the page they're on with `presence:page`.

Old/replaced files are kept in `_backups/`.

## Cleaning
Remove-Item -Recurse -Force node_modules, dist, .cache -ErrorAction SilentlyContinue