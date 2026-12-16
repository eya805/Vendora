import express from 'express';
import fs from 'node:fs';import path from 'node:path';
import type { Db } from './db/client.js';
import operations from './contracts/operations.json' with { type: 'json' };
import schemas from './contracts/schemas.json' with { type: 'json' };
import { ApiError, err, uuid, sha, stable, verifyToken } from './shared/core.js';
import { TENANT_PERMISSIONS, OPERATOR_PERMISSIONS } from './shared/permissions.js';
import type { Ctx, Handler } from './modules/store.js';
import { entGet, entUpdate } from './modules/store.js';
import { identityHandlers, currentSubscription } from './modules/identity.js';
import { inventoryHandlers } from './modules/inventory.js';
import { commerceHandlers } from './modules/commerce.js';
import { platformHandlers } from './modules/platform.js';
import { adminHandlers } from './modules/admin.js';

export const handlers:Record<string,Handler>={...identityHandlers,...inventoryHandlers,...commerceHandlers,...platformHandlers,...adminHandlers};
export const operationList=operations as any[];
const schemaMap=schemas as Record<string,any>;

// --- runtime validator generated from the OpenAPI contract ---
function validate(schema:any,value:any,field:string,issues:{field:string,message:string}[]):void{
  if(!schema)return;
  if(schema.$ref){validate(schemaMap[schema.$ref.split('/').pop()],value,field,issues);return;}
  if(value===null||value===undefined){if(schema.nullable||value===undefined&&schema.nullable)return;
    if(value===null&&!schema.nullable)issues.push({field,message:'القيمة لا يمكن أن تكون فارغة.'});return;}
  if(schema.allOf){schema.allOf.forEach((s:any)=>validate(s,value,field,issues));return;}
  if(schema.anyOf||schema.oneOf){
    const options=schema.anyOf||schema.oneOf;
    const ok=options.some((s:any)=>{const tmp:any[]=[];validate(s,value,field,tmp);return tmp.length===0;});
    if(!ok)issues.push({field,message:'القيمة لا تطابق أي صيغة مسموحة.'});return;
  }
  if(schema.enum&&!schema.enum.includes(value))issues.push({field,message:`القيمة يجب أن تكون واحدة من: ${schema.enum.join(', ')}`});
  const t=schema.type;
  if(t==='object'){
    if(typeof value!=='object'||Array.isArray(value)){issues.push({field,message:'يجب أن يكون كائنًا.'});return;}
    for(const req of schema.required||[])if(value[req]===undefined)issues.push({field:field?`${field}.${req}`:req,message:'حقل مطلوب.'});
    const props=schema.properties||{};
    for(const [k,v] of Object.entries(value)){
      if(!(k in props)){if(schema.additionalProperties===false)issues.push({field:field?`${field}.${k}`:k,message:'حقل غير معروف.'});continue;}
      validate(props[k],v,field?`${field}.${k}`:k,issues);
    }
  }else if(t==='array'){
    if(!Array.isArray(value)){issues.push({field,message:'يجب أن تكون قائمة.'});return;}
    if(schema.minItems&&value.length<schema.minItems)issues.push({field,message:`على الأقل ${schema.minItems} عنصر.`});
    if(schema.maxItems&&value.length>schema.maxItems)issues.push({field,message:`على الأكثر ${schema.maxItems} عنصر.`});
    value.forEach((v,i)=>validate(schema.items,v,`${field}.${i}`,issues));
  }else if(t==='string'){
    if(typeof value!=='string'){issues.push({field,message:'يجب أن يكون نصًا.'});return;}
    if(schema.minLength&&value.length<schema.minLength)issues.push({field,message:`على الأقل ${schema.minLength} حرف.`});
    if(schema.maxLength&&value.length>schema.maxLength)issues.push({field,message:`على الأكثر ${schema.maxLength} حرف.`});
    if(schema.pattern&&!(new RegExp(schema.pattern).test(value)))issues.push({field,message:'الصيغة غير صحيحة.'});
    if(schema.format==='uuid'&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))issues.push({field,message:'يجب أن يكون UUID.'});
    if(schema.format==='date'&&!/^\d{4}-\d{2}-\d{2}$/.test(value))issues.push({field,message:'التاريخ بصيغة YYYY-MM-DD.'});
    if(schema.format==='date-time'&&Number.isNaN(Date.parse(value)))issues.push({field,message:'وقت غير صالح.'});
    if(schema.format==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))issues.push({field,message:'بريد غير صالح.'});
  }else if(t==='integer'){
    if(!Number.isInteger(value))issues.push({field,message:'يجب أن يكون عددًا صحيحًا.'});
    else{if(schema.minimum!==undefined&&value<schema.minimum)issues.push({field,message:`الحد الأدنى ${schema.minimum}.`});
      if(schema.maximum!==undefined&&value>schema.maximum)issues.push({field,message:`الحد الأقصى ${schema.maximum}.`});}
  }else if(t==='number'){
    if(typeof value!=='number'||Number.isNaN(value))issues.push({field,message:'يجب أن يكون رقمًا.'});
  }else if(t==='boolean'){
    if(typeof value!=='boolean')issues.push({field,message:'يجب أن يكون true أو false.'});
  }
}
export function validateBody(schemaName:string|null,body:any){
  if(!schemaName){
    if(body&&typeof body==='object'&&Object.keys(body).length)throw err.validation('هذا الطلب لا يقبل حقولًا.');
    return;
  }
  const schema=schemaMap[schemaName];
  const issues:{field:string,message:string}[]=[];
  if(schema&&Array.isArray(schema.props)){ // simplified contract schema: required + closed props
    if(!body||typeof body!=='object'||Array.isArray(body))throw err.validation('الجسم يجب أن يكون كائن JSON.');
    for(const req of schema.required||[])if(body[req]===undefined||body[req]===null)issues.push({field:req,message:'حقل مطلوب.'});
    if(schema.additional===false)for(const k of Object.keys(body))if(!schema.props.includes(k))issues.push({field:k,message:'حقل غير معروف.'});
  }else validate(schema,body??{},'',issues);
  if(issues.length)throw err.validation('بيانات غير صالحة.',issues);
}

const parseCookies=(req:any)=>Object.fromEntries(String(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(Boolean).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),decodeURIComponent(s.slice(i+1))];}));
const rate=new Map<string,{count:number,reset:number}>();
function rateLimit(key:string,max:number){
  const now=Date.now();const cur=rate.get(key);
  if(!cur||cur.reset<now){rate.set(key,{count:1,reset:now+60000});return;}
  if(++cur.count>max)throw new ApiError(429,'RATE_LIMITED','طلبات كثيرة، استنى شوية.');
}

export function createApp(db:Db){
  const app=express();
  app.disable('x-powered-by');
  app.use((req,res,next)=>{res.setHeader('X-Request-Id',(req as any).requestId=uuid());next();});
  app.get('/health',async(_req,res)=>{try{await db.query('SELECT 1');res.json({data:{ok:true},meta:{requestId:uuid()}});}catch{res.status(503).json({error:{code:'UNAVAILABLE',message:'قاعدة البيانات غير متاحة.',requestId:uuid()}});}});

  // signed local file transfer (outside the 180 contract operations)
  app.put('/api/v1/files/uploads/:id/content',express.raw({type:'*/*',limit:'25mb'}),async(req,res)=>{
    const requestId=(req as any).requestId;
    try{
      const rows=await db.query(`SELECT * FROM entities WHERE kind='file' AND id=$1`,[req.params.id]);
      const row=rows[0];if(!row)throw err.notFound();
      const data=typeof row.data==='string'?JSON.parse(row.data):row.data;
      if(data.uploadTokenHash!==sha(String(req.query.token||'')))throw err.forbidden('رابط الرفع غير صالح.');
      if(data.state!=='pending')throw err.conflict('ALREADY_REVIEWED','الملف اترفع قبل كده.');
      const dir=process.env.UPLOAD_DIR||'./uploads';fs.mkdirSync(dir,{recursive:true});
      const safe=String(data.fileName||'file').replace(/[^\w.\-]+/g,'_');
      const filePath=path.join(dir,`${row.id}-${safe}`);
      fs.writeFileSync(filePath,req.body as Buffer);
      const wrapped={...row,data};
      await entUpdate(db,wrapped,{path:filePath,actualSize:(req.body as Buffer).length});
      res.json({data:{id:row.id,state:'uploaded'},meta:{requestId}});
    }catch(e:any){sendError(res,e,requestId);}
  });
  app.get('/api/v1/files/:id/content',async(req,res)=>{
    const requestId=(req as any).requestId;
    try{
      const rows=await db.query(`SELECT * FROM entities WHERE kind='file' AND id=$1`,[req.params.id]);
      const row=rows[0];if(!row)throw err.notFound();
      const data=typeof row.data==='string'?JSON.parse(row.data):row.data;
      if(data.downloadTokenHash!==sha(String(req.query.token||''))||new Date(data.downloadExpiresAt)<new Date())throw err.forbidden('رابط التنزيل منتهي.');
      if(!data.path||!fs.existsSync(data.path))throw err.notFound('الملف غير موجود.');
      res.setHeader('Content-Type',data.mime||'application/octet-stream');
      res.setHeader('Content-Disposition',`attachment; filename="${String(data.fileName||'file').replace(/"/g,'')}"`);
      fs.createReadStream(data.path).pipe(res);
    }catch(e:any){sendError(res,e,requestId);}
  });

  app.use(express.json({limit:'2mb'}));

  const missing=operationList.filter(op=>!handlers[op.operationId]);
  if(missing.length)throw new Error('Missing handlers: '+missing.map(o=>o.operationId).join(', '));

  for(const op of operationList){
    const expressPath='/api/v1'+op.path.replace(/\{(\w+)\}/g,':$1');
    (app as any)[op.method.toLowerCase()](expressPath,async(req:any,res:any)=>{
      const requestId=req.requestId;
      let idemRow:any=null;
      try{
        if(op.scope==='public'||op.path.includes('/auth/'))rateLimit(`${req.ip}:${op.operationId}`,op.path.includes('login')?30:120);
        const ctx:Ctx={db,body:req.body??{},query:req.query,params:req.params,headers:req.headers,setCookies:[],requestId,permissions:new Set()};
        await authenticate(ctx,op,req);
        validateBody(op.request,req.body);
        // idempotency
        if(op.idempotency){
          const key=req.headers['idempotency-key'];
          if(!key||!/^[0-9a-f-]{36}$/i.test(String(key)))throw err.validation('Idempotency-Key مطلوب ويجب أن يكون UUID.');
          const scope=ctx.tenantId||ctx.operator?.id||ctx.user?.id||'public';
          const actor=ctx.operator?.id||ctx.user?.id||'public';
          const hash=sha(stable({body:req.body??{},params:req.params}));
          const existing=await db.one(`SELECT * FROM idempotency_keys WHERE scope=$1 AND actor_id=$2 AND operation_id=$3 AND path=$4 AND key=$5`,[scope,actor,op.operationId,op.path,key]);
          if(existing){
            if(existing.request_hash!==hash)throw err.conflict('IDEMPOTENCY_CONFLICT','نفس المفتاح مستخدم مع بيانات مختلفة.');
            if(existing.state==='completed'){
              const stored=typeof existing.response==='string'?JSON.parse(existing.response):existing.response;
              return res.status(existing.status).json({data:stored,meta:{requestId,replayed:true}});
            }
            for(let i=0;i<20;i++){await new Promise(r=>setTimeout(r,100));
              const again=await db.one(`SELECT * FROM idempotency_keys WHERE scope=$1 AND actor_id=$2 AND operation_id=$3 AND path=$4 AND key=$5`,[scope,actor,op.operationId,op.path,key]);
              if(again?.state==='completed'){const stored=typeof again.response==='string'?JSON.parse(again.response):again.response;
                return res.status(again.status).json({data:stored,meta:{requestId,replayed:true}});}}
            throw err.conflict('REQUEST_IN_PROGRESS','الطلب لسه بيتنفذ.');
          }
          await db.query(`INSERT INTO idempotency_keys(scope,actor_id,tenant_id,operation_id,path,key,request_hash,state) VALUES($1,$2,$3,$4,$5,$6,$7,'in_progress')`,
            [scope,actor,ctx.tenantId||'',op.operationId,op.path,key,hash]);
          idemRow={scope,actor,key};
        }
        let result=await handlers[op.operationId](ctx);
        let nextCursor:string|undefined;
        if(op.array&&Array.isArray(result)){
          const limit=Math.min(100,Math.max(1,Number(req.query.limit)||25));
          let offset=0;
          if(req.query.cursor){try{offset=Number(Buffer.from(String(req.query.cursor),'base64url').toString())||0;}catch{throw err.validation('cursor غير صالح.');}}
          if(offset+limit<result.length)nextCursor=Buffer.from(String(offset+limit)).toString('base64url');
          result=result.slice(offset,offset+limit);
        }
        if(ctx.setCookies.length)res.setHeader('Set-Cookie',ctx.setCookies);
        if(idemRow)await db.query(`UPDATE idempotency_keys SET state='completed',status=$6,response=$7::jsonb WHERE scope=$1 AND actor_id=$2 AND operation_id=$3 AND path=$4 AND key=$5`,
          [idemRow.scope,idemRow.actor,op.operationId,op.path,idemRow.key,op.status,JSON.stringify(result??null)]);
        res.status(op.status).json({data:result,meta:{requestId,...(nextCursor?{nextCursor}:{})}});
      }catch(e:any){
        if(idemRow)await db.query(`DELETE FROM idempotency_keys WHERE scope=$1 AND actor_id=$2 AND operation_id=$3 AND path=$4 AND key=$5 AND state='in_progress'`,
          [idemRow.scope,idemRow.actor,op.operationId,op.path,idemRow.key]).catch(()=>{});
        sendError(res,e,requestId);
      }
    });
  }
  app.use((_req,res)=>res.status(404).json({error:{code:'NOT_FOUND',message:'المسار غير موجود.',requestId:uuid()}}));
  app.use((e:any,_req:any,res:any,_next:any)=>{
    if(e?.type==='entity.parse.failed')return res.status(400).json({error:{code:'BAD_REQUEST',message:'JSON غير صالح.',requestId:uuid()}});
    sendError(res,e,uuid());
  });
  return app;
}
function sendError(res:any,e:any,requestId:string){
  if(e instanceof ApiError)return res.status(e.status).json({error:{code:e.code,message:e.message,requestId,...(e.details?{details:e.details}:{})}});
  console.error(e);
  return res.status(500).json({error:{code:'INTERNAL_ERROR',message:'حصل خطأ داخلي.',requestId}});
}

async function authenticate(ctx:Ctx,op:any,req:any){
  const db=ctx.db;const cookies=parseCookies(req);
  const origin=req.headers.origin;
  const checkOrigin=()=>{if(origin){try{if(new URL(origin).host!==req.headers.host)throw err.forbidden('طلب من مصدر مختلف.');}catch(e){if(e instanceof ApiError)throw e;throw err.forbidden('مصدر غير صالح.');}}};
  if(op.scope==='public')return;
  if(op.permission==='refresh'){
    checkOrigin();
    const isOp=op.scope==='operator';
    const refresh=cookies[isOp?'operator_refresh':'supplier_refresh'];
    const csrfCookie=cookies[isOp?'operator_csrf':'supplier_csrf'];
    if(!refresh)throw err.unauth('جلسة التحديث غير موجودة.');
    if(!csrfCookie||req.headers['x-csrf-token']!==csrfCookie)throw err.forbidden('CSRF token غير صحيح.');
    if(isOp){
      const s=await db.one(`SELECT * FROM operator_sessions WHERE refresh_hash=$1 AND revoked_at IS NULL AND expires_at>now()`,[sha(refresh)]);
      if(!s)throw err.unauth('الجلسة منتهية.');
      const operator=await db.one(`SELECT * FROM operators WHERE id=$1 AND state='active'`,[s.operator_id]);
      if(!operator)throw err.unauth();
      ctx.operator={...operator,session:s,sessionId:s.id};
    }else{
      const s=await db.one(`SELECT * FROM sessions WHERE refresh_hash=$1 AND revoked_at IS NULL AND expires_at>now()`,[sha(refresh)]);
      if(!s)throw err.unauth('الجلسة منتهية.');
      const user=await db.one(`SELECT * FROM users WHERE id=$1 AND active=true`,[s.user_id]);
      if(!user)throw err.unauth();
      ctx.user={...user,session:s,sessionId:s.id};ctx.tenantId=s.tenant_id||undefined;
    }
    return;
  }
  const auth=String(req.headers.authorization||'');
  if(!auth.startsWith('Bearer '))throw err.unauth();
  let payload:any;try{payload=verifyToken(auth.slice(7));}catch{throw err.unauth('التوكن غير صالح أو منتهي.');}
  if(op.scope==='operator'){
    if(payload.scope!=='operator')throw err.forbidden('توكن مشغّل مطلوب.');
    const operator=await db.one(`SELECT * FROM operators WHERE id=$1 AND state='active'`,[payload.sub]);
    if(!operator)throw err.unauth();
    ctx.operator={...operator,sessionId:payload.sessionId};
    if(op.permission&&!(OPERATOR_PERMISSIONS[operator.role]||[]).includes(op.permission))throw err.forbidden();
    return;
  }
  if(payload.scope!=='user')throw err.forbidden();
  const user=await db.one(`SELECT * FROM users WHERE id=$1 AND active=true`,[payload.sub]);
  if(!user)throw err.unauth();
  ctx.user={...user,sessionId:payload.sessionId};
  if(op.scope==='user')return;
  // tenant scope
  let tenantId=payload.tenantId;
  if(!tenantId){
    const ms=await db.query(`SELECT * FROM memberships WHERE user_id=$1 AND active=true`,[user.id]);
    if(ms.length===1)tenantId=ms[0].tenant_id;
    else throw err.forbidden('اختار نشاط الأول (switch-tenant).');
  }
  const membership=await db.one(`SELECT * FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND active=true`,[tenantId,user.id]);
  if(!membership)throw err.forbidden('مش عضو في النشاط ده.');
  const tenant=await db.one(`SELECT * FROM tenants WHERE id=$1`,[tenantId]);
  if(!tenant)throw err.notFound('النشاط غير موجود.');
  ctx.tenantId=tenantId;ctx.membership=membership;ctx.role=membership.role;
  ctx.permissions=new Set(TENANT_PERMISSIONS[membership.role]||[]);
  if(op.permission&&!ctx.permissions.has(op.permission))throw err.forbidden();
  const write=op.method.toLowerCase()!=='get';
  if(write&&tenant.status==='suspended')throw err.forbidden('النشاط موقوف مؤقتًا، البيانات محفوظة.');
  if(write){
    const sub=await currentSubscription(db,tenantId);
    const allowedWhenExpired=/^\/(billing|tickets|feedback|files)\b/.test(op.path);
    if((!sub||sub.data.state==='expired'||sub.data.end<new Date().toISOString().slice(0,10))&&!allowedWhenExpired)
      throw new ApiError(402,'SUBSCRIPTION_EXPIRED','الاشتراك منتهي، جدّد عشان تكمل كتابة. القراءة شغالة.');
  }
}
