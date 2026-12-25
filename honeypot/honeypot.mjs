#!/usr/bin/env node
/**
 * GoalStream honeypot — a decoy server that looks like a badly secured Linux
 * box, records everything attackers try, and reports it to the GoalStream API
 * (Admin → Activity → Security). Runs on its OWN server, never next to real
 * data. No dependencies: Node 18+ only.
 *
 * Fake services (all emulated — NOTHING an attacker sends is ever executed):
 *   http      web admin panel, /.env, /.git, WordPress, phpMyAdmin, …   (80  → HTTP_PORT)
 *   telnet    login prompt and a fake root shell; commands are recorded  (23  → TELNET_PORT)
 *   ftp       vsFTPd-style login                                          (21  → FTP_PORT)
 *   smtp      Postfix-style server; captures AUTH, never relays mail      (25  → SMTP_PORT)
 *   mysql     MySQL 8 handshake; records the username, always denies       (3306)
 *   redis     Redis 7; records commands (CONFIG SET, SLAVEOF, …), always NOAUTH (6379)
 *   docker    Docker Engine API; records containers attackers try to start (2375)
 *   elastic   Elasticsearch; records queries                               (9200)
 *   raw       RDP, VNC, SMB, MSSQL, Postgres, MongoDB: records the first bytes
 *             (RDP's mstshash username, VNC client version, …)
 *   ssh       Cowrie (installed alongside) — this program reads its JSON log
 *
 * Low ports (<1024) are redirected by iptables to the high ports below, so
 * this never runs as root (install.sh).
 *
 * Every event goes to a local JSON-lines log (HONEYPOT_LOG_DIR, one file a
 * day) and, signed with HONEYPOT_SECRET, to HONEYPOT_API (the GoalStream API's
 * /api/honeypot). Repeated logins from one IP are merged into one event per
 * flush, so a brute-force run of thousands of passwords stays readable.
 *
 * The fake credentials it hands out (.env, shell history, …) come from the
 * GoalStream API and are tripwires there: using them on the real site raises
 * an alert. Without the API it uses harmless local fakes.
 *
 * Settings (environment, see honeypot.env.example).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as persona from './web.mjs';

// ── Settings ─────────────────────────────────────────────────────────────────

const env = process.env;
const int = (k, d) => (Number.isInteger(Number(env[k])) && Number(env[k]) > 0 ? Number(env[k]) : d);
export const cfg = {
  name: (env.HONEYPOT_NAME || os.hostname()).replace(/[^\w.-]/g, '').slice(0, 60) || 'honeypot',
  bind: env.HONEYPOT_BIND || '0.0.0.0',
  api: (env.HONEYPOT_API || '').replace(/\/+$/, ''),
  secret: env.HONEYPOT_SECRET || '',
  logDir: path.resolve(env.HONEYPOT_LOG_DIR || './log'),
  cowrieLog: env.COWRIE_JSON_LOG || '',
  hostname: env.HONEYPOT_HOSTNAME || 'srv-db02',
  // The web persona's WordPress site title, and the host name used when a request has no Host header.
  siteTitle: (env.HONEYPOT_SITE_TITLE || 'Ops Notes').slice(0, 60),
  publicHost: env.HONEYPOT_PUBLIC_HOST || 'localhost',
  profile: (env.HONEYPOT_PROFILE || 'web').toLowerCase(),
  flushSeconds: int('HONEYPOT_FLUSH_SECONDS', 10),
  maxPerIp: int('HONEYPOT_MAX_CONN_PER_IP', 20),
  maxConn: int('HONEYPOT_MAX_CONN', 2000),
  ports: {
    http: int('HTTP_PORT', 8080), telnet: int('TELNET_PORT', 2323), ftp: int('FTP_PORT', 2121), smtp: int('SMTP_PORT', 2525),
    mysql: int('MYSQL_PORT', 3306), redis: int('REDIS_PORT', 6379), docker: int('DOCKER_PORT', 2375), elastic: int('ELASTIC_PORT', 9200),
    rdp: int('RDP_PORT', 3389), vnc: int('VNC_PORT', 5900), smb: int('SMB_PORT', 4445), mssql: int('MSSQL_PORT', 1433),
    postgres: int('POSTGRES_PORT', 5432), mongodb: int('MONGODB_PORT', 27017),
  },
  // Exposed ports as attackers see them (for the events), when redirected.
  publicPorts: { http: 80, telnet: 23, ftp: 21, smtp: 25, smb: 445 },
};
const servers = [];
/**
 * Which services a believable machine of this kind would have open. A box
 * with every port open is the first thing tools use to spot a honeypot.
 *   web      Ubuntu LAMP server: WordPress + phpMyAdmin, FTP, MySQL, mail (default)
 *   dev      a developer's cloud VM: web, Redis, Docker API, Elasticsearch, Postgres, MongoDB
 *   windows  a Windows server: RDP, SMB, MSSQL, VNC, web
 *   all      everything (more data, easier to recognise)
 * SSH (Cowrie) is separate: turn it on with install.sh --ssh-trap (not for "windows").
 */
export const PROFILES = {
  web: ['http', 'ftp', 'mysql', 'smtp'],
  dev: ['http', 'redis', 'docker', 'elastic', 'postgres', 'mongodb'],
  windows: ['http', 'rdp', 'smb', 'mssql', 'vnc'],
  all: ['http', 'telnet', 'ftp', 'smtp', 'mysql', 'redis', 'docker', 'elastic', 'rdp', 'vnc', 'smb', 'mssql', 'postgres', 'mongodb'],
};
const profileServices = new Set(PROFILES[cfg.profile] ?? PROFILES.web);
const disabled = new Set((env.HONEYPOT_DISABLE || '').split(',').map((s) => s.trim()).filter(Boolean));
for (const svc of PROFILES.all) if (!profileServices.has(svc)) disabled.add(svc);

const IDLE_MS = 60_000;
const SESSION_MS = 10 * 60_000;
const MAX_INPUT = 64 * 1024;

// ── Events: local log + queue for the API ────────────────────────────────────

const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, n);
const printable = (buf, n = 300) => clip(buf.toString('latin1').replace(/[^\x20-\x7e\r\n\t]/g, '.'), n);
const queue = [];
const logins = new Map();   // `${proto}|${ip}` → merged login event
let lost = 0;

function logLocal(e) {
  try {
    fs.mkdirSync(cfg.logDir, { recursive: true, mode: 0o750 });
    fs.appendFileSync(path.join(cfg.logDir, `${e.at.slice(0, 10)}.jsonl`), JSON.stringify(e) + '\n', { mode: 0o640 });
  } catch (err) { console.warn('[honeypot] local log failed:', err.message); }
}

/** Record one event. `forward: false` keeps it in the local log only (plain connects). */
export function emit(e, { forward = true } = {}) {
  const ev = { at: new Date().toISOString(), severity: 'low', ...e, summary: clip(e.summary, 300) };
  logLocal(ev);
  if (!forward) return;
  if (queue.length >= 20_000) { lost += 1; return; }
  queue.push(ev);
}

/** Login attempts: merged per protocol and IP until the next flush. */
export function emitLogin(proto, ip, port, username, password, extra = {}) {
  const at = new Date().toISOString();
  logLocal({ at, proto, ip, port, kind: 'login', summary: `login ${clip(username, 60)}`, detail: { username: clip(username, 120), password: clip(password, 120), ...extra } });
  const key = `${proto}|${ip}`;
  let ev = logins.get(key);
  if (!ev) {
    ev = { at, proto, ip, port, kind: 'login', severity: 'low', summary: '', detail: { attempts: 0, tried: [], ...extra } };
    logins.set(key, ev);
  }
  ev.detail.attempts += 1;
  if (ev.detail.tried.length < 25) ev.detail.tried.push(`${clip(username, 60)} / ${clip(password, 60)}`);
  ev.summary = `${ev.detail.attempts} login attempt${ev.detail.attempts === 1 ? '' : 's'} (${ev.detail.tried[0]}${ev.detail.attempts > 1 ? ', …' : ''})`;
}

function sign(body) {
  const ts = String(Date.now());
  return { ts, sig: crypto.createHmac('sha256', cfg.secret).update(`${ts}.`).update(body).digest('hex') };
}

/** POST a signed JSON body to the API. Resolves with the parsed answer. */
function callApi(route, payload) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(payload));
    const { ts, sig } = sign(body);
    const url = new URL(`${cfg.api}${route}`);
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': body.length, 'X-Honeypot-Timestamp': ts, 'X-Honeypot-Signature': sig, 'User-Agent': 'goalstream-honeypot/1' },
      timeout: 15_000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(JSON.parse(text)); } catch { resolve({}); }
        } else reject(new Error(`HTTP ${res.statusCode} ${text.slice(0, 120)}`));
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

let flushing = false;
export async function flush() {
  for (const ev of logins.values()) queue.push(ev);
  logins.clear();
  if (!cfg.api || !cfg.secret || !queue.length || flushing) return;
  flushing = true;
  const batch = queue.splice(0, 1000);
  if (lost) { batch.push({ at: new Date().toISOString(), proto: 'meta', ip: '0.0.0.0', kind: 'meta', summary: `${lost} events not forwarded (queue full)` }); lost = 0; }
  try {
    await callApi('/ingest', { honeypot: cfg.name, events: batch });
  } catch (err) {
    console.warn(`[honeypot] forwarding failed (${err.message}); keeping ${batch.length} events for the next try`);
    queue.unshift(...batch.filter((e) => e.proto !== 'meta'));
  } finally {
    flushing = false;
  }
}

// ── Fake credentials (GoalStream tripwires when the API is reachable) ────────

let tokens = [];
let jwtSecret = crypto.randomBytes(32).toString('hex');
let refilling = false;

async function refillTokens() {
  if (refilling || !cfg.api || !cfg.secret || tokens.length > 5) return;
  refilling = true;
  try {
    const r = await callApi('/tokens', { count: 25 });
    if (Array.isArray(r.tokens)) tokens.push(...r.tokens);
    if (r.jwt_secret) jwtSecret = r.jwt_secret;
  } catch (err) {
    console.warn('[honeypot] could not fetch tripwire tokens:', err.message);
  } finally {
    refilling = false;
  }
}

/** One set of fake credentials. A GoalStream tripwire set when available; local fakes otherwise. */
export function takeCredentials() {
  const t = tokens.shift();
  void refillTokens();
  if (t) return t;
  const h = (k) => crypto.createHash('sha256').update(k + Math.random()).digest('hex');
  return {
    id: null, apiKey: `gsk_live_${h('a').slice(0, 20)}`, username: 'deploy', email: 'deploy@goalstream.pro',
    password: `Gs!${h('p').slice(0, 14)}`, dbPassword: h('d').slice(0, 24), rapidApiKey: h('r').slice(0, 50), smtpPassword: h('s').slice(0, 16),
  };
}

export function fakeEnv(c) {
  return `# production
NODE_ENV=production
PORT=3000
DB_HOST=127.0.0.1
DB_USER=goalstream_admin
DB_PASSWORD=${c.dbPassword}
DB_NAME=goalstream
JWT_SECRET=${jwtSecret}
ADMIN_API_URL=https://api.goalstream.pro/api/admin
ADMIN_API_KEY=${c.apiKey}
ADMIN_EMAIL=${c.email}
ADMIN_PASSWORD=${c.password}
RAPIDAPI_KEY=${c.rapidApiKey}
SMTP_HOST=mail.goalstream.pro
SMTP_USER=${c.username}@goalstream.pro
SMTP_PASS=${c.smtpPassword}
`;
}

// ── Connection limits (shared by every TCP service) ──────────────────────────

const perIp = new Map();
let open = 0;

const peer = (sock) => (sock.remoteAddress || 'unknown').replace(/^::ffff:/, '');

/** Admits a socket within the limits; returns false (and closes it) otherwise. */
function admit(sock) {
  const ip = peer(sock);
  const n = perIp.get(ip) ?? 0;
  if (open >= cfg.maxConn || n >= cfg.maxPerIp) { sock.destroy(); return false; }
  open += 1;
  perIp.set(ip, n + 1);
  sock.once('close', () => {
    open -= 1;
    const left = (perIp.get(ip) ?? 1) - 1;
    if (left <= 0) perIp.delete(ip); else perIp.set(ip, left);
  });
  sock.setTimeout(IDLE_MS, () => sock.destroy());
  const hardStop = setTimeout(() => sock.destroy(), SESSION_MS);
  sock.once('close', () => clearTimeout(hardStop));
  sock.on('error', () => {});
  return true;
}

function listen(name, port, onConnection) {
  if (disabled.has(name)) return;
  const server = net.createServer((sock) => { if (admit(sock)) onConnection(sock, peer(sock)); });
  server.on('error', (err) => console.warn(`[honeypot] ${name} on ${port}: ${err.message}`));
  server.listen(port, cfg.bind, () => console.log(`[honeypot] ${name.padEnd(8)} listening on ${cfg.bind}:${port}`));
  servers.push(server);
  return server;
}

const pub = (svc) => cfg.publicPorts[svc] ?? cfg.ports[svc];

/** Line reader with a size cap. Calls onLine(text) per line (CR/LF stripped). */
function lines(sock, onLine, { telnet = false } = {}) {
  let buf = Buffer.alloc(0);
  let total = 0;
  sock.on('data', (chunk) => {
    total += chunk.length;
    if (total > MAX_INPUT) return sock.destroy();
    buf = Buffer.concat([buf, telnet ? stripTelnet(chunk) : chunk]);
    let i;
    while ((i = buf.findIndex((b) => b === 0x0a || b === 0x0d)) >= 0) {
      const line = buf.subarray(0, i).toString('utf8');
      buf = buf.subarray(i + 1);
      if (buf[0] === 0x0a || buf[0] === 0x00) buf = buf.subarray(1);
      onLine(line);
    }
    if (buf.length > 4096) { onLine(buf.toString('utf8')); buf = Buffer.alloc(0); }
  });
}

/** Removes telnet negotiation (IAC sequences) from input. */
export function stripTelnet(chunk) {
  const out = [];
  for (let i = 0; i < chunk.length; i++) {
    const b = chunk[i];
    if (b !== 0xff) { out.push(b); continue; }
    const cmd = chunk[i + 1];
    if (cmd === 0xff) { out.push(0xff); i += 1; }
    else if (cmd === 0xfa) { const end = chunk.indexOf(0xf0, i); i = end < 0 ? chunk.length : end; }
    else if (cmd >= 0xfb && cmd <= 0xfe) i += 2;
    else i += 1;
  }
  return Buffer.from(out);
}

// ── Fake shell (telnet) ──────────────────────────────────────────────────────

const URL_RE = /\b(?:https?|ftp|tftp):\/\/[^\s'"`;|&<>]+|\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\/[^\s'"`;|&<>]*/gi;
const DOWNLOADERS = /\b(wget|curl|tftp|ftpget|busybox\s+(wget|tftp)|nc|ncat|python[23]?\s+-c|perl\s+-e|base64\s+-d)\b/i;

/** What the fake shell prints for a command. Exported for tests. */
export function fakeShell(cmdline, state) {
  const host = cfg.hostname;
  const out = [];
  for (const part of cmdline.split(/;|&&|\|\|/)) {
    const cmd = part.trim();
    if (!cmd) continue;
    const [prog, ...args] = cmd.split(/\s+/);
    const name = prog.replace(/^.*\//, '');
    switch (name) {
      case 'whoami': out.push('root'); break;
      case 'id': out.push('uid=0(root) gid=0(root) groups=0(root)'); break;
      case 'hostname': out.push(host); break;
      case 'pwd': out.push(state.cwd); break;
      case 'uname': out.push(args.includes('-a') ? `Linux ${host} 5.15.0-119-generic #129-Ubuntu SMP Fri Aug 2 19:25:20 UTC 2024 x86_64 x86_64 x86_64 GNU/Linux` : 'Linux'); break;
      case 'nproc': out.push('4'); break;
      case 'uptime': out.push(' 10:42:17 up 41 days,  3:12,  1 user,  load average: 0.08, 0.11, 0.09'); break;
      case 'w': case 'who': out.push('root     pts/0        2026-12-25 10:40 (10.0.0.4)'); break;
      case 'cd': state.cwd = args[0] && args[0] !== '~' ? (args[0].startsWith('/') ? args[0] : `${state.cwd.replace(/\/$/, '')}/${args[0]}`) : '/root'; break;
      case 'ls': case 'dir': out.push(state.cwd === '/root' ? '.env  backup.sql  deploy.sh  goalstream-api' : 'bin  boot  dev  etc  home  lib  opt  proc  root  srv  tmp  usr  var'); break;
      case 'cat': case 'more': case 'less': case 'head': case 'tail': {
        const f = args.filter((a) => !a.startsWith('-')).pop() ?? '';
        if (/\.env$/.test(f)) { const c = takeCredentials(); state.tokenIds.push(c.id); out.push(fakeEnv(c).trimEnd()); }
        else if (f.endsWith('/etc/passwd') || f === 'passwd') out.push('root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\nwww-data:x:33:33:www-data:/var/www:/usr/sbin/nologin\nmysql:x:113:118:MySQL Server,,,:/nonexistent:/bin/false\ndeploy:x:1000:1000::/home/deploy:/bin/bash');
        else if (f.endsWith('/etc/shadow')) out.push(`cat: ${f}: Permission denied`);
        else if (f.endsWith('cpuinfo')) out.push('processor\t: 0\nmodel name\t: Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz\ncpu cores\t: 4');
        else if (f.endsWith('deploy.sh')) { const c = takeCredentials(); state.tokenIds.push(c.id); out.push(`#!/bin/bash\ncurl -s -H "X-Api-Key: ${c.apiKey}" https://api.goalstream.pro/api/admin/apps\n`); }
        else out.push(`${name}: ${f || 'missing operand'}: No such file or directory`);
        break;
      }
      case 'echo': out.push(args.join(' ').replace(/^["']|["']$/g, '')); break;
      case 'history': out.push('    1  mysql -u goalstream_admin -p\n    2  nano .env\n    3  pm2 restart all'); break;
      case 'ps': out.push('  PID TTY          TIME CMD\n    1 ?        00:00:12 systemd\n  812 ?        00:41:03 mysqld\n  990 ?        00:02:11 node\n 2301 pts/0    00:00:00 bash'); break;
      case 'free': out.push('               total        used        free      shared  buff/cache   available\nMem:         8139916     2214092     3022180       12740     2903644     5629552'); break;
      case 'df': out.push('Filesystem     1K-blocks     Used Available Use% Mounted on\n/dev/vda1       81106868 19284736  61805748  24% /'); break;
      case 'wget': case 'curl': case 'tftp': case 'ftpget': {
        const target = (cmd.match(URL_RE) ?? [])[0] ?? args.filter((a) => !a.startsWith('-')).pop() ?? '';
        out.push(name === 'curl' ? `curl: (28) Failed to connect to ${target.replace(/^\w+:\/\//, '').split('/')[0]} port 80 after 130970 ms: Connection timed out` : `Connecting to ${target.replace(/^\w+:\/\//, '').split('/')[0]}... failed: Connection timed out.`);
        break;
      }
      case 'chmod': case 'rm': case 'mkdir': case 'touch': case 'export': case 'unset': case 'sleep': case 'kill': case 'pkill': break;
      case 'sudo': out.push(fakeShell(args.join(' '), state)); break;
      case 'exit': case 'logout': case 'quit': state.exit = true; break;
      default:
        if (/^(\.\/|\/tmp\/|\/dev\/shm\/|\/var\/tmp\/)/.test(prog)) out.push(`-bash: ${prog}: Permission denied`);
        else out.push(`-bash: ${name}: command not found`);
    }
  }
  return out.filter((s) => s !== '').join('\r\n').replace(/(?<!\r)\n/g, '\r\n');
}

function telnet(sock, ip) {
  const port = pub('telnet');
  emit({ proto: 'telnet', ip, port, kind: 'connect', summary: 'connected' }, { forward: false });
  let stage = 'user';
  let user = '';
  let tries = 0;
  const state = { cwd: '/root', commands: [], tokenIds: [], exit: false };
  const prompt = () => sock.write(`root@${cfg.hostname}:${state.cwd === '/root' ? '~' : state.cwd}# `);
  // IAC WILL ECHO, IAC WILL SUPPRESS-GO-AHEAD: we echo, like a real server.
  sock.write(Buffer.from([0xff, 0xfb, 0x01, 0xff, 0xfb, 0x03]));
  sock.write(`\r\nUbuntu 22.04.4 LTS\r\n${cfg.hostname} login: `);
  lines(sock, (line) => {
    if (stage === 'user') { user = line.trim(); stage = 'pass'; sock.write('\r\nPassword: '); return; }
    if (stage === 'pass') {
      tries += 1;
      emitLogin('telnet', ip, port, user, line, {});
      // The second attempt "works", so we see what they do next.
      if (tries < 2) { stage = 'user'; sock.write('\r\n\r\nLogin incorrect\r\n' + `${cfg.hostname} login: `); return; }
      stage = 'shell';
      sock.write(`\r\nWelcome to Ubuntu 22.04.4 LTS (GNU/Linux 5.15.0-119-generic x86_64)\r\n\r\nLast login: Thu Dec 24 22:14:09 2026 from 10.0.0.4\r\n`);
      prompt();
      return;
    }
    const cmd = clip(line.trim(), 2000);
    if (!cmd) return prompt();
    state.commands.push(cmd);
    const urls = cmd.match(URL_RE) ?? [];
    const serious = urls.length > 0 || DOWNLOADERS.test(cmd);
    emit({
      proto: 'telnet', ip, port, kind: urls.length ? 'download' : 'command', severity: serious ? 'high' : 'low',
      summary: `$ ${cmd}`, detail: { command: cmd, ...(urls.length ? { urls: urls.slice(0, 10) } : {}), user },
    });
    const out = fakeShell(cmd, state);
    if (out) sock.write(`\r\n${out}\r\n`); else sock.write('\r\n');
    // Report when the shell handed out fake credentials, to link a later tripwire to this session.
    for (const id of state.tokenIds.splice(0)) if (id) emit({ proto: 'telnet', ip, port, kind: 'bait', summary: 'fake .env handed out in the shell', token_id: id });
    if (state.exit || state.commands.length >= 200) return sock.end('logout\r\n');
    prompt();
  }, { telnet: true });
}

// ── FTP ──────────────────────────────────────────────────────────────────────

function ftp(sock, ip) {
  const port = pub('ftp');
  let user = '';
  sock.write('220 (vsFTPd 3.0.5)\r\n');
  lines(sock, (line) => {
    const [verb, ...rest] = line.trim().split(' ');
    const arg = rest.join(' ');
    switch ((verb || '').toUpperCase()) {
      case 'USER': user = arg; sock.write('331 Please specify the password.\r\n'); break;
      case 'PASS': emitLogin('ftp', ip, port, user, arg); sock.write('530 Login incorrect.\r\n'); break;
      case 'AUTH': sock.write('530 Please login with USER and PASS.\r\n'); break;
      case 'SYST': sock.write('215 UNIX Type: L8\r\n'); break;
      case 'FEAT': sock.write('211-Features:\r\n EPRT\r\n EPSV\r\n PASV\r\n UTF8\r\n211 End\r\n'); break;
      case 'QUIT': sock.end('221 Goodbye.\r\n'); break;
      default:
        if (verb) emit({ proto: 'ftp', ip, port, kind: 'command', summary: `${clip(verb, 20)} ${clip(arg, 200)}` });
        sock.write('530 Please login with USER and PASS.\r\n');
    }
  });
}

// ── SMTP (never relays) ──────────────────────────────────────────────────────

function smtp(sock, ip) {
  const port = pub('smtp');
  let authStage = null;
  let authUser = '';
  const b64 = (s) => { try { return Buffer.from(s.trim(), 'base64').toString('utf8'); } catch { return ''; } };
  sock.write(`220 mail.${cfg.hostname}.local ESMTP Postfix (Ubuntu)\r\n`);
  lines(sock, (line) => {
    if (authStage === 'user') { authUser = b64(line); authStage = 'pass'; return sock.write('334 UGFzc3dvcmQ6\r\n'); }
    if (authStage === 'pass') { authStage = null; emitLogin('smtp', ip, port, authUser, b64(line)); return sock.write('535 5.7.8 Error: authentication failed: authentication failure\r\n'); }
    if (authStage === 'plain') {
      authStage = null;
      const [, u = '', p = ''] = b64(line).split('\u0000');
      emitLogin('smtp', ip, port, u, p);
      return sock.write('535 5.7.8 Error: authentication failed: authentication failure\r\n');
    }
    const [verb, ...rest] = line.trim().split(' ');
    const arg = rest.join(' ');
    switch ((verb || '').toUpperCase()) {
      case 'EHLO':
        sock.write(`250-mail.${cfg.hostname}.local\r\n250-PIPELINING\r\n250-SIZE 10240000\r\n250-AUTH PLAIN LOGIN\r\n250-ENHANCEDSTATUSCODES\r\n250 8BITMIME\r\n`);
        emit({ proto: 'smtp', ip, port, kind: 'command', summary: `EHLO ${clip(arg, 120)}` }, { forward: false });
        break;
      case 'HELO': sock.write(`250 mail.${cfg.hostname}.local\r\n`); break;
      case 'AUTH': {
        const [mech, initial] = arg.split(' ');
        if (/^login$/i.test(mech)) {
          if (initial) { authUser = b64(initial); authStage = 'pass'; sock.write('334 UGFzc3dvcmQ6\r\n'); } else { authStage = 'user'; sock.write('334 VXNlcm5hbWU6\r\n'); }
        } else if (/^plain$/i.test(mech)) {
          if (initial) { const [, u = '', p = ''] = b64(initial).split('\u0000'); emitLogin('smtp', ip, port, u, p); sock.write('535 5.7.8 Error: authentication failed: authentication failure\r\n'); } else { authStage = 'plain'; sock.write('334 \r\n'); }
        } else sock.write('504 5.5.4 Unrecognized authentication type\r\n');
        break;
      }
      case 'MAIL': case 'RCPT':
        emit({ proto: 'smtp', ip, port, kind: 'relay', summary: `${verb.toUpperCase()} ${clip(arg, 200)}` });
        sock.write(verb.toUpperCase() === 'MAIL' ? '250 2.1.0 Ok\r\n' : '554 5.7.1 Relay access denied\r\n');
        break;
      case 'DATA': sock.write('554 5.5.1 Error: no valid recipients\r\n'); break;
      case 'STARTTLS': sock.write('454 4.7.0 TLS not available due to local problem\r\n'); break;
      case 'QUIT': sock.end('221 2.0.0 Bye\r\n'); break;
      case 'RSET': case 'NOOP': sock.write('250 2.0.0 Ok\r\n'); break;
      default: sock.write('502 5.5.2 Error: command not recognized\r\n');
    }
  });
}

// ── MySQL (handshake, then "Access denied") ──────────────────────────────────

export function mysqlGreeting(connId) {
  const salt = crypto.randomBytes(20).map((b) => (b % 94) + 33);   // printable, no NUL
  const caps = 0x00000001 | 0x2 | 0x4 | 0x8 | 0x200 | 0x2000 | 0x8000 | 0x80000 | 0x100000 | 0x200000;
  const body = Buffer.concat([
    Buffer.from([10]),
    Buffer.from('8.0.36-0ubuntu0.22.04.1\0', 'latin1'),
    Buffer.from([connId & 0xff, (connId >> 8) & 0xff, (connId >> 16) & 0xff, (connId >> 24) & 0xff]),
    salt.subarray(0, 8), Buffer.from([0]),
    Buffer.from([caps & 0xff, (caps >> 8) & 0xff]),
    Buffer.from([255]),            // utf8mb4
    Buffer.from([2, 0]),           // status: autocommit
    Buffer.from([(caps >> 16) & 0xff, (caps >> 24) & 0xff]),
    Buffer.from([21]), Buffer.alloc(10),
    salt.subarray(8), Buffer.from([0]),
    Buffer.from('mysql_native_password\0', 'latin1'),
  ]);
  return packet(body, 0);
}

const packet = (body, seq) => Buffer.concat([Buffer.from([body.length & 0xff, (body.length >> 8) & 0xff, (body.length >> 16) & 0xff, seq & 0xff]), body]);

/** The client's HandshakeResponse41 → { user, database, plugin }. Exported for tests. */
export function parseMysqlLogin(body) {
  if (body.length < 33) return null;
  const caps = body.readUInt32LE(0);
  let i = 32;
  const z = (from) => { const end = body.indexOf(0, from); return end < 0 ? [body.subarray(from).toString('utf8'), body.length] : [body.subarray(from, end).toString('utf8'), end + 1]; };
  const [user, afterUser] = z(i);
  i = afterUser;
  let authLen = 0;
  if (caps & 0x200000) { authLen = body[i]; i += 1; }
  else if (caps & 0x8000) { authLen = body[i]; i += 1; }
  else { const [, after] = z(i); authLen = after - i - 1; }
  const passwordGiven = authLen > 0;
  i += authLen;
  let database = '';
  if (caps & 0x8 && i < body.length) { [database, i] = z(i); }
  let plugin = '';
  if (caps & 0x80000 && i < body.length) { [plugin, i] = z(i); }
  return { user: clip(user, 120), database: clip(database, 120), plugin: clip(plugin, 60), passwordGiven, ssl: Boolean(caps & 0x800) };
}

function mysql(sock, ip) {
  const port = cfg.ports.mysql;
  const connId = crypto.randomInt(1000, 90_000);
  sock.write(mysqlGreeting(connId));
  let buf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > MAX_INPUT) return sock.destroy();
    if (buf.length < 4) return;
    const len = buf[0] | (buf[1] << 8) | (buf[2] << 16);
    if (buf.length < 4 + len) return;
    const seq = buf[3];
    const login = parseMysqlLogin(buf.subarray(4, 4 + len));
    if (!login) return sock.destroy();
    emitLogin('mysql', ip, port, login.user, login.passwordGiven ? '(password given — MySQL sends only a hash)' : '(no password)', { database: login.database || undefined });
    const msg = `Access denied for user '${login.user.replace(/'/g, '')}'@'${ip}' (using password: ${login.passwordGiven ? 'YES' : 'NO'})`;
    const err = Buffer.concat([Buffer.from([0xff, 0x15, 0x04]), Buffer.from('#28000', 'latin1'), Buffer.from(msg, 'utf8')]);
    sock.end(packet(err, seq + 1));
  });
}

// ── Redis (always NOAUTH) ────────────────────────────────────────────────────

/** RESP arrays and inline commands → string[][]; returns [commands, rest]. Exported for tests. */
export function parseResp(buf) {
  const cmds = [];
  let i = 0;
  while (i < buf.length) {
    if (buf[i] === 0x2a) {   // *
      const eol = buf.indexOf('\r\n', i);
      if (eol < 0) break;
      const n = Number(buf.subarray(i + 1, eol).toString());
      if (!Number.isInteger(n) || n < 0 || n > 64) return [cmds, Buffer.alloc(0)];
      let j = eol + 2;
      const args = [];
      let complete = true;
      for (let k = 0; k < n; k++) {
        if (buf[j] !== 0x24) { complete = false; break; }   // $
        const e2 = buf.indexOf('\r\n', j);
        if (e2 < 0) { complete = false; break; }
        const len = Number(buf.subarray(j + 1, e2).toString());
        if (!Number.isInteger(len) || len < 0 || len > MAX_INPUT) return [cmds, Buffer.alloc(0)];
        if (buf.length < e2 + 2 + len + 2) { complete = false; break; }
        args.push(buf.subarray(e2 + 2, e2 + 2 + len).toString('utf8'));
        j = e2 + 2 + len + 2;
      }
      if (!complete) break;
      cmds.push(args);
      i = j;
    } else {
      const eol = buf.indexOf('\n', i);
      if (eol < 0) break;
      const line = buf.subarray(i, eol).toString('utf8').trim();
      if (line) cmds.push(line.split(/\s+/));
      i = eol + 1;
    }
  }
  return [cmds, buf.subarray(i)];
}

const REDIS_ATTACKS = /^(CONFIG|SLAVEOF|REPLICAOF|MODULE|EVAL|EVALSHA|SCRIPT|FLUSHALL|SAVE|BGSAVE|DEBUG|SYSTEM\.EXEC|SET)$/i;

function redis(sock, ip) {
  const port = cfg.ports.redis;
  let buf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > MAX_INPUT) return sock.destroy();
    // An HTTP request on the Redis port is a scanner probing for open services.
    if (/^(GET|POST|HEAD) \//.test(buf.subarray(0, 8).toString('latin1'))) {
      emit({ proto: 'redis', ip, port, kind: 'probe', summary: `HTTP on the Redis port: ${printable(buf, 120)}` });
      return sock.destroy();
    }
    const [cmds, rest] = parseResp(buf);
    buf = rest;
    for (const args of cmds) {
      const name = String(args[0] ?? '').toUpperCase();
      if (name === 'AUTH') {
        emitLogin('redis', ip, port, args.length > 2 ? args[1] : 'default', args[args.length - 1] ?? '');
        sock.write('-WRONGPASS invalid username-password pair or user is disabled.\r\n');
        continue;
      }
      if (name === 'QUIT') { sock.end('+OK\r\n'); return; }
      const serious = REDIS_ATTACKS.test(name);
      emit({ proto: 'redis', ip, port, kind: 'command', severity: serious ? 'high' : 'low', summary: clip(args.join(' '), 300), detail: { command: name, args: args.slice(1, 12).map((a) => clip(a, 500)) } });
      sock.write('-NOAUTH Authentication required.\r\n');
    }
  });
}

// ── HTTP: web decoy, Docker API, Elasticsearch ───────────────────────────────

function readBody(req, limit = MAX_INPUT) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= limit) chunks.push(c); else req.destroy(); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(Buffer.concat(chunks)));
  });
}

const between = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo));
const SERIOUS_HTTP = /(\$\{jndi:|\/etc\/passwd|wget |curl |;\s*sh\b|\|\s*sh\b|cmd=|exec\(|base64_decode|<\?php|union\s+select|\.\.\/\.\.\/|allow_url_include|php:\/\/input|\/bin\/(ba)?sh)/i;

function webServer(port, publicPort, kind) {
  if (disabled.has(kind)) return;
  const server = http.createServer(async (req, res) => {
    const ip = peer(req.socket);
    const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : Buffer.alloc(0);
    const pathname = (req.url || '/').split('?')[0].slice(0, 500);
    const client = clip(req.headers['user-agent'], 300);
    if (kind === 'docker') { res.setHeader('Server', 'Docker/24.0.7 (linux)'); return docker(req, res, { ip, port: publicPort, pathname, body, client }); }
    if (kind === 'elastic') return elastic(req, res, { ip, port: publicPort, pathname, body, client });

    let tokenId = null;
    const ctype = String(req.headers['content-type'] ?? '');
    const form = new URLSearchParams(!ctype || /urlencoded/i.test(ctype) ? body.toString('utf8').slice(0, 8192) : '');
    const out = persona.respond({
      method: req.method, url: req.url, host: req.headers.host, form, rawBody: body.toString('utf8').slice(0, MAX_INPUT),
      creds: () => { const c = takeCredentials(); tokenId = c.id; return c; }, envText: fakeEnv, site: cfg.siteTitle, fallbackHost: cfg.publicHost,
    });

    const detail = { status: out.status, query: clip((req.url || '').split('?')[1], 300) || undefined, host: clip(req.headers.host, 120), referer: clip(req.headers.referer, 200) || undefined };
    const staticFile = /\.(css|js|png|gif|ico|svg)$/i.test(pathname);
    if (out.logins?.length) {
      for (const l of out.logins) emitLogin('http', ip, publicPort, l.user, l.pass, { path: pathname });
    } else {
      // Bodies of other POSTs are often exploit payloads: keep them.
      const payload = body.length ? printable(body, 2000) : undefined;
      const serious = SERIOUS_HTTP.test(`${decodeURIComponentSafe(req.url)} ${payload ?? ''}`);
      emit({
        proto: 'http', ip, port: publicPort, kind: out.handsOut ? 'bait' : 'request', severity: serious ? 'high' : 'low',
        summary: `${clip(req.method, 8)} ${clip(req.url, 280)}`, client, token_id: tokenId, detail: { ...detail, ...(payload ? { body: payload } : {}) },
      }, { forward: !staticFile || serious });
    }

    // Real servers take time: PHP renders a page in tens of ms, and a
    // WordPress password check takes about half a second.
    const delay = out.logins?.length ? between(380, 900) : staticFile ? between(4, 25) : between(35, 160);
    setTimeout(() => {
      if (res.headersSent || res.destroyed) return;
      const buf = Buffer.from(out.body ?? '', 'utf8');
      res.writeHead(out.status, {
        Server: persona.STACK.apache,
        ...(staticFile ? { 'Last-Modified': 'Tue, 30 Jan 2024 18:13:22 GMT', ETag: `"${buf.length.toString(16)}-60f3e1a1c2a80"`, 'Accept-Ranges': 'bytes' } : {}),
        Vary: 'Accept-Encoding',
        'Keep-Alive': 'timeout=5, max=100',
        ...out.headers,
        'Content-Length': buf.length,
      });
      res.end(req.method === 'HEAD' ? undefined : buf);
    }, delay);
  });
  server.keepAliveTimeout = 5000;
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.maxHeadersCount = 60;
  server.on('connection', (sock) => { if (!admit(sock)) return; });
  server.on('clientError', (_e, sock) => {
    // Apache answers malformed requests with its own 400 page.
    if (sock.writable) sock.end(`HTTP/1.1 400 Bad Request\r\nServer: ${persona.STACK.apache}\r\nContent-Type: text/html; charset=iso-8859-1\r\nConnection: close\r\n\r\n<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML 2.0//EN">\n<html><head>\n<title>400 Bad Request</title>\n</head><body>\n<h1>Bad Request</h1>\n<p>Your browser sent a request that this server could not understand.<br />\n</p>\n</body></html>\n`);
    else sock.destroy();
  });
  server.on('error', (err) => console.warn(`[honeypot] ${kind} on ${port}: ${err.message}`));
  server.listen(port, cfg.bind, () => console.log(`[honeypot] ${kind.padEnd(8)} listening on ${cfg.bind}:${port}`));
  servers.push(server);
}

function decodeURIComponentSafe(s) { try { return decodeURIComponent(String(s ?? '')); } catch { return String(s ?? ''); } }

const randomId = () => crypto.randomBytes(32).toString('hex');

function docker(req, res, { ip, port, pathname, body, client }) {
  const json = (status, v) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Api-Version': '1.43', 'Docker-Experimental': 'false', 'Ostype': 'linux' }); res.end(JSON.stringify(v)); };
  const p = pathname.replace(/^\/v1\.\d+/, '');
  let parsed = null;
  try { parsed = body.length ? JSON.parse(body.toString('utf8')) : null; } catch { /* not JSON */ }
  const create = req.method === 'POST' && /^\/containers\/create/.test(p);
  const exec = req.method === 'POST' && /\/exec$|\/exec\/[^/]+\/start$/.test(p);
  emit({
    proto: 'docker', ip, port, kind: create || exec ? 'exploit' : 'request', severity: create || exec || (req.method === 'POST' && /images\/create|build/.test(p)) ? 'high' : 'low',
    summary: create ? `create container ${clip(parsed?.Image, 80)}: ${clip([].concat(parsed?.Cmd ?? parsed?.Entrypoint ?? []).join(' '), 180)}` : `${req.method} ${clip(req.url, 260)}`,
    client,
    detail: parsed ? { image: clip(parsed.Image, 200), cmd: clip(JSON.stringify(parsed.Cmd ?? parsed.Entrypoint ?? null), 1500), binds: clip(JSON.stringify(parsed.HostConfig?.Binds ?? null), 500), privileged: Boolean(parsed.HostConfig?.Privileged) } : (body.length ? { body: printable(body, 1500) } : undefined),
  });
  if (p === '/_ping') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('OK'); }
  if (p === '/version') return json(200, { Version: '24.0.7', ApiVersion: '1.43', MinAPIVersion: '1.12', Os: 'linux', Arch: 'amd64', KernelVersion: '5.15.0-119-generic' });
  if (p === '/info') return json(200, { ID: randomId().slice(0, 36), Containers: 3, ContainersRunning: 2, Images: 7, Name: cfg.hostname, OperatingSystem: 'Ubuntu 22.04.4 LTS', NCPU: 4, MemTotal: 8335273984 });
  if (p.startsWith('/containers/json')) return json(200, [{ Id: randomId(), Names: ['/goalstream-api'], Image: 'node:20', State: 'running', Status: 'Up 6 weeks' }]);
  if (p.startsWith('/images/json')) return json(200, [{ Id: `sha256:${randomId()}`, RepoTags: ['node:20'], Size: 1100000000 }]);
  if (create) return json(201, { Id: randomId(), Warnings: [] });
  if (req.method === 'POST' && /\/(start|wait|attach|exec)/.test(p)) { res.writeHead(204); return res.end(); }
  if (req.method === 'POST' && /^\/images\/create/.test(p)) return json(200, { status: 'Downloaded newer image' });
  return json(404, { message: 'page not found' });
}

function elastic(req, res, { ip, port, pathname, body, client }) {
  emit({ proto: 'elastic', ip, port, kind: 'request', severity: /_search.*script|script_fields|\$\{jndi/i.test(`${req.url} ${body}`) ? 'high' : 'low', summary: `${req.method} ${clip(req.url, 260)}`, client, detail: body.length ? { body: printable(body, 1500) } : undefined });
  res.writeHead(pathname === '/' ? 200 : 401, { 'Content-Type': 'application/json' });
  res.end(pathname === '/'
    ? JSON.stringify({ name: cfg.hostname, cluster_name: 'goalstream-logs', cluster_uuid: randomId().slice(0, 22), version: { number: '7.17.18', build_flavor: 'default' }, tagline: 'You Know, for Search' })
    : JSON.stringify({ error: { type: 'security_exception', reason: 'missing authentication credentials' }, status: 401 }));
}

// ── Raw services: record the first bytes ─────────────────────────────────────

/** What the first bytes reveal (RDP username, VNC version, …). Exported for tests. */
export function inspectRaw(service, buf) {
  const s = buf.toString('latin1');
  const detail = { bytes: buf.length, preview: printable(buf, 200), hex: buf.subarray(0, 48).toString('hex') };
  if (service === 'rdp') { const m = /mstshash=([^\r\n]{1,64})/.exec(s); if (m) detail.username = m[1]; }
  if (service === 'vnc') { const m = /RFB \d{3}\.\d{3}/.exec(s); if (m) detail.client_version = m[0]; }
  if (service === 'postgres' && buf.length >= 8) { const m = /user\0([^\0]{1,64})\0/.exec(s); if (m) detail.username = m[1]; }
  if (service === 'smb' && /\xffSMB|\xfeSMB/.test(s)) detail.smb = s.includes('\xfeSMB') ? 'SMB2/3 negotiate' : 'SMB1 negotiate';
  if (/^(GET|POST|HEAD|OPTIONS) /.test(s)) detail.http_probe = printable(buf, 120);
  return detail;
}

function raw(service, port, publicPort) {
  listen(service, port, (sock, ip) => {
    if (service === 'vnc') sock.write('RFB 003.008\n');
    let got = Buffer.alloc(0);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      const detail = inspectRaw(service, got);
      emit({ proto: service, ip, port: publicPort, kind: 'connect', summary: detail.username ? `connection, user ${detail.username}` : got.length ? `connection, ${got.length} bytes` : 'connection, no data', detail });
      sock.destroy();
    };
    sock.on('data', (c) => { got = Buffer.concat([got, c]).subarray(0, 2048); if (got.length >= 2048) finish(); });
    setTimeout(finish, 4000);
    sock.on('close', finish);
  });
}

// ── Cowrie (SSH) log reader ──────────────────────────────────────────────────

let cowrieOffset = -1;
/** Maps one Cowrie JSON line to our events. Exported for tests. */
export function fromCowrie(line) {
  let j;
  try { j = JSON.parse(line); } catch { return; }
  const ip = j.src_ip;
  if (!ip) return;
  const port = j.dst_port || 22;
  const proto = j.protocol === 'telnet' ? 'telnet' : 'ssh';
  switch (j.eventid) {
    case 'cowrie.login.failed':
    case 'cowrie.login.success':
      emitLogin(proto, ip, port, j.username, j.password, { cowrie: true, ...(j.eventid === 'cowrie.login.success' ? { accepted: true } : {}) });
      break;
    case 'cowrie.command.input': {
      const cmd = clip(j.input, 2000);
      const urls = cmd.match(URL_RE) ?? [];
      emit({ proto, ip, port, kind: urls.length ? 'download' : 'command', severity: urls.length || DOWNLOADERS.test(cmd) ? 'high' : 'low', summary: `$ ${cmd}`, detail: { command: cmd, session: j.session, ...(urls.length ? { urls: urls.slice(0, 10) } : {}) } });
      break;
    }
    case 'cowrie.session.file_download':
    case 'cowrie.session.file_upload':
      emit({ proto, ip, port, kind: 'download', severity: 'high', summary: `${j.eventid.endsWith('upload') ? 'uploaded' : 'download'} ${clip(j.url || j.filename, 200)}`, detail: { url: clip(j.url, 500), sha256: clip(j.shasum, 64), session: j.session } });
      break;
    case 'cowrie.client.version':
      emit({ proto, ip, port, kind: 'connect', summary: `client ${clip(j.version, 120)}` }, { forward: false });
      break;
    case 'cowrie.direct-tcpip.request':
      emit({ proto, ip, port, kind: 'tunnel', severity: 'high', summary: `tried to tunnel to ${clip(j.dst_ip, 60)}:${j.dst_port}`, detail: { session: j.session } });
      break;
    default:
  }
}

function readCowrie() {
  if (!cfg.cowrieLog || disabled.has('ssh')) return;
  let size;
  try { size = fs.statSync(cfg.cowrieLog).size; } catch { return; }
  if (cowrieOffset < 0 || size < cowrieOffset) cowrieOffset = cowrieOffset < 0 ? size : 0;   // start at the end; rotated → from the top
  if (size === cowrieOffset) return;
  const fd = fs.openSync(cfg.cowrieLog, 'r');
  try {
    const len = Math.min(size - cowrieOffset, 8 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, cowrieOffset);
    const text = buf.toString('utf8');
    const last = text.lastIndexOf('\n');
    if (last < 0) return;
    cowrieOffset += Buffer.byteLength(text.slice(0, last + 1));
    for (const line of text.slice(0, last).split('\n')) if (line.trim()) fromCowrie(line);
  } finally {
    fs.closeSync(fd);
  }
}

// ── Start ────────────────────────────────────────────────────────────────────

export function start() {
  const P = cfg.ports;
  webServer(P.http, pub('http'), 'http');
  webServer(P.docker, P.docker, 'docker');
  webServer(P.elastic, P.elastic, 'elastic');
  listen('telnet', P.telnet, telnet);
  listen('ftp', P.ftp, ftp);
  listen('smtp', P.smtp, smtp);
  listen('mysql', P.mysql, mysql);
  listen('redis', P.redis, redis);
  for (const s of ['rdp', 'vnc', 'smb', 'mssql', 'postgres', 'mongodb']) raw(s, P[s], pub(s));
  if (cfg.cowrieLog) console.log(`[honeypot] ssh      reading Cowrie's log ${cfg.cowrieLog}`);
  console.log(`[honeypot] ${cfg.name}: profile "${cfg.profile}" (${[...profileServices].filter((x) => !disabled.has(x)).join(', ')}); local log ${cfg.logDir}; ${cfg.api && cfg.secret ? `reporting to ${cfg.api}` : 'NOT reporting (set HONEYPOT_API and HONEYPOT_SECRET)'}`);
  void refillTokens();
  timers.push(setInterval(() => void flush(), cfg.flushSeconds * 1000), setInterval(readCowrie, 2000));
  return { stop };
}

const timers = [];
/** Closes every listener and timer (tests). */
export function stop() {
  for (const t of timers.splice(0)) clearInterval(t);
  return Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(() => r()))));
}

function main() {
  start();
  process.on('uncaughtException', (err) => console.warn('[honeypot] error (kept running):', err?.message ?? err));
  process.on('unhandledRejection', (err) => console.warn('[honeypot] error (kept running):', err?.message ?? err));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { flush().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
