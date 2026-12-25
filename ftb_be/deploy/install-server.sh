#!/usr/bin/env bash
# One-time setup on a FRESH server (after the rebuild in the incident report):
# runs the API as the unprivileged user "goalstream" under a locked-down
# systemd service, with its settings encrypted. See deploy/SECURITY.md.
#
#   sudo bash deploy/install-server.sh            # checks and shows the plan, changes nothing
#   sudo bash deploy/install-server.sh --apply    # does it
#   sudo PORT=9339 bash deploy/install-server.sh --apply   # if the API's PORT isn't 3000
#
# Expects the code at /srv/goalstream/ftb_be (git clone), built once
# (npm ci --ignore-scripts && npm run build, as the goalstream user), and a
# filled-in .env there (or an existing .env.enc + its key).
#
# What --apply does:
#   1. creates the system user "goalstream" (home /srv/goalstream, no sudo
#      except "systemctl restart goalstream-api", so deploys can restart it)
#   2. owner-only permissions on the code, data/, .cache/, backups/
#   3. encrypts .env into .env.enc with a new random key (run as goalstream,
#      not root), then stores that key with systemd-creds — bound to this
#      machine — and deletes the plain .env and the plain key
#   4. installs deploy/goalstream-api.service, stops the old pm2 "ftbbe",
#      starts the service and checks /api/health
#   5. installs the daily backup (goalstream-backup.service + .timer), which
#      opens the encrypted settings the same way the API does
set -euo pipefail

APP_USER=goalstream
BASE=/srv/goalstream
API="$BASE/ftb_be"
CRED=/etc/credstore.encrypted/goalstream-env-key
UNIT=/etc/systemd/system/goalstream-api.service
# The API's PORT from its settings (they are encrypted, so say it here if it isn't 3000).
PORT="${PORT:-3000}"
APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1

ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
todo() { printf '  \033[33m→\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗ %s\033[0m\n' "$*"; exit 1; }

echo "GoalStream API — server setup ($([ $APPLY = 1 ] && echo APPLY || echo 'check only'))"
[ "$(id -u)" = 0 ] || fail "Run with sudo."
command -v systemctl >/dev/null || fail "systemd is required."
command -v systemd-creds >/dev/null || fail "systemd-creds not found (systemd 250+ needed)."
NODE="$(command -v node || true)"; [ -n "$NODE" ] || fail "node is not installed."
[ -f "$API/package.json" ] || fail "No code at $API — clone the repository there first."
[ -f "$API/dist/server.cjs" ] || fail "No $API/dist/server.cjs — build first: (as $APP_USER) cd $API && npm ci --ignore-scripts && npm run build"
[ -f "$API/.env" ] || [ -f "$API/.env.enc" ] || fail "No $API/.env or .env.enc — create the settings first (cp .env.example .env)."
ok "node $($NODE --version) at $NODE, code at $API"

# ── 1. User ──────────────────────────────────────────────────────────────────
if id "$APP_USER" >/dev/null 2>&1; then ok "user $APP_USER exists"
else
  todo "create system user $APP_USER (home $BASE)"
  [ $APPLY = 1 ] && useradd --system --home-dir "$BASE" --shell /bin/bash "$APP_USER" && ok "user created"
fi
SUDOERS=/etc/sudoers.d/goalstream-api
todo "allow $APP_USER to run only: systemctl restart goalstream-api ($SUDOERS)"
if [ $APPLY = 1 ]; then
  echo "$APP_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart goalstream-api, /usr/bin/systemctl status goalstream-api" > "$SUDOERS"
  chmod 440 "$SUDOERS"
  visudo -cf "$SUDOERS" >/dev/null || { rm -f "$SUDOERS"; fail "sudoers check failed — removed"; }
fi

# ── 2. Permissions ───────────────────────────────────────────────────────────
todo "owner $APP_USER, no access for anyone else, on $BASE"
if [ $APPLY = 1 ]; then
  mkdir -p "$API/data" "$API/.cache" "$API/backups"
  chown -R "$APP_USER:$APP_USER" "$BASE"
  chmod 750 "$BASE"
  chmod 700 "$API/data" "$API/.cache" "$API/backups"
  # The website folder (ftb_fe/dist) must stay readable for Caddy.
  [ -d "$BASE/ftb_fe" ] && chmod 755 "$BASE" "$BASE/ftb_fe" && chmod -R a+rX "$BASE/ftb_fe/dist" 2>/dev/null || true
  ok "permissions set"
fi

# ── 3. Encrypted settings ────────────────────────────────────────────────────
if [ -f "$CRED" ] && [ -f "$API/.env.enc" ]; then
  ok "settings already encrypted ($API/.env.enc, key in $CRED)"
  [ -f "$API/.env" ] && todo "a plain $API/.env is still there — it is ignored; delete it: shred -u $API/.env"
elif [ -f "$API/.env" ]; then
  todo "encrypt $API/.env → .env.enc with a new key; store the key with systemd-creds in $CRED"
  if [ $APPLY = 1 ]; then
    mkdir -p "$(dirname "$CRED")" && chmod 700 "$(dirname "$CRED")"
    KEY="$(openssl rand -base64 32)"
    # Sealed by the app user, so no project JavaScript runs as root.
    runuser -u "$APP_USER" -- env ENV_KEY="$KEY" "$NODE" "$API/scripts/env.mjs" seal
    printf '%s' "$KEY" | systemd-creds encrypt --name=env_key - "$CRED"
    chmod 600 "$CRED"
    echo
    echo "  KEY (shown once — store it in your password manager; without it .env.enc can't be"
    echo "  opened on another machine, e.g. to move the server):"
    echo "    $KEY"
    echo
    unset KEY
    ok "settings encrypted; plain .env deleted"
  fi
else
  fail "$API/.env.enc exists but $CRED does not — store its key first: printf '%s' '<key>' | systemd-creds encrypt --name=env_key - $CRED"
fi

# ── 4. Service ───────────────────────────────────────────────────────────────
todo "install $UNIT (ExecStart → $NODE)"
if [ $APPLY = 1 ]; then
  sed "s#/usr/bin/node#$NODE#" "$API/deploy/goalstream-api.service" > "$UNIT"
  systemctl daemon-reload
  if command -v pm2 >/dev/null 2>&1 && pm2 jlist 2>/dev/null | grep -q '"name":"ftbbe"'; then
    pm2 delete ftbbe >/dev/null && pm2 save >/dev/null && ok "old pm2 process ftbbe (root) stopped"
  fi
  systemctl enable --now goalstream-api
  sed "s#/usr/bin/node#$NODE#" "$API/deploy/goalstream-backup.service" > /etc/systemd/system/goalstream-backup.service
  install -m 644 "$API/deploy/goalstream-backup.timer" /etc/systemd/system/goalstream-backup.timer
  systemctl daemon-reload
  systemctl enable --now goalstream-backup.timer
  ok "daily backup timer on (03:15) — set BACKUP_KEY in the settings, and copy backups/ off the server"
  for _ in $(seq 1 30); do curl -fs "http://127.0.0.1:$PORT/api/health" | grep -q '"ok":true' && break; sleep 1; done
  if curl -fs "http://127.0.0.1:$PORT/api/health" | grep -q '"ok":true'; then
    ok "goalstream-api is running as $APP_USER and healthy on 127.0.0.1:$PORT"
  else
    fail "the service did not become healthy — see: journalctl -u goalstream-api -n 50"
  fi
  systemd-analyze security goalstream-api 2>/dev/null | tail -1 || true
fi

echo
[ $APPLY = 1 ] && echo "Done. Next: sudo bash deploy/firewall.sh --apply" || echo "Nothing changed. Run again with --apply."
