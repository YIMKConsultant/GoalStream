/**
 * What an uploaded banner really is, read from its bytes — never from the
 * file name or the Content-Type the browser sent. Only raster formats every
 * browser and Flutter can draw are accepted; SVG is refused because it can
 * carry script.
 */

export interface ImageInfo {
  mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  ext: 'png' | 'jpg' | 'gif' | 'webp';
  width: number;
  height: number;
}

export function readImageInfo(b: Buffer): ImageInfo | null {
  // PNG: signature, then the IHDR chunk with width / height (big-endian).
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a && b.toString('ascii', 12, 16) === 'IHDR') {
    return sized('image/png', 'png', b.readUInt32BE(16), b.readUInt32BE(20));
  }
  // GIF87a / GIF89a: logical screen size (little-endian).
  if (b.length >= 10 && /^GIF8[79]a$/.test(b.toString('ascii', 0, 6))) {
    return sized('image/gif', 'gif', b.readUInt16LE(6), b.readUInt16LE(8));
  }
  // JPEG: walk the segments to the first start-of-frame.
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return jpeg(b);
  // WebP: RIFF container, then one of three chunk kinds.
  if (b.length >= 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return webp(b);
  return null;
}

function sized(mime: ImageInfo['mime'], ext: ImageInfo['ext'], width: number, height: number): ImageInfo | null {
  return width > 0 && height > 0 && width <= 10000 && height <= 10000 ? { mime, ext, width, height } : null;
}

function jpeg(b: Buffer): ImageInfo | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i += 1; continue; }          // fill byte
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return sized('image/jpeg', 'jpg', b.readUInt16BE(i + 7), b.readUInt16BE(i + 5));
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

function webp(b: Buffer): ImageInfo | null {
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return sized('image/webp', 'webp', b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
  }
  if (kind === 'VP8L' && b[20] === 0x2f) {
    const bits = b.readUInt32LE(21);
    return sized('image/webp', 'webp', (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
  }
  if (kind === 'VP8X') {
    return sized('image/webp', 'webp', b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
  }
  return null;
}
