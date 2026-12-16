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
function wrap(run:(t:string,p?:any[])=>Promise<any>, txFn:(fn:(db:Db)=>Promise<any>)=>Promise<any>, close:()=>Promise<void>, drizzle:any, kind:any):Db{
  const db:Db={
    async query(text,params=[]){const r=await run(text,params);return r.rows??r;},
    async one(text,params=[]){const rows=await db.query(text,params);return rows[0] as any;},
    tx:txFn, async migrate(){await run(MIGRATION_SQL);}, close, drizzle, kind
  };return db;
}
export function createPgDb(url=process.env.DATABASE_URL):Db{
  if(!url)throw new Error('DATABASE_URL is required (no built-in database credentials).');
  const maxRaw=Number(process.env.DATABASE_POOL_MAX||10);
  const max=Number.isInteger(maxRaw)?Math.min(50,Math.max(1,maxRaw)):10;
  const pool=new pg.Pool({
    connectionString:url,
    max,
    idleTimeoutMillis:30000,
    connectionTimeoutMillis:10000,
    // Managed Postgres usually carries sslmode in the URL; DATABASE_SSL=true
    // forces TLS with certificate verification when the URL does not.
    ...(process.env.DATABASE_SSL==='true'?{ssl:{rejectUnauthorized:true}}:{}),
  });
  const run=async(t:string,p:any[]=[])=>(await pool.query(t,p));
  return wrap(run,async(fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const inner=wrap(async(t,p=[])=>c.query(t,p),async(f)=>f(inner),async()=>{},drizzlePg(c as any,{schema}),'postgres');const r=await fn(inner);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}},async()=>pool.end(),drizzlePg(pool,{schema}),'postgres');
}
export async function createPgliteDb():Promise<Db>{
  const { PGlite } = await import('@electric-sql/pglite');
  const client=new PGlite();
  await client.waitReady;
  // PGlite is single-connection: serialize transactions with a mutex so
  // concurrent requests behave like row-lock contention, not interleaving.
  let chain:Promise<any>=Promise.resolve();
  const run=async(t:string,p:any[]=[])=>(await client.query(t,p));
  const db=wrap(run,async(fn)=>{
    let release!:()=>void;const gate=new Promise<void>(r=>release=r);const prev=chain;chain=prev.then(()=>gate);
    await prev;
    try{await client.query('BEGIN');const inner=wrap(run,async(f)=>f(inner),async()=>{},null,'pglite');const r=await fn(inner);await client.query('COMMIT');return r;}
    catch(e){await client.query('ROLLBACK');throw e;}finally{release();}
  },async()=>client.close(),null,'pglite');
  (db as any).migrate=async()=>{await client.exec(MIGRATION_SQL);};
  try{const { drizzle }=await import('drizzle-orm/pglite');(db as any).drizzle=drizzle(client as any,{schema});}catch{}
  return db;
}

export const createDb=createPgDb;
