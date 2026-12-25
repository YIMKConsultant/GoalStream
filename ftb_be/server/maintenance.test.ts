import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOpenPath, retryAfterSeconds, validate } from './maintenance.js';

test('only sign-in, the status and the admin API stay open', () => {
  for (const p of ['/api/maintenance', '/api/auth/login', '/api/auth/login/verify', '/api/auth/login/resend', '/api/auth/me', '/api/auth/logout', '/api/admin', '/api/admin/maintenance', '/api/admin/users/3']) {
    assert.equal(isOpenPath(p), true, p);
  }
  for (const p of ['/api/matches', '/api/matches/abc/streams', '/api/relay/x', '/api/news', '/api/auth/signup/start', '/api/auth/password/forgot', '/api/administrator', '/api/maintenance/x', '/api/me/favorites']) {
    assert.equal(isOpenPath(p), false, p);
  }
});

test('input is checked before saving', () => {
  assert.equal(validate({ enabled: true }), null);
  assert.equal(validate({ enabled: false, message: 'Back soon', ends_at: null }), null);
  assert.match(validate({ enabled: 'yes' }) ?? '', /true or false/);
  assert.match(validate({ enabled: true, message: 'x'.repeat(501) }) ?? '', /at most 500/);
  assert.match(validate({ enabled: true, ends_at: 'not a date' }) ?? '', /valid date/);
  assert.match(validate({ enabled: true, ends_at: new Date(Date.now() - 60_000).toISOString() }) ?? '', /future/);
  assert.equal(validate({ enabled: true, ends_at: new Date(Date.now() + 3600_000).toISOString() }), null);
  assert.match(validate({ enabled: true, ends_at: new Date(Date.now() + 100 * 86_400_000).toISOString() }) ?? '', /90 days/);
});

test('Retry-After defaults to five minutes with no return time set', () => {
  assert.equal(retryAfterSeconds(), 300);
});
