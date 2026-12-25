import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch, indexSnapshot, makePatch } from './feedPatch.js';

const m = (id: string, score = 0) => ({ id, homeScore: score, venue: 'x'.repeat(500) });

test('a patch carries only changed matches, and applying it gives the new snapshot', () => {
  const a = { matches: [m('a'), m('b'), m('c')], leagues: [{ id: 'L' }], teams: [{ id: 'T' }], status: { s: 1 } };
  const b = { matches: [m('b', 1), m('a'), m('d')], leagues: [{ id: 'L' }], teams: [{ id: 'T' }], status: { s: 2 } };
  const patch = makePatch(indexSnapshot(a, 'v1'), indexSnapshot(b, 'v2'), b);

  assert.equal(patch.base, 'v1');
  assert.equal(patch.version, 'v2');
  assert.deepEqual(patch.upsert.map((x) => x.id), ['b', 'd']);   // a unchanged, c removed
  assert.equal('leagues' in patch, false);
  assert.equal('teams' in patch, false);
  assert.ok(JSON.stringify(patch).length < JSON.stringify(b).length);

  assert.deepEqual(applyPatch(a, patch), { matches: b.matches, leagues: a.leagues, teams: a.teams, status: b.status });
});

test('changed leagues or teams travel in the patch', () => {
  const a = { matches: [m('a')], leagues: [{ id: 'L' }], teams: [], status: {} };
  const b = { matches: [m('a')], leagues: [{ id: 'L' }, { id: 'M' }], teams: [{ id: 'T' }], status: {} };
  const patch = makePatch(indexSnapshot(a, 'v1'), indexSnapshot(b, 'v2'), b);
  assert.deepEqual(patch.leagues, b.leagues);
  assert.deepEqual(patch.teams, b.teams);
  assert.equal(patch.upsert.length, 0);
});
