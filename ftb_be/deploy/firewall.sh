#!/usr/bin/env bash
# Turns on the firewall (UFW) — it was OFF in the Dec 2026 incident, which left
# the Vite dev servers and the API ports open to the internet.
#
#   sudo bash deploy/firewall.sh            # shows the rules, changes nothing
#   sudo bash deploy/firewall.sh --apply    # applies them
#   sudo bash deploy/firewall.sh --apply --cloudflare-only
#       web ports (80/443) only from Cloudflare's addresses: with the DNS
#       proxied through Cloudflare, nobody can skip it by using the server's IP.
#       Re-run monthly (Cloudflare's list changes rarely). SSH and mail stay
#       open to everyone — mail can't go through Cloudflare.
#
# Incoming: only SSH (rate-limited), HTTP/HTTPS for Caddy, and the mail ports
# (this server also runs Postfix/Dovecot). Everything else — 3000, 5173,
# 9339, 9988, 8899, MySQL 3306 — is closed from outside.
# Both directions: the attacker servers from the incident report are blocked.
#
# SSH is allowed FIRST, on the port sshd really uses, so applying this over an
# SSH session can't lock you out. Keep a second session open anyway.
set -euo pipefail
APPLY=0
CF_ONLY=0
for a in "$@"; do
  case "$a" in
    --apply) APPLY=1 ;;
    --cloudflare-only) CF_ONLY=1 ;;
    *) echo "Unknown option: $a"; exit 2 ;;
  esac
done
[ "$(id -u)" = 0 ] || { echo "✗ Run with sudo."; exit 1; }
command -v ufw >/dev/null || { echo "✗ ufw is not installed: apt install ufw"; exit 1; }

SSH_PORT="$(sshd -T 2>/dev/null | awk '/^port /{print $2; exit}')"
SSH_PORT="${SSH_PORT:-22}"
ATTACKERS="157.245.86.121 161.97.88.80 104.245.106.171 103.60.12.150"

RULES=(
  "limit ${SSH_PORT}/tcp comment ssh"
  "allow 25/tcp comment smtp"
  "allow 465/tcp comment smtps"
  "allow 587/tcp comment submission"
  "allow 993/tcp comment imaps"
)

WEB=()
if [ $CF_ONLY = 1 ]; then
  fetch() { curl -fsS --max-time 20 "$1"; echo; }   # the lists have no final newline
  CF="$( { fetch https://www.cloudflare.com/ips-v4/; fetch https://www.cloudflare.com/ips-v6/; } | tr -d '\r' | sed '/^$/d')"
  n=0
  for r in $CF; do
    printf '%s' "$r" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$|^[0-9a-fA-F:]+::?[0-9a-fA-F:]*/[0-9]{1,3}$' \
      || { echo "✗ Unexpected entry from Cloudflare: '$r' — nothing changed."; exit 1; }
    WEB+=("allow proto tcp from $r to any port 80,443 comment cloudflare" "allow proto udp from $r to any port 443 comment cloudflare")
    n=$((n + 1))
  done
  [ $n -ge 10 ] || { echo "✗ Only $n Cloudflare ranges downloaded — nothing changed."; exit 1; }
else
  WEB=("allow 80/tcp comment http" "allow 443/tcp comment https" "allow 443/udp comment http3")
fi
RULES=("${RULES[@]}" "${WEB[@]}")

echo "Firewall ($([ $APPLY = 1 ] && echo APPLY || echo 'check only')) — SSH on port $SSH_PORT$([ $CF_ONLY = 1 ] && echo ', web ports from Cloudflare only')"
echo "  default: deny incoming, allow outgoing"
for r in "${RULES[@]}"; do echo "  ufw $r"; done
for ip in $ATTACKERS; do echo "  ufw deny from $ip   +   ufw deny out to $ip"; done

if [ $APPLY = 0 ]; then
  echo
  echo "Nothing changed. Run again with --apply."
  exit 0
fi

ufw --force reset >/dev/null
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
for r in "${RULES[@]}"; do ufw $r >/dev/null; done
for ip in $ATTACKERS; do
  ufw insert 1 deny from "$ip" comment 'incident 2026-12' >/dev/null
  ufw insert 1 deny out to "$ip" comment 'incident 2026-12' >/dev/null
done
ufw logging low >/dev/null
ufw --force enable >/dev/null
ufw status verbose
echo
echo "✓ Firewall on. Check from another machine that only the ports above answer."
