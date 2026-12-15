import pg from 'pg';
import type { Config } from './config.js';

/**
 * The few database calls the API needs. Uses PostgreSQL via the configured Neon connection URL.
 * Queries use `$1, $2...` parameters.
 */
export interface Db {
  query<T extends object>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs SQL that may hold several statements and no parameters (migrations). */
  exec(sql: string): Promise<void>;
  /** Runs `work` in one transaction; any error rolls everything back. */
  transaction<T>(work: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function connect(config: Pick<Config, 'databaseUrl'>): Promise<Db> {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required to connect to Neon PostgreSQL.');
  }
  return connectPostgres(config.databaseUrl);
}

async function connectPostgres(connectionString: string): Promise<Db> {
  const pool = new pg.Pool({
    connectionString,
    // Opening a connection to a distant database (TLS handshake) costs several round trips,
    // so keep idle connections for 2 minutes instead of pg's default 10 seconds.
    idleTimeoutMillis: 120_000,
  });
  // Hosted databases such as Neon close idle connections. Without a listener, the pool's
  // error event would crash the whole API, so log it and let the pool open a fresh connection.
  pool.on('error', (error) => {
    console.error('Postgres pool error:', error.message);
  });
  const wrap = (runner: Pick<pg.Pool | pg.PoolClient, 'query'>): Db => ({
    async query<T extends object>(sql: string, params: unknown[] = []) {
      return (await runner.query<T>(sql, params)).rows;
    },
    async exec(sql: string) {
      await runner.query(sql);
    },
    transaction: (work) => work(wrap(runner)),
    close: async () => undefined,
  });
  return {
    ...wrap(pool),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(wrap(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}