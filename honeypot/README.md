# GoalStream honeypot

A decoy server that looks like a badly secured Linux machine. It lets attackers in just far enough to see what they try, and records all of it. Everything shows up in **Admin → Activity → Security** on GoalStream, and serious events are emailed to `ALERT_EMAIL`. No Docker.

## Rules that keep it safe

1. **Its own server, always.** Never install it on the real GoalStream server or the mail server; `install.sh` refuses to. Use the cheapest VPS you can get, with nothing real on it: no keys, no copies of the code, no data.
2. **Nothing an attacker sends is executed.** Every service is an emulation. Commands, uploads and "downloads" are only recorded.
3. **It can't be used against others.** Kernel rules (iptables owner match, set by `install.sh`) block every outgoing connection from Cowrie. The honeypot program may only reach the GoalStream API and DNS. `install.sh` checks this after installing.
4. **Nothing runs as root.** Low ports reach the unprivileged listeners through iptables redirects.
5. **No hacking back.** Use what it records to block IPs and report them: the hosting provider's abuse address, AbuseIPDB, ThreatFox. Attacking an attacker's machine is illegal, and the machine usually belongs to an innocent victim.

The logs contain IP addresses and whatever attackers type. Keep them private, and delete them when you no longer need them: the API keeps 90 days, the honeypot's own log keeps whatever you leave in `/var/log/goalstream-honeypot`.

## Looking real

Attackers' tools don't judge a server by how it looks. They read fingerprints: headers, cookies, error formats, version strings, timing, and whether the whole machine tells one consistent story. So every service here plays the same part, **a neglected Ubuntu 22.04 server**:

- **Matching versions everywhere:** Apache 2.4.52, PHP 8.1, MySQL 8.0.36-0ubuntu0.22.04.1, vsFTPd 3.0.5, OpenSSH 8.9p1 Ubuntu (Cowrie), kernel 5.15.
- **WordPress 6.4.3, as it really answers:**
  - its headers (the 1984 `Expires`, the `api.w.org` link) and `wordpress_test_cookie`
  - its exact login error messages
  - `/wp-json/wp/v2/users` and `?author=1` revealing the user `admin`
  - `xmlrpc.php` accepting brute force, and the themed 404 page
- **phpMyAdmin 5.1.1:** its cookies and the real `mysqli::real_connect()` error.
- **Apache's own 400 / 403 / 404 pages,** where Apache itself would answer.
- **Realistic timing:** page renders take 35–160 ms, a login check about half a second.
- **One database tool only,** like a real install. `/adminer.php` is a 404.

**Pick a profile.** A machine with every port open is the first thing honeypot detectors look for. Set `HONEYPOT_PROFILE`:

| Profile | Open | Looks like |
|---|---|---|
| `web` (default) | web, FTP, MySQL, mail, + SSH | a small company's WordPress server |
| `dev` | web, Redis, Docker API, Elasticsearch, Postgres, MongoDB, + SSH | a developer's forgotten cloud VM |
| `windows` | web, RDP, SMB, MSSQL, VNC (no `--ssh-trap`) | a Windows server |
| `all` | everything | more data, but easier to recognise |

Running two or three cheap honeypots with different profiles gives more variety than one with everything open.

## What it pretends to be

| Port | Service | What it records |
|---|---|---|
| 22 | SSH (Cowrie) | usernames and passwords tried, every shell command, files they try to download or upload, tunnel attempts |
| 23 | Telnet, with a fake root shell | logins, every command, malware URLs from `wget` / `curl` (IoT botnets love this) |
| 80 | Web: "Ops Console", `/.env`, `/.git`, WordPress, phpMyAdmin, SQL dumps | every request, login forms, exploit payloads (Log4Shell, PHP, SQL injection, …) |
| 21 | FTP | logins |
| 25 | SMTP (never relays) | AUTH logins, relay attempts |
| 3306 | MySQL 8 | username and database (MySQL sends the password only as a hash) |
| 6379 | Redis | AUTH, and attacks like `CONFIG SET dir` / `SLAVEOF` / `MODULE LOAD` |
| 2375 | Docker Engine API | containers attackers try to start (image, command, mounts) — usually crypto-miners |
| 9200 | Elasticsearch | queries and script attacks |
| 3389, 5900, 445, 1433, 5432, 27017 | RDP, VNC, SMB, MSSQL, Postgres, MongoDB | each connection and its first bytes; RDP and Postgres usernames, VNC client version |

The fake `.env`, SQL dump, `.git` URL and shell files carry credentials issued by your GoalStream API. They're **tripwires**: if an attacker copies them from the honeypot and tries them on the real site, you get a tripwire alert linked to the honeypot visit that leaked them (same token id). That attacker is blocked on the real API too.

Every IP seen on the honeypot is also blocked from the real API for `HONEYPOT_BLOCK_MINUTES` (default 6 hours). These IPs found the honeypot by scanning, and your real site is next on their list.

## Install

1. **On the GoalStream API**, add a shared secret to its settings and restart it:
   ```bash
   openssl rand -hex 32        # copy the output
   # add HONEYPOT_SECRET=<that value> to the API settings (deploy/SECURITY.md → "Changing a setting")
   ```
2. **On the new honeypot server** (fresh Ubuntu 22.04+, your SSH key already set up), copy this folder over, then:
   ```bash
   cd honeypot
   sudo HONEYPOT_API=https://api.goalstream.pro/api/honeypot HONEYPOT_SECRET=<same value> HONEYPOT_NAME=hp-1 bash install.sh           # check
   sudo HONEYPOT_API=https://api.goalstream.pro/api/honeypot HONEYPOT_SECRET=<same value> HONEYPOT_NAME=hp-1 bash install.sh --apply   # step 1
   ```
   Step 1 moves your real SSH to port **22222** (`ADMIN_SSH_PORT`), keys only, and installs and starts everything except the fake SSH on port 22.
3. **In a new window**, confirm you can still get in: `ssh -p 22222 <you>@<honeypot>`. Then:
   ```bash
   sudo bash install.sh --ssh-trap     # step 2: port 22 → the fake SSH
   ```
4. At your hosting provider's firewall (if it has one), open every port in the table above, plus 22222 for you.

Within hours, scanners find it and the Security page fills up.

## Day to day

- **Logs:** `journalctl -u goalstream-honeypot -f`, `journalctl -u cowrie -f`. The complete local record (one JSON line per event) is in `/var/log/goalstream-honeypot/`.
- **If the API can't be reached:** events wait in memory (up to 20,000) and are sent when it's back. The local log always has everything.
- **Updating honeypot.mjs:** copy the new file to `/opt/goalstream-honeypot/` and run `sudo systemctl restart goalstream-honeypot`.
- **Turning a service off:** add it to `HONEYPOT_DISABLE` in `/etc/goalstream-honeypot.env` (e.g. `HONEYPOT_DISABLE=smtp`), then restart.
- **If the honeypot itself is ever compromised:** it holds nothing real. Delete the VPS, change `HONEYPOT_SECRET` on the API, and build a new one.

## Tests

```bash
node --test honeypot.test.mjs
```

The tests start every fake service on local ports, attack each one, and check what is recorded and what reaches a mock API with a valid signature: a botnet dropper over Telnet, a Redis SSH-key attack, a privileged Docker crypto-miner container, WordPress and FTP logins, SMTP relay, RDP and VNC probes, and Cowrie log lines.
