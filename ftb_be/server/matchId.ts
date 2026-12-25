import { createHmac } from 'crypto';

/**
 * Public match ids are opaque: "m" + 16 hex chars, e.g. /match/m3f9a1c0b7e2d4a61.
 * They are derived from the upstream fixture key with a keyed hash, so the
 * URL reveals nothing about the data provider, the league, teams or kickoff,
 * and cannot be turned back into the upstream id.
 *
 * MATCH_ID_SALT in .env keys the hash. Set it once and never change it:
 * a new salt gives every match a new id (old links and favourites break).
 */
const LEGACY_PREFIX = 'rapid-';

export function opaqueMatchId(upstreamKey: string): string {
  const salt = process.env.MATCH_ID_SALT || 'goalstream-match-id-v1';
  return 'm' + createHmac('sha256', salt).update(upstreamKey).digest('hex').slice(0, 16);
}

export const isLegacyMatchId = (id: string) => id.startsWith(LEGACY_PREFIX);

/** Old "rapid-…" ids (shared links, saved favourites) map to their opaque id. */
export function normalizeMatchId(id: string): string {
  return isLegacyMatchId(id) ? opaqueMatchId(id) : id;
}
