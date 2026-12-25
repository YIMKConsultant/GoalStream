#!/usr/bin/env node
/**
 * GoalStream backup — the MySQL database plus the data folder (uploaded APKs,
 * ad media, generated secrets) in one file:
 *
 *   node scripts/backup.mjs              → backups/goalstream-YYYYMMDD-HHMMSS.gsbak
 *   node scripts/restore.mjs <file> [--db <name>]
 *
 * The file is gzip-compressed and encrypted with AES-256-GCM using BACKUP_KEY
 * (any long random string, kept OUTSIDE the server too — e.g. in the password
 * manager — or the backups can never be restored). Without BACKUP_KEY the
 * backup is refused, because it holds every user's data; BACKUP_ALLOW_PLAIN=1
 * overrides that for a local test only. Backups older than BACKUP_KEEP_DAYS (default 14) are deleted.
 *
 * On the server it runs daily from systemd (deploy/goalstream-backup.service
 * + .timer, installed by install-server.sh) — not cron: only a systemd service
 * can open the encrypted settings (.env.enc). Run one now with
 *   sudo systemctl start goalstream-backup     (log: journalctl -u goalstream-backup)
 * and copy backups/ off the server (rclone / rsync) — a backup on the same
 * disk is not a backup.
 *
 * RPO (most data that can be lost): 24 h with a daily run.
 * RTO (time to restore): about 10 minutes — see scripts/restore.mjs.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadEnv, mysqlBin, packDir } from './backupLib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root);

const env = process.env;
const outDir = path.resolve(root, env.BACKUP_DIR || 'backups');
const dataDir = path.resolve(root, env.DATA_DIR || 'data');
const keepDays = Number(env.BACKUP_KEEP_DAYS) > 0 ? Number(env.BACKUP_KEEP_DAYS) : 14;
fs.mkdirSync(outDir, { recursive: true });

function dumpDatabase() {
  return new Promise((resolve, reject) => {
    const args = [
      `--host=${env.DB_HOST || '127.0.0.1'}`, `--port=${env.DB_PORT || 3306}`, `--user=${env.DB_USER || 'root'}`,
      '--single-transaction', '--routines', '--triggers', '--no-tablespaces', '--default-character-set=utf8mb4',
      env.DB_NAME || 'goalstream',
    ];
    // The password goes in the environment, never on the command line (ps would show it).
    const p = spawn(mysqlBin('mysqldump'), args, { env: { ...process.env, MYSQL_PWD: env.DB_PASSWORD || '' } });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (c) => chunks.push(c));
    p.stderr.on('data', (c) => { err += c; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`mysqldump exited ${code}: ${err.trim()}`))));
  });
}

if (!env.BACKUP_KEY && env.BACKUP_ALLOW_PLAIN !== '1') {
  console.error('[backup] Refused: BACKUP_KEY is not set, and a backup holds every user\'s data. Set BACKUP_KEY (deploy/SECURITY.md), or BACKUP_ALLOW_PLAIN=1 for a local test.');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const started = Date.now();
const sql = await dumpDatabase();
const files = fs.existsSync(dataDir) ? packDir(dataDir) : [];
const payload = Buffer.from(JSON.stringify({
  format: 'goalstream-backup/1',
  created_at: new Date().toISOString(),
  database: env.DB_NAME || 'goalstream',
  sql: sql.toString('base64'),
  files,
}));
let body = zlib.gzipSync(payload, { level: 9 });
let header = 'GSBAK1:plain\n';
if (env.BACKUP_KEY) {
  const key = crypto.createHash('sha256').update(env.BACKUP_KEY).digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(body), c.final()]);
  body = Buffer.concat([iv, c.getAuthTag(), enc]);
  header = 'GSBAK1:aes-256-gcm\n';
}
const file = path.join(outDir, `goalstream-${stamp}.gsbak`);
fs.writeFileSync(file, Buffer.concat([Buffer.from(header), body]), { mode: 0o600 });
const sha = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
fs.writeFileSync(`${file}.sha256`, `${sha}  ${path.basename(file)}\n`);

let removed = 0;
for (const f of fs.readdirSync(outDir)) {
  const full = path.join(outDir, f);
  if (/^goalstream-.*\.gsbak(\.sha256)?$/.test(f) && Date.now() - fs.statSync(full).mtimeMs > keepDays * 86_400_000) {
    fs.unlinkSync(full);
    removed += 1;
  }
}
console.log(`[backup] ${new Date().toISOString()} ${path.basename(file)} — ${(fs.statSync(file).size / 1024).toFixed(0)} KB, `
  + `${sql.length} bytes SQL, ${files.length} data files, ${env.BACKUP_KEY ? 'encrypted' : 'NOT encrypted (set BACKUP_KEY)'}, `
  + `${Date.now() - started} ms, sha256 ${sha.slice(0, 12)}…, ${removed} old file(s) removed`);
