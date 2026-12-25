import fs from 'fs';
import path from 'path';
import * as envCrypt from './envCrypt.mjs';

/**
 * Runs the server from the ftb_be folder and loads its .env, no matter which
 * folder it was started from.
 *
 * Process managers (pm2, systemd, hosting panels) often start the server in
 * another working directory. Then `.env` was silently skipped (RAPIDAPI_KEY
 * looked unset), and everything else found relative to the working directory
 * broke too: database/schema.sql, the .cache feed, data/ (the key that
 * decrypts settings saved in /admin/settings).
 *
 * The ftb_be folder is the first of: the working directory, the started
 * script's folder (`tsx server.ts`), its parent (`node dist/server.cjs`) —
 * that holds database/schema.sql. Variables already set in the real
 * environment always win over .env.
 *
 * Settings come from .env.enc (encrypted, see envCrypt.mjs) when it exists,
 * otherwise from .env. An .env.enc that cannot be opened stops the server:
 * it never falls back to a plain file or runs without its secrets.
 *
 * Must be the first import of every entry point: ES imports are hoisted,
 * and some modules read process.env when they load.
 */
const script = process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : process.cwd();
const candidates = [...new Set([process.cwd(), script, path.join(script, '..')].map((d) => path.resolve(d)))];
const root = candidates.find((d) => fs.existsSync(path.join(d, 'database', 'schema.sql')));

if (root && root !== process.cwd()) {
  process.chdir(root);
  console.log(`[Env] Working directory set to ${root}`);
}

try {
  const { values, source, warnings } = envCrypt.readSettings(process.cwd());
  envCrypt.apply(values);
  for (const w of warnings) console.warn(`[Env] ${w}`);
  if (source) console.log(`[Env] Loaded ${source}`);
  else console.warn(`[Env] No .env or .env.enc in ${process.cwd()} — using the process environment only.`);
} catch (err: any) {
  console.error(`[Env] ${err.message}`);
  process.exit(1);
}
