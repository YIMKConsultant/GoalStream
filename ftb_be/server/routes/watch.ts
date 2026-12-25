import { Router, type NextFunction, type Request, type Response } from 'express';
import { rapidApiService } from '../rapidApi.js';
import { requestClient, viewerFor } from '../auth.js';
import { publicStreams } from '../publicView.js';
import { normalizeMatchId } from '../matchId.js';
import { hasGrantToday, openMatch, ping, quota, type Quota, type RefusalReason } from '../db/watch.js';
import { streamCenter } from '../streams/streamCenter.js';

/**
 * Watching, behind the daily limits.
 *
 *   GET  /api/matches/:id/streams  the stream links — takes one of today's slots
 *   GET  /api/watch/quota          how many matches the caller has left today
 *   POST /api/watch/ping           player heartbeat (minutes watched)
 *
 * Guests are limited per IP, accounts per user. Reopening a match already
 * opened today is free. When the limit is used up the server refuses BEFORE
 * asking RapidAPI, so blocked viewers cost nothing.
 */
export const watchRouter = Router();

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

function limitHeaders(res: Response, q: Quota) {
  res.setHeader('X-Watch-Limit', String(q.limit));
  res.setHeader('X-Watch-Used', String(q.used));
  if (q.remaining !== null) res.setHeader('X-Watch-Remaining', String(q.remaining));
  res.setHeader('Cache-Control', 'no-store');
}

function refusal(res: Response, reason: RefusalReason, q: Quota) {
  limitHeaders(res, q);
  const guest = q.role === 'guest';
  if (reason === 'network') {
    return res.status(429).json({
      code: 'DAILY_LIMIT_REACHED',
      detail: 'Guest viewing on this network is used up for today. Sign in or create a free account to keep watching.',
      role: q.role, limit: q.limit, used: q.used, resets_at: q.resets_at,
    });
  }
  if (reason === 'blocked') {
    return res.status(403).json({
      code: 'WATCH_BLOCKED',
      detail: guest
        ? 'Sign in or create a free account to watch matches.'
        : 'Watching is not available on your account. Contact support.',
      role: q.role, limit: q.limit, used: q.used, resets_at: q.resets_at,
    });
  }
  return res.status(429).json({
    code: 'DAILY_LIMIT_REACHED',
    detail: guest
      ? `Daily limit reached — guests can watch ${q.limit} ${q.limit === 1 ? 'match' : 'matches'} a day. Create a free account to watch more.`
      : `Daily limit reached — you have watched ${q.used} of ${q.limit} ${q.limit === 1 ? 'match' : 'matches'} today.`,
    role: q.role, limit: q.limit, used: q.used, resets_at: q.resets_at,
  });
}

const label = (m: { homeTeam: { name: string }; awayTeam: { name: string } }) => `${m.homeTeam.name} vs ${m.awayTeam.name}`;

export async function streamsHandler(req: Request, res: Response) {
  const viewer = await viewerFor(req);
  const match = await rapidApiService.getMatchById(String(req.params.id));
  if (!match) return res.status(404).json({ detail: 'Match not found' });

  // Refuse first — a viewer with no slot left never costs a RapidAPI request.
  const before = await quota(viewer);
  if (before.limit === 0) {
    const d = await openMatch(viewer, { id: match.id });   // records the denial
    return refusal(res, 'blocked', d.quota);
  }
  if (!before.watched_today.includes(match.id)) {
    if (before.limit !== -1 && before.used >= before.limit) {
      const d = await openMatch(viewer, { id: match.id });   // records the denial
      return refusal(res, 'reason' in d ? d.reason : 'limit', d.quota);
    }
  }

  // The feed's links, minus any an admin switched off, plus admin-added ones.
  const streams = await streamCenter.playableStreams(match.id, await rapidApiService.getStreamsForMatch(match.id));
  // Nothing to watch → nothing charged.
  if (!streams.length) { limitHeaders(res, before); return res.json([]); }

  const decision = await openMatch(viewer, { id: match.id, label: label(match), league: match.league.name });
  if ('reason' in decision) return refusal(res, decision.reason, decision.quota);
  limitHeaders(res, decision.quota);
  res.json(publicStreams(streams, requestClient(req)));
}

watchRouter.get('/quota', route(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await quota(await viewerFor(req)));
}));

watchRouter.post('/ping', route(async (req, res) => {
  const viewer = await viewerFor(req);
  const matchId = normalizeMatchId(String(req.body?.match_id ?? '').slice(0, 191));
  if (!matchId) return res.status(422).json({ detail: 'match_id is required' });
  // Only a match the viewer actually opened today can be reported.
  if (viewer.role !== 'admin' && !(await hasGrantToday(viewer, matchId))) return res.status(204).end();
  const match = await rapidApiService.getMatchById(matchId);
  const sessionId = await ping(viewer, {
    sessionId: Number(req.body?.session_id) || undefined,
    matchId,
    label: match ? label(match) : undefined,
    league: match?.league.name,
    server: req.body?.server ? String(req.body.server) : undefined,
    seconds: Number(req.body?.seconds) || 0,
  });
  res.json({ session_id: sessionId });
}));
