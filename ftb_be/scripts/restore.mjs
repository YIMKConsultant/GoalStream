#!/usr/bin/env node
/**
 * Restores a backup made by scripts/backup.mjs.
 *
 *   node scripts/restore.mjs backups/goalstream-….gsbak               → into DB_NAME, data into DATA_DIR
 *   node scripts/restore.mjs backups/goalstream-….gsbak --db test_restore --data-dir restore-test
 *       (a restore drill: a separate database and folder, production untouched)
 *
 * Encrypted backups need the same BACKUP_KEY that made them. Stop the API
 * first when restoring over production (pm2 stop goalstream-api), start it again
 * afterwards — it re-applies the schema on start.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadEnv, mysqlBin } from './backupLib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root);
const env = process.env;

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--db' && args[args.indexOf(a) - 1] !== '--data-dir');
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
if (!file) {
  console.error('Usage: node scripts/restore.mjs <backup.gsbak> [--db <database>] [--data-dir <folder>]');
  process.exit(2);
}
const dbName = opt('--db') || env.DB_NAME || 'goalstream';
const dataDir = path.resolve(root, opt('--data-dir') || env.DATA_DIR || 'data');

const raw = fs.readFileSync(file);
const nl = raw.indexOf(10);
const header = raw.subarray(0, nl).toString();
let body = raw.subarray(nl + 1);
if (header === 'GSBAK1:aes-256-gcm') {
  if (!env.BACKUP_KEY) throw new Error('This backup is encrypted: set BACKUP_KEY to the key that made it.');
  const key = crypto.createHash('sha256').update(env.BACKUP_KEY).digest();
  const d = crypto.createDecipheriv('aes-256-gcm', key, body.subarray(0, 12));
  d.setAuthTag(body.subarray(12, 28));
  body = Buffer.concat([d.update(body.subarray(28)), d.final()]);
} else if (header !== 'GSBAK1:plain') {
  throw new Error(`Not a GoalStream backup (header "${header}")`);
}
const payload = JSON.parse(zlib.gunzipSync(body).toString());

function mysql(sqlText, database) {
  return new Promise((resolve, reject) => {
    const a = [`--host=${env.DB_HOST || '127.0.0.1'}`, `--port=${env.DB_PORT || 3306}`, `--user=${env.DB_USER || 'root'}`, '--default-character-set=utf8mb4'];
    if (database) a.push(database);
    const p = spawn(mysqlBin('mysql'), a, { env: { ...process.env, MYSQL_PWD: env.DB_PASSWORD || '' } });
    let err = '';
    p.stderr.on('data', (c) => { err += c; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`mysql exited ${code}: ${err.trim()}`))));
    p.stdin.end(sqlText);
  });
}

const started = Date.now();
await mysql(`CREATE DATABASE IF NOT EXISTS \`${dbName.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`);
await mysql(Buffer.from(payload.sql, 'base64'), dbName);
for (const f of payload.files) {
  const target = path.resolve(dataDir, f.path);
  if (!target.startsWith(dataDir)) throw new Error(`Refusing to write outside ${dataDir}: ${f.path}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(f.data, 'base64'));
}
console.log(`[restore] ${path.basename(file)} (made ${payload.created_at}) → database "${dbName}", ${payload.files.length} files → ${dataDir} in ${Date.now() - started} ms`);
