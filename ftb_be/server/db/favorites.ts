import { exec, query } from './pool.js';

export interface Favorite {
  match_id: string;
  match_label: string | null;
  league: string | null;
  kickoff_at: string | null;
  created_at: string;
}

const iso = (d: any) => (d ? new Date(d).toISOString() : null);

export interface FavoriteInput { match_id: string; match_label?: string | null; league?: string | null; kickoff_at?: string | null }

function clean(f: FavoriteInput) {
  const kickoff = f.kickoff_at ? new Date(f.kickoff_at) : null;
  return [
    String(f.match_id).slice(0, 191),
    f.match_label ? String(f.match_label).slice(0, 255) : null,
    f.league ? String(f.league).slice(0, 191) : null,
    kickoff && !Number.isNaN(kickoff.getTime()) ? kickoff : null,
  ];
}

export const favorites = {
  async list(userId: number): Promise<Favorite[]> {
    const rows = await query('SELECT match_id, match_label, league, kickoff_at, created_at FROM favorites WHERE user_id = ? ORDER BY created_at DESC LIMIT 1000', [userId]);
    return rows.map((r) => ({ match_id: r.match_id, match_label: r.match_label, league: r.league, kickoff_at: iso(r.kickoff_at), created_at: iso(r.created_at)! }));
  },

  async add(userId: number, f: FavoriteInput): Promise<void> {
    await exec(
      `INSERT INTO favorites (user_id, match_id, match_label, league, kickoff_at) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE match_label = COALESCE(VALUES(match_label), match_label),
                               league = COALESCE(VALUES(league), league),
                               kickoff_at = COALESCE(VALUES(kickoff_at), kickoff_at)`,
      [userId, ...clean(f)],
    );
  },

  async remove(userId: number, matchId: string): Promise<void> {
    await exec('DELETE FROM favorites WHERE user_id = ? AND match_id = ?', [userId, matchId]);
  },

  async clear(userId: number): Promise<void> {
    await exec('DELETE FROM favorites WHERE user_id = ?', [userId]);
  },

  async count(userId: number): Promise<number> {
    const rows = await query('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?', [userId]);
    return Number(rows[0]?.n ?? 0);
  },
};
