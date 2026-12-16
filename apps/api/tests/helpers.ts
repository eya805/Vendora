process.env.OPERATOR_DEMO_OTP='123456';
process.env.JWT_SECRET='test-secret-at-least-32-characters-long';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createPgliteDb, type Db } from '../src/db/client.js';
import { createApp } from '../src/app.js';
import { seedPlatform } from '../src/db/seed-data.js';

export async function setup(){
  const db=await createPgliteDb();
  await db.migrate(); await seedPlatform(db);
  const app=createApp(db);
  return {db,app,req:request(app)};
}
export const key=()=>randomUUID();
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
