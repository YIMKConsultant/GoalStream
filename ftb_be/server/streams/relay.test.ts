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
