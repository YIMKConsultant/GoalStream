#!/usr/bin/env bash
# Refreshes Cloudflare's edge address list used by Caddy (cloudflare-ips.caddy)
# and, with --firewall, by the firewall (only Cloudflare may reach 80/443).
#
#   bash deploy/update-cloudflare-ips.sh                  # rewrite deploy/cloudflare-ips.caddy
#   sudo bash deploy/update-cloudflare-ips.sh --install   # also copy it to /etc/caddy and reload Caddy
#
# Cloudflare changes the list rarely; a monthly cron job is plenty:
#   0 4 1 * *  cd /srv/goalstream/ftb_fe && bash deploy/update-cloudflare-ips.sh --install
#
# Every entry is checked to be an IPv4/IPv6 range before anything is written,
# so a bad download can never leave Caddy without a valid list.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/cloudflare-ips.caddy"
INSTALL=0
[ "${1:-}" = "--install" ] && INSTALL=1

fetch() { curl -fsS --max-time 20 "$1"; echo; }   # the lists have no final newline
ranges="$( { fetch https://www.cloudflare.com/ips-v4/; fetch https://www.cloudflare.com/ips-v6/; } | tr -d '\r' | sed '/^$/d')"

count=0
for r in $ranges; do
  if ! printf '%s' "$r" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$|^[0-9a-fA-F:]+::?[0-9a-fA-F:]*/[0-9]{1,3}$'; then
    echo "✗ Unexpected entry from Cloudflare: '$r' — nothing changed."; exit 1
  fi
  count=$((count + 1))
done
[ "$count" -ge 10 ] || { echo "✗ Only $count ranges downloaded — nothing changed."; exit 1; }

TMP="$(mktemp)"
{
  echo "# Cloudflare's edge addresses (https://www.cloudflare.com/ips/), fetched $(date -u +%Y-%m-%d)."
  echo "# Imported into the global \"servers\" options in deploy/Caddyfile: only"
  echo "# connections from these addresses may set the visitor's IP (CF-Connecting-IP)."
  echo "# Refresh with: bash deploy/update-cloudflare-ips.sh"
  echo "trusted_proxies static $(echo $ranges)"
} > "$TMP"
mv "$TMP" "$OUT"
chmod 644 "$OUT"
echo "✓ $count Cloudflare ranges written to $OUT"

if [ $INSTALL = 1 ]; then
  [ "$(id -u)" = 0 ] || { echo "✗ --install needs sudo"; exit 1; }
  install -m 0644 "$OUT" /etc/caddy/cloudflare-ips.caddy
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null && systemctl reload caddy && echo "✓ Caddy reloaded"
fi
