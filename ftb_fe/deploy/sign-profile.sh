#!/usr/bin/env bash
# Signs the iPhone Home Screen profile (dist/goalstream.mobileconfig) with the
# site's TLS certificate, so iOS shows "Verified" instead of "Not Verified".
# Run after every website build, as root:
#
#   sudo bash deploy/sign-profile.sh
#
# Only openssl runs as root — no node, no npm, nothing from node_modules —
# because the TLS private key must stay readable by root (Caddy) alone. The
# app user builds the unsigned profile (deploy/update.sh); this only signs it.
#
# Options: --cert FILE --key FILE  (default: Caddy's certificate for goalstream.pro)
set -euo pipefail
cd "$(dirname "$0")/.."

DOMAIN="${DOMAIN:-goalstream.pro}"
CADDY_CERTS="/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/$DOMAIN"
CERT="$CADDY_CERTS/$DOMAIN.crt"
KEY="$CADDY_CERTS/$DOMAIN.key"
while [ $# -gt 0 ]; do
  case "$1" in
    --cert) CERT="$2"; shift 2 ;;
    --key) KEY="$2"; shift 2 ;;
    *) echo "Unknown option: $1"; exit 2 ;;
  esac
done

[ "$(id -u)" = 0 ] || { echo "✗ Run with sudo (the TLS key is root-only)."; exit 1; }
PROFILE="dist/goalstream.mobileconfig"
[ -f "$PROFILE" ] || { echo "✗ $PROFILE not found — build the site first (bash deploy/update.sh as the app user)."; exit 1; }
[ -f "$CERT" ] && [ -f "$KEY" ] || { echo "✗ Certificate or key not found: $CERT / $KEY"; exit 1; }

# Already signed (DER starts with 0x30)? Then nothing to do.
if [ "$(head -c 1 "$PROFILE" | od -An -tx1 | tr -d ' ')" = "30" ]; then
  echo "✓ $PROFILE is already signed."
  exit 0
fi
head -c 5 "$PROFILE" | grep -q '<?xml' || { echo "✗ $PROFILE is neither a plain profile nor a signed one — not touching it."; exit 1; }

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
openssl smime -sign -nodetach -binary -outform der -signer "$CERT" -inkey "$KEY" -certfile "$CERT" -in "$PROFILE" -out "$TMP"
openssl smime -verify -noverify -inform der -in "$TMP" -out /dev/null 2>/dev/null || { echo "✗ The signed file did not verify — not installed."; exit 1; }
# Keep the original file's owner, so the next build can replace it.
cat "$TMP" > "$PROFILE"
chmod a+r "$PROFILE"
echo "✓ Signed $PROFILE with the certificate for $DOMAIN."
