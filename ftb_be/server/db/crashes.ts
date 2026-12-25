import crypto from 'crypto';
import { exec, query } from './pool.js';

/**
 * Crash reports from the apps and the website (POST /api/crash). Grouped by
 * a signature — the message plus the first stack lines — so one bug hitting
 * many phones shows as one row with a count. Kept 30 days.
 */
export type CrashInput = {
  platform: 'android' | 'ios' | 'web';
  app_version?: string | null;
  os_version?: string | null;
  fatal?: boolean;
  message: string;
  stack?: string | null;
};

const KEEP_DAYS = 30;

/** Emails, sign-in tokens, query strings and secrets never reach the table. */
export function scrub(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, '<jwt>')
    .replace(/(https?:\/\/[^\s?#"']+)\?[^\s"']*/g, '$1?<query>')
    .replace(/\b(bearer|token|key|password|secret)(["'\s:=]+)[^\s"',}]+/gi, '$1$2<redacted>');
}

export function signatureOf(message: string, stack: string | null | undefined): string {
  const top = (stack ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3).join('|');
  return crypto.createHash('sha256').update(`${message}|${top}`).digest('hex').slice(0, 16);
}

export async function record(c: CrashInput): Promise<void> {
  const message = scrub(c.message).slice(0, 500);
  const stack = c.stack ? scrub(c.stack).slice(0, 8000) : null;
  await exec(
    'INSERT INTO app_crashes (platform, app_version, os_version, fatal, signature, message, stack) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [c.platform, c.app_version?.slice(0, 32) ?? null, c.os_version?.slice(0, 64) ?? null, c.fatal ? 1 : 0, signatureOf(message, stack), message, stack],
  );
}

export const keepDays = () => KEEP_DAYS;

/** One row per signature in the window [from, to) (epoch ms), most frequent first. */
export async function summary(from: number, to: number) {
  const iso = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
  const rows = await query(
    `SELECT signature, MAX(platform) AS platform, MAX(message) AS message, COUNT(*) AS count, MAX(fatal) AS fatal,
            MIN(created_at) AS first_seen, MAX(created_at) AS last_seen,
            GROUP_CONCAT(DISTINCT app_version ORDER BY app_version SEPARATOR ', ') AS versions,
            (SELECT c2.stack FROM app_crashes c2 WHERE c2.signature = c.signature ORDER BY c2.id DESC LIMIT 1) AS stack
       FROM app_crashes c
      WHERE created_at >= ? AND created_at < ?
      GROUP BY signature
      ORDER BY count DESC, last_seen DESC
      LIMIT 200`,
    [iso(from), iso(to)],
  );
  return rows.map((r) => ({ ...r, count: Number(r.count), fatal: Boolean(r.fatal) }));
}

export async function countSince(minutes: number): Promise<number> {
  const [r] = await query<{ n: number }>('SELECT COUNT(*) AS n FROM app_crashes WHERE created_at >= UTC_TIMESTAMP() - INTERVAL ? MINUTE', [minutes]);
  return Number(r?.n ?? 0);
}

export async function purge(): Promise<void> {
  await exec('DELETE FROM app_crashes WHERE created_at < UTC_TIMESTAMP() - INTERVAL ? DAY', [KEEP_DAYS]);
}
