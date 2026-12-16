import pg from 'pg';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';
import { MIGRATION_SQL } from './migrations.js';

export type Row = Record<string, any>;
export interface Db {
  query<T extends Row = Row>(text: string, params?: any[]): Promise<T[]>;
  one<T extends Row = Row>(text: string, params?: any[]): Promise<T | undefined>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  migrate(): Promise<void>;
  close(): Promise<void>;
  drizzle: any;
  kind: 'postgres' | 'pglite';
}

/**
 * Shared Db shape for real Postgres and for the PGlite test database
 * (db/pglite.ts, kept out of this module so the dev-only WASM database is
 * never in the serverless function's import graph). `migrate` is a parameter
 * because PGlite needs exec() for multi-statement SQL, including inside a
 * transaction, while pg runs it as one simple query.
 */
export function wrapDb(
  run: (t: string, p?: any[]) => Promise<any>,
  txFn: (fn: (db: Db) => Promise<any>) => Promise<any>,
  close: () => Promise<void>,
  drizzle: any,
  kind: Db['kind'],
  migrate: () => Promise<void> = async () => { await run(MIGRATION_SQL); },
): Db {
  const db: Db = {
    async query(text, params = []) { const r = await run(text, params); return r.rows ?? r; },
    async one(text, params = []) { const rows = await db.query(text, params); return rows[0] as any; },
    tx: txFn, migrate, close, drizzle, kind,
  };
  return db;
}

/**
 * Pool size per process. A long-running server gets 10; on Vercel every warm
 * function instance carries its own pool, so the default drops to 5 and the
 * real fan-in is the database provider's pooler — DATABASE_URL there must be
 * Neon's pooled connection string (the `-pooler` host), not the direct one.
 * DATABASE_POOL_MAX overrides either way, clamped to 1–50.
 */
export function databasePoolMax(env: NodeJS.ProcessEnv = process.env): number {
  const fallback = env.VERCEL ? 5 : 10;
  const raw = Number(env.DATABASE_POOL_MAX);
  return env.DATABASE_POOL_MAX && Number.isInteger(raw) ? Math.min(50, Math.max(1, raw)) : fallback;
}

export function createPgDb(url = process.env.DATABASE_URL): Db {
  if (!url) throw new Error('DATABASE_URL is required (no built-in database credentials).');
  const pool = new pg.Pool({
    connectionString: url,
    max: databasePoolMax(),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    // Managed Postgres usually carries sslmode in the URL; DATABASE_SSL=true
    // forces TLS with certificate verification when the URL does not.
    ...(process.env.DATABASE_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  const run = async (t: string, p: any[] = []) => (await pool.query(t, p));
  return wrapDb(run, async (fn) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const inner: Db = wrapDb(async (t, p = []) => c.query(t, p), async (f) => f(inner), async () => {}, drizzlePg(c as any, { schema }), 'postgres');
      const r = await fn(inner);
      await c.query('COMMIT');
      return r;
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }, async () => pool.end(), drizzlePg(pool, { schema }), 'postgres');
}

export const createDb = createPgDb;
