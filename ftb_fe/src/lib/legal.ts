/**
 * Who runs GoalStream and how to reach them — one place for the legal pages,
 * the footer and the account-deletion page. Each value can be set in .env
 * (VITE_LEGAL_*) without touching the pages. The addresses must be real,
 * monitored mailboxes before launch (LEG-05, LEG-08).
 */
const env = import.meta.env;
const v = (key: string, fallback: string) => String(env[key] || fallback).trim();

export const LEGAL = {
  /** The legal operator (company or person) named in the policies. */
  operator: v('VITE_LEGAL_OPERATOR', 'GoalStream'),
  /** Registered address / company number, where the law asks for it (LEG-10). Empty = not shown. */
  address: v('VITE_LEGAL_ADDRESS', ''),
  companyNumber: v('VITE_LEGAL_COMPANY_NUMBER', ''),
  supportEmail: v('VITE_SUPPORT_EMAIL', 'support@goalstream.pro'),
  privacyEmail: v('VITE_PRIVACY_EMAIL', 'privacy@goalstream.pro'),
  copyrightEmail: v('VITE_COPYRIGHT_EMAIL', 'copyright@goalstream.pro'),
  /** Reply targets promised on the pages. */
  supportReplyDays: 2,
  takedownHours: 48,
  privacyReplyDays: 30,
  /** Date the current versions of the policies took effect. */
  effective: '29 October 2026',
  site: 'https://goalstream.pro',
} as const;

/** Every policy page, in footer order. */
export const LEGAL_LINKS: ReadonlyArray<readonly [string, string]> = [
  ['/about', 'About'],
  ['/contact', 'Contact'],
  ['/privacy', 'Privacy Policy'],
  ['/terms', 'Terms of Use'],
  ['/cookies', 'Cookie Policy'],
  ['/copyright', 'Copyright & takedown'],
  ['/disclaimer', 'Disclaimer'],
  ['/delete-account', 'Delete account'],
];

/** Paths that stay readable in maintenance mode (store reviewers, takedown notices). */
export const LEGAL_PATHS = LEGAL_LINKS.map(([to]) => to);
