import '../loadEnv.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from './pool.js';

/**
 * Creates / updates the tables from database/schema.sql. Runs on every
 * server start (everything in the file is idempotent) and via
 * `npm run db:schema`. CREATE DATABASE / USE are skipped: the pool already
 * points at DB_NAME, which you create once in Workbench (or with the script).
 */

function schemaPath(): string {
  const candidates = [path.resolve(process.cwd(), 'database', 'schema.sql')];
  try {
    // Not available in the bundled build (dist/server.cjs) — cwd covers that.
    candidates.push(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'database', 'schema.sql'));
  } catch { /* bundled */ }
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('database/schema.sql not found');
  return found;
}

/** Split a Workbench-style script (with DELIMITER changes) into statements. */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let delimiter = ';';
  let buf = '';
  for (const rawLine of sql.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();
    const d = /^DELIMITER\s+(\S+)$/i.exec(trimmed);
    if (d) { delimiter = d[1]; continue; }
    if (!buf && (trimmed === '' || trimmed.startsWith('--'))) continue;
    buf += rawLine + '\n';
    if (trimmed.endsWith(delimiter)) {
      const stmt = buf.trim().slice(0, -delimiter.length).trim();
      if (stmt) out.push(stmt);
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

export async function applySchema(log = true): Promise<void> {
  const statements = splitStatements(fs.readFileSync(schemaPath(), 'utf8'))
    .filter((s) => !/^(CREATE\s+DATABASE|USE)\b/i.test(s));
  // One connection for the whole file: the upgrade steps use session
  // variables (SET @x …) that must survive from one statement to the next.
  const conn = await pool.getConnection();
  try {
    for (const stmt of statements) {
      try {
        await conn.query(stmt);
      } catch (err: any) {
        // Procedures are a Workbench convenience; lacking CREATE ROUTINE is not fatal.
        if (/PROCEDURE/i.test(stmt)) {
          if (log) console.warn(`[DB] Skipped a helper procedure (${err.code ?? err.message}). Run database/schema.sql in Workbench to add it.`);
          continue;
        }
        throw err;
      }
    }
  } finally {
    conn.release();
  }
  if (log) console.log('[DB] Schema is up to date.');
}

// `npm run db:schema`
if (process.argv[1] && /applySchema\.(ts|js|cjs)$/.test(process.argv[1])) {
  applySchema()
    .then(() => pool.end())
    .catch((err) => { console.error('[DB] Could not apply the schema:', err.message); process.exit(1); });
}
