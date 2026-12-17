// One connection pool for the process. `tx` runs a function inside a transaction and always releases the client.
import pg from "pg";

// bigint (int8) and numeric come back as strings by default. Money fits in a JS number (< 2^53), so read it as one.
pg.types.setTypeParser(20, (v) => Number(v));
// "date" stays "YYYY-MM-DD" text instead of a Date at local midnight.
pg.types.setTypeParser(1082, (v) => v);

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set (see apps/api/.env.example).");

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX ?? 10),
  ssl: /sslmode=require|neon\.tech|supabase\.co/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined,
});

/** Query helper: `q(sql, params)` answers the rows. */
export const q = async (sql, params = [], client = pool) => (await client.query(sql, params)).rows;
export const one = async (sql, params = [], client = pool) => (await client.query(sql, params)).rows[0] ?? null;

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
