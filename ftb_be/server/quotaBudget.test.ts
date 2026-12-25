import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuotaBudget } from './quotaBudget.js';

const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; } };
}

test('nothing is held back before the plan counters are known', () => {
  const b = new QuotaBudget();
  assert.equal(b.exhausted(), false);
  assert.deepEqual(b.info(), { limit: null, remaining: null, resetAt: null });
});

test('requests left never hold refreshes back', () => {
  const c = clock();
  const b = new QuotaBudget(c.now);
  b.observe(headers({ 'x-ratelimit-requests-limit': '50000', 'x-ratelimit-requests-remaining': '1', 'x-ratelimit-requests-reset': '3600' }), 200);
  assert.equal(b.exhausted(), false);
  assert.equal(b.info().limit, 50000);
  assert.equal(b.info().remaining, 1);
});

test('a used-up plan or a 429 stops calls until the reset', () => {
  const c = clock();
  const b = new QuotaBudget(c.now);
  b.observe(headers({ 'x-ratelimit-requests-remaining': '0', 'x-ratelimit-requests-reset': '3600' }), 200);
  assert.equal(b.exhausted(), true);
  c.advance(3601 * 1000);
  assert.equal(b.exhausted(), false, 'a new window starts at the reset');

  b.observe(headers({}), 429);
  assert.equal(b.exhausted(), true);
  c.advance(60 * 60 * 1000);
  assert.equal(b.exhausted(), false, 'without a reset header, retried after an hour');
});

test('low() is true only when the counters say less than the given share is left', () => {
  const c = clock();
  const b = new QuotaBudget(c.now);
  assert.equal(b.low(0.05), false, 'unknown counters are not "low"');
  b.observe(headers({ 'x-ratelimit-requests-limit': '55000', 'x-ratelimit-requests-remaining': '3000', 'x-ratelimit-requests-reset': '3600' }), 200);
  assert.equal(b.low(0.05), false, '3,000 of 55,000 is above 5 %');
  b.observe(headers({ 'x-ratelimit-requests-limit': '55000', 'x-ratelimit-requests-remaining': '2000', 'x-ratelimit-requests-reset': '3600' }), 200);
  assert.equal(b.low(0.05), true, '2,000 of 55,000 is below 5 %');
  c.advance(3601 * 1000);
  assert.equal(b.low(0.05), false, 'a new window starts unknown again');
});
