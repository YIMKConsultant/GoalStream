import { Router, type NextFunction, type Request, type Response } from 'express';
import * as trap from '../trap.js';
import * as securityAlerts from '../securityAlerts.js';
import { users } from '../db/users.js';
import { sessions } from '../db/sessions.js';
import { logAuth } from '../db/events.js';
import { limits } from '../db/watch.js';
import crypto from 'crypto';
import {
  OTP_TTL_SECONDS, canSend, challengeHash, consumeOtp, createOtp, dropOtp, findChallenge, issueResetToken, normalizeEmail,
  useResetToken, verifyOtp,
} from '../db/otps.js';
import { notify, sendMail } from '../mail/mailer.js';
import { adminLoginCodeMail, passwordChangedMail, resetCodeMail, signupCodeMail, welcomeMail } from '../mail/templates.js';
import {
  ACCOUNT_LOCK_MIN, ACCOUNT_MAX_FAILURES, EMAIL_RE, clearFailures, guessingBlocked, hashPassword, recordFailure,
  renewIfOld, requestMeta, requireUser, signIn, validateNewAccount, verifyPassword,
} from '../auth.js';

/**
 * /api/auth — accounts for the website and the app.
 *
 * Every response that signs someone in has the same shape,
 * { access_token, user }. An account is optional for browsing; it gives a
 * bigger daily watch limit than a guest has, and synced favourites.
 */
export const authRouter = Router();

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

// ── Sign up, confirmed by a 6-digit code sent to the email ─────────────────
//
//   1. POST /signup/start  { username, email, password } → code emailed
//   2. POST /signup/verify { email, code }               → account created,
//                                                          signed in, welcome email
// Nothing is written to `users` until the code is confirmed. Calling /start
// again (same details) sends a fresh code — that is "Resend code".

export function otpError(res: Response, r: { reason: string; attemptsLeft?: number }) {
  switch (r.reason) {
    case 'expired':
      return res.status(410).json({ code: 'OTP_EXPIRED', detail: 'This code has expired. Send a new one.' });
    case 'locked':
      return res.status(429).json({ code: 'OTP_LOCKED', detail: 'Too many wrong codes. Send a new one.' });
    case 'wrong':
      return res.status(400).json({
        code: 'OTP_INVALID', attempts_left: r.attemptsLeft,
        detail: `That code is not right. ${r.attemptsLeft} ${r.attemptsLeft === 1 ? 'try' : 'tries'} left.`,
      });
    default:
      return res.status(400).json({ code: 'OTP_MISSING', detail: 'No code is waiting for this email. Send a new one.' });
  }
}

export async function sendCodeOr502(res: Response, id: number, mail: Parameters<typeof sendMail>[0]): Promise<boolean> {
  try {
    await sendMail(mail);
    return true;
  } catch (err: any) {
    console.warn('[Mail] Could not send a code:', err?.message ?? err);
    await dropOtp(id);
    res.status(502).json({ code: 'MAIL_FAILED', detail: "We couldn't send the email right now. Try again in a minute." });
    return false;
  }
}

export function throttled(res: Response, check: { retryAfter: number; reason: string }) {
  res.setHeader('Retry-After', String(check.retryAfter));
  return res.status(429).json({
    code: 'OTP_COOLDOWN', retry_after: check.retryAfter,
    detail: check.reason === 'cooldown'
      ? `Please wait ${check.retryAfter} s before asking for another code.`
      : 'Too many codes requested. Try again later.',
  });
}

authRouter.post('/signup/start', route(async (req, res) => {
  const problem = validateNewAccount(req.body);
  if (problem) return res.status(422).json({ detail: problem });

  const username = String(req.body.username).trim();
  const email = normalizeEmail(req.body.email);
  // Say exactly which one is taken, so the person knows what to change.
  if (await users.emailTaken(email)) {
    return res.status(409).json({ code: 'EMAIL_TAKEN', field: 'email', detail: 'This email is already used. Try another one.' });
  }
  if (await users.usernameTaken(username)) {
    return res.status(409).json({ code: 'USERNAME_TAKEN', field: 'username', detail: 'This username is already taken. Try another one.' });
  }

  const meta = requestMeta(req);
  const check = await canSend('signup', email, meta.ip);
  if ('retryAfter' in check) return throttled(res, check);

  const password_hash = await hashPassword(String(req.body.password));
  const otp = await createOtp('signup', email, { ip: meta.ip, client: meta.client, payload: { username, password_hash } });
  if (!(await sendCodeOr502(res, otp.id, signupCodeMail(email, username, otp.code, Math.round(OTP_TTL_SECONDS / 60))))) return;
  await logAuth('otp_sent', { username, ...meta });
  res.json({ email, expires_at: otp.expiresAt.toISOString(), ttl_seconds: OTP_TTL_SECONDS, resend_after: 30 });
}));

authRouter.post('/signup/verify', route(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code ?? '').replace(/\D/g, '');
  if (!email || code.length !== 6) return res.status(422).json({ code: 'OTP_INVALID', detail: 'Enter the 6-digit code from the email.' });

  const r = await verifyOtp('signup', email, code);
  if (!('id' in r)) return otpError(res, r);

  const { username, password_hash } = r.payload ?? {};
  if (!username || !password_hash) return otpError(res, { reason: 'missing' });
  // Someone may have taken the name or email while the code was on its way.
  if (await users.emailTaken(email)) {
    await consumeOtp(r.id);
    return res.status(409).json({ code: 'EMAIL_TAKEN', field: 'email', detail: 'This email is already used. Try another one.' });
  }
  if (await users.usernameTaken(username)) {
    await consumeOtp(r.id);
    return res.status(409).json({ code: 'USERNAME_TAKEN', field: 'username', detail: 'This username is already taken. Try another one.' });
  }
  await consumeOtp(r.id);

  const meta = requestMeta(req);
  // Every new account is an ordinary user. Admins are made in Workbench
  // (CALL make_admin('name')) or by another admin in the console.
  const user = await users.create({ username, email, password_hash });
  await users.recordLogin(user.id, meta.client);
  const token = await signIn(user, req);
  await logAuth('signup', { userId: user.id, username, ...meta });
  const roleLimits = await limits.all();
  notify(welcomeMail(email, username, roleLimits.user));
  res.status(201).json({ access_token: token, user: await users.get(user.id) });
}));

/** The old one-step sign-up (no email check) is gone. */
authRouter.post('/signup', (_req, res) => {
  res.status(410).json({ code: 'SIGNUP_NEEDS_OTP', detail: 'Please update the app — sign-up now confirms your email with a code.' });
});

// ── Forgot password ────────────────────────────────────────────────────────
//
//   1. POST /password/forgot { email }              → code emailed
//   2. POST /password/verify { email, code }        → { reset_token } (10 min)
//   3. POST /password/reset  { email, reset_token, new_password }
//        → password changed, signed out everywhere, notice emailed

authRouter.post('/password/forgot', route(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!EMAIL_RE.test(email)) return res.status(422).json({ detail: 'Enter a valid email address' });
  const user = await users.byEmail(email);
  const meta = requestMeta(req);
  const check = await canSend('reset', email, meta.ip);
  if ('retryAfter' in check) return throttled(res, check);

  // The same answer whether or not an account uses this email, so the form
  // can't be used to find out who is registered (sign-in already works this
  // way). No code is sent then; the short pause matches the time a send takes.
  if (!user || user.status !== 'active') {
    await new Promise((r) => setTimeout(r, 400 + Math.floor(Math.random() * 500)));
    return res.json({ email, expires_at: new Date(Date.now() + OTP_TTL_SECONDS * 1000).toISOString(), ttl_seconds: OTP_TTL_SECONDS, resend_after: 30 });
  }

  const otp = await createOtp('reset', email, { ip: meta.ip, client: meta.client });
  if (!(await sendCodeOr502(res, otp.id, resetCodeMail(email, user.username, otp.code, Math.round(OTP_TTL_SECONDS / 60))))) return;
  await logAuth('reset_requested', { userId: user.id, username: user.username, ...meta });
  res.json({ email, expires_at: otp.expiresAt.toISOString(), ttl_seconds: OTP_TTL_SECONDS, resend_after: 30 });
}));

authRouter.post('/password/verify', route(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code ?? '').replace(/\D/g, '');
  if (!email || code.length !== 6) return res.status(422).json({ code: 'OTP_INVALID', detail: 'Enter the 6-digit code from the email.' });
  const r = await verifyOtp('reset', email, code);
  if (!('id' in r)) return otpError(res, r);
  const t = await issueResetToken(r.id, email);
  res.json({ reset_token: t.token, expires_at: t.expiresAt.toISOString() });
}));

authRouter.post('/password/reset', route(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const next = String(req.body?.new_password ?? '');
  const confirm = req.body?.confirm_password;
  if (next.length < 8) return res.status(422).json({ detail: 'Password must be at least 8 characters' });
  if (next.length > 200) return res.status(422).json({ detail: 'Password is too long' });
  if (confirm !== undefined && String(confirm) !== next) return res.status(422).json({ detail: "The two passwords don't match" });

  const user = await users.byEmail(email);
  if (!user || !(await useResetToken(email, String(req.body?.reset_token ?? '')))) {
    return res.status(410).json({ code: 'RESET_EXPIRED', detail: 'This reset has expired. Start again and get a new code.' });
  }
  await users.update(user.id, { password_hash: await hashPassword(next) });
  await users.unlock(user.id);
  // Every device signed in with the old password is signed out.
  await sessions.revokeAll(user.id);
  const meta = requestMeta(req);
  await logAuth('password_reset', { userId: user.id, username: user.username, ...meta });
  notify(passwordChangedMail(email, user.username, 'reset'));
  res.json({ message: 'Password updated. Sign in with your new password.' });
}));

authRouter.post('/login', route(async (req, res) => {
  const login = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  const meta = requestMeta(req);
  const wait = guessingBlocked(meta.ip);
  if (wait) return res.status(429).json({ detail: `Too many failed sign-ins. Try again in ${wait} min.` });

  // The trap's fake admin login (server/trap.ts): alert, then fail like any wrong password.
  await trap.checkLogin(req, login);
  const found = login ? await users.byLogin(login) : null;

  if (found?.locked_until && new Date(found.locked_until).getTime() > Date.now()) {
    const mins = Math.ceil((new Date(found.locked_until).getTime() - Date.now()) / 60000);
    await logAuth('login_locked', { userId: found.id, username: login, ...meta });
    return res.status(429).json({ detail: `Too many failed sign-ins for this account. Try again in ${mins} min.` });
  }

  // One message for "no such user" and "wrong password", so sign-in cannot be
  // used to discover which usernames exist.
  if (!found || !(await verifyPassword(password, found.password_hash))) {
    recordFailure(meta.ip);
    const locked = found ? await users.recordFailure(found.id, ACCOUNT_MAX_FAILURES, ACCOUNT_LOCK_MIN) : 0;
    await logAuth('login_failed', { userId: found?.id ?? null, username: login, ...meta });
    securityAlerts.loginFailed({ ip: meta.ip, country: meta.country, userAgent: meta.userAgent }, login,
      found ? { id: found.id, username: found.username, role: found.role } : null, locked);
    return res.status(401).json({ detail: 'Invalid username or password' });
  }
  clearFailures(meta.ip);
  if (found.status !== 'active') {
    await logAuth('login_disabled', { userId: found.id, username: found.username, ...meta });
    return res.status(403).json({ detail: 'This account has been disabled' });
  }

  // Admins on the website: the password is only step one. A 6-digit code is
  // emailed and the session starts only once it is confirmed (/login/verify).
  // (The phone app has no admin console; an admin signing in there gets an
  // ordinary session that the admin API refuses.)
  if (found.role === 'admin' && meta.client === 'web') {
    return startAdminChallenge(res, found, meta);
  }

  await users.recordLogin(found.id, meta.client);
  const user = (await users.get(found.id))!;
  const token = await signIn(user, req);
  await logAuth('login', { userId: user.id, username: user.username, ...meta });
  res.json({ access_token: token, user });
}));

// ── Admin two-step sign-in ─────────────────────────────────────────────────
//
//   POST /login            (admin, correct password) → { two_factor: true, challenge, email_hint, ttl_seconds }
//   POST /login/verify     { challenge, code }        → { access_token, user } (session marked mfa)
//   POST /login/resend     { challenge }              → a new code for the same sign-in
//
// The challenge is a random 256-bit value held only by the browser that typed
// the password; only its keyed hash is stored. It is useless without the code,
// and the code is useless without it. A sign-in attempt lasts 15 minutes.

const CHALLENGE_MAX_AGE_S = 15 * 60;

/** "c***@gmail.com" — enough to recognise the inbox, not to learn it. */
function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!domain) return '***';
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(name.length - 1, 6)))}@${domain}`;
}

async function sendAdminCode(res: Response, user: { id: number; username: string; email: string }, challenge: string, startedAt: number, meta: ReturnType<typeof requestMeta>) {
  const check = await canSend('admin_login', user.email, meta.ip);
  if ('retryAfter' in check) return throttled(res, check);
  const otp = await createOtp('admin_login', user.email, {
    ip: meta.ip, client: meta.client, payload: { uid: user.id, ch: challengeHash(challenge), t: startedAt },
  });
  const mail = adminLoginCodeMail(user.email, user.username, otp.code, Math.round(OTP_TTL_SECONDS / 60), { ip: meta.ip, device: meta.userAgent });
  if (!(await sendCodeOr502(res, otp.id, mail))) return;
  await logAuth('admin_2fa_sent', { userId: user.id, username: user.username, ...meta });
  res.json({
    two_factor: true,
    challenge,
    email_hint: maskEmail(user.email),
    expires_at: otp.expiresAt.toISOString(),
    ttl_seconds: OTP_TTL_SECONDS,
    resend_after: 30,
  });
}

function startAdminChallenge(res: Response, user: { id: number; username: string; email: string }, meta: ReturnType<typeof requestMeta>) {
  const challenge = crypto.randomBytes(32).toString('hex');
  return sendAdminCode(res, user, challenge, Math.floor(Date.now() / 1000), meta);
}

async function loadChallenge(res: Response, challenge: string) {
  if (!/^[a-f0-9]{64}$/.test(challenge)) {
    res.status(400).json({ code: 'CHALLENGE_INVALID', detail: 'This sign-in has expired. Enter your password again.' });
    return null;
  }
  const found = await findChallenge(challenge);
  const age = found ? Math.floor(Date.now() / 1000) - Number(found.payload?.t ?? 0) : Infinity;
  if (!found || age > CHALLENGE_MAX_AGE_S) {
    res.status(410).json({ code: 'CHALLENGE_EXPIRED', detail: 'This sign-in has expired. Enter your password again.' });
    return null;
  }
  const user = await users.get(Number(found.payload.uid));
  if (!user || user.status !== 'active' || user.role !== 'admin' || user.email !== found.email) {
    res.status(410).json({ code: 'CHALLENGE_EXPIRED', detail: 'This sign-in has expired. Enter your password again.' });
    return null;
  }
  return { user, startedAt: Number(found.payload.t) };
}

authRouter.post('/login/verify', route(async (req, res) => {
  const challenge = String(req.body?.challenge ?? '');
  const code = String(req.body?.code ?? '').replace(/\D/g, '');
  if (code.length !== 6) return res.status(422).json({ code: 'OTP_INVALID', detail: 'Enter the 6-digit code from the email.' });
  const ctx = await loadChallenge(res, challenge);
  if (!ctx) return;
  const meta = requestMeta(req);

  const r = await verifyOtp('admin_login', ctx.user.email, code);
  if (!('id' in r)) {
    await logAuth('admin_2fa_failed', { userId: ctx.user.id, username: ctx.user.username, ...meta });
    securityAlerts.adminCodeFailed({ ip: meta.ip, country: meta.country, userAgent: meta.userAgent }, { id: ctx.user.id, username: ctx.user.username });
    return otpError(res, r);
  }
  // The newest code for this inbox must belong to this very sign-in.
  if (r.payload?.ch !== challengeHash(challenge)) return otpError(res, { reason: 'missing' });
  await consumeOtp(r.id);

  await users.recordLogin(ctx.user.id, meta.client);
  const user = (await users.get(ctx.user.id))!;
  const token = await signIn(user, req, { mfa: true });
  await logAuth('login', { userId: user.id, username: user.username, ...meta });
  res.json({ access_token: token, user: { ...user, two_factor: true } });
}));

authRouter.post('/login/resend', route(async (req, res) => {
  const challenge = String(req.body?.challenge ?? '');
  const ctx = await loadChallenge(res, challenge);
  if (!ctx) return;
  return sendAdminCode(res, ctx.user, challenge, ctx.startedAt, requestMeta(req));
}));

/**
 * Who am I. The website and the app call this on every start; when the token
 * is more than a day old a fresh one comes back in the X-Access-Token header,
 * so an active user never gets signed out.
 */
authRouter.get('/me', requireUser, route(async (req, res) => {
  const fresh = await renewIfOld(req);
  if (fresh) res.setHeader('X-Access-Token', fresh);
  // two_factor: this session passed the admin code step (the console needs it).
  res.json({ ...req.user, two_factor: !!req.mfa });
}));

/** Sign out this device. */
authRouter.post('/logout', requireUser, route(async (req, res) => {
  await sessions.revoke(req.sid!);
  await logAuth('logout', { userId: req.user!.id, username: req.user!.username, ...requestMeta(req) });
  res.json({ message: 'Signed out' });
}));

/** Sign out every other device. */
authRouter.post('/logout-all', requireUser, route(async (req, res) => {
  const ended = await sessions.revokeAll(req.user!.id, req.sid);
  await logAuth('logout_all', { userId: req.user!.id, username: req.user!.username, ...requestMeta(req) });
  res.json({ message: 'Signed out of other devices', ended });
}));

authRouter.get('/sessions', requireUser, route(async (req, res) => {
  const list = await sessions.listActive(req.user!.id);
  res.json(list.map(({ sid, client, user_agent, country, created_at, last_used_at }) => ({
    id: sid, client, user_agent, country, created_at, last_used_at, current: sid === req.sid,
  })));
}));

authRouter.delete('/sessions/:id', requireUser, route(async (req, res) => {
  const ok = await sessions.revoke(String(req.params.id), req.user!.id);
  if (!ok) return res.status(404).json({ detail: 'Session not found' });
  await logAuth('session_revoked', { userId: req.user!.id, username: req.user!.username, ...requestMeta(req) });
  res.status(204).end();
}));

authRouter.post('/change-password', requireUser, route(async (req, res) => {
  const current = String(req.body?.current_password ?? '');
  const next = String(req.body?.new_password ?? '');
  const hash = await users.passwordHash(req.user!.id);
  if (!hash || !(await verifyPassword(current, hash))) {
    return res.status(400).json({ detail: 'Current password is incorrect' });
  }
  if (next.length < 8) return res.status(422).json({ detail: 'Password must be at least 8 characters' });
  if (next.length > 200) return res.status(422).json({ detail: 'Password is too long' });
  await users.update(req.user!.id, { password_hash: await hashPassword(next) });
  // Anyone else signed in with the old password is signed out.
  await sessions.revokeAll(req.user!.id, req.sid);
  await logAuth('password_changed', { userId: req.user!.id, username: req.user!.username, ...requestMeta(req) });
  notify(passwordChangedMail(req.user!.email, req.user!.username, 'changed'));
  res.json({ message: 'Password changed' });
}));
