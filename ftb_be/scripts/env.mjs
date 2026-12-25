#!/usr/bin/env node
/**
 * Encrypt and decrypt the API's settings file (server/envCrypt.mjs).
 *
 *   npm run env:seal     .env → .env.enc, verified, then the plain .env is deleted.
 *                        With no key configured, a new one is written to
 *                        env.key (owner-only) — move it into systemd at once
 *                        (deploy/SECURITY.md → "Encrypted settings") and delete it.
 *   npm run env:open     .env.enc → .env, to change a value. Seal again right after.
 *   npm run env:check    opens .env.enc and lists the variable NAMES (never values).
 *
 * The key comes from ENV_KEY_FILE or ENV_KEY (or, inside the service, the
 * systemd credential). On the server:  ENV_KEY_FILE=/path/to/env.key npm run env:check
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import * as envCrypt from '../server/envCrypt.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const plainPath = path.join(root, envCrypt.PLAIN_FILE);
const sealedPath = path.join(root, envCrypt.SEALED_FILE);
const keyPath = path.join(root, 'env.key');
const cmd = process.argv[2];

const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
const write600 = (file, text) => { fs.writeFileSync(file, text, { mode: 0o600 }); try { fs.chmodSync(file, 0o600); } catch { /* Windows */ } };

function keyOrNew() {
  const found = envCrypt.findKey();
  if (found) return { ...found, created: false };
  if (fs.existsSync(keyPath)) return { key: envCrypt.findKey({ ENV_KEY_FILE: keyPath }).key, source: keyPath, created: false };
  const text = envCrypt.newKeyText();
  write600(keyPath, text + '\n');
  return { key: envCrypt.findKey({ ENV_KEY: text }).key, source: keyPath, created: true };
}

function requireKey() {
  const found = envCrypt.findKey() ?? (fs.existsSync(keyPath) ? envCrypt.findKey({ ENV_KEY_FILE: keyPath }) : null);
  if (!found) fail('No key: set ENV_KEY_FILE=/path/to/env.key (or ENV_KEY).');
  return found;
}

if (cmd === 'seal') {
  if (!fs.existsSync(plainPath)) fail(`No ${plainPath} to encrypt.`);
  const plain = fs.readFileSync(plainPath, 'utf8');
  const names = Object.keys(dotenv.parse(plain));
  const { key, source, created } = keyOrNew();
  const sealed = envCrypt.seal(plain, key);
  // Prove it opens before the plain file goes.
  if (envCrypt.open(sealed, key) !== plain) fail('Self-check failed — nothing changed.');
  write600(sealedPath, sealed);
  fs.rmSync(plainPath);
  console.log(`✓ ${names.length} settings encrypted into ${sealedPath}; the plain .env was deleted.`);
  console.log(`  Key: ${source}${created ? ' (NEW — move it into systemd now, then delete this file: deploy/SECURITY.md)' : ''}`);
} else if (cmd === 'open') {
  if (!fs.existsSync(sealedPath)) fail(`No ${sealedPath}.`);
  const { key } = requireKey();
  write600(plainPath, envCrypt.open(fs.readFileSync(sealedPath, 'utf8'), key));
  console.log(`✓ Decrypted to ${plainPath}. Edit it, then run "npm run env:seal" straight away — while .env exists the secrets are on disk in plain text.`);
} else if (cmd === 'check') {
  if (!fs.existsSync(sealedPath)) fail(`No ${sealedPath} — the settings are not encrypted yet (npm run env:seal).`);
  const { key, source } = requireKey();
  const names = Object.keys(dotenv.parse(envCrypt.open(fs.readFileSync(sealedPath, 'utf8'), key)));
  console.log(`✓ ${sealedPath} opens with the key from ${source}. ${names.length} settings:`);
  console.log('  ' + names.join(', '));
  if (fs.existsSync(plainPath)) console.warn(`! ${plainPath} also exists in plain text — delete it.`);
  for (const f of [sealedPath, keyPath]) if (envCrypt.tooOpen(f)) console.warn(`! ${f} is readable by other users — chmod 600 ${f}`);
} else {
  fail('Usage: node scripts/env.mjs seal | open | check');
}
