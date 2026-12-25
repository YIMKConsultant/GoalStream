import fsp from 'fs/promises';
import crypto from 'crypto';

/**
 * Reads who signed an APK, without any Android tooling.
 *
 * Android 7+ verifies APKs through the "APK Signing Block", a chunk of the
 * file that sits immediately before the ZIP central directory:
 *
 *   ... zip entries ... | APK Signing Block | central directory | EOCD
 *
 * The block is a sequence of (uint64 length, uint32 id, value) pairs and ends
 * with its own length plus the magic "APK Sig Block 42". Scheme v2
 * (0x7109871a), v3 (0xf05368c0) and v3.1 (0x1b93ad61) values all start with a
 * length-prefixed list of signers; each signer starts with a length-prefixed
 * "signed data" block holding the digests and then the X.509 certificates
 * (DER). The first certificate of the first signer is what Android compares
 * on install — its SHA-256 is what `apksigner verify --print-certs` prints,
 * and what each release stores so a build signed with another key is refused
 * before it reaches any phone.
 *
 * A handful of positioned reads: a 100 MB APK costs a few KB of I/O.
 */

export interface ApkSigner {
  /** Hex SHA-256 of the signing certificate (DER). */
  certSha256: string;
  scheme: 'v2' | 'v3' | 'v3.1';
  /** The well-known Android debug key (CN=Android Debug) — it differs on every machine. */
  isDebugKey: boolean;
  /** Best-effort "CN, O, …" of the certificate, for messages. */
  subject: string | null;
}

const SIG_V2 = 0x7109871a;
const SIG_V3 = 0xf05368c0;
const SIG_V31 = 0x1b93ad61;
const MAGIC = Buffer.from('APK Sig Block 42', 'latin1');

/** Offset of the central directory, via the End Of Central Directory record. */
async function findCentralDirectory(handle: fsp.FileHandle, size: number): Promise<number | null> {
  const tailLen = Math.min(size, 65_557);
  const tail = Buffer.alloc(tailLen);
  await handle.read(tail, 0, tailLen, size - tailLen);
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      const cdOffset = tail.readUInt32LE(i + 16);
      return cdOffset < size ? cdOffset : null;
    }
  }
  return null;
}

/** The whole signing block before the central directory, or null when there is none. */
async function readSigningBlock(handle: fsp.FileHandle, cdOffset: number): Promise<Buffer | null> {
  if (cdOffset < 32) return null;
  const footer = Buffer.alloc(24);
  await handle.read(footer, 0, 24, cdOffset - 24);
  if (!footer.subarray(8, 24).equals(MAGIC)) return null;
  const blockSize = Number(footer.readBigUInt64LE(0)); // excludes the leading 8-byte size field
  const start = cdOffset - blockSize - 8;
  if (blockSize < 24 || blockSize > 64 * 1024 * 1024 || start < 0) return null;
  const block = Buffer.alloc(blockSize + 8);
  await handle.read(block, 0, block.length, start);
  if (Number(block.readBigUInt64LE(0)) !== blockSize) return null;
  return block;
}

/** The (length, id, value) pairs of a signing block. */
function* pairsOf(block: Buffer): Generator<{ id: number; value: Buffer }> {
  let pos = 8;
  const end = block.length - 24;
  while (pos + 12 <= end) {
    const len = Number(block.readBigUInt64LE(pos));
    const id = block.readUInt32LE(pos + 8);
    const valueEnd = pos + 8 + len;
    if (len < 4 || valueEnd > end) return;
    yield { id, value: block.subarray(pos + 12, valueEnd) };
    pos = valueEnd;
  }
}

/** A uint32-length-prefixed slice at `pos`, and the position after it. */
function lp(buf: Buffer, pos: number): [Buffer, number] | null {
  if (pos + 4 > buf.length) return null;
  const len = buf.readUInt32LE(pos);
  if (pos + 4 + len > buf.length) return null;
  return [buf.subarray(pos + 4, pos + 4 + len), pos + 4 + len];
}

/**
 * First certificate of the first signer:
 *   signers := lp( lp(signer) … ),  signer := lp(signedData) …,
 *   signedData := lp(digests) lp(certificates) …,  certificates := lp(cert) …
 */
function firstCertificate(schemeValue: Buffer): Buffer | null {
  const signers = lp(schemeValue, 0);
  const signer = signers && lp(signers[0], 0);
  const signedData = signer && lp(signer[0], 0);
  const digests = signedData && lp(signedData[0], 0);
  const certificates = digests && lp(signedData![0], digests[1]);
  const cert = certificates && lp(certificates[0], 0);
  return cert ? cert[0] : null;
}

/**
 * Best-effort subject: the printable strings of the certificate's RDNs. An
 * Android signing key is self-signed, so issuer and subject are identical and
 * the first run of strings is representative.
 */
function subjectOf(der: Buffer): string | null {
  const parts: string[] = [];
  for (let i = 0; i + 2 < der.length && parts.length < 6; i++) {
    const tag = der[i];
    // PrintableString (0x13), UTF8String (0x0c), IA5String (0x16)
    if ((tag === 0x13 || tag === 0x0c || tag === 0x16) && der[i + 1] < 0x80) {
      const len = der[i + 1];
      const text = der.subarray(i + 2, i + 2 + len).toString('utf8');
      if (len >= 2 && /^[\x20-\x7e]+$/.test(text)) {
        parts.push(text);
        i += 1 + len;
      }
    }
  }
  const unique = parts.filter((v, i) => parts.indexOf(v) === i);
  return unique.length ? unique.join(', ').slice(0, 255) : null;
}

/** Who signed this APK, or null when it has no v2/v3 signature (Android 7+ refuses those). */
export async function readApkSigner(filePath: string): Promise<ApkSigner | null> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    const cdOffset = await findCentralDirectory(handle, size);
    if (cdOffset === null) return null;
    const block = await readSigningBlock(handle, cdOffset);
    if (!block) return null;

    // Prefer the newest scheme present, as Android does.
    const rank = { 'v3.1': 3, v3: 2, v2: 1 } as const;
    let best: { scheme: ApkSigner['scheme']; value: Buffer } | null = null;
    for (const { id, value } of pairsOf(block)) {
      const scheme: ApkSigner['scheme'] | null = id === SIG_V31 ? 'v3.1' : id === SIG_V3 ? 'v3' : id === SIG_V2 ? 'v2' : null;
      if (scheme && (!best || rank[scheme] > rank[best.scheme])) best = { scheme, value };
    }
    if (!best) return null;
    const cert = firstCertificate(best.value);
    if (!cert) return null;
    return {
      certSha256: crypto.createHash('sha256').update(cert).digest('hex'),
      scheme: best.scheme,
      isDebugKey: cert.includes('Android Debug'),
      subject: subjectOf(cert),
    };
  } finally {
    await handle.close();
  }
}

/** "21b859ad…aace" — enough to compare keys by eye. */
export const shortFingerprint = (hex: string | null | undefined) =>
  hex && hex.length >= 12 ? `${hex.slice(0, 8)}…${hex.slice(-4)}` : (hex ?? '');
