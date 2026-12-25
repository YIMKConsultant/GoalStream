import fs from 'node:fs';
import path from 'node:path';
import * as envCrypt from '../server/envCrypt.mjs';

/**
 * Loads the API's settings into process.env (values already set win), like
 * the server does: .env.enc when present (needs ENV_KEY_FILE / ENV_KEY or the
 * systemd credential), otherwise .env.
 */
export function loadEnv(root) {
  const { values, warnings } = envCrypt.readSettings(root);
  for (const w of warnings) console.warn(`[env] ${w}`);
  envCrypt.apply(values);
}

/** mysqldump / mysql: MYSQL_BIN_DIR when set, else the Windows default install, else PATH. */
export function mysqlBin(name) {
  const dir = process.env.MYSQL_BIN_DIR
    || (process.platform === 'win32' && fs.existsSync('C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin') ? 'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin' : '');
  return dir ? path.join(dir, process.platform === 'win32' ? `${name}.exe` : name) : name;
}

/** Every file under dir as { path, mode, data(base64) }; SQLite scratch files skipped. */
export function packDir(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...packDir(full, base));
    else if (entry.isFile() && !/\.(db-shm|db-wal)$/.test(entry.name)) {
      out.push({ path: path.relative(base, full).split(path.sep).join('/'), data: fs.readFileSync(full).toString('base64') });
    }
  }
  return out;
}
