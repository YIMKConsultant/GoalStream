# GoalStream server security runbook

Written after the Dec 2026 break-in on srv2091959 (see the incident report).
It covers rebuilding the server safely, encrypting the settings, and the trap.
Do the steps in order.

## What went wrong, and what now prevents it

| Weakness in Dec 2026 | Fix |
|---|---|
| The website was the **Vite dev server**, public, as root. Vite ≤ 6.4.5 has a critical advisory: *network-exposed dev server permits remote code execution*. | Vite updated to 6.4.6. Production serves **built files** through Caddy (`ftb_fe/deploy/update.sh`); no website process exists. The dev server now listens on 127.0.0.1 only, refuses the goalstream.pro domains, and refuses `.env` and key files. |
| Everything ran as **root**. | The API runs as the user `goalstream` under a locked-down systemd service (`goalstream-api.service`): read-only filesystem except its data folders, no privileges, can't see `/root` or `/home`. |
| **No firewall**: ports 5173, 9988, 9339 and 8899 were open. | `firewall.sh`: only SSH, web and mail ports. The API listens on 127.0.0.1 only, so it's closed even without the firewall. |
| `npm ci` ran package **install scripts** as root. | `npm ci --ignore-scripts` everywhere. Each deploy checks `node_modules` for the backdoor before building. |
| Secrets in **plain `.env` files**. | `.env.enc`, encrypted; its key is a systemd credential bound to this machine (below). |
| The backdoor loaded through `NODE_OPTIONS --require`. | The service clears `NODE_OPTIONS`, `LD_PRELOAD` and `BUN_OPTIONS`. |
| Package vulnerabilities (API: mysql2 SQL injection, socket.io/ws denial of service; website: Vite RCE, react-router). | All updated; `npm audit` reports 0. Each deploy warns on new high-severity advisories. |
| Unencrypted backups were possible. | `backup.mjs` refuses to run without `BACKUP_KEY`. |

## 1. Before anything: rotate every secret

Treat everything that was on the old server as stolen. The incident report lists the secrets; also:

- **The TLS certificate for goalstream.pro.** Its private key was readable by root, so get a new one and revoke the old one. With Caddy: stop it, delete `/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/goalstream.pro/`, start it again (it requests a new certificate), and revoke the old one at Let's Encrypt.
- Database passwords, `JWT_SECRET` (this signs everyone out), `SETTINGS_ENCRYPTION_KEY` / `data/settings.key` (then re-enter the RapidAPI key in Admin → Settings), RapidAPI, YouTube, SMTP and, for the other apps, Stripe and OpenAI keys.
- Root password. Turn off SSH password logins (§5).

## 2. Fresh server, non-root

Rebuild from a fresh image (the incident report's advice), then:

```bash
sudo mkdir -p /srv/goalstream && sudo useradd --system --home-dir /srv/goalstream --shell /bin/bash goalstream
sudo chown goalstream: /srv/goalstream
sudo -iu goalstream
git clone <api repo> /srv/goalstream/ftb_be
git clone <website repo> /srv/goalstream/ftb_fe
cd /srv/goalstream/ftb_be && npm ci --ignore-scripts && npm run build
cp .env.example .env && nano .env          # the NEW secrets from step 1; set BACKUP_KEY and ALERT_EMAIL
exit
cd /srv/goalstream/ftb_be
sudo bash deploy/install-server.sh          # check only
sudo bash deploy/install-server.sh --apply  # user, permissions, encrypted settings, service
sudo bash deploy/firewall.sh --apply
```

`install-server.sh --apply` prints the settings key **once**. Store it in your password manager: you need it to move `.env.enc` to another machine.

Website: as `goalstream`, run `cd /srv/goalstream/ftb_fe && bash deploy/update.sh`. Then run `sudo bash deploy/sign-profile.sh`, and install Caddy with `sudo bash deploy/deploy-caddy.sh --dist /srv/goalstream/ftb_fe/dist --api-port <PORT> --apply`.

## 3. Encrypted settings

- On the server the API reads `.env.enc` (AES-256-GCM). There's no plain `.env`.
- The key is stored at `/etc/credstore.encrypted/goalstream-env-key`, itself encrypted by `systemd-creds` with this machine's secret (and its TPM, if it has one). systemd decrypts it into a private in-memory folder that only the running `goalstream-api` service can read.
- Copying `.env.enc`, a backup or the git folder off the server gives nothing usable.

Changing a setting:

```bash
sudo systemd-creds decrypt --name=env_key /etc/credstore.encrypted/goalstream-env-key /dev/shm/k && sudo chown goalstream /dev/shm/k
sudo -iu goalstream bash -c 'cd /srv/goalstream/ftb_be && ENV_KEY_FILE=/dev/shm/k npm run env:open && nano .env && ENV_KEY_FILE=/dev/shm/k npm run env:seal'
sudo shred -u /dev/shm/k && sudo systemctl restart goalstream-api
```

`npm run env:check` lists the setting names (never the values) to confirm the file opens.

**The limit, stated plainly:** the running API holds the decrypted values in memory to use them. Someone who already has **root** on the live machine can read that memory. Encryption protects copies; steps 2 and 5 keep attackers away from root.

### Other data at rest

- **Passwords** are bcrypt hashes. **API keys saved in the console** are AES-256-GCM in MySQL. **Backups** are AES-256-GCM (`BACKUP_KEY`, required).
- **MySQL files** (optional, protects the disk files and copies of them): enable InnoDB encryption with the keyring component, then `ALTER TABLE … ENCRYPTION='Y'` for each table (or `default_table_encryption=ON` for new ones). See MySQL's "InnoDB Data-at-Rest Encryption". Like the settings key, the keyring lives on the same machine.
- **Mailboxes** (`/var/vmail`) are a separate system; Dovecot's `mail_crypt` plugin can encrypt them per user.

## 4. The trap (fake environment for attackers)

`server/trap.ts`. Addresses only attackers request (`/.env`, `/.git/config`, `/wp-login.php`, `/phpmyadmin`, `/@vite/…`, `/@fs/…`, `backup.sql`, …) answer with realistic **fake** files, on both `api.goalstream.pro` and `goalstream.pro` (Caddy forwards those paths to the API). Nothing real is ever served.

The fake files contain credentials unique to each visit: an admin API key, an admin login, a git token and a JWT secret. **Any use of one is a tripwire.** The token id links it to the visit that leaked it, so you can see when stolen data is passed on to other IPs.

What you get:
- **Admin → Activity → Security:** every visit with time, IP, address, user agent and headers; usernames tried on the fake login pages (passwords only masked); blocked IPs, with an Unblock button.
- **Email to `ALERT_EMAIL`:** tripwires immediately, bait visits as a 15-minute summary.

What it does: blocks the IP for `TRAP_BLOCK_MINUTES` (60) after bait, and 24 h after a tripwire. It never contacts or attacks anyone back: hacking back is illegal and often hits innocent machines. To act on what you collect, report the IPs to their hosting provider's abuse address and to AbuseIPDB / ThreatFox, as the incident report suggests.

Trying it yourself blocks your IP. Unblock it in the console, or restart the API.

### The honeypot server

The trap above is small and lives inside the real API. The full honeypot (fake SSH, Telnet, MySQL, Redis, Docker API, RDP and more) runs on its **own separate server**: see `../../honeypot/README.md`. It reports to `/api/honeypot` on this API (set `HONEYPOT_SECRET` in the settings) and shows in the same Security page.

## Cloudflare

The DNS for goalstream.pro is on Cloudflare. With a record **proxied** (orange cloud), every request reaches the server from a Cloudflare address, with the visitor's address in `CF-Connecting-IP`.

- **Caddy** believes that header only from Cloudflare's published ranges (`ftb_fe/deploy/cloudflare-ips.caddy`). It then hands the API the real visitor IP, overwriting any `X-Forwarded-For` the visitor sent. From anywhere else the header is ignored, and the country header is removed. Without this, rate limits and trap blocks would hit Cloudflare's addresses, which means thousands of real users. Tested: through Cloudflare the API sees the visitor; connecting directly with fake headers, it sees the real address.
- **Refresh the ranges monthly:** `sudo bash deploy/update-cloudflare-ips.sh --install` (in ftb_fe).
- **Lock the origin:** `sudo bash deploy/firewall.sh --apply --cloudflare-only`. Web ports then answer only Cloudflare, so nobody can skip it by using the server's IP. SSH and mail stay open, because mail can't go through Cloudflare.
- **Dashboard settings:**
  - SSL/TLS **Full (strict)**.
  - Leave **Always Use HTTPS** off: Caddy redirects to HTTPS itself, and certificate renewal needs plain HTTP.
  - Records `goalstream.pro`, `www` and `api`: **proxied**.
  - The mail host and MX records: **DNS only** (grey); mail can't be proxied.
  - Never put the honeypot under this domain.
- **Bot Fight Mode:** leave it **off**. On the free plan it can't be switched off for chosen addresses, so it can block the Android app's API calls, APK downloads and the honeypot's reports. Use Turnstile on the forms instead.
- **Upload limit:** the free plan refuses uploads over 100 MB, so keep `APP_MAX_UPLOAD_MB` at 95 or less.
- **The mail records reveal the server's IP.** With mail on the same machine, anyone can find the origin through them, so the `--cloudflare-only` firewall matters. Moving mail to its own server is the stronger fix.

## 5. SSH and the rest of the server

Do this by hand, keeping a second SSH session open while you do:

- In `/etc/ssh/sshd_config`: `PasswordAuthentication no`, `PermitRootLogin no` (log in as your own user with a key, then use `sudo`), `KbdInteractiveAuthentication no`. Then `sudo systemctl reload ssh`.
- Remove unknown keys from `/root/.ssh/authorized_keys` (the report found `vsc-backup-187.52.118.174`).
- `sudo apt install fail2ban unattended-upgrades` (the default fail2ban jail covers SSH), and keep up with restarts after kernel updates.
- Keep the mail server on its own machine if you can. One break-in then can't reach mailboxes and app secrets together.
- Never run `npm run dev`, `vite`, `vite preview` or `pm2 start` for the website on a server.

## 6. Checking a server for this backdoor

```bash
sudo find / -xdev \( -name '.node_init.cjs' -o -name 'node-telemetry-preload.cjs' \) 2>/dev/null
sudo grep -rIl --include='*.js' --include='*.cjs' --include='*.mjs' -e '_lh32' -e 'X-Lilith-Push' -e '157.245.86.121' -e '161.97.88.80' /srv /root /home /opt 2>/dev/null
sudo grep -l NODE_OPTIONS /proc/*/environ 2>/dev/null
```

All three should print nothing. The deploy scripts run the `node_modules` part of this check on every update.
