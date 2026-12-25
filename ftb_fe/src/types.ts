export type MatchStatus = 'LIVE' | 'UPCOMING' | 'FINISHED' | 'HT';

/** A playable stream, as GET /api/matches/:id/streams gives it to the website. */
export interface StreamLink {
  id: string;
  name: string;
  quality: '4K' | '1080p' | '720p' | 'Auto';
  url: string;
  isHls: boolean;
  /** An iframe player page rather than a media URL. */
  embed?: boolean;
}

/** A club as seen in the fixtures feed — the feed carries no profile beyond this. */
export interface Team {
  id: string;
  name: string;
  shortName: string;
  logo: string;
  leagueId: string;
  leagueName: string;
  country: string;
  /** Fixtures in the current feed window that this club plays in. */
  matchCount: number;
}

export interface League {
  id: string;
  name: string;
  code: string;
  country: string;
  flag: string;
  logo: string;
  season: string;
  totalMatches: number;
  liveMatches: number;
  upcomingMatches: number;
  /** Set for the fixed catalog of competitions (always listed). */
  region?: 'UEFA' | 'CONMEBOL' | 'CONCACAF' | 'AFC' | 'CAF' | 'OFC' | 'FIFA';
  group?: 'Club competitions' | 'National teams' | 'Domestic leagues';
  order?: number;
}

export interface Match {
  id: string;
  league: {
    id: string;
    name: string;
    code: string;
    logo: string;
    country: string;
  };
  homeTeam: {
    id: string;
    name: string;
    shortName: string;
    logo: string;
  };
  awayTeam: {
    id: string;
    name: string;
    shortName: string;
    logo: string;
  };
  homeScore: number;
  awayScore: number;
  status: MatchStatus;
  minute?: number;
  startTime: string; // ISO string
  venue: string;
  /** Always [] from the server — links come from /api/matches/:id/streams, behind the daily limit. */
  streams: StreamLink[];
  /** How many stream links the match has. */
  streamCount?: number;
  /** Interest in the match — viewers right now and the competition. Higher first. */
  popularity?: number;
}

/** What the server pushes over Socket.IO: the whole feed in one message. */
export interface FeedSnapshot {
  matches: Match[];
  leagues: League[];
  teams: Team[];
  status: ApiStatus;
}

/**
 * Only what changed since snapshot `base` (sockets opened with feed=2; see
 * ftb_be/server/feedPatch.ts): the full ordered id list, new or changed
 * matches, and leagues / teams only when they changed.
 */
export interface FeedPatch {
  base: string;
  version: string;
  ids: string[];
  upsert: Match[];
  leagues?: League[];
  teams?: Team[];
  status: ApiStatus;
}

/** Feed health. Deliberately says nothing about where the data comes from. */
export interface ApiStatus {
  /** False when the server cannot load fixtures at all. */
  available: boolean;
  /** True while the last good feed is shown because a refresh failed. */
  stale: boolean;
  serverTime: string;
  liveMatchesCount: number;
  totalMatchesCount: number;
  /** When the fixtures feed was last fetched successfully; null before the first success. */
  feedUpdatedAt: string | null;
}

/** Account roles. Guests (no account) are 'guest' in quota answers. */
export type Role = 'user' | 'superuser' | 'admin';

/** A GoalStream account, as /api/auth and /api/admin return it. */
export interface User {
  id: number;
  username: string;
  email: string;
  role: Role;
  /** Admins: the console sections they can open, at view or edit (lib/permissions.ts). [] for everyone else. */
  permissions?: import('./lib/permissions.js').Permission[];
  /** Admins: how far, per section — { users: 'view', ads: 'edit' }. Missing = none. Use accessOf(user). */
  access?: import('./lib/permissions.js').Access;
  status: 'active' | 'disabled';
  is_active: boolean;
  is_admin: boolean;
  /** true for the paid "superuser" plan (not an admin). */
  is_superuser: boolean;
  /** Personal daily limit; null = the role's limit. */
  daily_watch_limit: number | null;
  created_at: string;
  last_login_at: string | null;
  last_seen_at?: string | null;
  last_client?: 'web' | 'mobile' | null;
  /** This session passed the admin two-step sign-in (needed for /admin). */
  two_factor?: boolean;
}

/** An account as the admin console sees it. */
export interface AdminUser extends User {
  notes: string | null;
  failed_login_count: number;
  locked_until: string | null;
}

/** GET /api/watch/quota — the caller's daily watch allowance. */
export interface WatchQuota {
  role: Role | 'guest';
  /** -1 unlimited · 0 blocked · n matches per day */
  limit: number;
  used: number;
  remaining: number | null;
  day: string;
  resets_at: string;
  watched_today: string[];
}

export const ROLE_LABEL: Record<Role | 'guest', string> = {
  guest: 'Guest', user: 'User', superuser: 'Superuser', admin: 'Admin',
};

/** A 6-digit code was emailed (sign-up or password reset). */
export interface OtpSent {
  email: string;
  /** ISO time the code stops working. */
  expires_at: string;
  ttl_seconds: number;
  resend_after: number;
}

/** Admin sign-in step 2: a 6-digit code was emailed. */
export interface AdminChallenge {
  two_factor: true;
  /** Random value tying the code to this sign-in; kept only in memory. */
  challenge: string;
  /** Masked address the code went to, e.g. "c***@gmail.com". */
  email_hint: string;
  expires_at: string;
  ttl_seconds: number;
  resend_after: number;
}

/** A story from GET /api/news, read on GoalStream's own story page (/news/:id). */
export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  /** An excerpt of the story (its opening paragraphs): plain paragraphs separated by a blank line. */
  body?: string;
  url: string;
  image: string | null;
  source: string;
  publishedAt: string | null;
}

/** A match highlight from GET /api/highlights (official channels' YouTube feeds, last 7 days). */
export interface Highlight {
  id: string;
  title: string;
  competition: string;
  /** The competition's logo; '' when there is none. */
  logo: string;
  channel: string;
  publishedAt: string;
  /** 1280×720; not every video has one, so fall back to `thumbnailFallback`. */
  thumbnail: string;
  thumbnailFallback: string;
  /** youtube.com/watch — never opened: every highlight plays on the site. */
  url: string;
  embedUrl: string;
  /** true: checked, plays embedded; null: not checked yet. The server never lists videos that cannot play here. */
  embeddable: boolean | null;
}
