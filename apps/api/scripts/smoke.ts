import { randomBytes, randomUUID } from 'node:crypto';
// Ephemeral local smoke secret only; real deployments must set JWT_SECRET.
process.env.JWT_SECRET||=randomBytes(32).toString('hex');
import { createPgliteDb } from '../src/db/pglite.js';
import { createApp } from '../src/app.js';
import { seedPlatform } from '../src/db/seed-data.js';
const db=await createPgliteDb(); await db.migrate(); await seedPlatform(db);
const srv=createApp(db).listen(0);
const base=`http://127.0.0.1:${(srv.address() as any).port}/api/v1`;
const call=async(method:string,path:string,body?:any,token?:string,idem=false)=>{
  const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','X-Vendora-Client':'web',...(token?{Authorization:`Bearer ${token}`}:{}),...(idem?{'Idempotency-Key':randomUUID()}:{})},body:body?JSON.stringify(body):undefined});
  const j:any=await r.json(); const shown=j.data&&typeof j.data==='object'?{...j.data,accessToken:undefined}:j.error; console.log(method,path,r.status,JSON.stringify(shown).slice(0,220)); return j;
};
const reg=await call('POST','/auth/register',{name:'حازم',identifier:'smoke@test.local',password:'password123'},undefined,true);
let token=reg.data.accessToken;
const biz=await call('POST','/businesses',{name:'مخزن سموك',industrySlug:'packaging'},token,true);
token=(await call('POST','/auth/switch-tenant',{tenantId:biz.data.id},token)).data.accessToken;
const prod=await call('POST','/products',{name:'أكواب ورق ٨ أونصة',unit:'باكت'},token,true);
await call('POST','/purchases',{productId:prod.data.id,quantity:200,goodsTotal:'4800.00',inboundFreight:'200.00'},token,true);
await call('POST','/sales',{productId:prod.data.id,quantity:30,unitPrice:'29.00',deliveryCost:'90.00'},token,true);
await call('GET','/products',undefined,token);
await call('GET','/public/plans');
srv.close(); await db.close();
