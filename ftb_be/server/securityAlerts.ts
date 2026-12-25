import { exec } from './db/pool.js';
import { mailConfigured, sendMail, websiteUrl, type Mail } from './mail/mailer.js';

/**
 * Security alerts by email: every attack the server notices, with the details
 * needed to act on it. One place for all of them:
 *
 *   the real site   password guessing from one address; credential stuffing
 *                   (many addresses at once); wrong passwords on admin
 *                   accounts; an admin's correct password with a wrong emailed
 *                   code (the password is probably stolen); accounts locked;
 *                   request floods and possible DDoS
 *   the trap        fake credentials used (tripwire); bait visits (server/trap.ts)
 *   the honeypot    serious events; forged reports (server/honeypotIngest.ts)
 *
 * Levels and timing:
 *   critical  mailed within a minute (the first one at once)
 *   warning   mailed within a minute, grouped
 *   info      in the summary mailed every 15 minutes (routine scanner noise)
 * The same attack (same key) within 30 minutes is counted, not mailed again;
 * the next mail shows how many times it repeated. At most
 * SECURITY_ALERT_MAX_PER_HOUR (default 30) mails an hour, so an attacker can't
 * flood the inbox — the rest go into the summary, never silently lost.
 *
 * Every alert is also stored in security_events (kind 'attack'), so it shows in
 * Admin → Activity → Security. Recipients: SECURITY_ALERT_EMAIL, else
 * ALERT_EMAIL (comma-separated). Needs SMTP.
 */

export type Level = 'critical' | 'warning' | 'info';

export interface AlertInput {
  level: Level;
  /** Short headline, e.g. "Password guessing from 203.0.113.7". */
  title: string;
  /** Same attack = same key; repeats within 30 min are counted, not re-sent. */
  key: string;
  /** Short type for the console, e.g. LOGIN, ADMIN, FLOOD, TRAP. */
  type: string;
  ip?: string | null;
  country?: string | null;
  userAgent?: string | null;
  /** What happened, in a sentence or two. */
  what: string;
  /** Extra facts shown as a table. */
  details?: Record<string, unknown>;
  /** What to do about it. */
  action?: string;
}

interface Pending extends AlertInput { at: Date; count: number; firstAt: Date }

const num = (key: string, dflt: number) => {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && n > 0 ? n : dflt;
};
const DEDUPE_MS = 30 * 60_000;

// ── Sending (replaceable in tests) ───────────────────────────────────────────

type Sender = (mail: Mail) => Promise<void>;
let sender: Sender | null = null;
let storing = true;
/** Tests: capture mails instead of sending them, and store nothing in the database. */
export function setSender(fn: Sender | null) { sender = fn; storing = !fn; }

export const recipients = () =>
  (process.env.SECURITY_ALERT_EMAIL || process.env.ALERT_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean);

async function deliver(subject: string, text: string, html: string): Promise<boolean> {
  const to = recipients();
  if (sender) { for (const addr of to.length ? to : ['test@example.invalid']) await sender({ to: addr, subject, text, html }); return true; }
  if (!to.length || !mailConfigured()) { console.warn(`[Security] (not mailed — set ALERT_EMAIL and SMTP) ${subject}`); return false; }
  let ok = true;
  for (const addr of to) {
    await sendMail({ to: addr, subject, text, html }).catch((err) => { ok = false; console.warn('[Security] Alert email failed:', err.message); });
  }
  return ok;
}

// ── State ────────────────────────────────────────────────────────────────────

const lastByKey = new Map<string, { at: number; pending: Pending | null; repeats: number }>();
let urgent: Pending[] = [];      // critical + warning, waiting for the next minute
let summary: Pending[] = [];     // info, and anything over the hourly cap
let sentThisHour = 0;
let hourStart = Date.now();
let lastUrgentMail = 0;
let suppressed = 0;

function underCap(): boolean {
  if (Date.now() - hourStart >= 3600_000) { hourStart = Date.now(); sentThisHour = 0; }
  return sentThisHour < num('SECURITY_ALERT_MAX_PER_HOUR', 30);
}

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

/** Raise an alert. Never throws. */
export function raise(input: AlertInput): void {
  try {
    const now = Date.now();
    const seen = lastByKey.get(input.key);
    if (seen && now - seen.at < DEDUPE_MS) {
      seen.repeats += 1;
      if (seen.pending) { seen.pending.count += 1; seen.pending.at = new Date(); }
      return;
    }
    const p: Pending = { ...input, at: new Date(), firstAt: new Date(), count: 1 + (seen?.repeats ?? 0) };
    lastByKey.set(input.key, { at: now, pending: p, repeats: 0 });
    if (lastByKey.size > 20_000) lastByKey.delete(lastByKey.keys().next().value!);

    void store(p);
    if (input.level === 'info') { summary.push(p); return; }
    urgent.push(p);
    // The first critical goes out at once; the rest wait for the minute tick.
    if (input.level === 'critical' && now - lastUrgentMail > 60_000) void flushUrgent();
  } catch (err: any) {
    console.warn('[Security] alert failed:', err?.message ?? err);
  }
}

async function store(p: Pending) {
  if (!storing) return;
  await exec(
    `INSERT INTO security_events (kind, severity, token_id, method, path, host, ip, user_agent, detail)
     VALUES ('attack', ?, NULL, ?, ?, NULL, ?, ?, ?)`,
    [p.level === 'info' ? 'low' : 'high', clip(p.type, 10).toUpperCase(), clip(p.title, 300), clip(p.ip || '-', 64), clip(p.userAgent, 300) || null,
      JSON.stringify({ level: p.level, what: p.what, country: p.country ?? null, ...(p.details ?? {}) }).slice(0, 16_000)],
  ).catch((err) => console.warn('[Security] could not store alert:', err.message));
}

// ── Email layout ─────────────────────────────────────────────────────────────

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const COLOR: Record<Level, string> = { critical: '#c62828', warning: '#e65100', info: '#455a64' };
const LABEL: Record<Level, string> = { critical: 'CRITICAL', warning: 'WARNING', info: 'INFO' };

function when(d: Date): string {
  const tz = process.env.ALERT_TIMEZONE || 'Asia/Kuala_Lumpur';
  let local = '';
  try { local = d.toLocaleString('en-GB', { timeZone: tz, dateStyle: 'medium', timeStyle: 'medium' }) + ` (${tz})`; } catch { /* bad tz */ }
  return `${d.toISOString().replace('T', ' ').slice(0, 19)} UTC${local ? ` · ${local}` : ''}`;
}

function facts(p: Pending): [string, string][] {
  const rows: [string, string][] = [['Time', when(p.at)]];
  if (p.count > 1) rows.push(['Repeated', `${p.count} times since ${when(p.firstAt)}`]);
  if (p.ip) rows.push(['IP address', `${p.ip}${p.country ? ` (${p.country})` : ''}`]);
  if (p.userAgent) rows.push(['Device / tool', clip(p.userAgent, 200)]);
  for (const [k, v] of Object.entries(p.details ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    rows.push([k, clip(Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : v, 600)]);
  }
  return rows;
}

const ipLinks = (ip?: string | null) => (ip && ip !== '-' ? `https://www.abuseipdb.com/check/${encodeURIComponent(ip)}` : '');

function renderOne(p: Pending): { text: string; html: string } {
  const rows = facts(p);
  const lookup = ipLinks(p.ip);
  const text = [
    `[${LABEL[p.level]}] ${p.title}`,
    p.what,
    '',
    ...rows.map(([k, v]) => `${k.padEnd(18)} ${v}`),
    ...(lookup ? [`${'Look up IP'.padEnd(18)} ${lookup}`] : []),
    ...(p.action ? ['', `What to do: ${p.action}`] : []),
  ].join('\n');
  const html = `<div style="border-left:4px solid ${COLOR[p.level]};padding:10px 14px;margin:0 0 18px;background:#fafafa">
<div style="font:600 12px/1 sans-serif;color:${COLOR[p.level]};letter-spacing:.06em">${LABEL[p.level]}</div>
<div style="font:600 16px/1.4 sans-serif;color:#111;margin:6px 0">${esc(p.title)}</div>
<div style="font:14px/1.5 sans-serif;color:#333;margin-bottom:8px">${esc(p.what)}</div>
<table style="font:13px/1.5 sans-serif;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#666;padding:2px 14px 2px 0;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="color:#111;font-family:monospace;word-break:break-all">${esc(v)}</td></tr>`).join('')}
${lookup ? `<tr><td style="color:#666;padding:2px 14px 2px 0">Look up IP</td><td><a href="${esc(lookup)}">${esc(lookup)}</a></td></tr>` : ''}</table>
${p.action ? `<div style="font:14px/1.5 sans-serif;color:#111;margin-top:10px"><b>What to do:</b> ${esc(p.action)}</div>` : ''}
</div>`;
  return { text, html };
}

function wrap(intro: string, bodies: { text: string; html: string }[], footer: string) {
  const consoleUrl = `${websiteUrl()}/admin/activity`;
  const text = [intro, '', ...bodies.map((b) => b.text).join('\n\n----------\n\n').split('\n'), '', footer, `Console: ${consoleUrl}`].join('\n');
  const html = `<div style="max-width:680px;margin:0 auto;padding:8px">
<p style="font:14px/1.5 sans-serif;color:#333">${esc(intro)}</p>
${bodies.map((b) => b.html).join('\n')}
<p style="font:12px/1.5 sans-serif;color:#777">${esc(footer)} <a href="${esc(consoleUrl)}">Open Admin → Activity → Security</a></p></div>`;
  return { text, html };
}

/** Mails everything critical/warning that is waiting. Exported for tests. */
export async function flushUrgent(): Promise<void> {
  if (!urgent.length) return;
  const items = urgent.splice(0);
  for (const p of items) { const s = lastByKey.get(p.key); if (s?.pending === p) s.pending = null; }
  if (!underCap()) { summary.push(...items); suppressed += items.length; return; }
  sentThisHour += 1;
  lastUrgentMail = Date.now();
  const top = items.some((p) => p.level === 'critical') ? 'critical' : 'warning';
  items.sort((a, b) => (a.level === b.level ? 0 : a.level === 'critical' ? -1 : 1));
  const subject = items.length === 1
    ? `[GoalStream security] ${LABEL[items[0].level]}: ${clip(items[0].title, 140)}`
    : `[GoalStream security] ${LABEL[top]}: ${items.length} attacks — ${clip(items[0].title, 100)}`;
  const { text, html } = wrap(
    items.length === 1 ? 'The server noticed an attack.' : `The server noticed ${items.length} attacks in the last minute.`,
    items.map(renderOne),
    'Attackers are blocked automatically where shown. Nothing is needed unless a "What to do" says so.',
  );
  await deliver(subject, text, html);
}

/** The 15-minute summary of routine events. Exported for tests. */
export async function flushSummary(): Promise<void> {
  if (!summary.length && !suppressed) return;
  const items = summary.splice(0);
  for (const p of items) { const s = lastByKey.get(p.key); if (s?.pending === p) s.pending = null; }
  const capped = suppressed;
  suppressed = 0;
  if (!items.length) return;
  const byType = new Map<string, number>();
  for (const p of items) byType.set(p.type, (byType.get(p.type) ?? 0) + p.count);
  const counts = [...byType.entries()].map(([t, n]) => `${t} ${n}`).join(', ');
  const shown = items.slice(-40);
  const { text, html } = wrap(
    `Summary of the last 15 minutes: ${items.length} event group${items.length === 1 ? '' : 's'} (${counts}).${capped ? ` ${capped} of them were urgent but over the hourly mail limit.` : ''}${items.length > shown.length ? ` The latest ${shown.length} are below.` : ''}`,
    shown.map(renderOne),
    'Routine internet noise is normal. Urgent attacks are mailed separately within a minute.',
  );
  sentThisHour += 1;
  await deliver(`[GoalStream security] Summary: ${items.length} event group${items.length === 1 ? '' : 's'} (${counts})`, text, html);
}

// ── Detectors for the real site ──────────────────────────────────────────────

interface Who { ip: string; country?: string | null; userAgent?: string | null }

const failsByIp = new Map<string, { times: number[]; users: Set<string> }>();
let globalFails: { at: number; ip: string }[] = [];
const IP_WINDOW = 15 * 60_000;
const GLOBAL_WINDOW = 10 * 60_000;

/** A failed sign-in (wrong password or unknown user). Called by POST /api/auth/login. */
export function loginFailed(who: Who, username: string, account: { id: number; username: string; role: string } | null, lockedMinutes = 0) {
  const now = Date.now();
  const rec = failsByIp.get(who.ip) ?? { times: [], users: new Set<string>() };
  rec.times = rec.times.filter((t) => now - t < IP_WINDOW);
  rec.times.push(now);
  if (rec.users.size < 30) rec.users.add(clip(username, 60));
  failsByIp.set(who.ip, rec);
  if (failsByIp.size > 50_000) failsByIp.delete(failsByIp.keys().next().value!);

  const perIp = num('ALERT_LOGIN_FAILS_PER_IP', 10);
  if (rec.times.length === perIp) {
    raise({
      level: 'warning', type: 'LOGIN', key: `guess:${who.ip}`, ...who,
      title: `Password guessing from ${who.ip}`,
      what: `${perIp} failed sign-ins from one address in 15 minutes. Further attempts from it are refused for 15 minutes.`,
      details: { 'Usernames tried': [...rec.users] },
      action: 'Nothing, unless a username tried is a real admin — then make sure its password is strong and unique.',
    });
  }

  if (account?.role === 'admin') {
    raise({
      level: 'warning', type: 'ADMIN', key: `adminfail:${account.id}:${who.ip}`, ...who,
      title: `Wrong password on admin account "${account.username}"`,
      what: 'Someone tried to sign in to an admin account with a wrong password.',
      details: { Account: account.username },
      action: 'If this wasn\'t you or another admin, change that account\'s password.',
    });
  }

  if (account && lockedMinutes) {
    raise({
      level: 'warning', type: 'LOCKED', key: `locked:${account.id}`, ...who,
      title: `Account "${account.username}" locked after repeated wrong passwords`,
      what: `The account is locked for ${lockedMinutes} minutes.`,
      details: { Account: account.username, Role: account.role },
      action: account.role === 'admin' ? 'An admin account is being targeted: change its password if in doubt.' : 'Nothing; it unlocks by itself.',
    });
  }

  // Many addresses failing at once: credential stuffing (each address stays
  // under the per-IP limit, so only the total shows it).
  globalFails = globalFails.filter((f) => now - f.at < GLOBAL_WINDOW);
  globalFails.push({ at: now, ip: who.ip });
  if (globalFails.length > 20_000) globalFails = globalFails.slice(-20_000);
  const ips = new Set(globalFails.map((f) => f.ip));
  if (globalFails.length >= num('ALERT_STUFFING_FAILS', 40) && ips.size >= num('ALERT_STUFFING_IPS', 8)) {
    raise({
      level: 'critical', type: 'STUFFING', key: 'stuffing',
      title: `Credential-stuffing attack: ${globalFails.length} failed sign-ins from ${ips.size} addresses`,
      what: 'Failed sign-ins are coming from many addresses at once — usually stolen password lists being tried against your users.',
      details: { 'Failed sign-ins (10 min)': globalFails.length, Addresses: ips.size, 'Sample addresses': [...ips].slice(0, 12) },
      action: 'Turn on the Turnstile check on the login form if it is not on; consider Cloudflare\'s "Under Attack" mode for a while.',
    });
  }
}

/** An admin typed the right password but a wrong emailed code. */
export function adminCodeFailed(who: Who, account: { id: number; username: string }) {
  raise({
    level: 'critical', type: 'ADMIN2FA', key: `admin2fa:${account.id}:${who.ip}`, ...who,
    title: `Correct password but wrong code on admin "${account.username}"`,
    what: 'Someone knows this admin account\'s password: they passed the password step, then entered a wrong emailed code.',
    details: { Account: account.username },
    action: 'If this wasn\'t you, change this account\'s password NOW (the password is known to someone else) and check its mailbox is secure.',
  });
}

const rateLimitedIps = new Map<string, number>();

/** An address went over the general request limit. */
export function rateLimited(who: Who, path: string) {
  const now = Date.now();
  rateLimitedIps.set(who.ip, now);
  for (const [ip, at] of rateLimitedIps) if (now - at > 5 * 60_000) rateLimitedIps.delete(ip);
  raise({
    level: 'info', type: 'FLOOD', key: `rate:${who.ip}`, ...who,
    title: `Request limit exceeded by ${who.ip}`,
    what: 'One address sent more requests than allowed in a minute (scraping or a script).',
    details: { 'Example path': clip(path, 200) },
  });
  if (rateLimitedIps.size >= num('ALERT_FLOOD_IPS', 15)) {
    raise({
      level: 'critical', type: 'DDOS', key: 'flood',
      title: `Possible flood / DDoS: ${rateLimitedIps.size} addresses over the limit in 5 minutes`,
      what: 'Many addresses are hitting the request limit at the same time.',
      details: { Addresses: rateLimitedIps.size, 'Sample addresses': [...rateLimitedIps.keys()].slice(0, 12) },
      action: 'Check the site still loads. If it is slow, turn on Cloudflare\'s "Under Attack" mode until it passes.',
    });
  }
}

// ── Timers ───────────────────────────────────────────────────────────────────

let started = false;
export function start() {
  if (started) return;
  started = true;
  setInterval(() => void flushUrgent(), 60_000).unref();
  setInterval(() => void flushSummary(), 15 * 60_000).unref();
}

/** Tests: forget all state. */
export function reset() {
  lastByKey.clear(); urgent = []; summary = []; sentThisHour = 0; hourStart = Date.now(); lastUrgentMail = 0; suppressed = 0;
  failsByIp.clear(); globalFails = []; rateLimitedIps.clear();
}
