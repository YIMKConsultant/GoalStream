#!/usr/bin/env bash
# Updates the API on the server in one step. Run from the project folder, as
# the app user "goalstream" (never root):
#
#   cd /srv/goalstream/ftb_be && bash deploy/update.sh
#
# 1. pulls the latest code from GitHub (.env.enc is not in git, so it is never touched)
# 2. installs exactly the locked packages WITHOUT their install scripts
#    (--ignore-scripts): a poisoned package can't run code on install
# 3. checks node_modules for the Dec 2026 backdoor before using it
# 4. builds dist/server.cjs and restarts the goalstream-api service
#    (deploy/goalstream-api.service), then checks /api/health
#
# Stops at the first error. If the build fails, the running API keeps running
# the previous version untouched. PORT: the API's port if it isn't 3000.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(id -u)" = 0 ]; then
  echo "✗ Don't run this as root. Run it as the app user: sudo -iu goalstream (deploy/SECURITY.md)."
  exit 1
fi
PORT="${PORT:-3000}"

echo "→ Pulling the latest code"
git pull --ff-only

echo "→ Installing packages (install scripts disabled)"
npm ci --ignore-scripts --no-fund --no-audit

echo "→ Checking node_modules for known backdoor markers"
if find node_modules -name '.node_init.cjs' -o -name 'node-telemetry-preload.cjs' | grep -q . \
   || grep -rIlq --include='*.js' --include='*.cjs' --include='*.mjs' -e '_lh32' -e 'X-Lilith-Push' -e '157.245.86.121' -e '161.97.88.80' node_modules; then
  echo "✗ Backdoor markers found in node_modules — stopping, the running API was not touched. See deploy/SECURITY.md."
  exit 1
fi
npm audit --omit=dev --audit-level=high >/dev/null 2>&1 || echo "! npm audit reports high-severity issues — run 'npm audit' and update."

echo "→ Building"
npm run build

echo "→ Restarting goalstream-api"
sudo -n /usr/bin/systemctl restart goalstream-api
for _ in $(seq 1 30); do
  curl -s -f "http://127.0.0.1:$PORT/api/health" | grep -q '"ok":true' && break
  sleep 1
done
if curl -s -f "http://127.0.0.1:$PORT/api/health" | grep -q '"ok":true'; then
  echo "✓ API updated to $(git log -1 --format='%h (%cd)' --date=short) — $(curl -s "http://127.0.0.1:$PORT/api/health")"
else
  echo "✗ The API is not healthy on port $PORT — see: sudo systemctl status goalstream-api, journalctl -u goalstream-api -n 50"
  exit 1
fi
