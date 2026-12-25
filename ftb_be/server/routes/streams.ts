import { Router, type NextFunction, type Request, type Response } from 'express';
import { audit } from '../db/events.js';
import { trustedIp } from '../auth.js';
import { streamCenter } from '../streams/streamCenter.js';
import * as store from '../streams/store.js';

/**
 * /api/admin/streams — Admin → Streams. Mounted inside adminRouter (behind the
 * "Streams" permission); every change goes to the audit log.
 *
 *   GET    /fixtures                  every fixture in the feed with its link counts
 *   GET    /fixtures/:id/streams      one fixture's links
 *   POST   /fixtures/:id/streams      { name, url, format } — add a link
 *   PATCH  /streams/:sid              { enabled } — switch a link on / off
 *   DELETE /streams/:sid              remove an admin-added link
 */
export const streamsAdminRouter = Router();

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

const log = (req: Request, action: string, id: string, details?: unknown) =>
  audit({ id: req.user!.id, username: req.user!.username }, action, { type: 'match', id }, details, trustedIp(req));

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const httpUrl = (v: unknown) => {
  const s = text(v, 2048);
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? s : null;
  } catch {
    return null;
  }
};

const FORMATS = new Set<store.StreamFormat>(['hls', 'iframe', 'mp4', 'dash', 'other']);

streamsAdminRouter.get('/fixtures', route(async (_req, res) => {
  res.json(await streamCenter.adminFixtures());
}));

streamsAdminRouter.get('/fixtures/:id/streams', route(async (req, res) => {
  const id = String(req.params.id);
  if (!streamCenter.fixture(id)) return res.status(404).json({ detail: 'Fixture not in the current feed' });
  res.json(await store.listStreams(id));
}));

streamsAdminRouter.post('/fixtures/:id/streams', route(async (req, res) => {
  const id = String(req.params.id);
  if (!streamCenter.fixture(id)) return res.status(404).json({ detail: 'Fixture not in the current feed' });
  const url = httpUrl(req.body?.url);
  if (!url) return res.status(422).json({ detail: 'Enter an http(s) URL' });
  const format = (text(req.body?.format, 10) || 'hls') as store.StreamFormat;
  if (!FORMATS.has(format)) return res.status(422).json({ detail: 'Format must be hls, iframe, mp4, dash or other' });
  const name = text(req.body?.name, 80) || 'Manual stream';
  await store.addManualStream(id, { name, url, format }, req.user!.id);
  await streamCenter.streamsChanged();
  await log(req, 'match.stream_add', id, { name, format, host: new URL(url).host });
  res.status(201).json(await store.listStreams(id));
}));

streamsAdminRouter.patch('/streams/:sid', route(async (req, res) => {
  const sid = Number(req.params.sid);
  const s = Number.isInteger(sid) ? await store.getStream(sid) : null;
  if (!s) return res.status(404).json({ detail: 'Stream not found' });
  if (typeof req.body?.enabled !== 'boolean') return res.status(422).json({ detail: 'enabled must be true or false' });
  await store.setStreamEnabled(sid, req.body.enabled);
  await streamCenter.streamsChanged();
  await log(req, req.body.enabled ? 'match.stream_enable' : 'match.stream_disable', s.matchId, { name: s.name, source: s.source });
  res.json(await store.listStreams(s.matchId));
}));

streamsAdminRouter.delete('/streams/:sid', route(async (req, res) => {
  const sid = Number(req.params.sid);
  const s = Number.isInteger(sid) ? await store.getStream(sid) : null;
  if (!s) return res.status(404).json({ detail: 'Stream not found' });
  // A feed link would only come back on the next refresh; switch it off instead.
  if (s.source !== 'manual') return res.status(409).json({ detail: 'Links from the feed cannot be removed — switch them off instead' });
  await store.deleteStream(sid);
  await streamCenter.streamsChanged();
  await log(req, 'match.stream_remove', s.matchId, { name: s.name });
  res.json(await store.listStreams(s.matchId));
}));
