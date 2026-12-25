import { EventEmitter } from 'events';
import type { Match, StreamLink } from '../types.js';
import { rapidApiService } from '../rapidApi.js';
import * as settings from '../settingsStore.js';
import * as store from './store.js';
import type { StreamFormat } from './store.js';

/**
 * The stream manager behind Admin → Streams. Every 15 s (no upstream cost of
 * its own — it reads the feed's cache) it registers the feed's fixtures and
 * their stream links in MySQL, so an admin can add links to a match or
 * switch any link off. GET /api/matches/:id/streams serves the result via
 * playableStreams(). A 'change' event tells the feed hub to push new stream
 * counts at once.
 */

const CYCLE_MS = 15_000;

interface Fixture { match: Match; fp: string; streamFp: string }

const realKickoff = (m: Match) => (m.startTime && !Number.isNaN(new Date(m.startTime).getTime()) ? m.startTime : null);

function streamFormat(url: string, isHls: boolean): StreamFormat {
  if (/\.mpd(\?|#|$)/i.test(url)) return 'dash';
  if (/\.(mp4|webm|mov)(\?|#|$)/i.test(url)) return 'mp4';
  return isHls ? 'hls' : 'other';
}

class StreamCenter extends EventEmitter {
  private fixtures = new Map<string, Fixture>();
  private streamStats = new Map<string, store.StreamCounts>();
  private running: Promise<void> | null = null;
  private started = false;
  private lastError: string | null = null;

  private get feedProvider() { return settings.get('RAPIDAPI_HOST').trim() || 'stream-feed'; }

  start() {
    if (this.started) return;
    this.started = true;
    setInterval(() => void this.cycle(), CYCLE_MS);
    setInterval(() => void store.prune(Number(process.env.RETENTION_DAYS) || 90).catch(() => {}), 24 * 60 * 60 * 1000);
    void this.cycle();
  }

  /** One pass; concurrent callers share it. */
  cycle(): Promise<void> {
    if (this.running) return this.running;
    this.running = (async () => {
      const changed = new Set<string>();
      try {
        const matches = await rapidApiService.getMatches({ status: 'all' });
        await this.register(matches);
        await this.refreshStreamStats(changed);
        this.lastError = null;
      } catch (err) {
        const msg = (err as Error).message;
        if (msg !== this.lastError) console.warn('[Streams] Sync failed:', msg);
        this.lastError = msg;
        // A write may have failed half-way: write everything again next time.
        for (const f of this.fixtures.values()) { f.fp = ''; f.streamFp = '\u0000'; }
      } finally {
        this.running = null;
        if (changed.size) this.emit('change');
      }
    })();
    return this.running;
  }

  private async register(matches: Match[]) {
    // Fixtures that left the feed leave memory (their rows stay in MySQL).
    // An empty list is a feed problem, not "every match is gone".
    if (matches.length) {
      const current = new Set(matches.map((m) => m.id));
      for (const id of [...this.fixtures.keys()]) if (!current.has(id)) this.fixtures.delete(id);
    }
    const upserts: Match[] = [];
    for (const m of matches) {
      const fp = [m.homeTeam.name, m.awayTeam.name, m.league.name, m.startTime, m.status].join('|');
      const known = this.fixtures.get(m.id);
      if (!known || known.fp !== fp) upserts.push(m);
      this.fixtures.set(m.id, { match: m, fp, streamFp: known?.streamFp ?? '' });
    }
    if (upserts.length) {
      await store.upsertFixtures(upserts.map((m) => ({
        id: m.id, homeTeam: m.homeTeam.name, awayTeam: m.awayTeam.name, league: m.league.name,
        kickoffAt: realKickoff(m), status: m.status,
      })));
    }
    // Links the feed lists for a match (the rest are recorded when someone presses play).
    for (const m of matches) {
      const f = this.fixtures.get(m.id)!;
      const streamFp = m.streams.map((s) => s.url).join('|');
      if (f.streamFp === streamFp) continue;
      await store.syncFeedStreams(m.id, this.feedProvider, m.streams.map((s) => ({
        id: s.id, name: s.name, url: s.url, format: streamFormat(s.url, s.isHls),
      })));
      f.streamFp = streamFp;
    }
  }

  /** Admin-added / switched-off links change what the lists say is watchable. */
  private async refreshStreamStats(changed: Set<string>) {
    const next = await store.streamCounts([...this.fixtures.keys()]);
    for (const id of new Set([...next.keys(), ...this.streamStats.keys()])) {
      const a = next.get(id);
      const b = this.streamStats.get(id);
      if (a?.manual !== b?.manual || a?.disabled !== b?.disabled) changed.add(id);
    }
    this.streamStats = next;
  }

  /** How many links a viewer will get: the feed's, minus switched-off ones, plus admin-added ones. */
  streamCount(id: string, feedCount: number): number {
    const s = this.streamStats.get(id);
    return s ? Math.max(0, feedCount - s.disabled) + s.manual : feedCount;
  }

  /** After an admin edits a match's links: recount and push. */
  async streamsChanged() {
    const changed = new Set<string>();
    await this.refreshStreamStats(changed);
    if (changed.size) this.emit('change');
  }

  /**
   * The links a viewer gets: the feed's (minus any an admin switched off)
   * plus the ones an admin added. Records the feed's links so they show up
   * in the admin console. If MySQL is unavailable, the feed is served as-is.
   */
  async playableStreams(matchId: string, feed: StreamLink[]): Promise<StreamLink[]> {
    if (!this.fixtures.has(matchId)) return feed;
    let rows: store.StreamRow[];
    try {
      if (feed.length) {
        await store.syncFeedStreams(matchId, this.feedProvider, feed.map((s) => ({ id: s.id, name: s.name, url: s.url, format: streamFormat(s.url, s.isHls) })));
      }
      rows = await store.listStreams(matchId);
    } catch (err) {
      console.warn('[Streams] Overrides unavailable, serving the feed as-is:', (err as Error).message);
      return feed;
    }
    const off = new Set(rows.filter((r) => !r.enabled).map((r) => store.urlHash(r.url)));
    const manual = rows.filter((r) => r.source === 'manual' && r.enabled).map((r): StreamLink => ({
      id: `manual-${r.id}`, name: r.name, server: 'Manual', quality: 'Auto', language: '', url: r.url,
      isHls: r.format === 'hls', status: 'online', ...(r.format === 'iframe' ? { embed: true } : {}),
    }));
    return [...manual, ...feed.filter((s) => !off.has(store.urlHash(s.url)))];
  }

  // ── Admin ────────────────────────────────────────────────────────────────

  fixture(id: string) { return this.fixtures.get(id)?.match ?? null; }

  async adminFixtures() {
    const counts = await store.streamCounts([...this.fixtures.keys()]);
    return [...this.fixtures.values()].map(({ match: m }) => ({
      id: m.id, home: m.homeTeam.name, away: m.awayTeam.name, league: m.league.name,
      kickoff: realKickoff(m), status: m.status, homeScore: m.homeScore, awayScore: m.awayScore,
      streams: counts.get(m.id) ?? { total: 0, manual: 0, disabled: 0 },
    }));
  }
}

export const streamCenter = new StreamCenter();
