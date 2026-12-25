import fsp from 'fs/promises';
import zlib from 'zlib';

/**
 * Reads the identity an APK really carries, without any Android tooling.
 *
 * The versionCode Android compares on install is what `flutter build` baked
 * into AndroidManifest.xml from pubspec.yaml — not anything typed in the
 * console. So a release's version is always read from here, and the upload is
 * refused when it is not higher than the app's latest build (Android would
 * refuse it on every phone anyway).
 *
 * The manifest inside an APK is Android's binary XML: a string pool followed
 * by chunks. Only two start-element chunks matter — <manifest> (package,
 * versionCode, versionName) and <uses-sdk> (minSdkVersion, targetSdkVersion)
 * — and both come before <application>, where parsing stops.
 */

export interface ApkManifest {
  packageName: string | null;
  versionCode: number | null;
  versionName: string | null;
  minSdk: number | null;
  targetSdk: number | null;
}

// ── ZIP ─────────────────────────────────────────────────────────────────────

function findEocd(tail: Buffer): number {
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

/** The central directory of a ZIP, or null when there is none. */
export async function readCentralDirectory(handle: fsp.FileHandle, size: number): Promise<Buffer | null> {
  const tailLen = Math.min(size, 65_557);
  const tail = Buffer.alloc(tailLen);
  await handle.read(tail, 0, tailLen, size - tailLen);
  const eocd = findEocd(tail);
  if (eocd < 0) return null;
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  if (cdSize <= 0 || cdSize > 64 * 1024 * 1024 || cdOffset + cdSize > size) return null;
  const cd = Buffer.alloc(cdSize);
  await handle.read(cd, 0, cdSize, cdOffset);
  return cd;
}

/** The decompressed bytes of one entry, or null when absent. */
async function readZipEntry(filePath: string, wanted: string): Promise<Buffer | null> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    const cd = await readCentralDirectory(handle, size);
    if (!cd) return null;
    let pos = 0;
    while (pos + 46 <= cd.length && cd.readUInt32LE(pos) === 0x02014b50) {
      const method = cd.readUInt16LE(pos + 10);
      const compressedSize = cd.readUInt32LE(pos + 20);
      const nameLen = cd.readUInt16LE(pos + 28);
      const extraLen = cd.readUInt16LE(pos + 30);
      const commentLen = cd.readUInt16LE(pos + 32);
      const localOffset = cd.readUInt32LE(pos + 42);
      const name = cd.toString('utf8', pos + 46, pos + 46 + nameLen);
      if (name === wanted) {
        if (compressedSize > 16 * 1024 * 1024) return null; // no real manifest is this big
        // The local header's own name/extra lengths may differ from the directory's.
        const local = Buffer.alloc(30);
        await handle.read(local, 0, 30, localOffset);
        if (local.readUInt32LE(0) !== 0x04034b50) return null;
        const dataStart = localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
        const data = Buffer.alloc(compressedSize);
        await handle.read(data, 0, compressedSize, dataStart);
        if (method === 0) return data;
        if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: 32 * 1024 * 1024 });
        return null;
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return null;
  } finally {
    await handle.close();
  }
}

// ── Binary XML ──────────────────────────────────────────────────────────────

const CHUNK_STRING_POOL = 0x0001;
const CHUNK_XML = 0x0003;
const CHUNK_START_ELEMENT = 0x0102;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;

function readStringPool(buf: Buffer, start: number): string[] {
  const chunkSize = buf.readUInt32LE(start + 4);
  const count = buf.readUInt32LE(start + 8);
  const flags = buf.readUInt32LE(start + 16);
  const stringsStart = start + buf.readUInt32LE(start + 20);
  const utf8 = (flags & 0x100) !== 0;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const offset = stringsStart + buf.readUInt32LE(start + 28 + i * 4);
    if (offset >= start + chunkSize) { out.push(''); continue; }
    if (utf8) {
      // Two lengths (chars, then bytes), each 1 or 2 bytes.
      let p = offset;
      let n = buf[p]; p += (n & 0x80) ? 2 : 1;
      n = buf[p];
      if (n & 0x80) { n = ((n & 0x7f) << 8) | buf[p + 1]; p += 2; } else { p += 1; }
      out.push(buf.toString('utf8', p, p + n));
    } else {
      let p = offset;
      let n = buf.readUInt16LE(p); p += 2;
      if (n & 0x8000) { n = ((n & 0x7fff) << 16) | buf.readUInt16LE(p); p += 2; }
      out.push(buf.toString('utf16le', p, p + n * 2));
    }
  }
  return out;
}

function parseManifestXml(buf: Buffer): ApkManifest | null {
  if (buf.length < 8 || buf.readUInt16LE(0) !== CHUNK_XML) return null;
  const result: ApkManifest = { packageName: null, versionCode: null, versionName: null, minSdk: null, targetSdk: null };
  let strings: string[] = [];
  let sawManifest = false;
  let pos = 8;
  while (pos + 8 <= buf.length) {
    const type = buf.readUInt16LE(pos);
    const headerSize = buf.readUInt16LE(pos + 2);
    const size = buf.readUInt32LE(pos + 4);
    if (size < 8 || pos + size > buf.length) break;
    if (type === CHUNK_STRING_POOL) {
      strings = readStringPool(buf, pos);
    } else if (type === CHUNK_START_ELEMENT) {
      const body = pos + headerSize;
      const element = strings[buf.readUInt32LE(body + 4)];
      if (element === 'application') break; // everything we need comes before it
      if (element === 'manifest' || element === 'uses-sdk') {
        const attrStart = body + buf.readUInt16LE(body + 8);
        const attrSize = buf.readUInt16LE(body + 10);
        const attrCount = buf.readUInt16LE(body + 12);
        for (let i = 0; i < attrCount; i++) {
          const a = attrStart + i * attrSize;
          const name = strings[buf.readUInt32LE(a + 4)] ?? '';
          const rawValue = buf.readUInt32LE(a + 8);
          const dataType = buf[a + 15];
          const data = buf.readUInt32LE(a + 16);
          const asString = () => (rawValue !== 0xffffffff ? strings[rawValue] : dataType === TYPE_STRING ? strings[data] : null) ?? null;
          const asInt = () => {
            if (dataType === TYPE_INT_DEC || dataType === TYPE_INT_HEX) return data;
            const n = Number(asString());
            return Number.isInteger(n) ? n : null;
          };
          if (element === 'manifest') {
            if (name === 'package') result.packageName = asString();
            else if (name === 'versionName') result.versionName = asString();
            else if (name === 'versionCode') result.versionCode = asInt();
          } else if (name === 'minSdkVersion') result.minSdk = asInt();
          else if (name === 'targetSdkVersion') result.targetSdk = asInt();
        }
        if (element === 'manifest') sawManifest = true;
      }
    }
    pos += size;
  }
  return sawManifest ? result : null;
}

/** Package, version and SDK levels from an APK's manifest; null when unreadable. */
export async function readApkManifest(filePath: string): Promise<ApkManifest | null> {
  try {
    const xml = await readZipEntry(filePath, 'AndroidManifest.xml');
    return xml ? parseManifestXml(xml) : null;
  } catch {
    return null;
  }
}

/**
 * Is this plausibly an APK? A ZIP (local-header magic up front) whose central
 * directory lists AndroidManifest.xml.
 */
export async function looksLikeApk(filePath: string): Promise<'ok' | 'not_zip' | 'no_manifest'> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    if (size < 22) return 'not_zip';
    const head = Buffer.alloc(4);
    await handle.read(head, 0, 4, 0);
    if (head.readUInt32LE(0) !== 0x04034b50) return 'not_zip';
    const cd = await readCentralDirectory(handle, size);
    if (!cd) return 'not_zip';
    return cd.includes('AndroidManifest.xml') ? 'ok' : 'no_manifest';
  } finally {
    await handle.close();
  }
}
