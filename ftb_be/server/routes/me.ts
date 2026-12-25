import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  EMAIL_RE, clearFailures, guessingBlocked, recordFailure, requestClient, requestMeta, requireUser, verifyPassword,
} from '../auth.js';
import { users } from '../db/users.js';
import { logAuth } from '../db/events.js';
import { OTP_TTL_SECONDS, canSend, consumeOtp, createOtp, normalizeEmail, verifyOtp } from '../db/otps.js';
import { notify } from '../mail/mailer.js';
import { accountDeletedMail, emailChangeCodeMail, emailChangedMail } from '../mail/templates.js';
import { pool } from '../db/pool.js';
import { otpError, sendCodeOr502, throttled } from './auth.js';
import { favorites, type FavoriteInput } from '../db/favorites.js';
import { CATEGORIES, tickets, type Category } from '../db/tickets.js';
import { normalizeMatchId } from '../matchId.js';

/**
 * /api/me — the signed-in user's own data. Favourites are synced here so
 * the same stars show on the website and in the app.
 *
 * Profile details (the profile page):
 *   PATCH /profile              { username } — rename (letters, numbers, . - _)
 *   POST  /email/start          { email, password } — emails a code to the NEW address
 *   POST  /email/verify         { email, code } — switches to it; the old address is told
 *
 * Support tickets (the contact form on the profile page):
 *   GET  /tickets               my tickets, newest activity first
 *   GET  /tickets/unread        how many have a reply I have not read
 *   POST /tickets               { subject, category, message } — open one
 *   GET  /tickets/:id           one ticket with its messages (marks it read)
 *   POST /tickets/:id/messages  { message } — reply (reopens a closed ticket)
 *   POST /tickets/:id/close     I'm done with it
 *
 * Account deletion (Google Play / App Store requirement, also on the website):
 *   POST /delete                { password } — deletes the account for good
 */
export const meRouter = Router();
meRouter.use(requireUser);

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

const MAX_FAVORITES = 500;

function readFavorite(matchId: string, body: any): FavoriteInput {
  return {
    match_id: normalizeMatchId(matchId),
    match_label: body?.match_label ?? body?.label ?? null,
    league: body?.league ?? null,
    kickoff_at: body?.kickoff_at ?? body?.startTime ?? null,
  };
}

meRouter.get('/favorites', route(async (req, res) => {
  res.json(await favorites.list(req.user!.id));
}));

meRouter.put('/favorites/:matchId', route(async (req, res) => {
  if ((await favorites.count(req.user!.id)) >= MAX_FAVORITES) return res.status(422).json({ detail: `You can keep up to ${MAX_FAVORITES} favourites` });
  await favorites.add(req.user!.id, readFavorite(String(req.params.matchId), req.body));
  res.status(204).end();
}));

meRouter.delete('/favorites/:matchId', route(async (req, res) => {
  await favorites.remove(req.user!.id, normalizeMatchId(String(req.params.matchId)));
  res.status(204).end();
}));

meRouter.delete('/favorites', route(async (req, res) => {
  await favorites.clear(req.user!.id);
  res.status(204).end();
}));

/** Merge favourites kept on a device into the account; returns the full list. */
meRouter.post('/favorites/sync', route(async (req, res) => {
  const items: any[] = Array.isArray(req.body?.favorites) ? req.body.favorites.slice(0, MAX_FAVORITES) : [];
  for (const item of items) {
    const id = typeof item === 'string' ? item : item?.match_id ?? item?.id;
    if (!id) continue;
    await favorites.add(req.user!.id, readFavorite(String(id), typeof item === 'string' ? {} : item));
  }
  res.json(await favorites.list(req.user!.id));
}));

// ── Support tickets ─────────────────────────────────────────────────────────

const SUBJECT_MAX = 150;
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 5000;
// Spam guard per account and rolling 24 h.
const TICKETS_PER_DAY = 5;
const MESSAGES_PER_DAY = 40;

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '');

function readMessage(body: any): string | { error: string } {
  const message = clean(body?.message);
  if (message.length < MESSAGE_MIN) return { error: `Please write at least ${MESSAGE_MIN} characters` };
  if (message.length > MESSAGE_MAX) return { error: `Messages can be up to ${MESSAGE_MAX} characters` };
  return message;
}

meRouter.get('/tickets', route(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await tickets.listForUser(req.user!.id));
}));

meRouter.get('/tickets/unread', route(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ unread: await tickets.unreadForUser(req.user!.id) });
}));

meRouter.post('/tickets', route(async (req, res) => {
  const subject = clean(req.body?.subject).replace(/\s+/g, ' ');
  const category = (CATEGORIES as readonly string[]).includes(req.body?.category) ? req.body.category as Category : 'general';
  if (subject.length < 3) return res.status(422).json({ detail: 'Please add a short subject' });
  if (subject.length > SUBJECT_MAX) return res.status(422).json({ detail: `The subject can be up to ${SUBJECT_MAX} characters` });
  const message = readMessage(req.body);
  if (typeof message !== 'string') return res.status(422).json({ detail: message.error });

  const recent = await tickets.recentByUser(req.user!.id);
  if (recent.tickets >= TICKETS_PER_DAY) {
    return res.status(429).json({ detail: `You can open up to ${TICKETS_PER_DAY} requests a day — add to an existing one instead.` });
  }
  const id = await tickets.create(req.user!.id, { subject, category, body: message, client: requestClient(req) });
  const { user: _user, ...own } = (await tickets.get(id, 'user', req.user!.id))!;
  res.status(201).json(own);
}));

meRouter.get('/tickets/:id', route(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const t = await tickets.get(Number(req.params.id) || 0, 'user', req.user!.id);
  if (!t) return res.status(404).json({ detail: 'Request not found' });
  const { user: _user, ...own } = t;
  res.json(own);
}));

meRouter.post('/tickets/:id/messages', route(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const owner = await tickets.owner(id);
  if (!owner || owner.user_id !== req.user!.id) return res.status(404).json({ detail: 'Request not found' });
  const message = readMessage(req.body);
  if (typeof message !== 'string') return res.status(422).json({ detail: message.error });
  if ((await tickets.recentByUser(req.user!.id)).messages >= MESSAGES_PER_DAY) {
    return res.status(429).json({ detail: 'Too many messages today — please wait for an answer.' });
  }
  await tickets.addMessage(id, req.user!.id, 'user', message);
  const { user: _user, ...own } = (await tickets.get(id, 'user', req.user!.id))!;
  res.json(own);
}));

meRouter.post('/tickets/:id/close', route(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const owner = await tickets.owner(id);
  if (!owner || owner.user_id !== req.user!.id) return res.status(404).json({ detail: 'Request not found' });
  await tickets.setStatus(id, 'closed');
  const { user: _user, ...own } = (await tickets.get(id, 'user', req.user!.id))!;
  res.json(own);
}));

// ── Profile details ─────────────────────────────────────────────────────────

meRouter.patch('/profile', route(async (req, res) => {
  const me = req.user!;
  if (req.body?.username === undefined) return res.status(422).json({ detail: 'Nothing to change' });
  const username = String(req.body.username ?? '').trim();
  if (username.length < 3 || username.length > 50) return res.status(422).json({ field: 'username', detail: 'Username must be 3–50 characters' });
  if (!/^[A-Za-z0-9_.-]+$/.test(username)) {
    return res.status(422).json({ field: 'username', detail: 'Username may only use letters, numbers, dot, dash and underscore' });
  }
  if (username === me.username) return res.json(me);
  if (await users.taken(username, '', me.id)) {
    return res.status(409).json({ code: 'USERNAME_TAKEN', field: 'username', detail: 'This username is already taken. Try another one.' });
  }
  await users.update(me.id, { username });
  await logAuth('username_changed', { userId: me.id, username, ...requestMeta(req) });
  res.json(await users.get(me.id));
}));

/**
 * Changing the email takes the current password (a borrowed, signed-in
 * phone is not enough) and a code sent to the new address (it really is
 * theirs). The old address is told afterwards.
 */
meRouter.post('/email/start', route(async (req, res) => {
  const me = req.user!;
  const email = normalizeEmail(req.body?.email);
  if (!EMAIL_RE.test(email) || email.length > 255) return res.status(422).json({ field: 'email', detail: 'Enter a valid email address' });
  if (email === me.email) return res.status(422).json({ field: 'email', detail: 'That is already your email' });

  const meta = requestMeta(req);
  const wait = guessingBlocked(meta.ip);
  if (wait) return res.status(429).json({ detail: `Too many wrong passwords. Try again in ${wait} min.` });
  const hash = await users.passwordHash(me.id);
  if (!hash || !(await verifyPassword(String(req.body?.password ?? ''), hash))) {
    recordFailure(meta.ip);
    return res.status(400).json({ field: 'password', detail: 'Password is incorrect' });
  }
  clearFailures(meta.ip);

  if (await users.emailTaken(email)) {
    return res.status(409).json({ code: 'EMAIL_TAKEN', field: 'email', detail: 'This email is already used by another account.' });
  }
  const check = await canSend('email_change', email, meta.ip);
  if ('retryAfter' in check) return throttled(res, check);

  const otp = await createOtp('email_change', email, { ip: meta.ip, client: meta.client, payload: { userId: me.id } });
  if (!(await sendCodeOr502(res, otp.id, emailChangeCodeMail(email, me.username, otp.code, Math.round(OTP_TTL_SECONDS / 60))))) return;
  await logAuth('email_change_requested', { userId: me.id, username: me.username, ...meta });
  res.json({ email, expires_at: otp.expiresAt.toISOString(), ttl_seconds: OTP_TTL_SECONDS, resend_after: 30 });
}));

meRouter.post('/email/verify', route(async (req, res) => {
  const me = req.user!;
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code ?? '').replace(/\D/g, '');
  if (!email || code.length !== 6) return res.status(422).json({ code: 'OTP_INVALID', detail: 'Enter the 6-digit code from the email.' });

  const r = await verifyOtp('email_change', email, code);
  if (!('id' in r)) return otpError(res, r);
  // A code is only good for the account that asked for it.
  if (Number(r.payload?.userId) !== me.id) return otpError(res, { reason: 'missing' });
  await consumeOtp(r.id);
  // Someone may have taken the address while the code was on its way.
  if (await users.emailTaken(email)) {
    return res.status(409).json({ code: 'EMAIL_TAKEN', field: 'email', detail: 'This email is already used by another account.' });
  }

  const old = me.email;
  await users.update(me.id, { email });
  await logAuth('email_changed', { userId: me.id, username: me.username, ...requestMeta(req) });
  notify(emailChangedMail(old, me.username, email));
  res.json(await users.get(me.id));
}));

// ── Account deletion ────────────────────────────────────────────────────────

/**
 * Deletes the signed-in account for good. Takes the current password, like
 * changing the email. Sessions (signed out everywhere), favourites and
 * support tickets go with the row (ON DELETE CASCADE); sign-in history and
 * watch records stay for abuse checks but lose the link to the person (user_id
 * and username cleared) and expire with RETENTION_DAYS. Admins are staff
 * accounts and are removed by another admin instead.
 */
meRouter.post('/delete', route(async (req, res) => {
  const me = req.user!;
  if (me.role === 'admin') {
    return res.status(403).json({ code: 'ADMIN_ACCOUNT', detail: 'Admin accounts are removed by another admin in the console.' });
  }
  const meta = requestMeta(req);
  const wait = guessingBlocked(meta.ip);
  if (wait) return res.status(429).json({ detail: `Too many wrong passwords. Try again in ${wait} min.` });
  const hash = await users.passwordHash(me.id);
  if (!hash || !(await verifyPassword(String(req.body?.password ?? ''), hash))) {
    recordFailure(meta.ip);
    return res.status(400).json({ field: 'password', detail: 'Password is incorrect' });
  }
  clearFailures(meta.ip);

  await pool.query('UPDATE auth_events SET username = NULL WHERE user_id = ?', [me.id]);
  await users.delete(me.id);
  await logAuth('account_deleted', { client: meta.client, ip: meta.ip });
  notify(accountDeletedMail(me.email, me.username));
  res.status(204).end();
}));
