#!/usr/bin/env bash
# Installs the GoalStream honeypot on its OWN fresh Ubuntu server — never on
# the real GoalStream server. No Docker. See README.md.
#
#   sudo bash install.sh                 # checks and shows the plan, changes nothing
#   sudo bash install.sh --apply         # step 1: everything except the fake SSH on port 22
#   sudo bash install.sh --ssh-trap      # step 2: port 22 → Cowrie (only after you've logged in on ADMIN_SSH_PORT)
#
# Settings (environment):
#   HONEYPOT_API      https://api.goalstream.pro/api/honeypot   (required)
#   HONEYPOT_SECRET   the same value as HONEYPOT_SECRET in the API's settings (required)
#   HONEYPOT_NAME     a label for this honeypot in the console (default: hostname)
#   HONEYPOT_PROFILE  web (default) | dev | windows | all — which services a believable box of that kind has (README)
#   ADMIN_SSH_PORT    your real SSH port after the move (default 22222)
#   COWRIE_REF        Cowrie git tag/branch (default: the repository's default branch)
#
# Safety, enforced by the kernel (iptables owner match) — not by trusting the software:
#   - Cowrie (user "cowrie") cannot open ANY outgoing connection: attackers'
#     wget/curl inside the fake SSH go nowhere, and it can't attack others.
#   - The honeypot (user "honeypot") can open outgoing connections only to the
#     GoalStream API (port 443) and DNS.
#   - Neither runs as root; low ports reach them through iptables redirects.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MODE="${1:-check}"
ADMIN_SSH_PORT="${ADMIN_SSH_PORT:-22222}"
OPT=/opt/goalstream-honeypot
COWRIE=/opt/cowrie
ENVFILE=/etc/goalstream-honeypot.env
REDIRECTS="80:8080 23:2323 21:2121 25:2525 445:4445"

ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
todo() { printf '  \033[33m→\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗ %s\033[0m\n' "$*"; exit 1; }
apply() { [ "$MODE" = --apply ]; }

echo "GoalStream honeypot — install ($MODE)"
[ "$(id -u)" = 0 ] || fail "Run with sudo."
grep -qi ubuntu /etc/os-release || echo "  ! Not Ubuntu — written for Ubuntu 22.04+; check each step."
if [ -d /srv/goalstream ] || [ -f /etc/systemd/system/goalstream-api.service ] || [ -d /var/vmail ]; then
  fail "This looks like the REAL GoalStream or mail server. The honeypot must run on its own separate server."
fi

# ── Step 2: hand port 22 to Cowrie ───────────────────────────────────────────
if [ "$MODE" = --ssh-trap ]; then
  ss -ltn | grep -q ":$ADMIN_SSH_PORT " || fail "sshd is not listening on $ADMIN_SSH_PORT — run step 1 first."
  echo "  Port 22 will go to the fake SSH. Your real SSH stays on port $ADMIN_SSH_PORT."
  read -r -p "  Have you logged in on port $ADMIN_SSH_PORT in another window just now? (yes/no) " answer
  [ "$answer" = yes ] || fail "Log in with: ssh -p $ADMIN_SSH_PORT <user>@<this server> — then run this again."
  for t in iptables ip6tables; do
    $t -t nat -C PREROUTING -p tcp --dport 22 -j REDIRECT --to-ports 2222 2>/dev/null \
      || $t -t nat -A PREROUTING -p tcp --dport 22 -j REDIRECT --to-ports 2222
  done
  netfilter-persistent save >/dev/null
  ok "port 22 → Cowrie (2222). Attackers now meet the fake SSH; you use port $ADMIN_SSH_PORT."
  exit 0
fi

# ── Checks ───────────────────────────────────────────────────────────────────
[ -n "${HONEYPOT_API:-}" ] || fail "Set HONEYPOT_API (e.g. https://api.goalstream.pro/api/honeypot)."
[ -n "${HONEYPOT_SECRET:-}" ] && [ ${#HONEYPOT_SECRET} -ge 32 ] || fail "Set HONEYPOT_SECRET (32+ characters, same as in the API's settings). Make one: openssl rand -hex 32"
API_HOST="$(printf '%s' "$HONEYPOT_API" | sed -E 's#^[a-z]+://([^/:]+).*#\1#')"
API_IPS="$(getent ahostsv4 "$API_HOST" | awk '{print $1}' | sort -u | tr '\n' ' ')"
[ -n "$API_IPS" ] || fail "Can't resolve $API_HOST."
ok "API $API_HOST ($API_IPS)"
# Behind Cloudflare the API's addresses can change at any time, so the cage
# also allows Cloudflare's published ranges (port 443 only).
fetch() { curl -fsS --max-time 20 "$1" 2>/dev/null; echo; }
CF4="$(fetch https://www.cloudflare.com/ips-v4/ | tr -d '\r' | grep -E '^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$' | tr '\n' ' ' || true)"
CF6="$(fetch https://www.cloudflare.com/ips-v6/ | tr -d '\r' | grep -E '^[0-9a-fA-F:]+::?[0-9a-fA-F:]*/[0-9]{1,3}$' | tr '\n' ' ' || true)"
[ -n "$CF4" ] && ok "Cloudflare ranges loaded for the cage" || echo "  ! Could not load Cloudflare's ranges — if the API is behind Cloudflare, re-run later"
KEYS=0
for f in /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys; do [ -s "$f" ] && KEYS=1; done
[ $KEYS = 1 ] || fail "No SSH key is set up for any user. Add yours first — this install turns SSH password logins off."

todo "apt: nodejs python3-venv git iptables-persistent"
if apply; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq nodejs python3-venv python3-dev git iptables-persistent libssl-dev libffi-dev build-essential >/dev/null
fi
if command -v node >/dev/null; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  [ "$NODE_MAJOR" -ge 18 ] || fail "Node $NODE_MAJOR is too old (18+ needed)."
  ok "node $(node --version)"
fi

# ── Real SSH → ADMIN_SSH_PORT, keys only ─────────────────────────────────────
todo "real SSH on port $ADMIN_SSH_PORT (and 22 for now), keys only, no root password"
if apply; then
  cat > /etc/ssh/sshd_config.d/10-goalstream-honeypot.conf <<EOF
# GoalStream honeypot: the real SSH. Port 22 is handed to the fake SSH (Cowrie) later.
Port 22
Port $ADMIN_SSH_PORT
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
  sshd -t || fail "sshd config check failed"
  systemctl reload ssh 2>/dev/null || systemctl reload sshd
  ok "sshd also listens on $ADMIN_SSH_PORT"
fi

# ── Users ────────────────────────────────────────────────────────────────────
for u in honeypot cowrie; do
  if id "$u" >/dev/null 2>&1; then ok "user $u exists"; else
    todo "create system user $u (no login, no sudo)"
    apply && useradd --system --shell /usr/sbin/nologin --home-dir "/var/lib/$u" --create-home "$u"
  fi
done
apply && usermod -aG cowrie honeypot   # to read Cowrie's JSON log

# ── The honeypot program ─────────────────────────────────────────────────────
todo "install honeypot.mjs into $OPT and settings into $ENVFILE"
if apply; then
  install -d -o root -g root -m 755 "$OPT"
  install -o root -g root -m 644 "$HERE/honeypot.mjs" "$OPT/honeypot.mjs"
  install -d -o honeypot -g honeypot -m 750 /var/log/goalstream-honeypot
  umask 077
  cat > "$ENVFILE" <<EOF
HONEYPOT_API=$HONEYPOT_API
HONEYPOT_SECRET=$HONEYPOT_SECRET
HONEYPOT_NAME=${HONEYPOT_NAME:-$(hostname)}
HONEYPOT_PROFILE=${HONEYPOT_PROFILE:-web}
HONEYPOT_LOG_DIR=/var/log/goalstream-honeypot
COWRIE_JSON_LOG=$COWRIE/var/log/cowrie/cowrie.json
EOF
  chown root:honeypot "$ENVFILE" && chmod 640 "$ENVFILE"
  umask 022
fi

# ── Cowrie (fake SSH) ────────────────────────────────────────────────────────
todo "Cowrie into $COWRIE (git, Python venv), SSH on 2222, its telnet off (honeypot.mjs has one)"
if apply; then
  if [ ! -d "$COWRIE/.git" ]; then
    git clone -q --depth 1 ${COWRIE_REF:+--branch "$COWRIE_REF"} https://github.com/cowrie/cowrie "$COWRIE"
  fi
  chown -R cowrie:cowrie "$COWRIE"
  runuser -u cowrie -- python3 -m venv "$COWRIE/cowrie-env"
  runuser -u cowrie -- "$COWRIE/cowrie-env/bin/pip" install -q --upgrade pip
  runuser -u cowrie -- "$COWRIE/cowrie-env/bin/pip" install -q -r "$COWRIE/requirements.txt"
  [ -f "$COWRIE/pyproject.toml" ] && runuser -u cowrie -- "$COWRIE/cowrie-env/bin/pip" install -q -e "$COWRIE"
  runuser -u cowrie -- tee "$COWRIE/etc/cowrie.cfg" >/dev/null <<'EOF'
[honeypot]
hostname = srv-db02
# Downloads attackers start (wget/curl) can't happen: the kernel cage below
# blocks every outgoing connection of the cowrie user. Cowrie records the URL.

# Same story as every other service: Ubuntu 22.04 (OpenSSH 8.9p1, kernel 5.15).
[shell]
arch = linux-x64-lsb
kernel_version = 5.15.0-119-generic
kernel_build_string = #129-Ubuntu SMP Fri Aug 2 19:25:20 UTC 2024
hardware_platform = x86_64
operating_system = GNU/Linux

[ssh]
listen_endpoints = tcp:2222:interface=0.0.0.0
version = SSH-2.0-OpenSSH_8.9p1 Ubuntu-3ubuntu0.10

[telnet]
enabled = false

[output_jsonlog]
enabled = true
logfile = ${honeypot:log_path}/cowrie.json
EOF
  install -d -o cowrie -g cowrie -m 750 "$COWRIE/var/log/cowrie"
  ok "Cowrie installed"
fi

# ── Kernel rules: redirects and the egress cage ──────────────────────────────
todo "redirect low ports ($REDIRECTS) to the unprivileged listeners"
todo "cage: user cowrie → no outgoing connections; user honeypot → only $API_IPS:443 and DNS"
if apply; then
  for t in iptables ip6tables; do
    for pair in $REDIRECTS; do
      from="${pair%%:*}"; to="${pair##*:}"
      $t -t nat -C PREROUTING -p tcp --dport "$from" -j REDIRECT --to-ports "$to" 2>/dev/null \
        || $t -t nat -A PREROUTING -p tcp --dport "$from" -j REDIRECT --to-ports "$to"
    done
    # One chain for the cage, rebuilt each run.
    $t -N HONEYPOT_CAGE 2>/dev/null || $t -F HONEYPOT_CAGE
    $t -C OUTPUT -j HONEYPOT_CAGE 2>/dev/null || $t -I OUTPUT 1 -j HONEYPOT_CAGE
    $t -A HONEYPOT_CAGE -o lo -j RETURN
    $t -A HONEYPOT_CAGE -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    $t -A HONEYPOT_CAGE -m owner --uid-owner cowrie -j REJECT
    $t -A HONEYPOT_CAGE -m owner --uid-owner honeypot -p udp --dport 53 -j RETURN
    $t -A HONEYPOT_CAGE -m owner --uid-owner honeypot -p tcp --dport 53 -j RETURN
    if [ "$t" = iptables ]; then
      for ip in $API_IPS $CF4; do $t -A HONEYPOT_CAGE -m owner --uid-owner honeypot -p tcp -d "$ip" --dport 443 -j RETURN; done
    else
      for ip in $CF6; do $t -A HONEYPOT_CAGE -m owner --uid-owner honeypot -p tcp -d "$ip" --dport 443 -j RETURN; done
    fi
    $t -A HONEYPOT_CAGE -m owner --uid-owner honeypot -j REJECT
  done
  netfilter-persistent save >/dev/null
  ok "redirects and cage saved (survive reboots)"
fi

# ── Services ─────────────────────────────────────────────────────────────────
todo "systemd: goalstream-honeypot.service, cowrie.service"
if apply; then
  sed "s#/usr/bin/node#$(command -v node)#" "$HERE/goalstream-honeypot.service" > /etc/systemd/system/goalstream-honeypot.service
  install -m 644 "$HERE/cowrie.service" /etc/systemd/system/cowrie.service
  systemctl daemon-reload
  systemctl enable --now cowrie goalstream-honeypot
  sleep 3
  systemctl is-active --quiet goalstream-honeypot && ok "goalstream-honeypot running" || fail "goalstream-honeypot failed: journalctl -u goalstream-honeypot -n 50"
  systemctl is-active --quiet cowrie && ok "cowrie running" || fail "cowrie failed: journalctl -u cowrie -n 50"
  # Proof the cage works: the honeypot user can't reach anything but the API.
  if runuser -u cowrie -- timeout 5 bash -c 'exec 3<>/dev/tcp/1.1.1.1/80' 2>/dev/null; then
    fail "the cage is NOT working — cowrie could open a connection. Stop the services and check iptables."
  else
    ok "cage verified: cowrie can't connect out"
  fi
fi

echo
if apply; then
  echo "Step 1 done. In ANOTHER window, check you can log in: ssh -p $ADMIN_SSH_PORT <user>@<this server>"
  echo "Then hand port 22 to the fake SSH: sudo bash install.sh --ssh-trap"
else
  echo "Nothing changed. Run again with --apply."
fi
