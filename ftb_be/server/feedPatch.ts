import { createHash } from 'crypto';

/**
 * Feed patches (protocol "feed=2"). A full snapshot is ~600 KB, but between
 * two pushes usually only the live matches change. Clients that connect with
 * `?feed=2` get the full snapshot once, then `feed:patch` messages carrying
 * only what changed — a few KB instead of 600 per push, for every viewer
 * (server bandwidth, and the phone's data and battery: PERF-13).
 *
 *   feed:update  { matches, leagues, teams, status, version }          full
 *   feed:patch   { base, version, ids, upsert, leagues?, teams?, status }
 *
 * `ids` is the full ordered list of match ids (the order the server sends);
 * `upsert` holds only matches that are new or differ; leagues / teams are
 * present only when they changed. A client whose version is not `base` asks
 * for a full snapshot (`feed:refresh`) instead of applying the patch.
 * Clients without `feed=2` (older app builds) keep getting full snapshots.
 */

type WithId = { id: string };
export type Snapshot = { matches: WithId[]; leagues: unknown[]; teams: unknown[]; status: unknown };

export interface Indexed {
  version: string;
  matchJson: Map<string, string>;
  leaguesHash: string;
  teamsHash: string;
}

const sha = (s: string) => createHash('sha1').update(s).digest('hex');

/** Per-match JSON and section hashes of a snapshot, kept to diff the next one against. */
export function indexSnapshot(s: Snapshot, version: string): Indexed {
  return {
    version,
    matchJson: new Map(s.matches.map((m) => [m.id, JSON.stringify(m)])),
    leaguesHash: sha(JSON.stringify(s.leagues)),
    teamsHash: sha(JSON.stringify(s.teams)),
  };
}

export function makePatch(prev: Indexed, next: Indexed, snapshot: Snapshot) {
  const upsert = snapshot.matches.filter((m) => prev.matchJson.get(m.id) !== next.matchJson.get(m.id));
  return {
    base: prev.version,
    version: next.version,
    ids: snapshot.matches.map((m) => m.id),
    upsert,
    ...(prev.leaguesHash !== next.leaguesHash ? { leagues: snapshot.leagues } : {}),
    ...(prev.teamsHash !== next.teamsHash ? { teams: snapshot.teams } : {}),
    status: snapshot.status,
  };
}

/** What a feed=2 client does with a patch — the reference for ftb_fe and ftb_app (and the tests). */
export function applyPatch<M extends WithId>(current: { matches: M[]; leagues: unknown[]; teams: unknown[] }, patch: ReturnType<typeof makePatch>) {
  const byId = new Map(current.matches.map((m) => [m.id, m]));
  for (const m of patch.upsert as M[]) byId.set(m.id, m);
  return {
    matches: patch.ids.map((id) => byId.get(id)).filter((m): m is M => Boolean(m)),
    leagues: patch.leagues ?? current.leagues,
    teams: patch.teams ?? current.teams,
    status: patch.status,
  };
}
