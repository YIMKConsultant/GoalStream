import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

/**
 * The MySQL connection pool. Connection details come from .env:
 *   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
 * All timestamps are stored and read in UTC.
 */
export const pool: Pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'goalstream',
  connectionLimit: Number(process.env.DB_POOL_SIZE) || 10,
  waitForConnections: true,
  timezone: 'Z',
  dateStrings: ['DATE'],   // DATE columns come back as 'YYYY-MM-DD'
  charset: 'utf8mb4',
  supportBigNumbers: true,
  bigNumberStrings: false,
});

// Every connection works in UTC, so CURRENT_TIMESTAMP and JS Dates agree.
pool.on('connection', (conn) => {
  conn.query("SET time_zone = '+00:00'");
});

export type Row = RowDataPacket & Record<string, any>;

/** SELECT → rows. */
export async function query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await pool.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

/** SELECT → first row or null. */
export async function one<T = Row>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

/** INSERT / UPDATE / DELETE → result header (insertId, affectedRows). */
export async function exec(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [res] = await pool.query<ResultSetHeader>(sql, params);
  return res;
}

/** Run several statements atomically. */
export async function transaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
