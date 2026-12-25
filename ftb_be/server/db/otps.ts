import crypto from 'crypto';
import { exec, one } from './pool.js';
import { fingerprint } from '../secretBox.js';
import type { Client } from './users.js';

/**
 * 6-digit email codes for confirming a new account and for resetting a
 * forgotten password. Only a keyed hash of each code is stored.
 *
 *  - A code lives OTP_TTL_SECONDS (default 120 = 2 minutes).
 *  - 5 wrong guesses and the code is dead (ask for a new one).
 *  - A new code for the same email replaces the previous one.
 *  - Sending is throttled: 30 s between codes per email, 6 per hour per
 *    email, 30 per hour per IP — so the form can't be used to spam inboxes.
 */

export type OtpPurpose = 'signup' | 'reset' | 'admin_login' | 'email_change';

export const OTP_TTL_SECONDS = (() => {
  const n = Number(process.env.OTP_TTL_SECONDS);
  return Number.isInteger(n) && n >= 30 && n <= 3600 ? n : 120;
})();
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_S = 30;
const PER_EMAIL_PER_HOUR = 6;
const PER_IP_PER_HOUR = 30;
const RESET_WINDOW_MIN = 10;   // after the code is confirmed, time left to choose the new password

const hashOf = (purpose: OtpPurpose, email: string, value: string) => fingerprint(`otp:${purpose}:${email}:${value}`);

export const normalizeEmail = (email: string) => String(email ?? '').trim().toLowerCase();

export type SendCheck = { ok: true } | { ok: false; retryAfter: number; reason: 'cooldown' | 'hourly' };

/** Whether another code may be sent now. */
export async function canSend(purpose: OtpPurpose, email: string, ip: string): Promise<SendCheck> {
  const last = await one<{ age: number }>(
    'SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) AS age FROM email_otps WHERE purpose = ? AND email = ? ORDER BY id DESC LIMIT 1',
    [purpose, email],
  );
  if (last && Number(last.age) < RESEND_COOLDOWN_S) return { ok: false, retryAfter: RESEND_COOLDOWN_S - Number(last.age), reason: 'cooldown' };
  const perEmail = await one<{ n: number }>(
    'SELECT COUNT(*) AS n FROM email_otps WHERE email = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR', [email]);
  const perIp = await one<{ n: number }>(
    'SELECT COUNT(*) AS n FROM email_otps WHERE ip = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR', [ip]);
  if (Number(perEmail?.n ?? 0) >= PER_EMAIL_PER_HOUR || Number(perIp?.n ?? 0) >= PER_IP_PER_HOUR) {
    return { ok: false, retryAfter: 3600, reason: 'hourly' };
  }
  return { ok: true };
}

/** Make a new code (replacing any earlier one for this email). Returns the plain code — email it, never store it. */
export async function createOtp(purpose: OtpPurpose, email: string, meta: { ip: string; client: Client; payload?: unknown }) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await exec('UPDATE email_otps SET consumed_at = UTC_TIMESTAMP() WHERE purpose = ? AND email = ? AND consumed_at IS NULL', [purpose, email]);
  const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
  const res = await exec(
    'INSERT INTO email_otps (purpose, email, code_hash, payload, ip, client, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [purpose, email, hashOf(purpose, email, code), meta.payload === undefined ? null : JSON.stringify(meta.payload), meta.ip, meta.client, expiresAt],
  );
  return { id: res.insertId, code, expiresAt };
}

/** Undo a code whose email could not be sent. */
export async function dropOtp(id: number) {
  await exec('DELETE FROM email_otps WHERE id = ?', [id]);
}

export type VerifyResult =
  | { ok: true; id: number; payload: any }
  | { ok: false; reason: 'missing' | 'expired' | 'locked' | 'wrong'; attemptsLeft?: number };

/** Check a code. A wrong guess counts against the code's attempts. */
export async function verifyOtp(purpose: OtpPurpose, email: string, code: string): Promise<VerifyResult> {
  const row = await one<any>(
    `SELECT id, code_hash, payload, attempts, (expires_at <= UTC_TIMESTAMP()) AS expired
     FROM email_otps WHERE purpose = ? AND email = ? AND consumed_at IS NULL AND verified_at IS NULL
     ORDER BY id DESC LIMIT 1`,
    [purpose, email],
  );
  if (!row) return { ok: false, reason: 'missing' };
  if (Number(row.expired)) return { ok: false, reason: 'expired' };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, reason: 'locked' };

  const given = Buffer.from(hashOf(purpose, email, String(code ?? '').trim()));
  const stored = Buffer.from(row.code_hash);
  if (given.length !== stored.length || !crypto.timingSafeEqual(given, stored)) {
    await exec('UPDATE email_otps SET attempts = attempts + 1 WHERE id = ?', [row.id]);
    const left = MAX_ATTEMPTS - row.attempts - 1;
    return left > 0 ? { ok: false, reason: 'wrong', attemptsLeft: left } : { ok: false, reason: 'locked' };
  }
  const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
  return { ok: true, id: Number(row.id), payload };
}

export async function consumeOtp(id: number) {
  await exec('UPDATE email_otps SET consumed_at = UTC_TIMESTAMP() WHERE id = ?', [id]);
}

/** Password reset: the code was right — hand out a short-lived token for choosing the new password. */
export async function issueResetToken(id: number, email: string): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + RESET_WINDOW_MIN * 60_000);
  await exec(
    'UPDATE email_otps SET verified_at = UTC_TIMESTAMP(), reset_token_hash = ?, reset_expires_at = ? WHERE id = ?',
    [hashOf('reset', email, `token:${token}`), expiresAt, id],
  );
  return { token, expiresAt };
}

/** Use a reset token once. Returns false when it is wrong, used or expired. */
export async function useResetToken(email: string, token: string): Promise<boolean> {
  const res = await exec(
    `UPDATE email_otps SET consumed_at = UTC_TIMESTAMP()
     WHERE purpose = 'reset' AND email = ? AND reset_token_hash = ? AND consumed_at IS NULL AND reset_expires_at > UTC_TIMESTAMP()`,
    [email, hashOf('reset', email, `token:${String(token ?? '')}`)],
  );
  return res.affectedRows === 1;
}

/** Keyed hash of a login challenge (never stored in plain text). */
export const challengeHash = (challenge: string) => fingerprint(`otp:challenge:${challenge}`);

/** Admin sign-in: the pending challenge a code belongs to (newest first). */
export async function findChallenge(challenge: string): Promise<{ email: string; payload: any; ageSeconds: number } | null> {
  const row = await one<any>(
    `SELECT email, payload, TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) AS age
     FROM email_otps
     WHERE purpose = 'admin_login' AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.ch')) = ?
     ORDER BY id DESC LIMIT 1`,
    [challengeHash(challenge)],
  );
  if (!row) return null;
  const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
  return { email: row.email, payload, ageSeconds: Number(row.age) };
}

/** Old codes are useless after a day. */
export async function purgeOtps() {
  await exec('DELETE FROM email_otps WHERE created_at < UTC_TIMESTAMP() - INTERVAL 1 DAY');
}
