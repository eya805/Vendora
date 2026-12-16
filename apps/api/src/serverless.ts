import { createApp } from './app.js';
import { createDb, type Db } from './db/client.js';
import { seedPlatform } from './db/seed-data.js';
import { uuid } from './shared/core.js';

/**
 * The whole Express API as one Vercel function (api/index.mjs at the repo
 * root re-exports the default handler; vercel.json rewrites /api/* and
 * /health to it, same-origin with the web app, so cookies stay Lax and no
 * CORS configuration is needed). server.ts remains the long-running entry;
 * both serve the identical createApp(db).
 *
 * Cold starts: the first request an instance sees runs the idempotent
 * migrations and the platform reference seed once, inside one transaction
 * under an advisory lock, so instances that start together serialize instead
 * of racing DDL or duplicating seed rows. The initialized app (and its pool)
 * is then cached for the life of the instance. A failed init is NOT cached:
 * the next request retries, so a database that was briefly unreachable does
 * not poison the instance. Missing configuration answers 503 naming the
 * variables only — never their values, and never a stack or driver detail.
 */

export async function initializeDatabase(db: Db): Promise<void> {
  await db.tx(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(727270)`);
    await tx.migrate();
    await seedPlatform(tx);
  });
}

class MissingConfig extends Error {
  constructor(public names: string[]) { super('missing configuration'); }
}

function missingConfig(databaseInjected: boolean): string[] {
  const names: string[] = [];
  if (!databaseInjected && !process.env.DATABASE_URL) names.push('DATABASE_URL');
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) names.push('JWT_SECRET');
  return names;
}

function sendUnavailable(res: any, message: string) {
  const requestId = uuid();
  res.statusCode = 503;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Request-Id', requestId);
  res.end(JSON.stringify({ error: { code: 'UNAVAILABLE', message, requestId } }));
}

export interface ServerlessOptions {
  /** Test seam: inject a database (PGlite) instead of DATABASE_URL. */
  makeDb?: () => Db | Promise<Db>;
}

export function createServerlessHandler(options: ServerlessOptions = {}) {
  let cached: Promise<any> | undefined;

  async function init() {
    const missing = missingConfig(Boolean(options.makeDb));
    if (missing.length) throw new MissingConfig(missing);
    const db = options.makeDb ? await options.makeDb() : createDb();
    try {
      await initializeDatabase(db);
      return createApp(db);
    } catch (e) {
      await db.close().catch(() => {});
      throw e;
    }
  }

  return async function handler(req: any, res: any) {
    let app: any;
    try {
      // Concurrent first requests share one init; failure clears the cache.
      cached ??= init().catch((e) => { cached = undefined; throw e; });
      app = await cached;
    } catch (e: any) {
      if (e instanceof MissingConfig) {
        console.error('[serverless] missing configuration:', e.names.join(', '));
        return sendUnavailable(res,
          `الخدمة لسه مش مهيأة: ناقص أو غير صالح ${e.names.join(' و')} في متغيرات البيئة.`);
      }
      // Name/code only: driver messages can carry hosts and connection detail.
      console.error('[serverless] init failed', e?.name || 'Error', e?.code || '');
      return sendUnavailable(res, 'الخدمة غير متاحة مؤقتًا، حاول تاني بعد شوية.');
    }
    // Express does not return a promise; resolve only when the response is
    // actually finished so the platform never freezes a half-sent reply.
    await new Promise<void>((resolve) => {
      res.once('finish', resolve);
      res.once('close', resolve);
      app(req, res);
    });
  };
}

export default createServerlessHandler();
