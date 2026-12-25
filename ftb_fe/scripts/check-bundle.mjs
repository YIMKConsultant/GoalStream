/**
 * Bundle budget (checklist PERF-02), run in CI after `npm run build`:
 *
 *   node scripts/check-bundle.mjs
 *
 * Fails when the JavaScript a first visit downloads (the entry script plus
 * the chunks index.html preloads) grows past FIRST_LOAD_KB gzipped, or when
 * any single lazily loaded chunk passes CHUNK_KB. hls.js (the stream player,
 * loaded only when a stream plays) has its own allowance.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const FIRST_LOAD_KB = 160;
const CHUNK_KB = 80;
const HLS_KB = 200;

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const gz = async (file) => zlib.gzipSync(await readFile(path.join(dist, file)), { level: 9 }).length / 1024;

const html = await readFile(path.join(dist, 'index.html'), 'utf8');
const firstLoad = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
let first = 0;
for (const f of firstLoad) first += await gz(f);

const problems = [];
if (first > FIRST_LOAD_KB) problems.push(`first load ${first.toFixed(1)} KB > ${FIRST_LOAD_KB} KB`);

const rows = [];
for (const f of await readdir(path.join(dist, 'assets'))) {
  if (!f.endsWith('.js')) continue;
  const file = `assets/${f}`;
  if (firstLoad.includes(file)) continue;
  const size = await gz(file);
  const isHls = (await readFile(path.join(dist, file), 'utf8')).includes('hls.js');
  const limit = isHls ? HLS_KB : CHUNK_KB;
  rows.push(`${file.padEnd(28)} ${size.toFixed(1).padStart(7)} KB${isHls ? '  (hls.js, stream pages only)' : ''}`);
  if (size > limit) problems.push(`${file} ${size.toFixed(1)} KB > ${limit} KB`);
}

console.log(`First load (${firstLoad.length} file${firstLoad.length === 1 ? '' : 's'}): ${first.toFixed(1)} KB gzipped (budget ${FIRST_LOAD_KB} KB)`);
console.log(`Lazy chunks (budget ${CHUNK_KB} KB each, hls.js ${HLS_KB} KB):`);
for (const r of rows.sort()) console.log(`  ${r}`);
if (problems.length) {
  console.error(`\nBundle budget exceeded:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('\nBundle budget: OK');
