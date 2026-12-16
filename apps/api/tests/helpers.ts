// Local test-only values. Production has no defaults: JWT_SECRET and
// DATABASE_URL are required, and no operator is seeded anywhere.
process.env.JWT_SECRET='test-secret-at-least-32-characters-long';
process.env.UPLOAD_DIR=`/tmp/vendora-api-tests-${process.pid}`;
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createPgliteDb, type Db } from '../src/db/client.js';
import { createApp } from '../src/app.js';
import { seedPlatform } from '../src/db/seed-data.js';
import { bootstrapAdmin } from '../src/db/bootstrap-admin.js';

export async function setup(){
  const db=await createPgliteDb();
  await db.migrate(); await seedPlatform(db);
  const app=createApp(db);
  return {db,app,req:request(app)};
}
export const key=()=>randomUUID();
export const WEB={'X-Vendora-Client':'web'};
export const ADMIN={email:'admin@test.local',name:'مشغّل الاختبار',password:'test-admin-password-14'};
export async function makeAdmin(db:Db,req:any){
  await bootstrapAdmin(db,ADMIN);
  const login=await req.post('/api/v1/admin/auth/login').send({email:ADMIN.email,password:ADMIN.password});
  if(login.status!==200)throw new Error('admin login '+JSON.stringify(login.body));
  return {token:login.body.data.accessToken,operatorId:login.body.data.operatorId,login};
}
export async function makeTenant(req:any,email='hazem@test.local'){
  const reg=await req.post('/api/v1/auth/register').set('Idempotency-Key',key())
    .send({name:'حازم',identifier:email,password:'password123'});
  if(reg.status!==200)throw new Error('register '+JSON.stringify(reg.body));
  let token=reg.body.data.accessToken;
  const biz=await req.post('/api/v1/businesses').set('Authorization',`Bearer ${token}`).set('Idempotency-Key',key())
    .send({name:'مخزن الاختبار',industrySlug:'packaging'});
  if(biz.status!==200)throw new Error('business '+JSON.stringify(biz.body));
  const tenantId=biz.body.data.id;
  const sw=await req.post('/api/v1/auth/switch-tenant').set('Authorization',`Bearer ${token}`).send({tenantId});
  if(sw.status!==200)throw new Error('switch '+JSON.stringify(sw.body));
  token=sw.body.data.accessToken;
  return {token,tenantId,userId:reg.body.data.userId};
}
export const auth=(token:string)=>({Authorization:`Bearer ${token}`});
