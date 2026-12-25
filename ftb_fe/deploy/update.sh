#!/usr/bin/env bash
# Updates the website on the server in one step. Run from the project folder,
# as the app user (never root):
#
#   cd /srv/goalstream/ftb_fe && bash deploy/update.sh
#
# 1. keeps this server's .env safe (copied aside, put back after the pull)
# 2. pulls the latest code from GitHub
# 3. installs exactly the locked packages, WITHOUT running their install
#    scripts (--ignore-scripts): a poisoned package can't run code on install
# 4. checks node_modules for the Dec 2026 backdoor before using it
# 5. builds the static site into dist/ — Caddy serves those files directly
#
# There is no website process any more: the site is plain files, so nothing
# like the Vite dev server (the Dec 2026 break-in) is ever exposed. See
# ../ftb_be/deploy/SECURITY.md.
#
# The iPhone profile is built unsigned; sign it after each build with
#   sudo bash deploy/sign-profile.sh
# (openssl only — no JavaScript runs as root).
#
# Stops at the first error; the live site keeps the previous dist/ until the
# new build has finished and passed its checks.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(id -u)" = 0 ]; then
  echo "✗ Don't run this as root. Run it as the app user (../ftb_be/deploy/SECURITY.md)."
  exit 1
fi

# The old setup served the site from a Vite dev server in pm2. Refuse to go on
# while one is still running — it is exactly what was broken into.
if command -v pm2 >/dev/null 2>&1 && pm2 jlist 2>/dev/null | grep -q '"name":"ftbfe"'; then
  echo "✗ The old pm2 process 'ftbfe' (Vite dev server) is still running. Stop it first:"
  echo "    pm2 delete ftbfe && pm2 save"
  exit 1
fi

BACKUP="$HOME/.ftbfe.env.backup"

echo "→ Saving this server's .env"
[ -f .env ] && cp .env "$BACKUP" && chmod 600 "$BACKUP"
git reset -q -- .env 2>/dev/null || true
git ls-files --error-unmatch .env >/dev/null 2>&1 && git checkout -- .env 2>/dev/null || true

echo "→ Pulling the latest code"
git pull --ff-only

echo "→ Restoring .env"
[ -f "$BACKUP" ] && cp "$BACKUP" .env && chmod 600 .env

echo "→ Installing packages (install scripts disabled)"
npm ci --ignore-scripts --no-fund --no-audit

echo "→ Checking node_modules for known backdoor markers"
if find node_modules -name '.node_init.cjs' -o -name 'node-telemetry-preload.cjs' | grep -q . \
   || grep -rIlq --include='*.js' --include='*.cjs' --include='*.mjs' -e '_lh32' -e 'X-Lilith-Push' -e '157.245.86.121' -e '161.97.88.80' node_modules; then
  echo "✗ Backdoor markers found in node_modules — stopping. Do not build; see ../ftb_be/deploy/SECURITY.md."
  exit 1
fi
npm audit --omit=dev --audit-level=high >/dev/null 2>&1 || echo "! npm audit reports high-severity issues — run 'npm audit' and update."

echo "→ Building into dist.new/"
rm -rf dist.new
npx vite build --outDir dist.new --emptyOutDir >/dev/null
# prerender and the iPhone profile write into dist/; point them at the new folder.
GOALSTREAM_DIST_OUT=dist.new node scripts/prerender.mjs
# Unsigned here: signing reads the TLS private key, which only root may read (deploy/sign-profile.sh).
WEB_CLIP_CERT= WEB_CLIP_KEY= GOALSTREAM_DIST_OUT=dist.new node scripts/web-clip.mjs

[ -f dist.new/index.html ] && [ -f dist.new/404.html ] || { echo "✗ The build is incomplete — the live site was not changed."; exit 1; }
if grep -rqs '/@vite/client\|/src/main.tsx' dist.new/index.html; then
  echo "✗ dist.new looks like a dev build — the live site was not changed."; exit 1
fi

echo "→ Switching the live site to the new build"
rm -rf dist.old
[ -d dist ] && mv dist dist.old
mv dist.new dist
chmod -R a+rX dist

echo "✓ Website updated to $(git log -1 --format='%h (%cd)' --date=short). Caddy serves $(pwd)/dist."
echo "  Next: sudo bash deploy/sign-profile.sh   (signs the iPhone profile)"
