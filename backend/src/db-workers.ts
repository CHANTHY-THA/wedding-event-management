import pg from 'pg';
import type { Db } from './db.js';

/** Postgres for Cloudflare Workers: a fresh client per call; Hyperdrive does the pooling. */
export function connectWorkersPostgres(connectionString: string): Db {
  const withClient = async <T>(work: (client: pg.Client) => Promise<T>): Promise<T> => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      return await work(client);
    } finally {
      await client.end();
    }
  };

  const wrap = (client: pg.Client): Db => ({
    async query<T extends object>(sql: string, params: unknown[] = []) {
      return (await client.query<T>(sql, params)).rows;
    },
    async exec(sql: string) {
      await client.query(sql);
    },
    transaction: (work) => work(wrap(client)),
    close: async () => undefined,
  });

  return {
    query: (sql, params) => withClient((client) => wrap(client).query(sql, params)),
    exec: (sql) => withClient((client) => wrap(client).exec(sql)),
    transaction: (work) =>
      withClient(async (client) => {
        await client.query('BEGIN');
        try {
          const result = await work(wrap(client));
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }),
    close: async () => undefined,
  };
}