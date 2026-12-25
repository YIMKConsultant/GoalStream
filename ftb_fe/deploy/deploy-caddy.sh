#!/usr/bin/env bash
# Installs deploy/Caddyfile + deploy/site.caddy on the VPS without breaking
# what is running. Run on the server, from the ftb_fe folder, as root:
#
#   cd /path/to/ftb_fe && npm ci && npm run build      # the website build first
#   sudo bash deploy/deploy-caddy.sh                    # checks only, changes nothing
#   sudo bash deploy/deploy-caddy.sh --apply            # install, reload, test, roll back on failure
#
# Options:
#   --dist DIR        website build folder        (default: ./dist next to this script's ftb_fe)
#   --api-port N      port the API listens on — NOT the website's 5173
#                     (default: PORT from ../ftb_be/.env or ../ftbbe/.env, else 3000)
#   --caddy-dir DIR   where Caddy's config lives  (default: /etc/caddy)
#   --rollback        put the last backed-up config back and reload
#
# What it guarantees:
#   1. Nothing changes unless every check passes: Caddy is installed, the
#      build is a production build that talks to https://api.goalstream.pro,
#      the API answers on 127.0.0.1:<port>, and Caddy validates the new config.
#   2. The running config is backed up first (<caddy-dir>/backup/).
#   3. The reload is graceful (no dropped connections); Caddy keeps the old
#      config if the new one cannot load.
#   4. After the reload the script tests the website, the API, the live socket
#      and www through this server's own Caddy. If the website or the API
#      fails, the backup goes back automatically.
#   5. The installed files hold the real folder and port (no environment
#      variables), so a reboot or `systemctl restart caddy` gives the same result.
#
# It does not stop any other process. After a successful switch, the old
# website process (e.g. a `vite` dev server on port 5173) is no longer used
# and can be stopped; it is shown at the end.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FE="$(cd "$HERE/.." && pwd)"
DIST="$FE/dist"
CADDY_DIR=/etc/caddy
API_PORT=""
APPLY=0
ROLLBACK=0
DOMAIN=goalstream.pro
API_DOMAIN=api.goalstream.pro

while [ $# -gt 0 ]; do
  case "$1" in
    --dist) DIST="$(cd "$2" && pwd)"; shift 2 ;;
    --api-port) API_PORT="$2"; shift 2 ;;
    --caddy-dir) CADDY_DIR="$2"; shift 2 ;;
    --apply) APPLY=1; shift ;;
    --rollback) ROLLBACK=1; shift ;;
    *) echo "Unknown option: $1"; exit 2 ;;
  esac
done

ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗ %s\033[0m\n' "$*"; exit 1; }

reload_caddy() {
  if systemctl is-active --quiet caddy 2>/dev/null; then
    systemctl reload caddy
  else
    caddy reload --config "$CADDY_DIR/Caddyfile" --adapter caddyfile
  fi
}

BACKUP_DIR="$CADDY_DIR/backup"

# Site addresses of a Caddyfile: top-level lines that open a block, minus the
# global options block "{" and snippets "(name)". One address per line.
sites_of() {
  grep -E '^[^[:space:]#({][^{]*\{[[:space:]]*$' "$1" | sed 's/{.*//' | tr ', ' '\n\n' | sed '/^$/d' | sort -u
}

if [ "$ROLLBACK" = 1 ]; then
  last="$(ls -1t "$BACKUP_DIR"/Caddyfile.* 2>/dev/null | head -1 || true)"
  [ -n "$last" ] || fail "No backup found in $BACKUP_DIR"
  stamp="${last##*/Caddyfile.}"
  cp "$last" "$CADDY_DIR/Caddyfile"
  if [ -f "$BACKUP_DIR/site.caddy.$stamp" ]; then cp "$BACKUP_DIR/site.caddy.$stamp" "$CADDY_DIR/site.caddy"; else rm -f "$CADDY_DIR/site.caddy"; fi
  reload_caddy && ok "Restored the config from $stamp and reloaded Caddy"
  exit 0
fi

echo "GoalStream — Caddy deployment ($([ "$APPLY" = 1 ] && echo 'APPLY' || echo 'check only'))"
echo

# ── 1. Checks — nothing changes if one fails ─────────────────────────────────
echo "1. Checks"
command -v caddy >/dev/null || fail "caddy is not installed or not on PATH"
ok "caddy $(caddy version | awk '{print $1}')"
[ "$(id -u)" = 0 ] || [ "$APPLY" = 0 ] || fail "Run with sudo to apply"

if [ -z "$API_PORT" ]; then
  # The API folder is ftb_be locally and ftbbe on the server (its repo name).
  API_PORT="$(cat "$FE/../ftb_be/.env" "$FE/../ftbbe/.env" 2>/dev/null | grep -E '^PORT=' | tail -1 | cut -d= -f2 | tr -d ' "\r' || true)"
  API_PORT="${API_PORT:-3000}"
fi
[[ "$API_PORT" =~ ^[0-9]+$ ]] || fail "API port '$API_PORT' is not a number"

for f in index.html spa.html 404.html sw.js manifest.webmanifest robots.txt sitemap.xml; do
  [ -f "$DIST/$f" ] || fail "$DIST/$f is missing — run: npm ci && npm run build"
done
ok "website build found: $DIST"
grep -q '/@vite/client\|/src/main.tsx' "$DIST/index.html" && fail "$DIST/index.html is a dev-server page, not a production build"
if grep -rqs "localhost:3000\|127.0.0.1:3000" "$DIST/assets"; then
  fail "the build points at a local API — set VITE_API_URL=https://$API_DOMAIN in ftb_fe/.env and rebuild"
fi
grep -rqs "$API_DOMAIN" "$DIST/assets" || fail "the build does not use https://$API_DOMAIN — set VITE_API_URL and rebuild"
grep -q "const BUILD = '__BUILD__'" "$DIST/sw.js" && fail "dist/sw.js was not stamped — run the full 'npm run build' (vite build + prerender)"
ok "production build that talks to $API_DOMAIN"

if id caddy >/dev/null 2>&1; then
  su -s /bin/sh caddy -c "test -r '$DIST/index.html'" 2>/dev/null || fail "the caddy user cannot read $DIST (fix with: chmod -R o+rX on the folders up to dist)"
  ok "the caddy user can read the build"
fi

# The GoalStream API answers /api/status with JSON. A website dev server
# (vite on 5173) also answers any path with 200, but with an HTML page — so
# the body is checked too, or the wrong port would pass and break the API.
api_body="$(curl -s -m 5 "http://127.0.0.1:$API_PORT/api/status" || true)"
case "$api_body" in
  \{*) ok "API answers on 127.0.0.1:$API_PORT" ;;
  "")  fail "nothing answers on 127.0.0.1:$API_PORT — start the API (ftbbe) first, or pass its port: --api-port <PORT from the API's .env>" ;;
  *)   fail "port $API_PORT is not the GoalStream API (it answered with a web page — is it the website's dev server?). Pass the API's port, usually 3000: --api-port 3000" ;;
esac
health="$(curl -s -m 5 "http://127.0.0.1:$API_PORT/api/health" || true)"
case "$health" in
  *'"ok":true'*) ok "API 1.1.0 or later (/api/health)" ;;
  *) warn "/api/health missing — the API is an older version (works; deploy ftbbe too)" ;;
esac

# Render the real folder and port into the files (no runtime env needed).
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
sed "s#{\$GOALSTREAM_API_PORT:3000}#$API_PORT#" "$HERE/Caddyfile" > "$STAGE/Caddyfile"
sed "s#{\$GOALSTREAM_DIST:/srv/goalstream/ftb_fe/dist}#$DIST#" "$HERE/site.caddy" > "$STAGE/site.caddy"
cp "$HERE/cloudflare-ips.caddy" "$STAGE/cloudflare-ips.caddy"
grep -q '{\$GOALSTREAM' "$STAGE/Caddyfile" "$STAGE/site.caddy" && fail "could not fill in the folder/port placeholders"
caddy validate --config "$STAGE/Caddyfile" --adapter caddyfile >/dev/null 2>"$STAGE/validate.log" || { cat "$STAGE/validate.log"; fail "caddy validate failed — nothing was changed"; }
ok "new config validates"

if [ -f "$CADDY_DIR/Caddyfile" ]; then
  echo
  echo "   Sites in the RUNNING config:  $(sites_of "$CADDY_DIR/Caddyfile" | xargs)"
  echo "   Sites in the NEW config:      $(sites_of "$STAGE/Caddyfile" | xargs)"
  missing=""
  for site in $(sites_of "$CADDY_DIR/Caddyfile"); do
    sites_of "$STAGE/Caddyfile" | grep -qxF "$site" || missing="$missing $site"
  done
  if [ -n "$missing" ]; then
    fail "the running config serves site(s) the new one does not:$missing — add them to deploy/Caddyfile first (nothing was changed)"
  fi
  ok "every site in the running config is kept"
fi

if [ "$APPLY" = 0 ]; then
  echo
  echo "All checks passed. Nothing was changed. Run again with --apply to install."
  exit 0
fi

# ── 2. Backup and install ────────────────────────────────────────────────────
echo; echo "2. Install"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
[ -f "$CADDY_DIR/Caddyfile" ] && cp "$CADDY_DIR/Caddyfile" "$BACKUP_DIR/Caddyfile.$STAMP"
[ -f "$CADDY_DIR/site.caddy" ] && cp "$CADDY_DIR/site.caddy" "$BACKUP_DIR/site.caddy.$STAMP"
ok "running config backed up to $BACKUP_DIR (*.$STAMP)"

# Moving Caddy's admin API from localhost:2019 to its private socket can't be
# done with a reload (reload talks to the admin address of the NEW config,
# which doesn't exist yet), so that one switch — and a rollback across it —
# restarts Caddy instead: a second or two of downtime, once.
ADMIN_SWITCH=0
grep -q 'admin unix//run/caddy/admin.sock' "$CADDY_DIR/Caddyfile" 2>/dev/null || ADMIN_SWITCH=1
apply_caddy() { if [ $ADMIN_SWITCH = 1 ]; then systemctl restart caddy; else reload_caddy; fi; }

restore() {
  warn "rolling back to the backup…"
  if [ -f "$BACKUP_DIR/Caddyfile.$STAMP" ]; then cp "$BACKUP_DIR/Caddyfile.$STAMP" "$CADDY_DIR/Caddyfile"; fi
  if [ -f "$BACKUP_DIR/site.caddy.$STAMP" ]; then cp "$BACKUP_DIR/site.caddy.$STAMP" "$CADDY_DIR/site.caddy"; else rm -f "$CADDY_DIR/site.caddy"; fi
  apply_caddy && ok "previous config restored — the site is as it was" || warn "reload after rollback failed: check 'journalctl -u caddy'"
  exit 1
}

# The private folder for the admin socket: created by systemd for Caddy, mode 0700.
mkdir -p /etc/systemd/system/caddy.service.d
cat > /etc/systemd/system/caddy.service.d/goalstream-admin.conf <<'UNIT'
[Service]
RuntimeDirectory=caddy
RuntimeDirectoryMode=0700
UNIT
systemctl daemon-reload

install -m 0644 "$STAGE/Caddyfile" "$CADDY_DIR/Caddyfile"
install -m 0644 "$STAGE/site.caddy" "$CADDY_DIR/site.caddy"
install -m 0644 "$HERE/cloudflare-ips.caddy" "$CADDY_DIR/cloudflare-ips.caddy"
apply_caddy || restore
[ $ADMIN_SWITCH = 1 ] && ok "Caddy restarted (admin API moved to its private socket)" || ok "Caddy reloaded (graceful, no downtime)"

# ── 3. Test through this server's Caddy, roll back on failure ────────────────
echo; echo "3. Live checks"
check() { # name url expect_code [must_contain]
  local code body
  for _ in 1 2 3 4 5 6; do
    code="$(curl -s -m 10 -o "$STAGE/body" -w '%{http_code}' --resolve "$(echo "$2" | cut -d/ -f3):443:127.0.0.1" "$2" || true)"
    if [ "$code" = "$3" ] && { [ -z "${4:-}" ] || grep -q "$4" "$STAGE/body"; }; then ok "$1 → $code"; return 0; fi
    sleep 5
  done
  echo "  ✗ $1 → got '$code', expected $3"; return 1
}
check "website https://$DOMAIN/"            "https://$DOMAIN/"                 200 "manifest.webmanifest" || restore
if grep -q '/@vite/client' "$STAGE/body"; then echo "  ✗ the website is still the dev server"; restore; fi
check "website page /privacy"                "https://$DOMAIN/privacy"          200 "Privacy Policy"        || restore
check "website 404 page"                     "https://$DOMAIN/no-such-page"     404                         || restore
check "API https://$API_DOMAIN/api/status"   "https://$API_DOMAIN/api/status"   200 '"serverTime"'          || restore
check "live feed socket"                     "https://$API_DOMAIN/socket.io/?EIO=4&transport=polling" 200 '"sid"' || restore
if check "www → $DOMAIN redirect" "https://www.$DOMAIN/" 301; then :; else
  warn "www.$DOMAIN is not redirecting yet (its certificate may still be issuing). The main site and API are fine; re-test in a few minutes."
fi
hdr="$(curl -s -m 10 -D - -o /dev/null --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/")"
echo "$hdr" | grep -qi '^content-security-policy' && ok "security headers are live" || warn "security headers not seen — check site.caddy"

echo
echo "Done. Backup: $BACKUP_DIR/Caddyfile.$STAMP  (undo any time: sudo bash deploy/deploy-caddy.sh --rollback)"
old="$(ss -ltnp 2>/dev/null | grep -E ':(5173|4173)\b' || true)"
if [ -n "$old" ]; then
  echo
  echo "The old website process is still listening but is no longer used by Caddy:"
  echo "$old"
  echo "Stop it when you are happy with the new site (e.g. 'pm2 stop <name>' or kill the vite process)."
fi
