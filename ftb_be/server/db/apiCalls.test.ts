import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upstreamLabel } from './apiCalls.js';

test('upstream labels drop the page number', () => {
  assert.equal(upstreamLabel('/matches?page=3'), '/matches');
  assert.equal(upstreamLabel('/matches?'), '/matches');
  assert.equal(upstreamLabel('/matches'), '/matches');
});

test('upstream labels keep the live and full refreshes apart', () => {
  assert.equal(upstreamLabel('/matches?status=live&page=2'), '/matches?status=live');
  assert.equal(upstreamLabel('/matches?status=key-test'), '/matches?status=key-test');
});
