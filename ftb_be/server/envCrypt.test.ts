import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as envCrypt from './envCrypt.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gsenv-'));
const keyEnv = (text: string) => ({ ENV_KEY: text }) as NodeJS.ProcessEnv;

test('seal and open round-trip; tampering and wrong keys are refused', () => {
  const text = envCrypt.newKeyText();
  const { key } = envCrypt.findKey(keyEnv(text))!;
  const plain = 'DB_PASSWORD="p@ss=word"\nJWT_SECRET=abc\n';
  const sealed = envCrypt.seal(plain, key);
  assert.doesNotMatch(sealed, /p@ss|JWT_SECRET/);
  assert.equal(envCrypt.open(sealed, key), plain);
  const [m, iv, tag, ct] = sealed.trim().split(':');
  const flipped = Buffer.from(ct, 'base64');
  flipped[0] ^= 1;
  assert.throws(() => envCrypt.open([m, iv, tag, flipped.toString('base64')].join(':'), key), /changed/);
  assert.throws(() => envCrypt.open(sealed, envCrypt.findKey(keyEnv(envCrypt.newKeyText()))!.key), /wrong key/);
});

test('readSettings prefers .env.enc, needs its key, and warns about a leftover .env', () => {
  const dir = tmp();
  const text = envCrypt.newKeyText();
  const { key } = envCrypt.findKey(keyEnv(text))!;
  fs.writeFileSync(path.join(dir, '.env.enc'), envCrypt.seal('A=sealed\n', key));
  fs.writeFileSync(path.join(dir, '.env'), 'A=plain\n');
  assert.throws(() => envCrypt.readSettings(dir, {} as NodeJS.ProcessEnv), /no key/);
  const r = envCrypt.readSettings(dir, keyEnv(text));
  assert.equal(r.values.A, 'sealed');
  assert.ok(r.warnings.some((w) => /IGNORED/.test(w)));
  fs.rmSync(dir, { recursive: true });
});

test('a plain .env still works, with a warning; apply never overrides and drops the key', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '.env'), 'A=1\nB=2\n');
  const r = envCrypt.readSettings(dir, {} as NodeJS.ProcessEnv);
  assert.deepEqual(r.values, { A: '1', B: '2' });
  assert.ok(r.warnings.some((w) => /not encrypted/.test(w)));
  const env = { A: 'set', ENV_KEY: 'x', ENV_KEY_FILE: 'y' } as NodeJS.ProcessEnv;
  envCrypt.apply(r.values, env);
  assert.equal(env.A, 'set');
  assert.equal(env.B, '2');
  assert.equal(env.ENV_KEY, undefined);
  assert.equal(env.ENV_KEY_FILE, undefined);
  fs.rmSync(dir, { recursive: true });
});

test('the systemd credential is read first', () => {
  const dir = tmp();
  const text = envCrypt.newKeyText();
  fs.writeFileSync(path.join(dir, 'env_key'), text + '\n');
  const found = envCrypt.findKey({ CREDENTIALS_DIRECTORY: dir, ENV_KEY: 'other' } as NodeJS.ProcessEnv)!;
  assert.equal(found.source, 'systemd credential');
  assert.deepEqual(found.key, envCrypt.findKey(keyEnv(text))!.key);
  fs.rmSync(dir, { recursive: true });
});
