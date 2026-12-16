import { wrapDb, type Db } from './client.js';
import * as schema from './schema.js';
import { MIGRATION_SQL } from './migrations.js';

/**
 * In-process Postgres for tests and the local smoke script only. It lives in
 * its own module, imported by nothing in the server or serverless entry, so
 * Vercel's function tracing never pulls the dev-only PGlite WASM build into
 * the deployed bundle. Production always talks to real Postgres via client.ts.
 */
export async function createPgliteDb(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const client = new PGlite();
  await client.waitReady;
  // PGlite is single-connection: serialize transactions with a mutex so
  // concurrent requests behave like row-lock contention, not interleaving.
  let chain: Promise<any> = Promise.resolve();
  const run = async (t: string, p: any[] = []) => (await client.query(t, p));
  // Multi-statement migration SQL must go through exec(), also inside the
  // advisory-locked init transaction (query() is a prepared statement).
  const migrate = async () => { await client.exec(MIGRATION_SQL); };
  const db = wrapDb(run, async (fn) => {
    let release!: () => void; const gate = new Promise<void>(r => release = r); const prev = chain; chain = prev.then(() => gate);
    await prev;
    try {
      await client.query('BEGIN');
      const inner: Db = wrapDb(run, async (f) => f(inner), async () => {}, null, 'pglite', migrate);
      const r = await fn(inner);
      await client.query('COMMIT');
      return r;
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { release(); }
  }, async () => client.close(), null, 'pglite', migrate);
  try { const { drizzle } = await import('drizzle-orm/pglite'); (db as any).drizzle = drizzle(client as any, { schema }); } catch {}
  return db;
}
