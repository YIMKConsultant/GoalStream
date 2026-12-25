import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { apiKeyTokenId, baitKind, baitResponse, credentialsFor, decoyJwtSecret, loginTokenId, maskSecret, newTokenId } from './trap.js';

const KEY = crypto.randomBytes(32);

test('real pages and API routes are never bait', () => {
  for (const p of [
    '/', '/live', '/leagues', '/app', '/privacy', '/terms', '/delete-account', '/admin', '/admin/users', '/admin/settings',
    '/match/123', '/news/abc', '/league/premier-league', '/teams/1', '/assets/BovcBkoT.js', '/robots.txt', '/sitemap.xml',
    '/favicon.ico', '/manifest.webmanifest', '/sw.js', '/goalstream.mobileconfig', '/.well-known/assetlinks.json',
    '/.well-known/security.txt', '/api/matches', '/api/auth/login', '/api/admin/settings', '/api/apps/goalstream/download',
    '/api/ads/media/3', '/api/health', '/api/relay/abc', '/api/v1/matches', '/api/me/favorites',
  ]) assert.equal(baitKind(p), null, p);
});

test('the usual scanner targets are bait', () => {
  const cases: [string, string][] = [
    ['/.env', 'env'], ['/.env.production', 'env'], ['/api/.env', 'env'], ['/backend/.env.local', 'env'],
    ['/.git/config', 'git'], ['/.git/HEAD', 'gitHead'], ['/git/goalstream-api.git/info/refs', 'git'],
    ['/wp-login.php', 'wordpress'], ['/wp-admin/setup-config.php', 'wordpress'], ['/xmlrpc.php', 'wordpress'],
    ['/phpmyadmin/', 'dbAdmin'], ['/adminer.php', 'dbAdmin'], ['/backup.sql', 'dump'], ['/db_backup.tar.gz', 'dump'],
    ['/.aws/credentials', 'cloud'], ['/id_rsa', 'cloud'], ['/@vite/client', 'devServer'], ['/@fs/etc/passwd', 'devServer'],
    ['/node_modules/.vite/deps/x.js', 'devServer'], ['/config.json', 'probe'], ['/actuator/env', 'probe'], ['/phpinfo.php', 'probe'],
  ];
  for (const [p, kind] of cases) assert.equal(baitKind(p), kind, p);
});

test('fake API keys are recognised only when genuine', () => {
  const id = newTokenId();
  assert.match(id, /^[a-z2-7]{8}$/);
  const c = credentialsFor(id, KEY);
  assert.equal(apiKeyTokenId(`Bearer ${c.apiKey}`, KEY), id);
  assert.equal(apiKeyTokenId(c.apiKey.slice(0, -1) + (c.apiKey.endsWith('0') ? '1' : '0'), KEY), null);   // tampered
  assert.equal(apiKeyTokenId(c.apiKey, crypto.randomBytes(32)), null);   // another server's key
  assert.equal(apiKeyTokenId('Bearer eyJhbGciOiJIUzI1NiJ9.e30.x', KEY), null);
  assert.equal(loginTokenId(c.username), id);
  assert.equal(loginTokenId(c.email.toUpperCase()), id);
  assert.equal(loginTokenId('opsadmin'), null);
  assert.equal(loginTokenId('ops-short'), null);
});

test('a JWT signed with the fake secret verifies only with the fake secret', () => {
  const forged = jwt.sign({ sub: '1', role: 'admin' }, decoyJwtSecret(KEY));
  assert.doesNotThrow(() => jwt.verify(forged, decoyJwtSecret(KEY)));
  assert.throws(() => jwt.verify(forged, 'the-real-secret'));
});

test('bait files carry the tripwires and never echo the request', () => {
  const id = newTokenId();
  const env = baitResponse('env', id, 'api.goalstream.pro', 'GET');
  assert.equal(env.status, 200);
  assert.match(env.type, /^text\/plain/);
  assert.match(env.body, /ADMIN_API_KEY=gsk_live_/);
  assert.match(env.body, new RegExp(`ADMIN_EMAIL=ops-${id}@goalstream\\.pro`));
  assert.match(env.body, /JWT_SECRET=[0-9a-f]{64}/);
  assert.match(baitResponse('git', id, 'api.goalstream.pro', 'GET').body, /url = https:\/\/ops-.*@api\.goalstream\.pro\/git\//);
  const wp = baitResponse('wordpress', id, 'x', 'POST');
  assert.match(wp.body, /incorrect/);
  assert.doesNotMatch(wp.body, /<script/i);
  assert.equal(baitResponse('devServer', id, 'x', 'GET').status, 403);
  assert.equal(maskSecret('hunter22'), 'hu… (8 chars)');
  assert.equal(maskSecret(''), '');
});
