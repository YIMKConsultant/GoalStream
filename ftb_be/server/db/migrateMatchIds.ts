import { exec, query } from './pool.js';
import { isLegacyMatchId, opaqueMatchId } from '../matchId.js';

/**
 * One-time rewrite of stored "rapid-…" match ids to the opaque ids in
 * server/matchId.ts, so favourites, today's watch slots and activity keep
 * pointing at the same matches. Runs on every start; finds nothing to do
 * once done.
 */
const TABLES = ['favorites', 'watch_grants', 'watch_sessions', 'watch_denials'] as const;
// Tables whose unique key includes match_id: a row that would collide with
// one already migrated is a duplicate and is dropped.
const UNIQUE = new Set<string>(['favorites', 'watch_grants']);

export async function migrateMatchIds(): Promise<void> {
  let changed = 0;
  for (const table of TABLES) {
    const rows = await query<{ match_id: string }>(`SELECT DISTINCT match_id FROM ${table} WHERE match_id LIKE 'rapid-%'`);
    for (const { match_id } of rows) {
      if (!isLegacyMatchId(match_id)) continue;
      const r = await exec(`UPDATE IGNORE ${table} SET match_id = ? WHERE match_id = ?`, [opaqueMatchId(match_id), match_id]);
      changed += r.affectedRows;
    }
    if (UNIQUE.has(table)) await exec(`DELETE FROM ${table} WHERE match_id LIKE 'rapid-%'`);
  }
  if (changed) console.log(`[DB] Moved ${changed} stored match references to opaque match ids`);
}
