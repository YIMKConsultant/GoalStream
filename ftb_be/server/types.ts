import type { MobileStatus, PublicStatus } from './publicView.js';
import type { LeagueGroup, Region } from './leagueCatalog.js';
import type { QuotaInfo } from './quotaBudget.js';

export type MatchStatus = 'LIVE' | 'UPCOMING' | 'FINISHED' | 'HT';

export interface StreamLink {
  id: string;
  name: string;
  server: string;
  quality: '4K' | '1080p' | '720p' | 'Auto';
  language: string;
  url: string;
  isHls: boolean;
  status: 'online' | 'standby';
  bitrate?: string;
  embedUrl?: string;
  /** An iframe player page (added by an admin), not a media URL. */
  embed?: boolean;
  /** Request headers the stream's CDN expects (Referer, Origin, User-Agent…). */
  headers?: Record<string, string>;
  /** Upstream server type: 'direct' | 'referer' | 'drm'. */
  streamType?: string;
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
  /** Set for competitions in the fixed catalog (server/leagueCatalog.ts). */
  region?: Region;
  group?: LeagueGroup;
  /** Position in the catalog, for listing in its intended order. */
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
  /** Always [] in public payloads — see server/publicView.ts. */
  streams: StreamLink[];
  /** How many stream links the match has (public payloads). */
  streamCount?: number;
}

/** What the server pushes over Socket.IO: the whole feed in one message. */
export interface FeedSnapshot {
  matches: Match[];
  leagues: League[];
  teams: Team[];
  status: PublicStatus | MobileStatus;
}

/** The server-side feed status. Clients only ever get publicStatus() of it. */

export interface ApiStatus {
  hasRapidApiKey: boolean;
  rapidApiHost: string;
  mode: 'rapidapi-connected' | 'no-api-key';
  serverTime: string;
  liveMatchesCount: number;
  totalMatchesCount: number;
  /** When the fixtures feed was last fetched successfully; null before the first success. */
  feedUpdatedAt: string | null;
  /** Set while the feed is being served from cache because upstream is failing. */
  upstreamError: string | null;
  /** The RapidAPI plan's counters (admin only — publicStatus leaves them out). */
  quota?: QuotaInfo;
  /** When RapidAPI is called and why (admin only — publicStatus leaves it out). */
  schedule?: {
    fetchEnabled: boolean;
    viewers: number;
    liveActive: boolean;
    fullEverySeconds: number;
    liveEverySeconds: number;
    nextFullAt: string | null;
    retryAt: string | null;
  };
}

/** A GoalStream account, as /api/auth and /api/admin return it. */
export type { User, Role } from './db/users.js';
