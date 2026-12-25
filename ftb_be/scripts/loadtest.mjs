#!/usr/bin/env node
/**
 * Load test for the GoalStream API (checklist PERF-07). Simulates match-day
 * traffic: visitors loading the pages' API calls while many others hold a live
 * Socket.IO connection, and reports throughput, latency percentiles and errors.
 *
 *   node scripts/loadtest.mjs [--url http://127.0.0.1:3000] [--concurrency 200]
 *                             [--seconds 60] [--sockets 500] [--workers 4]
 *                             [--rate 300]
 *
 * Without --rate it is a capacity test: every visitor fires its next request
 * as soon as the last one answers (the most the server can do). With
 * --rate N it is a target-load test: N requests per second in total, sent on
 * a schedule whatever the answer times — use expected peak × 3 (PERF-07).
 *
 * The load is spread over --workers processes (plus one for the sockets) so
 * the generator itself is not the bottleneck. Use 127.0.0.1, not localhost:
 * on Windows "localhost" tries IPv6 first and adds ~200 ms to every connection.
 *
 * Run it against a staging copy (or a production window agreed in advance),
 * with RATE_LIMIT_PER_MIN=0 on that server — otherwise every request from
 * this one machine is (correctly) answered 429. Never point it at a server
 * you do not run.
 *
 * Pass criteria (exit code 1 if missed): p95 < 500 ms, error rate < 1 %,
 * at least 99 % of sockets connected.
 */
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const BASE = opt('url', 'http://127.0.0.1:3000').replace(/\/+$/, '');
const CONCURRENCY = Number(opt('concurrency', 200));
const SECONDS = Number(opt('seconds', 60));
const SOCKETS = Number(opt('sockets', 500));
const WORKERS = Math.max(1, Number(opt('workers', 4)));
const ROLE = opt('role', 'main');
const RATE = Number(opt('rate', 0));
const P95_LIMIT_MS = 500;
const ERROR_LIMIT = 0.01;

// What one visitor's page views ask the API for, in proportion.
const MIX = [
  ['/api/matches?status=live', 30],
  ['/api/matches?status=all', 15],
  ['/api/leagues', 15],
  ['/api/news?limit=20&brief=1', 10],
  ['/api/highlights', 10],
  ['/api/status', 10],
  ['/api/search?q=united', 5],
  ['/api/health', 5],
];
const weighted = MIX.flatMap(([p, w]) => Array(w).fill(p));

// ── Worker: HTTP visitors ───────────────────────────────────────────────────
async function httpWorker(concurrency, seconds) {
  const out = { latencies: [], byPath: {}, statuses: {}, ok: 0, failed: 0 };
  const hit = async (path) => {
    const t0 = performance.now();
    let status = 0;
    try {
      const res = await fetch(BASE + path, { headers: { 'X-GoalStream-Client': 'web', Accept: 'application/json' } });
      status = res.status;
      await res.arrayBuffer();
    } catch { status = 0; }
    const ms = performance.now() - t0;
    out.latencies.push(ms);
    const s = (out.byPath[path] ??= { n: 0, total: 0, errors: 0 });
    s.n += 1; s.total += ms;
    if (status >= 200 && status < 400) out.ok += 1; else { out.failed += 1; s.errors += 1; }
    out.statuses[status] = (out.statuses[status] ?? 0) + 1;
  };
  const until = performance.now() + seconds * 1000;
  const rate = Number(opt('r', 0));
  if (rate > 0) {
    // Open loop: one request every 1000/rate ms, not waiting for answers.
    const pending = [];
    const gap = 1000 / rate;
    for (let t = performance.now(); t < until; t += gap) {
      const wait = t - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      pending.push(hit(weighted[Math.floor(Math.random() * weighted.length)]));
    }
    await Promise.all(pending);
    return out;
  }
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (performance.now() < until) await hit(weighted[Math.floor(Math.random() * weighted.length)]);
  }));
  return out;
}

// ── Worker: live sockets ────────────────────────────────────────────────────
// Raw engine.io v4 over WebSocket: connect, join the default namespace ("40"),
// answer pings ("2" → "3") and count event frames ("42…") without parsing
// them. The server does exactly the work it does for a real browser; the
// generator spends no CPU decoding hundreds of MB of snapshots on the same
// machine (a real viewer's phone decodes its own copy).
async function socketWorker(n, seconds) {
  let WebSocket;
  try {
    const require = createRequire(new URL('../../ftb_fe/package.json', import.meta.url));
    WebSocket = require('ws');
  } catch {
    return { connected: 0, received: 0, note: 'ws not found (npm i in ftb_fe)' };
  }
  const url = `${BASE.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket&feed=2`;
  const list = [];
  let connected = 0;
  let received = 0;
  let bytes = 0;
  // Open in waves of 50, like visitors arriving, not all in one millisecond.
  for (let i = 0; i < n; i += 50) {
    await Promise.all(Array.from({ length: Math.min(50, n - i) }, () => new Promise((resolve) => {
      const ws = new WebSocket(url, { headers: { 'X-GoalStream-Client': 'web' } });
      let joined = false;
      ws.on('message', (data) => {
        const head = data[0];
        if (head === 0x30) ws.send('40');                         // "0{…}" open → join namespace
        else if (head === 0x32) ws.send('3');                     // "2" ping → pong
        else if (head === 0x34 && data[1] === 0x30 && !joined) { joined = true; connected += 1; resolve(); } // "40" joined
        else if (head === 0x34 && data[1] === 0x32) { received += 1; bytes += data.length; }  // "42[…]" event
      });
      ws.on('error', () => resolve());
      ws.on('close', () => resolve());
      setTimeout(resolve, 20000); // never hang the run on one socket
      list.push(ws);
    })));
  }
  process.send?.({ ready: true, connected });
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const stillConnected = list.filter((ws) => ws.readyState === 1).length;
  list.forEach((ws) => ws.terminate());
  return { connected, stillConnected, received, mb: Math.round(bytes / 1048576) };
}

if (ROLE === 'http') {
  process.send(await httpWorker(Number(opt('c', 50)), SECONDS));
  process.exit(0);
}
if (ROLE === 'sockets') {
  process.send({ done: await socketWorker(SOCKETS, SECONDS + 5) });
  process.exit(0);
}

// ── Main: start the workers, merge their numbers ────────────────────────────
const self = fileURLToPath(import.meta.url);
const run = (extra) => new Promise((resolve, reject) => {
  const child = fork(self, ['--url', BASE, '--seconds', String(SECONDS), '--sockets', String(SOCKETS), ...extra]);
  const messages = [];
  child.on('message', (m) => messages.push(m));
  child.on('error', reject);
  child.on('exit', () => resolve(messages));
});

console.log(RATE
  ? `[loadtest] ${BASE} — target load ${RATE} requests/s (${WORKERS} processes) for ${SECONDS}s, ${SOCKETS} live sockets`
  : `[loadtest] ${BASE} — capacity: ${CONCURRENCY} back-to-back visitors (${WORKERS} processes) for ${SECONDS}s, ${SOCKETS} live sockets`);
let socketsDone = Promise.resolve([{ done: { connected: 0, stillConnected: 0, received: 0 } }]);
if (SOCKETS > 0) {
  // Sockets first: the HTTP load starts once they are all open.
  let resolveReady;
  const ready = new Promise((r) => { resolveReady = r; });
  socketsDone = new Promise((resolve) => {
    const child = fork(self, ['--role', 'sockets', '--url', BASE, '--seconds', String(SECONDS), '--sockets', String(SOCKETS)]);
    const messages = [];
    child.on('message', (m) => { messages.push(m); if (m.ready) resolveReady(m); });
    child.on('exit', () => { resolveReady({ connected: 0 }); resolve(messages); });
  });
  const r = await ready;
  console.log(`[loadtest] sockets connected: ${r.connected}/${SOCKETS}`);
}

const start = performance.now();
const per = Math.ceil(CONCURRENCY / WORKERS);
const results = (await Promise.all(Array.from({ length: WORKERS }, () => run(['--role', 'http', '--c', String(per), '--r', String(RATE / WORKERS)])))).flat();
const elapsed = (performance.now() - start) / 1000;
const sock = (await socketsDone).find((m) => m.done)?.done ?? { connected: 0, stillConnected: 0, received: 0 };

const latencies = results.flatMap((r) => r.latencies).sort((a, b) => a - b);
const ok = results.reduce((n, r) => n + r.ok, 0);
const failed = results.reduce((n, r) => n + r.failed, 0);
const statuses = {};
const byPath = {};
for (const r of results) {
  for (const [s, n] of Object.entries(r.statuses)) statuses[s] = (statuses[s] ?? 0) + n;
  for (const [p, s] of Object.entries(r.byPath)) {
    const t = (byPath[p] ??= { n: 0, total: 0, errors: 0 });
    t.n += s.n; t.total += s.total; t.errors += s.errors;
  }
}
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] ?? 0;
const total = ok + failed;
const p95 = pct(95);
const errorRate = total ? failed / total : 1;

console.log('');
console.log(`requests          ${total} in ${elapsed.toFixed(1)} s  →  ${(total / elapsed).toFixed(0)} req/s`);
console.log(`latency (ms)      p50 ${pct(50).toFixed(0)}   p90 ${pct(90).toFixed(0)}   p95 ${p95.toFixed(0)}   p99 ${pct(99).toFixed(0)}   max ${latencies.at(-1)?.toFixed(0)}`);
console.log(`errors            ${failed} (${(errorRate * 100).toFixed(2)} %)   status codes: ${Object.entries(statuses).map(([s, n]) => `${s === '0' ? 'net' : s}×${n}`).join(', ')}`);
console.log(`live sockets      ${sock.connected}/${SOCKETS} connected, ${sock.stillConnected ?? 0} still connected at the end, ${sock.received} feed pushes received (${sock.mb ?? 0} MB)`);
console.log('');
console.log('per endpoint                     requests   avg ms   errors');
for (const [p, s] of Object.entries(byPath).sort((a, b) => b[1].n - a[1].n)) {
  console.log(`  ${p.padEnd(30)} ${String(s.n).padStart(7)}  ${(s.total / s.n).toFixed(0).padStart(7)}  ${String(s.errors).padStart(7)}`);
}
const socketsOk = SOCKETS === 0 || sock.connected >= SOCKETS * 0.99;
const pass = p95 < P95_LIMIT_MS && errorRate < ERROR_LIMIT && socketsOk;
console.log(`\nRESULT: ${pass ? 'PASS' : 'FAIL'} (p95 < ${P95_LIMIT_MS} ms, errors < ${ERROR_LIMIT * 100} %, ≥ 99 % sockets connected)`);
process.exit(pass ? 0 : 1);
