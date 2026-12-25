import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';
import { readImageInfo } from './imageInfo.js';
import { FORMATS, PLACEMENTS, PLACEMENT_IDS, formatOf, isPlacement } from './placements.js';
import { fitProblem, isBot, maxUploadBytes, priorityName, safeClickUrl, weightOf } from './ads.js';
import * as settings from '../settingsStore.js';

// `npm test` — the parts of the ad system that need no database.

/** A real, decodable PNG of one colour. */
export function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;   // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x40)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('reads PNG, GIF, JPEG and WebP sizes from the bytes', () => {
  assert.deepEqual(readImageInfo(png(320, 50)), { mime: 'image/png', ext: 'png', width: 320, height: 50 });

  const gif = Buffer.alloc(13); gif.write('GIF89a', 0, 'ascii'); gif.writeUInt16LE(728, 6); gif.writeUInt16LE(90, 8);
  assert.equal(readImageInfo(gif)?.width, 728);

  // SOI, an APP0 segment, then SOF0 with height 250, width 300.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xfa, 0x01, 0x2c, 0x03, 0, 0, 0, 0]);
  assert.deepEqual(readImageInfo(jpeg), { mime: 'image/jpeg', ext: 'jpg', width: 300, height: 250 });

  const webp = Buffer.alloc(30); webp.write('RIFF', 0, 'ascii'); webp.write('WEBPVP8X', 8, 'ascii');
  webp.writeUIntLE(639, 24, 3); webp.writeUIntLE(99, 27, 3);
  assert.deepEqual(readImageInfo(webp), { mime: 'image/webp', ext: 'webp', width: 640, height: 100 });
});

test('refuses anything that is not a raster image', () => {
  assert.equal(readImageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')), null);
  assert.equal(readImageInfo(Buffer.from('<html><script>alert(1)</script></html>')), null);
  assert.equal(readImageInfo(Buffer.alloc(0)), null);
  assert.equal(readImageInfo(Buffer.from([0x89, 0x50, 0x4e, 0x47])), null);   // truncated PNG
});

test('an image fits a format at its size or larger in the same shape', () => {
  assert.equal(fitProblem('banner', 320, 50), null);
  assert.equal(fitProblem('banner', 640, 100), null);
  assert.equal(fitProblem('rectangle', 600, 500), null);
  assert.match(fitProblem('banner', 300, 250)!, /must be 320×50/);
  assert.match(fitProblem('leaderboard', 364, 45)!, /at least 728×90/);
});

test('only plain http(s) links are accepted as destinations', () => {
  assert.equal(safeClickUrl('https://shop.example.com/offer?x=1'), 'https://shop.example.com/offer?x=1');
  assert.equal(safeClickUrl('http://example.com'), 'http://example.com/');
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com', 'https://user:pw@example.com', 'example.com', 'https://intranet', '', ' ']) {
    assert.equal(safeClickUrl(bad), null, bad);
  }
});

test('every placement has one known format', () => {
  for (const id of PLACEMENT_IDS) {
    assert.ok(isPlacement(id));
    assert.ok(FORMATS[formatOf(id)], id);
  }
  assert.equal(isPlacement('preroll'), false);
  assert.equal(isPlacement('__proto__'), false);
  assert.equal(PLACEMENTS.list_inline.format, 'banner');
});

test('the switched-off placements setting accepts only known placements', () => {
  assert.equal(settings.validate('ADS_DISABLED_PLACEMENTS', 'none'), null);
  assert.equal(settings.validate('ADS_DISABLED_PLACEMENTS', 'sidebar,site_footer'), null);
  assert.equal(settings.validate('ADS_DISABLED_PLACEMENTS', 'sidebar,popup'), null);
  assert.match(settings.validate('ADS_DISABLED_PLACEMENTS', 'sidebar,interstitial')!, /unknown placements: interstitial/);
});

test('the pop-up placement takes portrait 2:3 images, and its timing settings are bounded', () => {
  assert.equal(PLACEMENTS.popup.format, 'popup');
  assert.equal(fitProblem('popup', 320, 480), null);
  assert.equal(fitProblem('popup', 1080, 1620), null);
  assert.ok(fitProblem('popup', 300, 250));
  assert.equal(settings.validate('ADS_POPUP_EVERY_SECONDS', '30'), null);
  assert.equal(settings.validate('ADS_POPUP_EVERY_SECONDS', '5'), null);
  assert.ok(settings.validate('ADS_POPUP_EVERY_SECONDS', '4'));
  assert.ok(settings.validate('ADS_POPUP_EVERY_SECONDS', '1.5'));
  assert.ok(settings.validate('ADS_POPUP_EVERY_SECONDS', '86401'));
  assert.equal(settings.validate('ADS_POPUP_CLOSE_AFTER_SECONDS', '0'), null);
  assert.ok(settings.validate('ADS_POPUP_CLOSE_AFTER_SECONDS', '16'));
});

test('priority has three tiers that weigh 1, 2 and 4', () => {
  assert.deepEqual([0, 1, 2].map(priorityName), ['normal', 'high', 'max']);
  assert.deepEqual([0, 1, 2].map(weightOf), [1, 2, 4]);
  assert.equal(priorityName(500), 'max');   // the old 0–1000 scale
});

test('an ad image may be up to 50 MB, never more', () => {
  const before = process.env.ADS_MAX_UPLOAD_MB;
  const mb = (v: string | undefined) => {
    if (v === undefined) delete process.env.ADS_MAX_UPLOAD_MB; else process.env.ADS_MAX_UPLOAD_MB = v;
    return maxUploadBytes() / 1048576;
  };
  try {
    assert.equal(mb(undefined), 50);
    assert.equal(mb('10'), 10);
    assert.equal(mb('500'), 50);
    assert.equal(mb('nonsense'), 50);
  } finally {
    mb(before);
  }
});

test('crawlers and scripts are not counted', () => {
  assert.equal(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(isBot('curl/8.4.0'), true);
  assert.equal(isBot(undefined), true);
  assert.equal(isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36'), false);
  assert.equal(isBot('GoalStream-Mobile/1.1.4 (android)'), false);
});
