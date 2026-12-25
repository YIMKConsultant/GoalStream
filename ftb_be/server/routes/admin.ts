import * as crashes from '../db/crashes.js';
import * as trap from '../trap.js';
import * as securityAlerts from '../securityAlerts.js';
import { mailConfigured } from '../mail/mailer.js';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { ROLES, users, type Role } from '../db/users.js';
import { sessions } from '../db/sessions.js';
import { audit, auditLog, authHistory } from '../db/events.js';
import { favorites } from '../db/favorites.js';
import { LIMIT_ROLES, isValidLimit, limits, quota, userWatchSummary, type LimitRole } from '../db/watch.js';
import * as stats from '../db/stats.js';
import * as apiCalls from '../db/apiCalls.js';
import { describeRange, parseRange } from '../timeRange.js';
import * as maintenance from '../maintenance.js';
import {
  EMAIL_RE, clearFailures, guessingBlocked, hashPassword, recordFailure, requireAdmin, trustedIp,
  validateNewAccount, verifyPassword,
} from '../auth.js';
import * as box from '../secretBox.js';
import { rapidApiService } from '../rapidApi.js';
import * as presence from '../presence.js';
import * as settings from '../settingsStore.js';
import { notify } from '../mail/mailer.js';
import { accountStatusMail, passwordChangedMail, roleChangedMail, welcomeMail } from '../mail/templates.js';
import { appsAdminRouter } from './apps.js';
import { adsAdminRouter } from './ads.js';
import { streamsAdminRouter } from './streams.js';
import { ticketsAdminRouter } from './tickets.js';
import {
  ALL_PERMISSIONS, PERMISSIONS, canEdit, canView, readAccess, requirePermission, sameAccess, serializeAccess, type Access,
} from '../permissions.js';

/**
 * /api/admin — the console's control plane. Admin role only; every route
 * re-checks it on the server. Every change is written to admin_audit_log.
 *
 * Each admin also has an access level per section (server/permissions.ts):
 * every section below is guarded by the one it needs — view is enough to
 * read (GET), edit is needed to change anything. Only the Overview is open
 * to all. Admin accounts themselves are managed with Access control.
 *
 * There is no built-in admin account: sign up normally, then in Workbench
 *   CALL make_admin('your_username');
 */
export const adminRouter = Router();
adminRouter.use(requireAdmin);

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

const actorOf = (req: Request) => ({ id: req.user!.id, username: req.user!.username });
const log = (req: Request, action: string, target?: { type: string; id: string | number }, details?: unknown) =>
  audit(actorOf(req), action, target, details, trustedIp(req));

// ── Android app releases (see routes/apps.ts) ───────────────────────────────

adminRouter.use('/apps', requirePermission('apps'), appsAdminRouter);

// ── Our own ads (see routes/ads.ts) ─────────────────────────────────────────

adminRouter.use('/ads', requirePermission('ads'), adsAdminRouter);

// ── Support tickets from the profile contact form (see routes/tickets.ts) ───

adminRouter.use('/tickets', requirePermission('tickets'), ticketsAdminRouter);

// ── Streams: admin-added and switched-off stream links (see routes/streams.ts) ──

adminRouter.use('/streams', requirePermission('matches'), streamsAdminRouter);

// ── Access control: the permission catalog, for the console's access form ───

adminRouter.get('/permissions', (_req, res) => {
  res.json(ALL_PERMISSIONS.map((id) => ({ id, ...PERMISSIONS[id], levels: ['none', ...PERMISSIONS[id].levels] })));
});

// ── Overview ────────────────────────────────────────────────────────────────

adminRouter.get('/stats', route(async (_req, res) => {
  // The feed numbers come from the same cache the public pages read, so this
  // costs no extra RapidAPI requests.
  const [status, matches, leagues, teams, accounts, roleLimits, watchToday] = await Promise.all([
    rapidApiService.getStatus(),
    rapidApiService.getMatches({ status: 'all' }),
    rapidApiService.getLeagues(),
    rapidApiService.getTeams(),
    users.counts(),
    limits.all(),
    stats.todayByRole(),
  ]);

  const byStatus = { live: 0, upcoming: 0, finished: 0 };
  let withStreams = 0;
  for (const m of matches) {
    if (m.status === 'LIVE' || m.status === 'HT') byStatus.live++;
    else if (m.status === 'UPCOMING') byStatus.upcoming++;
    else byStatus.finished++;
    if (m.streams?.length) withStreams++;
  }

  const topLeagues = [...leagues]
    .sort((a, b) => b.liveMatches - a.liveMatches || b.upcomingMatches - a.upcomingMatches || b.totalMatches - a.totalMatches)
    .slice(0, 8)
    .map(({ id, name, country, logo, liveMatches, upcomingMatches, totalMatches }) => ({ id, name, country, logo, liveMatches, upcomingMatches, totalMatches }));

  res.json({
    accounts,
    presence: presence.snapshot(),
    limits: roleLimits,
    watch_today: watchToday,
    feed: {
      connected: status.hasRapidApiKey,
      updated_at: status.feedUpdatedAt,
      upstream_error: status.upstreamError,
      quota: status.quota ?? null,
      matches: matches.length,
      ...byStatus,
      with_streams: withStreams,
      leagues: leagues.length,
      teams: teams.length,
    },
    top_leagues: topLeagues,
  });
}));

// Who is online, with IPs — part of activity tracking.
adminRouter.get('/presence', requirePermission('activity'), (_req, res) => {
  res.json(presence.detail());
});

// ── Daily watch limits ──────────────────────────────────────────────────────

// User control reads the role limits too, to show each account's effective limit.
adminRouter.get('/limits', requirePermission('limits', 'users'), route(async (_req, res) => {
  res.json(await limits.detailed());
}));

/** Body: { guest?: n, user?: n, superuser?: n } — -1 unlimited, 0 blocked, n per day. */
adminRouter.put('/limits', requirePermission('limits'), route(async (req, res) => {
  const body = req.body ?? {};
  const values: Partial<Record<LimitRole, number>> = {};
  for (const role of LIMIT_ROLES) {
    if (body[role] === undefined) continue;
    const n = Number(body[role]);
    if (!isValidLimit(n)) return res.status(422).json({ detail: `The ${role} limit must be -1 (unlimited), 0 (blocked) or a whole number up to 10000` });
    values[role] = n;
  }
  if (!Object.keys(values).length) return res.status(422).json({ detail: 'Nothing to change' });
  const before = await limits.all();
  await limits.set(values, req.user!.id);
  await log(req, 'limits.update', undefined, { before: Object.fromEntries(Object.keys(values).map((k) => [k, before[k as LimitRole]])), after: values });
  res.json(await limits.detailed());
}));

// ── Analytics ───────────────────────────────────────────────────────────────

// Every Activity report takes the same window: ?range=1h|12h|24h|7d|30d|90d,
// or ?from=…&to=… (ISO date and time), or the older ?days=N (server/timeRange.ts).
adminRouter.get('/analytics', requirePermission('activity'), route(async (req, res) => {
  const parsed = parseRange(req.query);
  if (parsed.error !== null) return res.status(400).json({ detail: parsed.error });
  const [report, today] = await Promise.all([stats.activity(parsed.range), stats.todayByRole()]);
  res.json({ ...report, today_by_role: today });
}));

// ── Maintenance mode (see server/maintenance.ts) ────────────────────────────

async function maintenanceJson() {
  const s = maintenance.current();
  const by = s.updatedBy ? await users.get(s.updatedBy).catch(() => null) : null;
  return {
    enabled: s.enabled,
    message: s.message,
    default_message: maintenance.DEFAULT_MESSAGE,
    message_max: maintenance.MESSAGE_MAX,
    ends_at: s.endsAt,
    updated_at: s.updatedAt,
    updated_by: by ? by.username : null,
    retry_after: s.enabled ? maintenance.retryAfterSeconds() : null,
  };
}

adminRouter.get('/maintenance', requirePermission('settings'), route(async (_req, res) => {
  res.json(await maintenanceJson());
}));

/** Switch maintenance on or off, or change its message / estimated return. Takes effect at once everywhere. */
adminRouter.put('/maintenance', requirePermission('settings'), route(async (req, res) => {
  const body = req.body ?? {};
  const problem = maintenance.validate(body);
  if (problem) return res.status(400).json({ detail: problem });
  const before = maintenance.current();
  const input = { enabled: body.enabled as boolean, message: typeof body.message === 'string' ? body.message : before.message, ends_at: body.ends_at ? String(body.ends_at) : null };
  await maintenance.set(input, req.user!.id);
  const action = input.enabled === before.enabled ? 'maintenance.update' : input.enabled ? 'maintenance.enable' : 'maintenance.disable';
  await log(req, action, undefined, { message: input.message.trim() || '(default)', ends_at: input.ends_at ?? '(none)' });
  res.json(await maintenanceJson());
}));

/** Activity → API calls: upstream (RapidAPI) and incoming (this API), per day and endpoint, with the plan's counters. */
adminRouter.get('/api-calls', requirePermission('activity'), route(async (req, res) => {
  const parsed = parseRange(req.query);
  if (parsed.error !== null) return res.status(400).json({ detail: parsed.error });
  const [report, status] = await Promise.all([apiCalls.report(parsed.range), rapidApiService.getStatus()]);
  res.json({ ...report, quota: status.quota ?? null, schedule: status.schedule ?? null });
}));

// App and website crash reports, grouped by error (server/db/crashes.ts).
adminRouter.get('/crashes', requirePermission('activity'), route(async (req, res) => {
  const parsed = parseRange(req.query, { fallback: '7d' });
  if (parsed.error !== null) return res.status(400).json({ detail: parsed.error });
  const { from, to } = parsed.range;
  // Crash reports are kept crashes.keepDays() days; an older start finds nothing before that.
  res.json({ range: describeRange(parsed.range), keep_days: crashes.keepDays(), items: await crashes.summary(from, to) });
}));

// The trap (server/trap.ts): bait visits, tripwires and blocked IPs.
adminRouter.get('/security', requirePermission('activity'), route(async (_req, res) => {
  res.json(await trap.report());
}));

/** Sends a test security alert right away, to check the emails arrive. A change, so API settings at edit. */
adminRouter.post('/security/test-alert', requirePermission('settings'), route(async (req, res) => {
  const to = securityAlerts.recipients();
  securityAlerts.raise({
    level: 'critical', type: 'TEST', key: `test:${Date.now()}`,
    ip: trustedIp(req), country: req.get('cf-ipcountry') ?? null, userAgent: req.get('user-agent') ?? null,
    title: 'Test alert from the admin console',
    what: `${req.user!.username} sent this test to check that security alerts reach you. Real alerts look like this.`,
    details: { 'Sent by': req.user!.username, Recipients: to },
    action: 'Nothing — this is a test.',
  });
  await securityAlerts.flushUrgent();
  await log(req, 'security.test_alert', undefined, { recipients: to });
  res.json({ ok: true, recipients: to, mail_configured: mailConfigured() });
}));

/** Lift a trap block early (e.g. your own IP after testing). A change, so API settings at edit. */
adminRouter.post('/security/unblock', requirePermission('settings'), route(async (req, res) => {
  const ip = String(req.body?.ip ?? '').trim();
  if (!ip) return res.status(422).json({ detail: 'Give the IP to unblock' });
  const was = trap.unblock(ip);
  await log(req, 'security.unblock', undefined, { ip, was_blocked: was });
  res.json({ ok: true, was_blocked: was });
}));

adminRouter.get('/audit', requirePermission('activity'), route(async (req, res) => {
  res.json(await auditLog(Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000)));
}));

// ── Users ───────────────────────────────────────────────────────────────────
//
// User control manages user / superuser accounts. Anything that touches an
// admin account — or makes someone an admin, or changes what an admin may
// do — needs Access control. Either one at view lists and opens accounts;
// changing them needs edit. There must always be one active admin with
// Access control at edit, so nobody can lock the console out.

const viewUsers = requirePermission('users', 'access');

/** May the signed-in admin change this account? Admin accounts need Access control, others User control — both at edit. */
const mayManage = (req: Request, role: Role) => (role === 'admin' ? canEdit(req, 'access') : canEdit(req, 'users'));

const deniedFor = (req: Request, role: Role) => {
  const p = role === 'admin' ? 'access' : 'users';
  const kind = role === 'admin' ? 'admin' : 'user';
  return canView(req, p)
    ? `You can only view ${kind} accounts — changing them needs ${PERMISSIONS[p].label} at edit`
    : `Managing ${kind} accounts needs ${PERMISSIONS[p].label}`;
};

/** Can this account manage admins (Access control at edit)? There must always be one active. */
const hasAccess = (u: { role: Role; status: string; access: Access }) =>
  u.role === 'admin' && u.status === 'active' && u.access.access === 'edit';

adminRouter.get('/users', viewUsers, route(async (req, res) => {
  res.json(await users.list({
    q: String(req.query.q ?? '').trim() || undefined,
    role: req.query.role ? String(req.query.role) : undefined,
    status: req.query.status ? String(req.query.status) : undefined,
  }));
}));

adminRouter.get('/users/:id', viewUsers, route(async (req, res) => {
  const id = Number(req.params.id);
  const user = await users.getForAdmin(id);
  if (!user) return res.status(404).json({ detail: 'User not found' });
  const [activeSessions, history, watch, favCount, q] = await Promise.all([
    sessions.listActive(id),
    authHistory(id, 50),
    userWatchSummary(id),
    favorites.count(id),
    quota({ userId: id, role: user.role, personalLimit: user.daily_watch_limit, ip: '', client: 'web', deviceId: null }),
  ]);
  res.json({
    user,
    // What the viewer may do with this account, so the console can grey out the rest.
    can_manage: mayManage(req, user.role),
    can_grant_admin: canEdit(req, 'access'),
    quota: { limit: q.limit, used: q.used, remaining: q.remaining, resets_at: q.resets_at },
    sessions: activeSessions.map(({ sid, client, user_agent, ip, country, created_at, last_used_at }) => ({ id: sid, client, user_agent, ip, country, created_at, last_used_at })),
    auth_history: history,
    watch,
    favorites: favCount,
  });
}));

function readLimit(v: unknown): { ok: true; value: number | null } | { ok: false } {
  if (v === null || v === '' ) return { ok: true, value: null };
  const n = Number(v);
  return isValidLimit(n) ? { ok: true, value: n } : { ok: false };
}

adminRouter.post('/users', viewUsers, route(async (req, res) => {
  const body = req.body ?? {};
  const problem = validateNewAccount(body);
  if (problem) return res.status(422).json({ detail: problem });
  const role: Role = ROLES.includes(body.role) ? body.role : 'user';
  if (!mayManage(req, role)) return res.status(403).json({ detail: deniedFor(req, role) });

  // A new admin has exactly what is given — nothing (Overview only) if nothing is.
  let access: Access = {};
  if (role === 'admin' && body.permissions !== undefined) {
    const p = readAccess(body.permissions);
    if ('error' in p) return res.status(422).json({ detail: p.error });
    access = p.value;
  }

  const username = String(body.username).trim();
  const email = String(body.email).trim().toLowerCase();
  if (await users.taken(username, email)) return res.status(409).json({ detail: 'Username or email already taken' });

  const created = await users.create({
    username, email,
    password_hash: await hashPassword(String(body.password)),
    role,
    status: body.status === 'disabled' || body.is_active === false ? 'disabled' : 'active',
    admin_permissions: role === 'admin' ? serializeAccess(access) : null,
  });
  const extra: Parameters<typeof users.update>[1] = {};
  if (body.daily_watch_limit !== undefined) {
    const l = readLimit(body.daily_watch_limit);
    if (!l.ok) return res.status(422).json({ detail: 'Daily limit must be empty, -1, 0 or a whole number' });
    extra.daily_watch_limit = l.value;
  }
  if (body.notes !== undefined) extra.notes = String(body.notes ?? '').slice(0, 500) || null;
  const user = await users.update(created.id, extra);
  await log(req, 'user.create', { type: 'user', id: created.id }, {
    username, role, daily_watch_limit: extra.daily_watch_limit ?? null, ...(role === 'admin' ? { access } : {}),
  });
  if (user && user.status === 'active') {
    const roleLimits = await limits.all();
    const limit = role === 'admin' ? -1 : user.daily_watch_limit ?? roleLimits[role as LimitRole];
    notify(welcomeMail(email, username, limit));
  }
  res.status(201).json(user);
}));

adminRouter.patch('/users/:id', viewUsers, route(async (req, res) => {
  const actor = req.user!;
  const id = Number(req.params.id);
  const user = await users.getForAdmin(id);
  if (!user) return res.status(404).json({ detail: 'User not found' });
  if (!mayManage(req, user.role)) return res.status(403).json({ detail: deniedFor(req, user.role) });

  const body = req.body ?? {};
  const changes: Parameters<typeof users.update>[1] = {};

  if (body.role !== undefined) {
    if (!ROLES.includes(body.role)) return res.status(422).json({ detail: 'Role must be user, superuser or admin' });
    if (body.role === 'admin' && user.role !== 'admin' && !canEdit(req, 'access')) {
      return res.status(403).json({ detail: 'Making someone an admin needs Access control' });
    }
    changes.role = body.role;
  }
  const nextRole: Role = changes.role ?? user.role;

  // Access levels: Access control at edit only, and only for (future) admins.
  let nextAccess: Access = user.access;
  if (body.permissions !== undefined) {
    if (!canEdit(req, 'access')) return res.status(403).json({ detail: 'Changing what an admin can do needs Access control at edit' });
    if (nextRole !== 'admin') return res.status(422).json({ detail: 'Only admins have permissions' });
    const p = readAccess(body.permissions);
    if ('error' in p) return res.status(422).json({ detail: p.error });
    nextAccess = p.value;
    changes.admin_permissions = serializeAccess(p.value);
  }
  if (changes.role && changes.role !== user.role) {
    if (changes.role === 'admin' && body.permissions === undefined) {
      // A new admin starts with nothing but the Overview until given access.
      nextAccess = {};
      changes.admin_permissions = '';
    } else if (changes.role !== 'admin') {
      nextAccess = {};
      changes.admin_permissions = null;
    }
  }

  const status = body.status ?? (body.is_active === undefined ? undefined : body.is_active ? 'active' : 'disabled');
  if (status !== undefined) {
    if (status !== 'active' && status !== 'disabled') return res.status(422).json({ detail: 'Status must be active or disabled' });
    changes.status = status;
  }

  // Stripping your own access is the classic way to lock everyone out.
  if (id === actor.id) {
    if (changes.role && changes.role !== 'admin') return res.status(400).json({ detail: "You can't remove your own admin role" });
    if (changes.status === 'disabled') return res.status(400).json({ detail: "You can't disable your own account" });
    if (user.access.access === 'edit' && nextAccess.access !== 'edit') {
      return res.status(400).json({ detail: "You can't lower your own Access control — ask another admin with it" });
    }
  }
  const after = { role: nextRole, status: changes.status ?? user.status, access: nextAccess };
  if (hasAccess(user) && !hasAccess(after) && (await users.countAccessAdmins()) <= 1) {
    return res.status(400).json({ detail: "That's the last admin with Access control — give it to someone else first" });
  }

  if (body.daily_watch_limit !== undefined) {
    const l = readLimit(body.daily_watch_limit);
    if (!l.ok) return res.status(422).json({ detail: 'Daily limit must be empty (role default), -1 (unlimited), 0 (blocked) or a whole number' });
    changes.daily_watch_limit = l.value;
  }
  if (body.notes !== undefined) changes.notes = String(body.notes ?? '').slice(0, 500) || null;

  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(422).json({ detail: 'Enter a valid email address' });
    if (await users.taken('\u0000', email, id)) return res.status(409).json({ detail: 'That email is already in use' });
    changes.email = email;
  }

  let passwordChanged = false;
  if (body.password !== undefined && body.password !== '') {
    const password = String(body.password);
    if (password.length < 8) return res.status(422).json({ detail: 'Password must be at least 8 characters' });
    changes.password_hash = await hashPassword(password);
    passwordChanged = true;
  }

  const updated = await users.update(id, changes);
  // A disabled account or a reset password ends every sign-in at once.
  if (changes.status === 'disabled' || (passwordChanged && id !== actor.id)) await sessions.revokeAll(id);

  const { password_hash: _hidden, admin_permissions: _perms, ...logged } = changes;
  const permsChanged = _perms !== undefined && !sameAccess(user.access, nextAccess);
  await log(req, 'user.update', { type: 'user', id }, {
    ...logged,
    ...(passwordChanged ? { password: 'reset' } : {}),
    ...(permsChanged ? { access: { before: user.access, after: nextAccess } } : {}),
  });

  // Tell the person what changed on their account (to the address it has now).
  if (updated && id !== actor.id) {
    const to = updated.email;
    if (changes.status && changes.status !== user.status) notify(accountStatusMail(to, updated.username, changes.status === 'active'));
    if (changes.role && changes.role !== user.role) {
      const roleLimits = await limits.all();
      const limit = changes.role === 'admin' ? -1 : updated.daily_watch_limit ?? roleLimits[changes.role as LimitRole];
      notify(roleChangedMail(to, updated.username, changes.role, limit));
    }
    if (passwordChanged) notify(passwordChangedMail(to, updated.username, 'admin'));
  }
  res.json(updated);
}));

adminRouter.post('/users/:id/sessions/revoke', viewUsers, route(async (req, res) => {
  const id = Number(req.params.id);
  const user = await users.get(id);
  if (!user) return res.status(404).json({ detail: 'User not found' });
  if (!mayManage(req, user.role) && id !== req.user!.id) return res.status(403).json({ detail: deniedFor(req, user.role) });
  const ended = await sessions.revokeAll(id, id === req.user!.id ? req.sid : undefined);
  await log(req, 'user.sessions_revoked', { type: 'user', id }, { ended });
  res.json({ ended });
}));

adminRouter.delete('/users/:id', viewUsers, route(async (req, res) => {
  const id = Number(req.params.id);
  const user = await users.get(id);
  if (!user) return res.status(404).json({ detail: 'User not found' });
  if (id === req.user!.id) return res.status(400).json({ detail: "You can't delete your own account" });
  if (!mayManage(req, user.role)) return res.status(403).json({ detail: deniedFor(req, user.role) });
  if (hasAccess(user) && (await users.countAccessAdmins()) <= 1) {
    return res.status(400).json({ detail: "That's the last admin with Access control" });
  }
  await users.delete(id);
  await log(req, 'user.delete', { type: 'user', id }, { username: user.username, role: user.role });
  res.status(204).end();
}));

// ── Settings ────────────────────────────────────────────────────────────────

/** The advertising switches (ADS_*) belong to Ads control; everything else to API settings. */
const isAdSetting = (key: string) => key.startsWith('ADS_');
const maySee = (req: Request, key: string) => canView(req, 'settings') || (isAdSetting(key) && canView(req, 'ads'));
const maySet = (req: Request, key: string) => canEdit(req, 'settings') || (isAdSetting(key) && canEdit(req, 'ads'));

function readSettings(req: Request) {
  return Object.entries(settings.EDITABLE).filter(([key]) => maySee(req, key)).map(([key, spec]) => {
    const value = settings.get(key);
    return {
      key,
      label: spec.label,
      hint: spec.hint,
      secret: spec.secret,
      // False with view-only access: the console shows it read-only (the PUT refuses it either way).
      editable: maySet(req, key),
      // Secrets never leave the server in full.
      value: spec.secret ? settings.mask(value) : value,
      is_set: value !== '',
      source: settings.isOverridden(key) ? 'admin' : settings.envValue(key) ? 'env' : 'default',
    };
  });
}

adminRouter.get('/settings', requirePermission('settings', 'ads'), (req, res) => {
  res.json(readSettings(req));
});

/** The public key the page encrypts a new API key with before sending it. */
adminRouter.get('/settings/transport-key', requirePermission('settings'), (_req, res) => {
  res.json({ algorithm: 'RSA-OAEP-256', spki: box.transportPublicKey() });
});

/**
 * Secret values arrive as `<NAME>_enc` — RSA-OAEP ciphertext made in the
 * browser — never in plain text. Returns the decrypted map, or an error.
 */
function readSecrets(body: any): { values: Record<string, string> } | { error: string } {
  const values: Record<string, string> = {};
  for (const [key, spec] of Object.entries(settings.EDITABLE)) {
    if (!spec.secret) continue;
    if (typeof body?.[key] === 'string' && body[key] !== '') {
      return { error: `${spec.label} must be sent encrypted — reload the page and try again` };
    }
    if (body?.[`${key}_enc`] !== undefined) {
      try {
        values[key] = box.decryptTransport(String(body[`${key}_enc`])).trim();
      } catch {
        // The key pair is regenerated on every server start.
        return { error: 'The server restarted since this page loaded — reload the page and try again' };
      }
    } else if (body?.[key] === '') {
      values[key] = '';   // explicit clear: fall back to .env
    }
  }
  return { values };
}

/** Changing or switching a secret needs the admin's password, not just a session. */
async function confirmPassword(req: express.Request): Promise<string | null> {
  const password = String(req.body?.password ?? '');
  if (!password) return 'Confirm with your password';
  const ip = trustedIp(req);
  const wait = guessingBlocked(ip);
  if (wait) return `Too many wrong passwords. Try again in ${wait} min.`;
  const hash = await users.passwordHash(req.user!.id);
  if (!hash || !(await verifyPassword(password, hash))) {
    recordFailure(ip);
    return 'Password is incorrect';
  }
  clearFailures(ip);
  return null;
}

/**
 * Save overrides. Only the keys sent are touched; an empty string removes the
 * override so that setting falls back to .env. Takes effect immediately, and
 * a replaced key is kept in the key history.
 */
adminRouter.put('/settings', requirePermission('settings', 'ads'), route(async (req, res) => {
  const body = req.body ?? {};
  const secrets = readSecrets(body);
  if ('error' in secrets) return res.status(422).json({ detail: secrets.error });

  const values: Record<string, string> = { ...secrets.values };
  for (const [key, spec] of Object.entries(settings.EDITABLE)) {
    if (!spec.secret && body[key] !== undefined) values[key] = String(body[key] ?? '').trim();
  }
  const denied = Object.keys(values).filter((key) => !maySet(req, key));
  if (denied.length) {
    return res.status(403).json({ code: 'PERMISSION_REQUIRED', detail: `Changing ${denied.map((k) => settings.EDITABLE[k]?.label ?? k).join(', ')} needs edit access to API settings${denied.every(isAdSetting) ? ' or Ads control' : ''}` });
  }
  for (const [key, value] of Object.entries(values)) {
    const problem = settings.validate(key, value);
    if (problem) return res.status(422).json({ detail: problem });
  }

  if (Object.keys(secrets.values).length) {
    const problem = await confirmPassword(req);
    if (problem) return res.status(403).json({ detail: problem });
  }

  await settings.setMany(values, req.user!.id);
  rapidApiService.settingsChanged();
  // Never log a secret — only which settings changed.
  await log(req, 'settings.update', undefined, Object.fromEntries(Object.entries(values).map(([k, v]) =>
    [k, settings.EDITABLE[k]?.secret ? (v ? `••••${v.slice(-4)}` : '(cleared)') : v])));
  res.json(readSettings(req));
}));

/** Try a key before saving it. With no key in the body, tests the current one. */
adminRouter.post('/settings/test', requirePermission('settings'), route(async (req, res) => {
  const secrets = readSecrets(req.body);
  if ('error' in secrets) return res.status(422).json({ detail: secrets.error });
  const key = secrets.values.RAPIDAPI_KEY || settings.get('RAPIDAPI_KEY');
  const host = String(req.body?.RAPIDAPI_HOST ?? '').trim() || settings.get('RAPIDAPI_HOST');
  if (!key) return res.status(422).json({ detail: 'Enter a key to test' });
  const problem = settings.validate('RAPIDAPI_KEY', key);
  if (problem) return res.status(422).json({ detail: problem });
  res.json(await rapidApiService.testConnection(key, host));
}));

// ── Key history: switch back to an earlier key without ever seeing it ───────

adminRouter.get('/settings/keys', requirePermission('settings'), route(async (_req, res) => {
  const current = settings.get('RAPIDAPI_KEY');
  const env = settings.envValue('RAPIDAPI_KEY');
  const currentFp = current ? box.fingerprint(current) : '';
  const envFp = env ? box.fingerprint(env) : '';
  const history = await settings.history('RAPIDAPI_KEY');
  res.json({
    current: current ? { last4: current.slice(-4), source: settings.isOverridden('RAPIDAPI_KEY') ? 'admin' : 'env' } : null,
    // The .env key is offered only when something else is in use.
    env: env && envFp !== currentFp ? { last4: env.slice(-4) } : null,
    // Hide entries that duplicate the current or the .env key.
    history: history
      .filter((h) => h.fingerprint !== currentFp && h.fingerprint !== envFp)
      .map(({ id, last4, first_used, retired_at }) => ({ id, last4, first_used, retired_at })),
  });
}));

/**
 * Copy the key in use. Password-confirmed, and sealed to a one-time public
 * key from the page (secretBox.sealForClient), so the plain key is never in
 * a response body. Each copy is audited.
 */
adminRouter.post('/settings/keys/current/reveal', requirePermission('settings'), route(async (req, res) => {
  const problem = await confirmPassword(req);
  if (problem) return res.status(403).json({ detail: problem });
  const current = settings.get('RAPIDAPI_KEY');
  if (!current) return res.status(404).json({ detail: 'No key is set' });
  try {
    const sealed = box.sealForClient(current, String(req.body?.spki ?? ''));
    await log(req, 'settings.key_copied', undefined, { last4: current.slice(-4) });
    res.json({ sealed });
  } catch {
    res.status(422).json({ detail: 'This browser sent an unusable encryption key — reload the page and try again' });
  }
}));

adminRouter.post('/settings/keys/:id/activate', requirePermission('settings'), route(async (req, res) => {
  const problem = await confirmPassword(req);
  if (problem) return res.status(403).json({ detail: problem });
  if (!(await settings.restore('RAPIDAPI_KEY', Number(req.params.id), req.user!.id))) {
    return res.status(404).json({ detail: 'That key is no longer in the history' });
  }
  rapidApiService.settingsChanged();
  await log(req, 'settings.key_activated', undefined, { history_id: Number(req.params.id) });
  res.json(readSettings(req));
}));

adminRouter.delete('/settings/keys/:id', requirePermission('settings'), route(async (req, res) => {
  const problem = await confirmPassword(req);
  if (problem) return res.status(403).json({ detail: problem });
  await settings.forgetHistory('RAPIDAPI_KEY', Number(req.params.id));
  await log(req, 'settings.key_forgotten', undefined, { history_id: Number(req.params.id) });
  res.status(204).end();
}));
