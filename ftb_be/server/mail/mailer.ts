import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import nodemailer, { type Transporter } from 'nodemailer';

/**
 * Email over SMTP, with a mailbox's own address and password (.env):
 *
 *   SMTP_HOST=mail.goalstream.tech
 *   SMTP_PORT=587            587 = STARTTLS (default), 465 = TLS from the start
 *   SMTP_USER=noreply@goalstream.tech
 *   SMTP_PASS=the mailbox password
 *   MAIL_FROM=noreply@goalstream.tech   optional, defaults to SMTP_USER
 *
 * The mail server only accepts a From address that belongs to the mailbox
 * signed in with, so MAIL_FROM is SMTP_USER or one of its aliases.
 *
 * When SMTP_HOST / SMTP_USER / SMTP_PASS are missing the server still runs:
 * emails are not sent, and one-time codes are printed in the server console so
 * the flows can be tried locally.
 */

let transporter: Transporter | null = null;
let warned = false;

const setting = (name: string) => (process.env[name] || '').trim();

export const mailConfigured = () => !!setting('SMTP_HOST') && !!setting('SMTP_USER') && !!setting('SMTP_PASS');

function getTransport(): Transporter | null {
  if (!mailConfigured()) {
    if (!warned) {
      console.warn('[Mail] SMTP_HOST / SMTP_USER / SMTP_PASS are not set — emails are NOT sent; codes are printed here instead.');
      warned = true;
    }
    return null;
  }
  if (!transporter) {
    const port = Number(setting('SMTP_PORT') || 587);
    transporter = nodemailer.createTransport({
      host: setting('SMTP_HOST'),
      port,
      // 465 speaks TLS from the first byte; on 587 the connection is upgraded
      // with STARTTLS, and requireTLS refuses to send the password without it.
      secure: port === 465,
      requireTLS: true,
      auth: {
        user: setting('SMTP_USER'),
        pass: process.env.SMTP_PASS!,
      },
    });
  }
  return transporter;
}

function logoPath(): string | null {
  const candidates = [path.resolve(process.cwd(), 'server', 'mail', 'logo.png')];
  try { candidates.push(path.join(path.dirname(fileURLToPath(import.meta.url)), 'logo.png')); } catch { /* bundled */ }
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

/** Link to the website for buttons in emails (WEBSITE_URL, else the first CORS origin). */
export function websiteUrl(): string {
  const explicit = (process.env.WEBSITE_URL || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const first = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).find((s) => s && s !== '*');
  return (first || 'http://localhost:5173').replace(/\/+$/, '');
}

export interface Mail { to: string; subject: string; html: string; text: string }

/** Send one email. Throws when the mail server refuses it. */
export async function sendMail(mail: Mail): Promise<void> {
  const t = getTransport();
  if (!t) {
    console.log(`[Mail] (not sent) to ${mail.to}: ${mail.subject}\n${mail.text}\n`);
    return;
  }
  const logo = logoPath();
  await t.sendMail({
    from: { name: 'GoalStream', address: setting('MAIL_FROM') || setting('SMTP_USER') },
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    attachments: logo ? [{ filename: 'goalstream.png', path: logo, cid: 'goalstream-logo' }] : [],
  });
}

/** Fire-and-forget for notifications: a failed notice never fails the request. */
export function notify(mail: Mail): void {
  sendMail(mail).catch((err) => console.warn(`[Mail] Could not send "${mail.subject}" to ${mail.to}:`, err?.message ?? err));
}
