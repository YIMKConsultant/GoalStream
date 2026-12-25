-- ═══════════════════════════════════════════════════════════════════════════
--  GoalStream — MySQL schema (MySQL 8.0+)
--
--  Run this whole file once in MySQL Workbench (File → Open SQL Script →
--  ⚡ Execute). It is safe to run again: it only removes tables of features
--  that were taken out.
--  The backend also applies it on start-up (without the CREATE DATABASE part).
--
--  Stores people and activity, plus per-fixture stream links managed in
--  Admin → Streams (mc_* tables). Matches, leagues, teams and scores
--  themselves are not stored — they come from the RapidAPI feed.
--
--  Roles
--    user       free account               — daily watch limit: watch_limits('user')
--    superuser  paid account               — daily watch limit: watch_limits('superuser')
--    admin      runs the system            — unlimited, full admin console
--    (guests without an account are limited per IP: watch_limits('guest'))
--
--  Daily limit values:  -1 = unlimited · 0 = blocked (cannot watch) · n = n matches/day
-- ═══════════════════════════════════════════════════════════════════════════

CREATE DATABASE IF NOT EXISTS goalstream
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE goalstream;

-- ─── Accounts ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username            VARCHAR(50)  NOT NULL,
  email               VARCHAR(255) NOT NULL,
  password_hash       VARCHAR(255) NOT NULL,               -- bcrypt, never plain text
  role                ENUM('user','superuser','admin') NOT NULL DEFAULT 'user',
  -- Admins only: what they may do in the console (server/permissions.ts), comma list.
  -- NULL = everything (Workbench make_admin / older admins); '' = Overview only.
  admin_permissions   VARCHAR(255) NULL,
  status              ENUM('active','disabled')        NOT NULL DEFAULT 'active',
  daily_watch_limit   INT NULL,                           -- per-user override; NULL = use the role's limit
  notes               VARCHAR(500) NULL,                  -- admin notes (e.g. "paid until 2026-12-31")
  failed_login_count  INT NOT NULL DEFAULT 0,
  locked_until        DATETIME NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  last_login_at       DATETIME NULL,
  last_seen_at        DATETIME NULL,
  last_client         ENUM('web','mobile') NULL,
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_role (role),
  KEY ix_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Every signed-in device. Signing out / "sign out everywhere" / an admin
-- forcing someone out = setting revoked_at.
CREATE TABLE IF NOT EXISTS user_sessions (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sid           CHAR(32)     NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  client        ENUM('web','mobile') NOT NULL DEFAULT 'web',
  user_agent    VARCHAR(255) NULL,
  ip            VARCHAR(45)  NULL,
  country       VARCHAR(64)  NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at    DATETIME NOT NULL,
  revoked_at    DATETIME NULL,
  mfa           TINYINT(1) NOT NULL DEFAULT 0,   -- 1 = signed in with password + emailed code (admin console needs it)
  UNIQUE KEY uq_sessions_sid (sid),
  KEY ix_sessions_user (user_id, revoked_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Security history: sign-ups, sign-ins (and failures), sign-outs, password changes…
CREATE TABLE IF NOT EXISTS auth_events (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NULL,
  username    VARCHAR(50) NULL,                 -- as typed (also for failed sign-ins)
  event       VARCHAR(32) NOT NULL,             -- signup, login, login_failed, login_locked, logout, logout_all, password_changed, …
  client      ENUM('web','mobile') NULL,
  ip          VARCHAR(45) NULL,
  user_agent  VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_auth_user (user_id, created_at),
  KEY ix_auth_created (created_at),
  CONSTRAINT fk_auth_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One-time codes sent by email: confirming a new account (signup) and
-- resetting a forgotten password (reset). Only a hash of the code is kept.
-- For signup, the pending account (username + bcrypt hash) waits in payload
-- until the code is confirmed; nothing is created in users before that.
CREATE TABLE IF NOT EXISTS email_otps (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  purpose          ENUM('signup','reset','admin_login','email_change') NOT NULL,
  email            VARCHAR(255) NOT NULL,
  code_hash        CHAR(64) NOT NULL,
  payload          JSON NULL,
  attempts         INT NOT NULL DEFAULT 0,
  ip               VARCHAR(45) NULL,
  client           ENUM('web','mobile') NOT NULL DEFAULT 'web',
  expires_at       DATETIME NOT NULL,
  verified_at      DATETIME NULL,                 -- reset: code confirmed, new password may be set
  reset_token_hash CHAR(64) NULL,
  reset_expires_at DATETIME NULL,
  consumed_at      DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_otp_lookup (purpose, email, created_at),
  KEY ix_otp_ip (ip, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Upgrades for databases created by an earlier version of this file
-- (safe to run any number of times).
ALTER TABLE email_otps MODIFY purpose ENUM('signup','reset','admin_login','email_change') NOT NULL;

SET @has_mfa := (SELECT COUNT(*) FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_sessions' AND COLUMN_NAME = 'mfa');
SET @add_mfa := IF(@has_mfa = 0,
  'ALTER TABLE user_sessions ADD COLUMN mfa TINYINT(1) NOT NULL DEFAULT 0 AFTER revoked_at',
  'DO 0');
PREPARE add_mfa_stmt FROM @add_mfa;
EXECUTE add_mfa_stmt;
DEALLOCATE PREPARE add_mfa_stmt;

-- ─── Watch limits ──────────────────────────────────────────────────────────
-- Matches per day for each role (admins are always unlimited).
CREATE TABLE IF NOT EXISTS watch_limits (
  role        ENUM('guest','user','superuser') NOT NULL PRIMARY KEY,
  daily_limit INT NOT NULL,                        -- -1 unlimited · 0 blocked · n per day
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by  BIGINT UNSIGNED NULL,
  CONSTRAINT fk_limits_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO watch_limits (role, daily_limit) VALUES
  ('guest', 1), ('user', 3), ('superuser', 10);

-- The quota ledger: one row per viewer, per match, per day. Opening the same
-- match again the same day does not use another slot. Guests are keyed by IP.
CREATE TABLE IF NOT EXISTS watch_grants (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  day          DATE NOT NULL,
  subject_type ENUM('guest','user') NOT NULL,
  subject_key  VARCHAR(64) NOT NULL,              -- user id, or the guest's IP
  user_id      BIGINT UNSIGNED NULL,
  ip           VARCHAR(45) NULL,
  client       ENUM('web','mobile') NOT NULL DEFAULT 'web',
  match_id     VARCHAR(191) NOT NULL,
  match_label  VARCHAR(255) NULL,                 -- "Norway vs Denmark"
  league       VARCHAR(191) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_grant (day, subject_type, subject_key, match_id),
  KEY ix_grant_subject (subject_type, subject_key, day),
  KEY ix_grant_created (created_at),
  CONSTRAINT fk_grant_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Refused watch attempts (limit reached / blocked) — shows demand for paid plans.
CREATE TABLE IF NOT EXISTS watch_denials (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  day          DATE NOT NULL,
  subject_type ENUM('guest','user') NOT NULL,
  user_id      BIGINT UNSIGNED NULL,
  ip           VARCHAR(45) NULL,
  role         VARCHAR(16) NOT NULL,
  reason       ENUM('limit','blocked') NOT NULL,
  client       ENUM('web','mobile') NOT NULL DEFAULT 'web',
  match_id     VARCHAR(191) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_denial_day (day),
  CONSTRAINT fk_denial_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- What was actually watched, and for how long (heartbeats from the players).
CREATE TABLE IF NOT EXISTS watch_sessions (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id         BIGINT UNSIGNED NULL,
  ip              VARCHAR(45) NULL,
  client          ENUM('web','mobile') NOT NULL DEFAULT 'web',
  match_id        VARCHAR(191) NOT NULL,
  match_label     VARCHAR(255) NULL,
  league          VARCHAR(191) NULL,
  stream_server   VARCHAR(100) NULL,
  started_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_ping_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  seconds_watched INT NOT NULL DEFAULT 0,
  KEY ix_ws_started (started_at),
  KEY ix_ws_match (match_id),
  KEY ix_ws_user (user_id, started_at),
  CONSTRAINT fk_ws_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ─── Personal data ─────────────────────────────────────────────────────────
-- Starred matches, synced across the website and the app. Only a reference +
-- a label to show if the match has left the feed.
CREATE TABLE IF NOT EXISTS favorites (
  user_id     BIGINT UNSIGNED NOT NULL,
  match_id    VARCHAR(191) NOT NULL,
  match_label VARCHAR(255) NULL,
  league      VARCHAR(191) NULL,
  kickoff_at  DATETIME NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, match_id),
  CONSTRAINT fk_fav_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ─── Statistics ────────────────────────────────────────────────────────────
-- One row per day, kept long term (raw activity is deleted after RETENTION_DAYS).
CREATE TABLE IF NOT EXISTS daily_stats (
  day              DATE NOT NULL PRIMARY KEY,
  visitors_web     INT NOT NULL DEFAULT 0,
  visitors_mobile  INT NOT NULL DEFAULT 0,
  signed_in_users  INT NOT NULL DEFAULT 0,
  new_users        INT NOT NULL DEFAULT 0,
  matches_opened   INT NOT NULL DEFAULT 0,        -- watch grants (quota used)
  watch_sessions   INT NOT NULL DEFAULT 0,
  watch_minutes    INT NOT NULL DEFAULT 0,
  limit_hits       INT NOT NULL DEFAULT 0,        -- refused because of the daily limit
  peak_online      INT NOT NULL DEFAULT 0,
  peak_online_at   DATETIME NULL,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Maintenance mode (server/maintenance.ts): one row, id = 1. While enabled
-- the public API answers 503 and the website and app show the maintenance
-- screen; sign-in and /api/admin stay open. Survives restarts and deploys.
CREATE TABLE IF NOT EXISTS maintenance_state (
  id          TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  enabled     TINYINT(1) NOT NULL DEFAULT 0,
  message     VARCHAR(500) NOT NULL DEFAULT '',
  ends_at     DATETIME NULL,                    -- estimated return (UTC), optional
  updated_by  BIGINT UNSIGNED NULL,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_maintenance_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- API calls per day (server/db/apiCalls.ts): 'upstream' = requests this
-- server sent to RapidAPI (client 'server'), 'incoming' = requests the website
-- ('web') and the app ('mobile') sent to this API, by route pattern.
-- `errors`: upstream non-2xx / no answer; incoming 5xx. Kept RETENTION_DAYS.
CREATE TABLE IF NOT EXISTS api_call_daily (
  day        DATE NOT NULL,
  source     ENUM('upstream', 'incoming') NOT NULL,
  endpoint   VARCHAR(96) NOT NULL,
  client     ENUM('web', 'mobile', 'server') NOT NULL,
  calls      INT UNSIGNED NOT NULL DEFAULT 0,
  errors     INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source, endpoint, client)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ─── Administration ────────────────────────────────────────────────────────
-- Every admin action: who did what to whom, and when.
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id        BIGINT UNSIGNED NULL,
  actor_username  VARCHAR(50) NULL,
  action          VARCHAR(64) NOT NULL,           -- user.role, user.disable, limits.update, settings.update, …
  target_type     VARCHAR(32) NULL,
  target_id       VARCHAR(64) NULL,
  details         JSON NULL,
  ip              VARCHAR(45) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_audit_created (created_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Settings changed from the admin console (the RapidAPI key is stored encrypted).
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key  VARCHAR(64) NOT NULL PRIMARY KEY,
  value        TEXT NOT NULL,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by   BIGINT UNSIGNED NULL,
  CONSTRAINT fk_settings_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Replaced API keys (encrypted), so an admin can switch back without re-typing.
CREATE TABLE IF NOT EXISTS api_key_history (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  setting      VARCHAR(64) NOT NULL,
  value_enc    TEXT NOT NULL,
  fingerprint  CHAR(64) NOT NULL,
  last4        VARCHAR(8) NOT NULL,
  first_used   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  retired_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_key_history (setting, fingerprint)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ─── Mobile app releases ───────────────────────────────────────────────────
-- The Android app updates itself from here: on launch it asks
-- GET /api/app-version?app=goalstream and is offered the app's ACTIVE build.
-- The APK files live on disk (APP_STORAGE_DIR, default data/apps) — these
-- tables hold metadata only, never the binary.
CREATE TABLE IF NOT EXISTS apps (
  slug          VARCHAR(40)  NOT NULL PRIMARY KEY,   -- what the app asks with (?app=goalstream)
  name          VARCHAR(100) NOT NULL,
  description   VARCHAR(500) NULL,
  package_name  VARCHAR(191) NULL,                   -- an upload for another package is refused
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO apps (slug, name, description, package_name) VALUES
  ('goalstream', 'GoalStream for Android',
   'Live scores, fixtures for every league and live match streams — on your phone.',
   'com.goalstream.app');

-- One row per uploaded build. Exactly one build per app is active (enforced by
-- uq_app_versions_active); older builds stay so a bad release can be switched
-- off and a previous one switched back on without re-uploading.
CREATE TABLE IF NOT EXISTS app_versions (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  app_slug              VARCHAR(40)  NOT NULL,
  version_name          VARCHAR(50)  NOT NULL,              -- "1.2.0" — read from the APK
  version_code          INT UNSIGNED NOT NULL,              -- what Android compares — read from the APK
  apk_path              VARCHAR(500) NOT NULL,              -- relative to APP_STORAGE_DIR
  file_size             BIGINT UNSIGNED NOT NULL,
  sha256                CHAR(64)     NOT NULL,
  signer_sha256         CHAR(64)     NULL,                  -- signing certificate; every build must share it
  signer_subject        VARCHAR(255) NULL,
  debug_signed          TINYINT(1)   NOT NULL DEFAULT 0,
  min_sdk               SMALLINT UNSIGNED NULL,
  target_sdk            SMALLINT UNSIGNED NULL,
  release_notes         TEXT NULL,                          -- one item per line
  minimum_version_code  INT UNSIGNED NOT NULL DEFAULT 0,    -- installs below this must update (0 = nobody)
  force_update          TINYINT(1)   NOT NULL DEFAULT 0,    -- every older install must update
  is_active             TINYINT(1)   NOT NULL DEFAULT 0,
  active_slug           VARCHAR(40) GENERATED ALWAYS AS (IF(is_active = 1, app_slug, NULL)) STORED,
  download_count        INT UNSIGNED NOT NULL DEFAULT 0,
  published_by          BIGINT UNSIGNED NULL,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_app_versions_code (app_slug, version_code),
  UNIQUE KEY uq_app_versions_name (app_slug, version_name),
  UNIQUE KEY uq_app_versions_active (active_slug),
  CONSTRAINT fk_app_versions_app  FOREIGN KEY (app_slug) REFERENCES apps(slug),
  CONSTRAINT fk_app_versions_user FOREIGN KEY (published_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ─── Ads ───────────────────────────────────────────────────────────────────
-- Our own ads, sold directly and uploaded in the admin console (/admin/ads).
-- The website and the app ask GET /api/ads and show what it returns; who sees
-- ads at all is decided there (ADS_ENABLED, ADS_DISABLED_PLACEMENTS,
-- ADS_FREE_ROLES in /admin/settings). The banner files live on disk (ADS_DIR,
-- default data/ads) — these tables hold metadata only.
CREATE TABLE IF NOT EXISTS ads (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title               VARCHAR(100) NOT NULL,
  advertiser          VARCHAR(100) NULL,
  description         VARCHAR(1000) NULL,                 -- internal campaign notes, never sent to viewers
  media_path          VARCHAR(500) NOT NULL,              -- relative to ADS_DIR
  media_type          ENUM('image','video') NOT NULL,
  mime_type           VARCHAR(50)  NOT NULL,              -- image/png, video/mp4, …
  file_size           INT UNSIGNED NOT NULL,
  sha256              CHAR(64)     NOT NULL,              -- versions the media URL, so it can be cached for good
  width               SMALLINT UNSIGNED NULL,
  height              SMALLINT UNSIGNED NULL,
  click_url           VARCHAR(2000) NULL,                 -- http(s) only; NULL = not clickable
  placements          VARCHAR(255) NOT NULL,              -- comma list: home_top,match_above_player,…
  platform            ENUM('web','app','both') NOT NULL DEFAULT 'both',
  weight              SMALLINT UNSIGNED NOT NULL DEFAULT 1,   -- unused since `priority` (kept for old rows)
  priority            SMALLINT UNSIGNED NOT NULL DEFAULT 0,   -- 0 normal, 1 high, 2 max: how often it comes up when a slot rotates
  starts_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ends_at             DATETIME NULL,                      -- NULL = runs until switched off
  active              TINYINT(1) NOT NULL DEFAULT 1,
  preroll_seconds     TINYINT UNSIGNED NOT NULL DEFAULT 5,    -- pre-roll only: how long it plays
  skip_after_seconds  TINYINT UNSIGNED NOT NULL DEFAULT 3,    -- pre-roll only: when "Skip" appears
  created_by          BIGINT UNSIGNED NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_ads_running (active, starts_at, ends_at),
  CONSTRAINT fk_ads_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Impressions and clicks per ad, per day (in DAILY_RESET_TIMEZONE), per
-- platform and placement. No viewer is identified — counts only.
CREATE TABLE IF NOT EXISTS ad_stats (
  ad_id        BIGINT UNSIGNED NOT NULL,
  day          DATE NOT NULL,
  platform     ENUM('web','app') NOT NULL,
  placement    VARCHAR(40) NOT NULL DEFAULT '',     -- '' = counted before placements were recorded
  impressions  INT UNSIGNED NOT NULL DEFAULT 0,
  clicks       INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (ad_id, day, platform, placement),
  KEY ix_ad_stats_day (day),
  CONSTRAINT fk_ad_stats_ad FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Admin access control: per-admin permissions (existing admins keep NULL = everything).
SET @has_admin_perms := (SELECT COUNT(*) FROM information_schema.COLUMNS
                         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'admin_permissions');
SET @add_admin_perms := IF(@has_admin_perms = 0,
  'ALTER TABLE users ADD COLUMN admin_permissions VARCHAR(255) NULL AFTER role',
  'DO 0');
PREPARE add_admin_perms_stmt FROM @add_admin_perms;
EXECUTE add_admin_perms_stmt;
DEALLOCATE PREPARE add_admin_perms_stmt;

-- Upgrades for ad tables created by an earlier version of this file.
SET @has_ad_desc := (SELECT COUNT(*) FROM information_schema.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ads' AND COLUMN_NAME = 'description');
SET @add_ad_desc := IF(@has_ad_desc = 0,
  'ALTER TABLE ads ADD COLUMN description VARCHAR(1000) NULL AFTER advertiser',
  'DO 0');
PREPARE add_ad_desc_stmt FROM @add_ad_desc;
EXECUTE add_ad_desc_stmt;
DEALLOCATE PREPARE add_ad_desc_stmt;

SET @has_ad_prio := (SELECT COUNT(*) FROM information_schema.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ads' AND COLUMN_NAME = 'priority');
SET @add_ad_prio := IF(@has_ad_prio = 0,
  'ALTER TABLE ads ADD COLUMN priority SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER weight',
  'DO 0');
PREPARE add_ad_prio_stmt FROM @add_ad_prio;
EXECUTE add_ad_prio_stmt;
DEALLOCATE PREPARE add_ad_prio_stmt;

-- Priority became three tiers (0 normal, 1 high, 2 max); the old 0–1000 scale above 2 becomes max.
UPDATE ads SET priority = 2 WHERE priority > 2;

-- Placement joins the stats key; existing counts keep placement ''.
SET @has_ad_plc := (SELECT COUNT(*) FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ad_stats' AND COLUMN_NAME = 'placement');
SET @add_ad_plc := IF(@has_ad_plc = 0,
  'ALTER TABLE ad_stats ADD COLUMN placement VARCHAR(40) NOT NULL DEFAULT '''' AFTER platform, DROP PRIMARY KEY, ADD PRIMARY KEY (ad_id, day, platform, placement)',
  'DO 0');
PREPARE add_ad_plc_stmt FROM @add_ad_plc;
EXECUTE add_ad_plc_stmt;
DEALLOCATE PREPARE add_ad_plc_stmt;

-- ─── Support tickets ───────────────────────────────────────────────────────
-- The contact form on a user's profile opens a ticket; it is a conversation
-- between that user and the admins (Admin → Tickets).
--   open      waiting for an admin
--   answered  an admin replied, waiting for the user
--   resolved  an admin marked it solved (a user reply reopens it)
--   closed    finished (a user reply reopens it)
CREATE TABLE IF NOT EXISTS support_tickets (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          BIGINT UNSIGNED NOT NULL,
  subject          VARCHAR(150) NOT NULL,
  category         ENUM('general','account','streaming','scores','billing','bug','other') NOT NULL DEFAULT 'general',
  status           ENUM('open','answered','resolved','closed') NOT NULL DEFAULT 'open',
  priority         ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
  client           ENUM('web','mobile') NULL,
  admin_unread     TINYINT(1)   NOT NULL DEFAULT 1,       -- the user wrote last and no admin has opened it since
  user_unread      TINYINT(1)   NOT NULL DEFAULT 0,       -- an admin replied and the user has not opened it since
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  last_message_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at        DATETIME     NULL,
  KEY ix_tickets_status (status, last_message_at),
  KEY ix_tickets_user (user_id, last_message_at),
  CONSTRAINT fk_tickets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS support_messages (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id    BIGINT UNSIGNED NOT NULL,
  author_id    BIGINT UNSIGNED NULL,
  author_role  ENUM('user','admin') NOT NULL,
  body         TEXT NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_messages_ticket (ticket_id, id),
  KEY ix_messages_author (author_id, created_at),
  CONSTRAINT fk_messages_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ─── Streams ───────────────────────────────────────────────────────────────
-- Admin → Streams: per fixture, the stream links the feed carried and the
-- ones an admin added; an admin can switch any of them off.

-- Every fixture the feed has carried, under its public id (streams reference it).
CREATE TABLE IF NOT EXISTS mc_matches (
  id                CHAR(17)     NOT NULL PRIMARY KEY,      -- public opaque id, "m" + 16 hex
  home_team         VARCHAR(120) NOT NULL,
  away_team         VARCHAR(120) NOT NULL,
  league            VARCHAR(160) NOT NULL,
  kickoff_at        DATETIME     NULL,
  status            ENUM('UPCOMING','LIVE','HT','FINISHED','POSTPONED','CANCELLED') NOT NULL DEFAULT 'UPCOMING',
  first_seen_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_mc_matches_kickoff (kickoff_at),
  KEY ix_mc_matches_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS mc_streams (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  match_id            CHAR(17)      NOT NULL,
  provider            VARCHAR(60)   NOT NULL,
  external_stream_id  VARCHAR(120)  NULL,
  name                VARCHAR(80)   NOT NULL,
  url                 VARCHAR(2048) NOT NULL,
  url_hash            CHAR(64)      NOT NULL,
  format              ENUM('hls','iframe','mp4','dash','other') NOT NULL DEFAULT 'hls',
  source              ENUM('feed','manual') NOT NULL,
  enabled             TINYINT(1)    NOT NULL DEFAULT 1,     -- admin switch
  available           TINYINT(1)    NOT NULL DEFAULT 1,     -- still offered by the feed
  last_seen_at        DATETIME      NULL,
  created_by          BIGINT UNSIGNED NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mc_streams_url (match_id, url_hash),
  CONSTRAINT fk_mc_streams_match FOREIGN KEY (match_id) REFERENCES mc_matches(id) ON DELETE CASCADE,
  CONSTRAINT fk_mc_streams_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One YouTube highlight per finished fixture, found automatically with the
-- YouTube Data API (server/matchHighlights.ts). 'pending' rows are searched
-- again on a schedule until a video is found or the window closes
-- ('not_found'). Only the video's id and metadata are kept — never the video.
CREATE TABLE IF NOT EXISTS match_highlights (
  match_id           CHAR(17)      NOT NULL PRIMARY KEY,
  tier               TINYINT UNSIGNED NOT NULL DEFAULT 3,   -- 1 major competition … 3 lower / youth / women's
  status             ENUM('pending','found','not_found') NOT NULL DEFAULT 'pending',
  finished_at        DATETIME      NOT NULL,
  searches           TINYINT UNSIGNED NOT NULL DEFAULT 0,  -- search.list calls made (100 units each)
  next_check_at      DATETIME      NULL,
  last_checked_at    DATETIME      NULL,
  video_id           VARCHAR(11)   NULL,
  title              VARCHAR(255)  NULL,
  channel_id         VARCHAR(32)   NULL,
  channel_title      VARCHAR(120)  NULL,
  published_at       DATETIME      NULL,
  duration_sec       INT UNSIGNED  NULL,
  thumbnail_url      VARCHAR(255)  NULL,
  allowed_countries  VARCHAR(1000) NULL,                   -- comma-separated; NULL = everywhere
  blocked_countries  VARCHAR(1000) NULL,
  score              SMALLINT      NULL,                   -- how sure the match is
  validated_at       DATETIME      NULL,                   -- last checked public + embeddable
  rejected_videos    VARCHAR(1200) NULL,                   -- ids that stopped playing; never picked again
  created_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_match_highlights_video (video_id),
  KEY ix_match_highlights_due (status, next_check_at),
  KEY ix_match_highlights_validated (status, validated_at),
  CONSTRAINT fk_match_highlights_match FOREIGN KEY (match_id) REFERENCES mc_matches(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- YouTube Data API units spent per quota day (midnight to midnight, Pacific time).
CREATE TABLE IF NOT EXISTS youtube_quota (
  day         DATE         NOT NULL PRIMARY KEY,
  units       INT UNSIGNED NOT NULL DEFAULT 0,
  exhausted   TINYINT(1)   NOT NULL DEFAULT 0,             -- Google answered quotaExceeded
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Crash and error reports sent by the Android app and the website, shown in
-- Admin → Activity → Crashes. Purged after 30 days. No account or device
-- identifiers are stored — only what is needed to find and fix the bug.
CREATE TABLE IF NOT EXISTS app_crashes (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  platform     ENUM('android','ios','web') NOT NULL,
  app_version  VARCHAR(32)  NULL,
  os_version   VARCHAR(64)  NULL,
  fatal        TINYINT(1)   NOT NULL DEFAULT 0,
  signature    CHAR(16)     NOT NULL,                       -- same error = same signature (message + top of stack)
  message      VARCHAR(500) NOT NULL,
  stack        TEXT         NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_crash_created (created_at),
  KEY ix_crash_sig (signature, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The separate live score provider was taken out (scores come from the feed
-- again): its tables and score columns go. They only ever held data copied
-- from that provider.
DROP TABLE IF EXISTS mc_events;
DROP TABLE IF EXISTS mc_score_links;
DROP TABLE IF EXISTS mc_team_map;
DROP TABLE IF EXISTS mc_competition_map;
DROP TABLE IF EXISTS mc_sync_state;
DROP TABLE IF EXISTS mc_sync_log;

SET @has_mc_scores := (SELECT COUNT(*) FROM information_schema.COLUMNS
                       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mc_matches' AND COLUMN_NAME = 'home_score');
SET @drop_mc_scores := IF(@has_mc_scores > 0,
  'ALTER TABLE mc_matches DROP COLUMN home_score, DROP COLUMN away_score, DROP COLUMN minute, DROP COLUMN score_updated_at, DROP COLUMN competition',
  'DO 0');
PREPARE drop_mc_scores_stmt FROM @drop_mc_scores;
EXECUTE drop_mc_scores_stmt;
DEALLOCATE PREPARE drop_mc_scores_stmt;

-- ─── Helpers for Workbench ─────────────────────────────────────────────────
-- Make an existing account an admin (sign up on the website/app first):
--     CALL make_admin('your_username');
-- Change anyone's role:
--     CALL set_role('someone', 'superuser');     -- 'user' | 'superuser' | 'admin'
-- Give one account its own daily limit (NULL = back to its role's limit):
--     CALL set_user_limit('someone', 5);

-- ─── Detailed tracking in 5-minute steps ─────────────────────────────────────
-- So the admin console can show any window (last hour, 12 h, 24 h, a custom
-- date and time) exactly, not only whole days. `bucket` is the UTC start of a
-- 5-minute step. Kept RETENTION_DAYS; the daily tables above are kept as before.

-- Who was active in each step, for exact unique-visitor counts over any window.
-- `visitor` is a keyed hash (data/visitor-key) of the IP or account id — no
-- IP address or account is stored, and the hash cannot be reversed without that key.
CREATE TABLE IF NOT EXISTS visitor_buckets (
  bucket   DATETIME NOT NULL,
  kind     ENUM('web', 'mobile', 'user') NOT NULL,   -- user = signed in (any client)
  visitor  CHAR(16) NOT NULL,
  PRIMARY KEY (bucket, kind, visitor)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The most people online at once in each step.
CREATE TABLE IF NOT EXISTS online_buckets (
  bucket  DATETIME NOT NULL PRIMARY KEY,
  peak    INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- api_call_daily, per step.
CREATE TABLE IF NOT EXISTS api_call_buckets (
  bucket     DATETIME NOT NULL,
  source     ENUM('upstream', 'incoming') NOT NULL,
  endpoint   VARCHAR(96) NOT NULL,
  client     ENUM('web', 'mobile', 'server') NOT NULL,
  calls      INT UNSIGNED NOT NULL DEFAULT 0,
  errors     INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, source, endpoint, client)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ad_stats, per step.
CREATE TABLE IF NOT EXISTS ad_stat_buckets (
  ad_id        BIGINT UNSIGNED NOT NULL,
  bucket       DATETIME NOT NULL,
  platform     ENUM('web','app') NOT NULL,
  placement    VARCHAR(40) NOT NULL DEFAULT '',
  impressions  INT UNSIGNED NOT NULL DEFAULT 0,
  clicks       INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (ad_id, bucket, platform, placement),
  KEY ix_ad_stat_buckets_bucket (bucket),
  CONSTRAINT fk_ad_stat_buckets_ad FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Refused plays are now read by time window, not only by day.
SET @has_denial_created := (SELECT COUNT(*) FROM information_schema.STATISTICS
                            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'watch_denials' AND INDEX_NAME = 'ix_denial_created');
SET @add_denial_created := IF(@has_denial_created = 0,
  'ALTER TABLE watch_denials ADD KEY ix_denial_created (created_at)',
  'DO 0');
PREPARE add_denial_created_stmt FROM @add_denial_created;
EXECUTE add_denial_created_stmt;
DEALLOCATE PREPARE add_denial_created_stmt;

-- New accounts are counted by time window.
SET @has_users_created := (SELECT COUNT(*) FROM information_schema.STATISTICS
                           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'ix_users_created');
SET @add_users_created := IF(@has_users_created = 0,
  'ALTER TABLE users ADD KEY ix_users_created (created_at)',
  'DO 0');
PREPARE add_users_created_stmt FROM @add_users_created;
EXECUTE add_users_created_stmt;
DEALLOCATE PREPARE add_users_created_stmt;

DELIMITER $$

DROP PROCEDURE IF EXISTS set_role $$
CREATE PROCEDURE set_role(IN p_username VARCHAR(50), IN p_role VARCHAR(16))
BEGIN
  IF p_role NOT IN ('user', 'superuser', 'admin') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Role must be user, superuser or admin';
  END IF;
  IF (SELECT COUNT(*) FROM users WHERE username = p_username) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'No account with that username — sign up first';
  END IF;
  -- An admin made here gets full access (NULL permissions); the console can narrow it later.
  UPDATE users SET role = p_role, status = 'active', admin_permissions = NULL WHERE username = p_username;
  INSERT INTO admin_audit_log (actor_username, action, target_type, target_id, details)
    SELECT 'workbench', 'user.role', 'user', id, JSON_OBJECT('role', p_role) FROM users WHERE username = p_username;
  SELECT id, username, email, role, status FROM users WHERE username = p_username;
END $$

DROP PROCEDURE IF EXISTS make_admin $$
CREATE PROCEDURE make_admin(IN p_username VARCHAR(50))
BEGIN
  CALL set_role(p_username, 'admin');
END $$

DROP PROCEDURE IF EXISTS set_user_limit $$
CREATE PROCEDURE set_user_limit(IN p_username VARCHAR(50), IN p_limit INT)
BEGIN
  IF p_limit IS NOT NULL AND p_limit < -1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Limit must be -1 (unlimited), 0 (blocked), a positive number, or NULL';
  END IF;
  UPDATE users SET daily_watch_limit = p_limit WHERE username = p_username;
  SELECT id, username, role, daily_watch_limit FROM users WHERE username = p_username;
END $$

DELIMITER ;

-- The trap (server/trap.ts): visits to bait addresses and uses of the fake
-- credentials they hand out. Kept 90 days. Admin → Activity → Security.
CREATE TABLE IF NOT EXISTS security_events (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  kind        ENUM('bait','tripwire','honeypot','attack') NOT NULL,
  severity    ENUM('low','high')      NOT NULL,
  token_id    CHAR(8)      NULL,                             -- the fake credentials handed out / used
  method      VARCHAR(10)  NOT NULL,
  path        VARCHAR(300) NOT NULL,
  host        VARCHAR(120) NULL,
  ip          VARCHAR(64)  NOT NULL,
  user_agent  VARCHAR(300) NULL,
  detail      JSON         NULL,
  KEY ix_sec_created (created_at),
  KEY ix_sec_ip (ip, created_at),
  KEY ix_sec_token (token_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Events reported by the separate honeypot server (server/honeypotIngest.ts).
ALTER TABLE security_events MODIFY kind ENUM('bait','tripwire','honeypot','attack') NOT NULL;
