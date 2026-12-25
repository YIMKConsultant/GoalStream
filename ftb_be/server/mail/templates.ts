import { websiteUrl, type Mail } from './mailer.js';

/**
 * GoalStream's emails. One dark, branded layout (the site's pitch navy,
 * the lime → cyan → blue trail and the logo), inline styles only so Gmail,
 * Outlook and phone mail apps all render it the same. Every email also has a
 * plain-text version.
 */

const C = {
  bg: '#060E1A',
  card: '#0D1A2B',
  border: '#1C2C42',
  text: '#E8EEF6',
  muted: '#8A9BB2',
  faint: '#5B6B82',
  brand: '#22C8E8',
  lime: '#93EA3A',
  danger: '#FF6B6B',
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function when(): string {
  const tz = process.env.DAILY_RESET_TIMEZONE || 'Asia/Kuala_Lumpur';
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(new Date()) + ` (${tz})`;
  } catch {
    return new Date().toUTCString();
  }
}

function button(label: string, href: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0 4px"><tr><td style="border-radius:10px;background:${C.brand}">
    <a href="${esc(href)}" style="display:inline-block;padding:12px 22px;font-weight:700;font-size:15px;color:#04121C;text-decoration:none;border-radius:10px">${esc(label)}</a>
  </td></tr></table>`;
}

function layout(opts: { preheader: string; title: string; body: string; footerNote?: string }): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(opts.title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${C.text}">
<span style="display:none!important;opacity:0;color:transparent;max-height:0;overflow:hidden">${esc(opts.preheader)}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.bg}"><tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px">
    <tr><td align="center" style="padding-bottom:20px">
      <a href="${esc(websiteUrl())}" style="text-decoration:none">
        <img src="cid:goalstream-logo" width="84" height="41" alt="" style="display:block;margin:0 auto 8px;border:0">
        <span style="font-size:22px;font-weight:800;color:${C.text};letter-spacing:-0.3px">Goal<span style="color:${C.brand}">Stream</span></span>
      </a>
    </td></tr>
    <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:16px;overflow:hidden">
      <div style="height:4px;background:${C.brand};background-image:linear-gradient(90deg,#7CE016 0%,#17C8E0 52%,#0F7DF0 100%)"></div>
      <div style="padding:28px 28px 26px">
        <h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;font-weight:800;color:${C.text}">${esc(opts.title)}</h1>
        ${opts.body}
      </div>
    </td></tr>
    <tr><td style="padding:18px 8px 0;text-align:center;font-size:12px;line-height:1.6;color:${C.faint}">
      ${opts.footerNote ? `${opts.footerNote}<br>` : ''}
      GoalStream · Live football. Anytime. Anywhere.<br>This is an automatic message — replies are not read.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

const p = (html: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${C.muted}">${html}</p>`;
const strong = (s: string) => `<strong style="color:${C.text}">${esc(s)}</strong>`;

function codeBlock(code: string, minutes: number): string {
  // One unbroken number: no spaces between digits, so mail apps can't wrap it
  // onto two lines, and a long-press copies the whole code.
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0 8px"><tr>
    <td align="center" style="padding:18px 12px;border-radius:12px;background:${C.bg};border:1px solid ${C.border}">
      <div style="font-family:SFMono-Regular,Menlo,Consolas,'Courier New',monospace;font-size:32px;line-height:40px;font-weight:800;letter-spacing:6px;white-space:nowrap;color:${C.lime}">${code}</div>
      <div style="margin-top:8px;font-size:13px;color:${C.muted}">Expires in ${minutes} minute${minutes === 1 ? '' : 's'}</div>
    </td>
  </tr></table>`;
}

const securityNote = `If this wasn't you, you can ignore this email — nothing changes without the code.`;

// ── One-time codes ──────────────────────────────────────────────────────────

export function signupCodeMail(to: string, username: string, code: string, minutes: number): Mail {
  return {
    to,
    subject: `${code} is your GoalStream verification code`,
    html: layout({
      preheader: `Your code is ${code}. It expires in ${minutes} minutes.`,
      title: 'Confirm your email',
      body: p(`Hi ${strong(username)}, enter this code to finish creating your GoalStream account:`) + codeBlock(code, minutes)
        + p(`Never share this code with anyone. GoalStream will never ask you for it.`),
      footerNote: securityNote,
    }),
    text: `Hi ${username},\n\nYour GoalStream verification code is: ${code}\nIt expires in ${minutes} minutes.\n\nNever share this code. ${securityNote}`,
  };
}

export function resetCodeMail(to: string, username: string, code: string, minutes: number): Mail {
  return {
    to,
    subject: `${code} is your GoalStream password reset code`,
    html: layout({
      preheader: `Your password reset code is ${code}. It expires in ${minutes} minutes.`,
      title: 'Reset your password',
      body: p(`Hi ${strong(username)}, we received a request to reset your password. Enter this code to continue:`) + codeBlock(code, minutes)
        + p(`Never share this code with anyone. GoalStream will never ask you for it.`),
      footerNote: `If you didn't ask to reset your password, ignore this email — your password stays the same.`,
    }),
    text: `Hi ${username},\n\nYour GoalStream password reset code is: ${code}\nIt expires in ${minutes} minutes.\n\nIf you didn't ask for this, ignore this email — your password stays the same.`,
  };
}

/** Sent to the NEW address: proves the person owns it before the account switches to it. */
export function emailChangeCodeMail(to: string, username: string, code: string, minutes: number): Mail {
  return {
    to,
    subject: `${code} is your GoalStream code to change your email`,
    html: layout({
      preheader: `Your code is ${code}. It expires in ${minutes} minutes.`,
      title: 'Confirm your new email',
      body: p(`Hi ${strong(username)}, enter this code on your profile page to use this address for your GoalStream account:`) + codeBlock(code, minutes)
        + p(`Never share this code with anyone. GoalStream will never ask you for it.`),
      footerNote: `If you didn't ask to change your email, ignore this — nothing changes without the code.`,
    }),
    text: `Hi ${username},

Your code to change your GoalStream email is: ${code}
It expires in ${minutes} minutes.

If you didn't ask for this, ignore this email.`,
  };
}

/** Sent to the OLD address after the switch, so a takeover never goes unnoticed. */
export function emailChangedMail(to: string, username: string, newEmail: string): Mail {
  return {
    to,
    subject: 'Your GoalStream email was changed',
    html: layout({
      preheader: 'The email of your account was changed.',
      title: 'Email changed',
      body: p(`Hi ${strong(username)}, the email of your GoalStream account was changed to ${strong(newEmail)}.`)
        + p(`When: ${strong(when())}`)
        + `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${C.danger}">Didn't do this? Contact support right away — reply to this email.</p>`,
    }),
    text: `Hi ${username},

The email of your GoalStream account was changed to ${newEmail}.
When: ${when()}

Didn't do this? Contact support right away.`,
  };
}

/** Admin two-step sign-in: the code, plus where the sign-in came from. */
export function adminLoginCodeMail(to: string, username: string, code: string, minutes: number, where: { ip?: string; device?: string }): Mail {
  const device = (where.device || 'Unknown device').slice(0, 120);
  return {
    to,
    subject: `${code} is your GoalStream admin sign-in code`,
    html: layout({
      preheader: `Admin sign-in code ${code}. It expires in ${minutes} minutes.`,
      title: 'Admin sign-in',
      body: p(`Hi ${strong(username)}, your password was entered correctly. Enter this code to finish signing in to the admin console:`)
        + codeBlock(code, minutes)
        + p(`When: ${strong(when())}<br>IP address: ${strong(where.ip || 'unknown')}<br>Device: ${strong(device)}`)
        + `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${C.danger}">Not you? Someone knows your password — don't share this code, and change your password right away.</p>`,
    }),
    text: `Hi ${username},\n\nYour GoalStream admin sign-in code is: ${code}\nIt expires in ${minutes} minutes.\n\nWhen: ${when()}\nIP: ${where.ip || 'unknown'}\nDevice: ${device}\n\nNot you? Someone knows your password — don't share this code and change your password now.`,
  };
}

// ── Notifications ───────────────────────────────────────────────────────────

function limitText(limit: number | null): string {
  if (limit === null) return '';
  if (limit < 0) return 'You can watch as many matches as you like.';
  if (limit === 0) return '';
  return `You can watch ${limit} match${limit === 1 ? '' : 'es'} a day — on the website and in the app.`;
}

export function welcomeMail(to: string, username: string, dailyLimit: number | null): Mail {
  const limit = limitText(dailyLimit);
  return {
    to,
    subject: 'Welcome to GoalStream',
    html: layout({
      preheader: 'Your GoalStream account is ready.',
      title: `Welcome, ${username}!`,
      body: p(`Your GoalStream account has been created. Sign in on the website or in the GoalStream app with your username ${strong(username)} or this email address.`)
        + (limit ? p(limit) : '')
        + p('Star matches to keep them in your favourites — they follow you between the website and the app.')
        + button('Start watching', websiteUrl()),
      footerNote: `If you didn't create this account, reset its password from the sign-in page or contact us.`,
    }),
    text: `Welcome to GoalStream, ${username}!\n\nYour account has been created. Sign in with your username or this email address.\n${limit ? limit + '\n' : ''}\n${websiteUrl()}`,
  };
}

export type PasswordChange = 'changed' | 'reset' | 'admin';

export function passwordChangedMail(to: string, username: string, how: PasswordChange): Mail {
  const lead = how === 'reset'
    ? 'Your GoalStream password was reset with a code sent to this email.'
    : how === 'admin'
      ? 'An administrator set a new password for your GoalStream account.'
      : 'The password of your GoalStream account was changed.';
  return {
    to,
    subject: 'Your GoalStream password was changed',
    html: layout({
      preheader: 'Your password was changed.',
      title: 'Password changed',
      body: p(`Hi ${strong(username)}, ${lead.charAt(0).toLowerCase()}${lead.slice(1)}`)
        + p(`When: ${strong(when())}`)
        + p(how === 'changed' ? 'For your security, you were signed out on your other devices.' : 'For your security, you were signed out on all your devices.')
        + `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${C.danger}">Didn't do this? Reset your password right away from the sign-in page ("Forgot password?").</p>`
        + button('Go to GoalStream', `${websiteUrl()}/login`),
    }),
    text: `Hi ${username},\n\n${lead}\nWhen: ${when()}\n\nYou were signed out on ${how === 'changed' ? 'your other' : 'all your'} devices. If this wasn't you, reset your password now: ${websiteUrl()}/forgot-password`,
  };
}

export function accountStatusMail(to: string, username: string, active: boolean): Mail {
  return active
    ? {
        to,
        subject: 'Your GoalStream account is active again',
        html: layout({
          preheader: 'You can sign in again.',
          title: 'Account enabled',
          body: p(`Hi ${strong(username)}, your GoalStream account has been enabled again. You can sign in as usual.`) + button('Sign in', `${websiteUrl()}/login`),
        }),
        text: `Hi ${username},\n\nYour GoalStream account has been enabled again. You can sign in as usual.\n${websiteUrl()}/login`,
      }
    : {
        to,
        subject: 'Your GoalStream account has been disabled',
        html: layout({
          preheader: 'Your account was disabled by an administrator.',
          title: 'Account disabled',
          body: p(`Hi ${strong(username)}, your GoalStream account has been disabled by an administrator, and you were signed out everywhere.`)
            + p('If you think this is a mistake, contact the GoalStream team.'),
        }),
        text: `Hi ${username},\n\nYour GoalStream account has been disabled by an administrator, and you were signed out everywhere.`,
      };
}

export function accountDeletedMail(to: string, username: string): Mail {
  return {
    to,
    subject: 'Your GoalStream account has been deleted',
    html: layout({
      preheader: 'Your account and its data are gone.',
      title: 'Account deleted',
      body: p(`Hi ${strong(username)}, your GoalStream account was deleted on ${esc(when())}, as you asked.`)
        + p('Your profile, favourites, support tickets and sign-ins on every device have been removed. Sign-in history kept for security is no longer linked to you and is erased automatically within 90 days.')
        + p('You can create a new account at any time.'),
      footerNote: 'You will not receive any more emails about this account.',
    }),
    text: `Hi ${username},\n\nYour GoalStream account was deleted on ${when()}, as you asked.\n\nYour profile, favourites, support tickets and sign-ins on every device have been removed. Sign-in history kept for security is no longer linked to you and is erased automatically within 90 days.`,
  };
}

const ROLE_NAME: Record<string, string> = { user: 'User', superuser: 'Superuser', admin: 'Admin' };

export function roleChangedMail(to: string, username: string, role: string, dailyLimit: number | null): Mail {
  const name = ROLE_NAME[role] ?? role;
  const limit = limitText(dailyLimit);
  return {
    to,
    subject: `Your GoalStream plan is now ${name}`,
    html: layout({
      preheader: `Your account is now ${name}.`,
      title: `You're now ${name === 'Admin' ? 'an' : 'a'} ${name}`,
      body: p(`Hi ${strong(username)}, your GoalStream account has been changed to ${strong(name)}.`)
        + (limit ? p(limit) : '')
        + button('Open GoalStream', websiteUrl()),
    }),
    text: `Hi ${username},\n\nYour GoalStream account has been changed to ${name}.\n${limit}\n${websiteUrl()}`,
  };
}

/** An admin answered a support ticket. The reply itself is quoted (escaped), so the user can read it without signing in. */
export function ticketReplyMail(to: string, username: string, ticketId: number, subject: string, reply: string): Mail {
  const excerpt = reply.length > 600 ? `${reply.slice(0, 600)}…` : reply;
  const link = `${websiteUrl()}/profile?ticket=${ticketId}`;
  return {
    to,
    subject: `Re: ${subject} [#${ticketId}]`,
    html: layout({
      preheader: 'Support replied to your message.',
      title: 'We replied to your message',
      body: p(`Hi ${strong(username)}, GoalStream Support replied to ${strong(`#${ticketId} · ${subject}`)}:`)
        + `<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid ${C.muted};font-size:15px;line-height:1.6;color:${C.text};white-space:pre-wrap">${esc(excerpt)}</blockquote>`
        + p('You can answer from your profile page.')
        + button('Open the conversation', link),
    }),
    text: `Hi ${username},\n\nGoalStream Support replied to #${ticketId} · ${subject}:\n\n${excerpt}\n\nAnswer from your profile: ${link}`,
  };
}
