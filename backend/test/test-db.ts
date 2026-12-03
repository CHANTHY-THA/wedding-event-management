import { PGlite } from '@electric-sql/pglite';
import type { Db } from '../src/db.js';

export async function connectTestDatabase(): Promise<Db> {
  const lite = await PGlite.create('memory://');
  const wrap = (runner: Pick<PGlite, 'query' | 'exec'>): Db => ({
    async query<T extends object>(sql: string, params: unknown[] = []) {
      return (await runner.query<T>(sql, params)).rows;
    },
    async exec(sql: string) {
      await runner.exec(sql);
    },
    transaction: (work) => work(wrap(runner)),
    close: async () => undefined,
  });

  return {
    ...wrap(lite),
    transaction: (work) => lite.transaction((tx) => work(wrap(tx))),
    close: () => lite.close(),
  };
}
