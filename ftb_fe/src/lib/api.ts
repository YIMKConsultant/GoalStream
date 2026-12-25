import { Highlight, League, Match, NewsItem, Team } from '../types.js';
import { apiUrl } from './config.js';
import { noticeMaintenance } from './maintenance.js';

/** A public GET; a maintenance answer (503) is announced to the whole site. */
async function get(path: string): Promise<Response> {
  const res = await fetch(apiUrl(path));
  void noticeMaintenance(res);
  return res;
}

export async function fetchMatchById(id: string): Promise<Match> {
  const res = await get(`/api/matches/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('Failed to fetch match details');
  return res.json();
}

export async function searchAll(query: string): Promise<{
  matches: Match[];
  teams: Team[];
  leagues: League[];
}> {
  const res = await get(`/api/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error('Failed to perform search');
  return res.json();
}

/** The news list; `brief` leaves out the story text and `limit` keeps the newest n (the ticker uses both). */
export async function fetchNews(opts: { limit?: number; brief?: boolean } = {}): Promise<{ sources: string[]; items: NewsItem[] }> {
  const query = new URLSearchParams();
  if (opts.limit) query.set('limit', String(opts.limit));
  if (opts.brief) query.set('brief', '1');
  const qs = query.toString();
  const res = await get(`/api/news${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error('Failed to fetch news');
  return res.json();
}

export async function fetchHighlights(): Promise<{ competitions: string[]; items: Highlight[] }> {
  const res = await get('/api/highlights');
  if (!res.ok) throw new Error('Failed to fetch highlights');
  return res.json();
}
