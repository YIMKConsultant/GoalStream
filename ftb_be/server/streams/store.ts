import { createHash } from 'crypto';
import { exec, query } from '../db/pool.js';

/**
 * MySQL access for the stream manager (mc_matches + mc_streams in
 * database/schema.sql): the fixtures seen in the feed, and per fixture the
 * stream links the feed carried plus the ones an admin added. Plain
 * functions — server/streams/streamCenter.ts decides when to write.
 */

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export type StreamFormat = 'hls' | 'iframe' | 'mp4' | 'dash' | 'other';

// ── Fixtures ────────────────────────────────────────────────────────────────

export interface FixtureRow {
  id: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickoffAt: string | null;
  status: string;
}

/** Insert or refresh fixtures from the feed (streams reference them). */
export async function upsertFixtures(rows: FixtureRow[]) {
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    await exec(
      `INSERT INTO mc_matches (id, home_team, away_team, league, kickoff_at, status) VALUES ?
       ON DUPLICATE KEY UPDATE home_team = VALUES(home_team), away_team = VALUES(away_team), league = VALUES(league),
         kickoff_at = VALUES(kickoff_at), status = VALUES(status)`,
      [chunk.map((r) => [r.id, r.homeTeam.slice(0, 120), r.awayTeam.slice(0, 120), r.league.slice(0, 160),
        r.kickoffAt ? new Date(r.kickoffAt) : null, r.status])],
    );
  }
}

// ── Streams ─────────────────────────────────────────────────────────────────

export interface StreamRow {
  id: number;
  matchId: string;
  provider: string;
  externalStreamId: string | null;
  name: string;
  url: string;
  format: StreamFormat;
  source: 'feed' | 'manual';
  enabled: boolean;
  available: boolean;
  lastSeenAt: string | null;
  createdAt: string | null;
}

const toStream = (r: any): StreamRow => ({
  id: Number(r.id), matchId: r.match_id, provider: r.provider, externalStreamId: r.external_stream_id, name: r.name,
  url: r.url, format: r.format, source: r.source, enabled: Boolean(r.enabled), available: Boolean(r.available),
  lastSeenAt: iso(r.last_seen_at), createdAt: iso(r.created_at),
});

export const urlHash = (url: string) => createHash('sha256').update(url).digest('hex');

/**
 * Record the links the feed currently offers for a match. Links it no longer
 * offers are marked unavailable (kept, so an admin's on/off choice survives
 * the link coming back). The admin's `enabled` flag is never touched.
 */
export async function syncFeedStreams(matchId: string, provider: string, links: { id?: string; name: string; url: string; format: StreamFormat }[]) {
  if (links.length) {
    await exec(
      `INSERT INTO mc_streams (match_id, provider, external_stream_id, name, url, url_hash, format, source, available, last_seen_at)
       VALUES ? ON DUPLICATE KEY UPDATE name = IF(source = 'feed', VALUES(name), name), available = 1, last_seen_at = VALUES(last_seen_at)`,
      [links.map((l) => [matchId, provider, l.id?.slice(0, 120) ?? null, l.name.slice(0, 80), l.url.slice(0, 2048), urlHash(l.url), l.format, 'feed', 1, new Date()])],
    );
  }
  const keep = links.map((l) => urlHash(l.url));
  await exec(
    `UPDATE mc_streams SET available = 0 WHERE match_id = ? AND source = 'feed' AND available = 1 ${keep.length ? 'AND url_hash NOT IN (?)' : ''}`,
    keep.length ? [matchId, keep] : [matchId],
  );
}

export async function listStreams(matchId: string): Promise<StreamRow[]> {
  const rows = await query("SELECT * FROM mc_streams WHERE match_id = ? ORDER BY source = 'manual' DESC, id", [matchId]);
  return rows.map(toStream);
}

/** Per match: all recorded links, admin-added links that are on, and feed links an admin switched off. */
export type StreamCounts = { total: number; manual: number; disabled: number };

export async function streamCounts(ids: string[]): Promise<Map<string, StreamCounts>> {
  const out = new Map<string, StreamCounts>();
  if (!ids.length) return out;
  const rows = await query(
    `SELECT match_id, COUNT(*) AS total, SUM(source = 'manual' AND enabled = 1) AS manual,
       SUM(source = 'feed' AND enabled = 0) AS disabled
     FROM mc_streams WHERE match_id IN (?) GROUP BY match_id`, [ids]);
  for (const r of rows) out.set(r.match_id, { total: Number(r.total), manual: Number(r.manual), disabled: Number(r.disabled) });
  return out;
}

export async function addManualStream(matchId: string, s: { name: string; url: string; format: StreamFormat }, userId: number) {
  const res = await exec(
    `INSERT INTO mc_streams (match_id, provider, name, url, url_hash, format, source, enabled, available, created_by)
     VALUES (?, 'manual', ?, ?, ?, ?, 'manual', 1, 1, ?)
     ON DUPLICATE KEY UPDATE name = VALUES(name), format = VALUES(format), enabled = 1`,
    [matchId, s.name.slice(0, 80), s.url, urlHash(s.url), s.format, userId],
  );
  return res.insertId;
}

export async function getStream(id: number): Promise<StreamRow | null> {
  const [r] = await query('SELECT * FROM mc_streams WHERE id = ?', [id]);
  return r ? toStream(r) : null;
}

export async function setStreamEnabled(id: number, enabled: boolean) {
  await exec('UPDATE mc_streams SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
}

export async function deleteStream(id: number) {
  await exec('DELETE FROM mc_streams WHERE id = ?', [id]);
}

/** Fixtures (and their links, via ON DELETE CASCADE) long after kickoff. */
export async function prune(retentionDays: number) {
  await exec('DELETE FROM mc_matches WHERE kickoff_at < UTC_TIMESTAMP() - INTERVAL ? DAY', [retentionDays]);
}
