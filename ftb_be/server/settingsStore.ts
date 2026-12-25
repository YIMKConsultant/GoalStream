import { exec, one, query, transaction } from './db/pool.js';
import * as box from './secretBox.js';
import { isPlacement } from './ads/placements.js';

/**
 * Settings an admin can change without editing .env or restarting.
 *
 * Each value resolves as: saved override (MySQL app_settings) → .env → the
 * built-in default. Readers call get() per use rather than caching at import,
 * so a saved change takes effect on the next request.
 *
 * Secret settings are stored encrypted (secretBox.ts) and decrypted only in
 * this process's memory. Nothing here ever returns one in full to a route —
 * the admin API sees mask() and last4 only.
 */

interface Spec {
  label: string;
  secret: boolean;
  fallback: string;
  hint: string;
  validate?: (v: string) => string | null;
}

const positiveInt = (min: number, max: number) => (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? null : `must be a whole number from ${min} to ${max}`;
};

export const EDITABLE: Record<string, Spec> = {
  RAPIDAPI_KEY: {
    label: 'RapidAPI key',
    secret: true,
    fallback: '',
    hint: 'X-RapidAPI-Key from your RapidAPI dashboard (Apps → default application).',
    validate: (v) => (/^[A-Za-z0-9_-]{16,120}$/.test(v) ? null : 'does not look like a RapidAPI key'),
  },
  RAPIDAPI_HOST: {
    label: 'RapidAPI host',
    secret: false,
    fallback: 'football-live-streaming-api.p.rapidapi.com',
    hint: 'The X-RapidAPI-Host of the Football Live Streaming API.',
    validate: (v) => (/^[a-z0-9.-]+$/i.test(v) ? null : 'must be a bare host name, like example.p.rapidapi.com'),
  },
  FEED_REFRESH_SECONDS: {
    label: 'Full fixture list refresh (seconds)',
    secret: false,
    fallback: '900',
    hint: 'How often the full fixture list is fetched, whether or not anyone is on the site. Each refresh costs "Max pages" requests. 900 (15 min) = 96 refreshes a day.',
    validate: positiveInt(60, 3600),
  },
  LIVE_REFRESH_SECONDS: {
    label: 'Live score refresh (seconds)',
    secret: false,
    fallback: '60',
    hint: 'How often live scores are fetched (1 request for up to 20 live games) — only while someone is on the site and a game is live or about to kick off. Nobody on the site: no live requests.',
    validate: positiveInt(15, 3600),
  },
  RAPIDAPI_MAX_PAGES: {
    label: 'Max pages per full refresh',
    secret: false,
    fallback: '3',
    hint: 'Each page is 20 fixtures and one request. Live games come first, so 3 pages cover every live game plus the next kickoffs; the week ahead comes from ESPN at no cost.',
    validate: positiveInt(1, 100),
  },
  ADS_ENABLED: {
    label: 'Ads switched on',
    secret: false,
    fallback: 'true',
    hint: 'true or false. false hides every ad on the website and the app at once.',
    validate: (v) => (/^(true|false)$/i.test(v) ? null : 'must be true or false'),
  },
  ADS_DISABLED_PLACEMENTS: {
    label: 'Switched-off ad placements',
    secret: false,
    fallback: 'none',
    hint: 'Placements that never show an ad, comma-separated (see Admin → Ads), or none.',
    validate: (v) => {
      const ids = v.split(',').map((p) => p.trim()).filter(Boolean);
      if (ids.length === 1 && ids[0] === 'none') return null;
      const unknown = ids.filter((p) => !isPlacement(p));
      return ids.length && !unknown.length ? null : `has unknown placements: ${unknown.join(', ') || '(empty)'}`;
    },
  },
  ADS_POPUP_EVERY_SECONDS: {
    label: 'Pop-up ad: seconds between pop-ups',
    secret: false,
    fallback: '600',
    hint: 'How long a viewer browses between two pop-ups, counted from when the last one was closed (per browser / phone). 5 to 86400 (a day).',
    validate: positiveInt(5, 86_400),
  },
  ADS_POPUP_CLOSE_AFTER_SECONDS: {
    label: 'Pop-up ad: seconds before it can be closed',
    secret: false,
    fallback: '3',
    hint: 'How long the pop-up shows before its close button appears. 0 = closable at once.',
    validate: (v) => (/^\d+$/.test(v) && Number(v) <= 15 ? null : 'must be a whole number from 0 to 15'),
  },
  ADS_FREE_ROLES: {
    label: 'Ad-free roles',
    secret: false,
    fallback: 'superuser,admin',
    hint: 'Who never sees ads, comma-separated: guest, user, superuser, admin — or none.',
    validate: (v) => {
      const roles = v.split(',').map((r) => r.trim().toLowerCase()).filter(Boolean);
      if (roles.length === 1 && roles[0] === 'none') return null;
      return roles.length && roles.every((r) => ['guest', 'user', 'superuser', 'admin'].includes(r))
        ? null : 'must list guest, user, superuser or admin (comma-separated), or none';
    },
  },
  NEWS_FEEDS: {
    label: 'News feeds',
    secret: false,
    fallback: [
      'https://feeds.bbci.co.uk/sport/football/rss.xml',
      'https://www.theguardian.com/football/rss',
      'https://www.espn.com/espn/rss/soccer/news',
      'https://www.skysports.com/rss/11095',
    ].join(','),
    hint: 'RSS or Atom feed addresses for the News page, comma-separated. Headlines link to the source site.',
    validate: (v) => {
      const urls = v.split(/[\s,]+/).filter(Boolean);
      return urls.length && urls.every((u) => /^https?:\/\/[^\s]+$/i.test(u)) ? null : 'must be http(s) addresses, comma-separated';
    },
  },
  HIGHLIGHT_CHANNELS: {
    label: 'Highlight channels',
    secret: false,
    // Official league channels first: when two channels show the same match, the earlier one is listed.
    fallback: [
      'UCTv-XvfzLX3i4IGWAm4sbmA:LaLiga',
      'UCBJeMCIeLQos7wacox4hmLQ:Serie_A',
      'UC6UL29enLNe4mqwTfAyeNuw:Bundesliga',
      'UCSZbXT5TLLW_i-5W8FZpFsg:MLS',
      'UCqZQlzSHbVJrwrn5XvzrzcA:NBC_Sports',
      'UCET00YnetHT7tOpu12v8jxg:CBS_Sports_Golazo',
      'UCZ7wY7MRDSygp63HIEfdQZA:Sky_Sports_Football',
      'UC6c1z7bA__85CIWZ_jpCK-Q:ESPN_FC',
    ].join(','),
    hint: 'YouTube channel ids for the Highlights page, comma-separated, each optionally followed by :Name (use _ for spaces). Earlier channels win when two show the same match.',
    validate: (v) => {
      const items = v.split(/[\s,]+/).filter(Boolean);
      return items.length && items.every((c) => /^UC[\w-]{22}(:\S+)?$/.test(c)) ? null : 'must be YouTube channel ids (UC…), comma-separated';
    },
  },
};

const isSecret = (key: string) => !!EDITABLE[key]?.secret;

// Decrypted values, in memory only. Filled by load() at start-up.
const overrides = new Map<string, string>();

/** Read the saved overrides from MySQL. Call once before serving requests. */
export async function load(): Promise<void> {
  overrides.clear();
  const rows = await query<{ setting_key: string; value: string }>('SELECT setting_key, value FROM app_settings');
  for (const row of rows) {
    if (!EDITABLE[row.setting_key]) continue;
    if (isSecret(row.setting_key) && !box.isEncrypted(row.value)) {
      // Someone typed a key in Workbench: encrypt it in place.
      await exec('UPDATE app_settings SET value = ? WHERE setting_key = ?', [box.encrypt(row.value), row.setting_key]);
      overrides.set(row.setting_key, row.value);
      continue;
    }
    try {
      overrides.set(row.setting_key, box.decrypt(row.value));
    } catch {
      // Encrypted under a different master key (data/settings.key lost or replaced).
      console.warn(`[Settings] Cannot decrypt the saved ${row.setting_key} — using .env instead. Save it again on /admin/settings.`);
    }
  }
}

export function get(key: string): string {
  // An empty saved value (e.g. typed in Workbench) never hides the .env value.
  const saved = overrides.get(key)?.trim();
  if (saved) return saved;
  const env = (process.env[key] ?? '').trim();
  return env || EDITABLE[key]?.fallback || '';
}

export const isOverridden = (key: string) => !!overrides.get(key)?.trim();
export const envValue = (key: string) => (process.env[key] ?? '').trim();

export function validate(key: string, value: string): string | null {
  const spec = EDITABLE[key];
  if (!spec) return `Unknown setting ${key}`;
  if (value === '') return null;   // empty = clear the override
  const problem = spec.validate?.(value);
  return problem ? `${spec.label} ${problem}` : null;
}

/** Save overrides. An empty value removes the override, falling back to .env. */
export async function setMany(values: Record<string, string>, userId: number): Promise<void> {
  await transaction(async (conn) => {
    for (const [key, raw] of Object.entries(values)) {
      const value = raw.trim();
      if (isSecret(key)) {
        const previous = overrides.get(key);
        // A saved key being replaced goes into the history (the .env key is
        // always offered as its own entry, so it is not archived).
        if (previous && previous !== value) {
          await conn.query(
            `INSERT INTO api_key_history (setting, value_enc, fingerprint, last4) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE retired_at = UTC_TIMESTAMP()`,
            [key, box.encrypt(previous), box.fingerprint(previous), previous.slice(-4)],
          );
        }
        // The key becoming current leaves the history.
        if (value) await conn.query('DELETE FROM api_key_history WHERE setting = ? AND fingerprint = ?', [key, box.fingerprint(value)]);
      }
      if (value === '') {
        await conn.query('DELETE FROM app_settings WHERE setting_key = ?', [key]);
      } else {
        await conn.query(
          `INSERT INTO app_settings (setting_key, value, updated_by) VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)`,
          [key, isSecret(key) ? box.encrypt(value) : value, userId],
        );
      }
    }
  });
  for (const [key, raw] of Object.entries(values)) {
    const value = raw.trim();
    if (value === '') overrides.delete(key); else overrides.set(key, value);
  }
}

export interface HistoryEntry { id: number; fingerprint: string; last4: string; first_used: string; retired_at: string }

export async function history(key: string): Promise<HistoryEntry[]> {
  const rows = await query('SELECT id, fingerprint, last4, first_used, retired_at FROM api_key_history WHERE setting = ? ORDER BY retired_at DESC', [key]);
  return rows.map((r) => ({
    id: Number(r.id), fingerprint: r.fingerprint, last4: r.last4,
    first_used: new Date(r.first_used).toISOString(), retired_at: new Date(r.retired_at).toISOString(),
  }));
}

/** Make an archived key current again. Returns false if it is gone or unreadable. */
export async function restore(key: string, id: number, userId: number): Promise<boolean> {
  const row = await one<{ value_enc: string }>('SELECT value_enc FROM api_key_history WHERE id = ? AND setting = ?', [id, key]);
  if (!row) return false;
  let value: string;
  try { value = box.decrypt(row.value_enc); } catch { return false; }
  await setMany({ [key]: value }, userId);
  return true;
}

export async function forgetHistory(key: string, id: number): Promise<void> {
  await exec('DELETE FROM api_key_history WHERE id = ? AND setting = ?', [id, key]);
}

/** "••••f46e" — enough to recognise a key, not enough to use it. */
export function mask(value: string): string {
  if (!value) return '';
  return `••••${value.slice(-4)}`;
}
