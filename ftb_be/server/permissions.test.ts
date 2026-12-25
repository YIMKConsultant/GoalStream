import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { FULL_ACCESS, parseAccess, readAccess, requirePermission, sectionsOf, serializeAccess, type Access } from './permissions.js';

test('the stored column keeps older admins exactly as they were', () => {
  // NULL = Workbench / pre-access-control admins: everything, at its highest level.
  assert.deepEqual(parseAccess('admin', null), FULL_ACCESS);
  assert.equal(parseAccess('admin', null).activity, 'view');
  assert.equal(parseAccess('admin', null).users, 'edit');
  // Bare names (the old format) are edit.
  assert.deepEqual(parseAccess('admin', 'users,ads'), { users: 'edit', ads: 'edit' });
  assert.deepEqual(parseAccess('admin', ''), {});
  // Not an admin: nothing, whatever is stored.
  assert.deepEqual(parseAccess('user', 'users,ads'), {});
});

test('view and edit round-trip; unknown parts are dropped', () => {
  const access: Access = { users: 'view', ads: 'edit', activity: 'view' };
  assert.equal(serializeAccess(access), 'users:view,ads,activity:view');
  assert.deepEqual(parseAccess('admin', serializeAccess(access)), access);
  assert.deepEqual(parseAccess('admin', 'users:view, bogus, ads:owner, apps:edit'), { users: 'view', apps: 'edit' });
  // Activity has no edit: a stored edit is read as view.
  assert.deepEqual(parseAccess('admin', 'activity:edit'), { activity: 'view' });
  assert.deepEqual(sectionsOf({ ads: 'view', users: 'edit' }), ['users', 'ads']);
});

test('request bodies: the console form and the older list', () => {
  assert.deepEqual(readAccess({ users: 'view', ads: 'edit', apps: 'none', activity: 'view' }), { ok: true, value: { users: 'view', ads: 'edit', activity: 'view' } });
  assert.deepEqual(readAccess(['users', 'activity']), { ok: true, value: { users: 'edit', activity: 'view' } });
  assert.equal(readAccess({ activity: 'edit' }).ok, false);
  assert.equal(readAccess({ users: 'owner' }).ok, false);
  assert.equal(readAccess({ nope: 'view' }).ok, false);
  assert.equal(readAccess(['nope']).ok, false);
  assert.equal(readAccess('users').ok, false);
});

function call(method: string, access: Access, ...perms: Parameters<typeof requirePermission>) {
  let status = 200, body: any = null, passed = false;
  const req = { method, user: { access } } as unknown as Request;
  const res = { status(n: number) { status = n; return this; }, json(b: unknown) { body = b; return this; } } as unknown as Response;
  requirePermission(...perms)(req, res, () => { passed = true; });
  return { passed, status, body };
}

test('view reads, edit is needed to change anything', () => {
  assert.equal(call('GET', { ads: 'view' }, 'ads').passed, true);
  assert.equal(call('HEAD', { ads: 'view' }, 'ads').passed, true);
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const r = call(m, { ads: 'view' }, 'ads');
    assert.equal(r.passed, false, m);
    assert.equal(r.status, 403);
    assert.equal(r.body.level, 'edit');
    assert.match(r.body.detail, /only view/);
    assert.equal(call(m, { ads: 'edit' }, 'ads').passed, true, m);
  }
  assert.equal(call('GET', {}, 'ads').passed, false);
  assert.equal(call('GET', { users: 'edit' }, 'ads').passed, false);
  // Any one of several sections is enough, each at the level the method needs.
  assert.equal(call('GET', { access: 'view' }, 'users', 'access').passed, true);
  assert.equal(call('PATCH', { access: 'view', users: 'edit' }, 'users', 'access').passed, true);
  assert.equal(call('PATCH', { access: 'view', users: 'view' }, 'users', 'access').passed, false);
});
