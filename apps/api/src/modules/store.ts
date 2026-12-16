import type { Db } from '../db/client.js';
import { uuid, err, nowIso } from '../shared/core.js';

export interface Ctx {
  db: Db; requestId: string; params: Record<string,string>; query: Record<string,any>; body: any;
  user?: any; operator?: any; tenantId?: string; membership?: any; role?: string; permissions: Set<string>;
  setCookies: string[]; headers: Record<string,any>;
}
export type Handler = (ctx: Ctx) => Promise<any>;

export async function entCreate(db:Db,kind:string,tenantId:string|null,data:any,status?:string,id=uuid()){
  const rows=await db.query(`INSERT INTO entities(id,tenant_id,kind,status,data) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING *`,[id,tenantId,kind,status??data?.status??null,JSON.stringify(data)]);
  return rows[0];
}
export async function entGet(db:Db,kind:string,id:string,tenantId?:string|null){
  const rows= tenantId===undefined
    ? await db.query(`SELECT * FROM entities WHERE kind=$1 AND id=$2`,[kind,id])
    : await db.query(`SELECT * FROM entities WHERE kind=$1 AND id=$2 AND tenant_id IS NOT DISTINCT FROM $3`,[kind,id,tenantId]);
  if(!rows[0]) throw err.notFound();
  return rows[0];
}
export async function entList(db:Db,kind:string,tenantId?:string|null){
  const rows= tenantId===undefined
    ? await db.query(`SELECT * FROM entities WHERE kind=$1 ORDER BY created_at,id`,[kind])
    : await db.query(`SELECT * FROM entities WHERE kind=$1 AND tenant_id IS NOT DISTINCT FROM $2 ORDER BY created_at,id`,[kind,tenantId]);
  return rows;
}
export async function entUpdate(db:Db,row:any,data:any,status?:string){
  const merged={...row.data,...data};
  const rows=await db.query(`UPDATE entities SET data=$2::jsonb,status=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING *`,[row.id,JSON.stringify(merged),status??merged.status??row.status]);
  return rows[0];
}
export const view=(row:any,extra:any={})=>({id:row.id,...row.data,...extra,version:row.version,createdAt:row.created_at instanceof Date?row.created_at.toISOString():row.created_at});
export async function audit(db:Db,tenantId:string|null,actor:string,action:string,reference:string,result='ok',reason?:string,data:any={}){
  const id=uuid();
  await db.query(`INSERT INTO audit_log(id,tenant_id,actor,action,reference,result,reason,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[id,tenantId,actor,action,reference,result,reason??null,JSON.stringify(data)]);
  return id;
}
export const auditView=(r:any)=>({id:r.id,at:r.created_at instanceof Date?r.created_at.toISOString():r.created_at,actor:r.actor,action:r.action,reference:r.reference,result:r.result,...(r.reason?{reason:r.reason}:{})});
export async function notify(db:Db,tenantId:string,text:string,link?:string){
  await entCreate(db,'notification',tenantId,{text,at:nowIso(),read:false,...(link?{link}:{})});
}
export const DEFAULT_WAREHOUSE='00000000-0000-4000-8000-000000000001';
export async function ensureWarehouse(db:Db,tenantId:string){
  let rows=await db.query(`SELECT * FROM entities WHERE kind='warehouse' AND tenant_id=$1 ORDER BY created_at LIMIT 1`,[tenantId]);
  if(!rows[0]){const r=await entCreate(db,'warehouse',tenantId,{name:'المخزن الأساسي'});return r.id;}
  return rows[0].id;
}
export async function ensureCashAccount(db:Db,tenantId:string){
  let rows=await db.query(`SELECT * FROM entities WHERE kind='cash_account' AND tenant_id=$1 ORDER BY created_at LIMIT 1`,[tenantId]);
  if(!rows[0]){const r=await entCreate(db,'cash_account',tenantId,{name:'الخزنة',kind:'cash'});return r.id;}
  return rows[0].id;
}
export async function cashEntry(db:Db,tenantId:string,accountId:string,amountPiasters:bigint,reference:string,kind='cash_entry'){
  await entCreate(db,kind,tenantId,{accountId,amountPiasters:amountPiasters.toString(),reference,at:nowIso()});
}
export async function cashBalance(db:Db,tenantId:string,accountId:string):Promise<bigint>{
  const rows=await entList(db,'cash_entry',tenantId);
  return rows.filter((r:any)=>r.data.accountId===accountId).reduce((s:bigint,r:any)=>s+BigInt(r.data.amountPiasters||'0'),0n);
}
