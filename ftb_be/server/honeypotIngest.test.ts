import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { toRow, validSignature } from './honeypotIngest.js';

const KEY = 'k'.repeat(32);
const sign = (body: Buffer, ts: string, key = KEY) => crypto.createHmac('sha256', key).update(`${ts}.`).update(body).digest('hex');

test('only the honeypot, with a fresh signature, gets in', () => {
  const body = Buffer.from('{"events":[]}');
  const ts = String(Date.now());
  assert.equal(validSignature(body, ts, sign(body, ts), KEY), true);
  assert.equal(validSignature(body, ts, sign(body, ts, 'other-secret'), KEY), false);          // wrong secret
  assert.equal(validSignature(Buffer.from('{"events":[1]}'), ts, sign(body, ts), KEY), false);  // tampered body
  const old = String(Date.now() - 10 * 60_000);
  assert.equal(validSignature(body, old, sign(body, old), KEY), false);                        // replayed later
  assert.equal(validSignature(body, ts, 'nothex', KEY), false);
  assert.equal(validSignature(body, ts, sign(body, ts), ''), false);                           // no secret configured
});

test('events become rows; malformed ones are dropped', () => {
  const row = toRow({ proto: 'redis', ip: '198.51.100.7', port: 6379, kind: 'command', severity: 'high', summary: 'CONFIG SET dir /root/.ssh', token_id: 'abcdefgh', client: 'redis-cli', detail: { args: ['SET', 'dir'] } }, 'hp1')!;
  assert.deepEqual(row.slice(1, 9), ['honeypot', 'high', 'abcdefgh', 'REDIS', 'CONFIG SET dir /root/.ssh', 'hp1:6379', '198.51.100.7', 'redis-cli']);
  assert.equal(JSON.parse(row[9] as string).honeypot, 'hp1');
  assert.equal(toRow({ proto: 'x', ip: 'not an ip; DROP TABLE', summary: 's' }, 'hp'), null);
  assert.equal(toRow({ proto: '', ip: '1.2.3.4', summary: 's' }, 'hp'), null);
  assert.equal(toRow({ proto: 'ssh', ip: '1.2.3.4', summary: 's', token_id: 'BAD' }, 'hp')![3], null);
  assert.equal(toRow({ proto: 'ssh', ip: '1.2.3.4', summary: 's', severity: 'critical' as any }, 'hp')![2], 'low');
  const huge = toRow({ proto: 'http', ip: '1.2.3.4', summary: 's', detail: { body: 'x'.repeat(50_000) } }, 'hp')!;
  assert.equal(JSON.parse(huge[9] as string).truncated, true);
});
