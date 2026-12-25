import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrub, signatureOf } from './crashes.js';

test('crash reports lose emails, tokens, query strings and secrets', () => {
  const s = scrub('user ann@example.com failed GET https://cdn.x/live.m3u8?token=abc&exp=1 '
    + 'with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjF9.c2lnbmF0dXJl password=hunter2 {"key":"sk_live_1"}');
  assert.ok(!s.includes('ann@example.com'));
  assert.ok(!s.includes('token=abc'));
  assert.ok(!s.includes('eyJhbGci'));
  assert.ok(!s.includes('hunter2'));
  assert.ok(!s.includes('sk_live_1'));
  assert.ok(s.includes('https://cdn.x/live.m3u8?<query>'));
});

test('the same error groups together, a different one does not', () => {
  const stack = 'at a (x.dart:1)\nat b (y.dart:2)\nat c (z.dart:3)\nat d (w.dart:4)';
  assert.equal(signatureOf('Null check', stack), signatureOf('Null check', stack.replace('w.dart:4', 'w.dart:9')));
  assert.notEqual(signatureOf('Null check', stack), signatureOf('Range error', stack));
  assert.equal(signatureOf('x', null).length, 16);
});
