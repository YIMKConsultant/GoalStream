import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsRelay, relayPath, rewritePlaylist } from './relay.js';

test('only links a browser cannot fetch itself are relayed', () => {
  assert.equal(needsRelay('http://1.2.3.4/hls/a.m3u8'), true);
  assert.equal(needsRelay('https://cdn.example/a.m3u8', { referer: 'https://x/' }), true);
  assert.equal(needsRelay('https://cdn.example/a.m3u8', { 'user-agent': 'Mozilla' }), false);
  assert.equal(needsRelay('https://cdn.example/a.m3u8'), false);
});

test('every playlist URI comes back through the relay', () => {
  const body = [
    '#EXTM3U',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
    '#EXTINF:4.0,',
    'seg-1.ts',
    '#EXTINF:4.0,',
    'https://other.example/seg-2.ts?t=1',
    '#EXT-X-STREAM-INF:BANDWIDTH=1',
    '../hd/index.m3u8',
  ].join('\n');
  const out = rewritePlaylist(body, 'http://cdn.example/live/x/index.m3u8', { u: '', h: { referer: 'r' }, e: Date.now() + 60_000 }).split('\n');
  assert.match(out[1], /^#EXT-X-KEY:METHOD=AES-128,URI="\/api\/relay\/[\w-]+\/seg\.bin"$/);
  assert.match(out[3], /^\/api\/relay\/[\w-]+\/seg\.ts$/);
  assert.match(out[5], /^\/api\/relay\/[\w-]+\/seg\.ts$/);
  assert.match(out[7], /^\/api\/relay\/[\w-]+\/index\.m3u8$/);
  assert.equal(out[2], '#EXTINF:4.0,');
});

test('relay paths are URL-safe', () => {
  assert.match(relayPath('http://1.2.3.4/a.m3u8', { referer: 'http://x/' }), /^\/api\/relay\/[A-Za-z0-9_-]+\/index\.m3u8$/);
});

test('the app gets no plain-http links: http HLS is relayed, other http media is dropped', async () => {
  const { publicStreams } = await import('../publicView.js');
  const base = { server: 'x', quality: 'Auto' as const, language: 'en', status: 'online' as const };
  const out = publicStreams([
    { ...base, id: 'a', name: 'a', url: 'http://1.2.3.4/live/a.m3u8', isHls: true, headers: { referer: 'http://p/' } },
    { ...base, id: 'b', name: 'b', url: 'http://1.2.3.4/live/b.flv', isHls: false },
    { ...base, id: 'c', name: 'c', url: 'https://cdn.example/c.m3u8', isHls: true, headers: { referer: 'https://p/' } },
  ], 'mobile');
  assert.equal(out.length, 2);
  assert.match(String(out[0].url), /^\/api\/relay\/[A-Za-z0-9_-]+\/index\.m3u8$/);
  assert.equal(out[0].headers, undefined);
  assert.equal(out[1].url, 'https://cdn.example/c.m3u8');
  assert.deepEqual(out[1].headers, { referer: 'https://p/' });
  assert.ok(out.every((s) => !String(s.url).startsWith('http://')));
});

test('private-address guard: IPv4 hidden inside IPv6 is unwrapped and blocked', async () => {
  const { privateIp } = await import('./relay.js');
  const host = (u: string) => new URL(u).hostname.replace(/^\[|\]$/g, '');
  for (const u of [
    'http://127.0.0.1/', 'http://10.1.2.3/', 'http://169.254.169.254/', 'http://100.64.0.1/', 'http://0.0.0.0/',
    'http://[::1]/', 'http://[::]/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://[ff02::1]/',
    'http://[::ffff:127.0.0.1]:3306/', 'http://[::ffff:169.254.169.254]/', 'http://[::127.0.0.1]/',
    'http://[64:ff9b::127.0.0.1]/', 'http://[64:ff9b::a9fe:a9fe]/', 'http://[2002:7f00:1::]/', 'http://[2002:a9fe:a9fe::1]/',
    'http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/', 'http://[2001:db8::1]/', 'http://[64:ff9b:1::1]/',
  ]) assert.equal(privateIp(host(u)), true, u);
  for (const u of ['http://8.8.8.8/', 'http://1.1.1.1/', 'http://[2606:4700:4700::1111]/', 'http://[2001:4860:4860::8888]/', 'http://[::ffff:8.8.8.8]/', 'http://[2002:808:808::]/']) {
    assert.equal(privateIp(host(u)), false, u);
  }
  assert.equal(privateIp('not-an-ip'), true);
});
