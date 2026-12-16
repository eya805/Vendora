import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import type { Ctx, Handler } from './store.js';
import { entCreate, entGet, entList, entUpdate, audit, notify, view } from './store.js';
import { uuid, err, parseMoney, fmtMoney, mask, nowIso, sha, normalizeArabic } from '../shared/core.js';
import { seedPlatform } from '../db/seed-data.js';
import { subscriptionView, currentSubscription } from './identity.js';

const industryView=(r:any)=>r.data.industry||{id:r.id,slug:r.data.slug,name:r.data.name,summary:r.data.summary,status:r.data.status,examples:r.data.examples||[]};
const planView=(r:any)=>r.data.plan;
const requestRow=(r:any)=>({id:r.id,code:r.data.code,planName:r.data.planName,amount:r.data.amount,status:r.data.status,submittedAt:r.data.submittedAt,version:r.version,...(r.data.reason?{reason:r.data.reason}:{})});
export { requestRow, industryView, planView };

export const platformHandlers:Record<string,Handler>={
  async getPublicSite(ctx){
    await seedPlatform(ctx.db);
    const s=(await entList(ctx.db,'platform_settings',null))[0];
    const live=s?.data.liveSettings||s?.data.settings;
    return {title:live.title,supportContact:live.supportContact,...(live.announcement?{announcement:live.announcement}:{}),faq:live.faq};
  },
  async getPublicIndustries(ctx){
    await seedPlatform(ctx.db);
    const rows=await entList(ctx.db,'industry',null);
    return rows.filter((r:any)=>r.data.state==='published').map(industryView);
  },
  async getPublicIndustriesSlug(ctx){
    await seedPlatform(ctx.db);
    const rows=await entList(ctx.db,'industry',null);
    const row=rows.find((r:any)=>(r.data.industry?.slug||r.data.slug)===ctx.params.slug);
    if(!row)throw err.notFound();return industryView(row);
  },
  async getPublicPlans(ctx){
    await seedPlatform(ctx.db);
    const rows=await entList(ctx.db,'plan',null);
    return rows.filter((r:any)=>r.data.state==='published').map(planView);
  },
  async getPublicDemo(ctx){
    return {product:{id:'11000000-0000-4100-8100-000000000001',name:'أكواب ورق ٨ أونصة',unit:'باكت',available:'170',version:1,archived:false,averageCost:'25.000000',value:'4250.00'},
      purchase:{productId:'11000000-0000-4100-8100-000000000001',quantity:200,goodsTotal:'4800.00',inboundFreight:'200.00'},
      sale:{productId:'11000000-0000-4100-8100-000000000001',quantity:30,unitPrice:'29.00',deliveryCost:'90.00'}};
  },
  async postPublicLeads(ctx){
    const row=await entCreate(ctx.db,'lead',null,{...ctx.body,status:'new',duplicate:false});
    return {id:row.id,code:row.id.slice(0,8).toUpperCase()};
  },
  // files (local disk boundary)
  async postFilesUploads(ctx){
    if(ctx.body.sizeBytes>20*1024*1024)throw err.validation('الملف أكبر من ٢٠ ميجا.');
    const token=crypto.randomBytes(24).toString('hex');
    const row=await entCreate(ctx.db,'file',ctx.tenantId!,{...ctx.body,state:'pending',uploadTokenHash:sha(token),ownerId:ctx.user!.id});
    return {id:row.id,uploadUrl:`/api/v1/files/uploads/${row.id}/content?token=${token}`,expiresAt:new Date(Date.now()+900e3).toISOString()};
  },
  async postFilesIdComplete(ctx){
    const row=await entGet(ctx.db,'file',ctx.params.id,ctx.tenantId);
    if(!row.data.path||!fs.existsSync(row.data.path))throw err.validation('الملف لسه ما اترفعش.');
    const stat=fs.statSync(row.data.path);
    const head=fs.readFileSync(row.data.path).subarray(0,8);
    const isPdf=head.toString().startsWith('%PDF');const isPng=head[0]===0x89;const isJpeg=head[0]===0xff&&head[1]===0xd8;
    const mimeOk=row.data.mime==='application/pdf'?isPdf:row.data.mime==='image/png'?isPng:row.data.mime==='image/jpeg'?isJpeg:true;
    const state=stat.size===row.data.sizeBytes&&mimeOk?'ready':'rejected';
    const updated=await entUpdate(ctx.db,row,{state,actualSize:stat.size});
    return {id:updated.id,state:updated.data.state};
  },
  async getFilesId(ctx){
    const row=await entGet(ctx.db,'file',ctx.params.id,ctx.tenantId);
    return {id:row.id,state:row.data.state};
  },
  async getFilesIdDownload(ctx){
    const row=await entGet(ctx.db,'file',ctx.params.id,ctx.tenantId);
    if(row.data.state!=='ready')throw err.conflict('FILE_NOT_READY','الملف مش جاهز للتنزيل.');
    const token=crypto.randomBytes(24).toString('hex');
    await entUpdate(ctx.db,row,{downloadTokenHash:sha(token),downloadExpiresAt:new Date(Date.now()+900e3).toISOString()});
    return {url:`/api/v1/files/${row.id}/content?token=${token}`,expiresAt:new Date(Date.now()+900e3).toISOString()};
  },
  // billing
  async getBillingSubscription(ctx){
    const sub=await currentSubscription(ctx.db,ctx.tenantId!);
    if(!sub)throw err.notFound('لا يوجد اشتراك.');
    return subscriptionView(sub);
  },
  async getBillingInstructions(ctx){
    const s=(await entList(ctx.db,'platform_settings',null))[0];
    return {instructions:(s?.data.liveSettings||s?.data.settings)?.paymentInstructions||'حوّل ثم ارفع الإيصال.'};
  },
  async getBillingRequests(ctx){
    const rows=await entList(ctx.db,'billing_request',ctx.tenantId);
    return rows.reverse().map(requestRow);
  },
  async getBillingRequestsId(ctx){
    const row=await entGet(ctx.db,'billing_request',ctx.params.id,ctx.tenantId);
    return {request:requestRow(row),planId:row.data.planId,reference:row.data.reference,channel:row.data.channel,paidAt:row.data.paidAt};
  },
  async postBillingRequests(ctx){
    await seedPlatform(ctx.db);
    const plans=await entList(ctx.db,'plan',null);
    const plan=plans.find((r:any)=>r.data.plan.id===ctx.body.planId&&r.data.plan.version===ctx.body.planVersion&&r.data.state==='published');
    if(!plan)throw err.validation('الباقة أو إصدارها غير متاح.');
    const file=await entGet(ctx.db,'file',ctx.body.fileId,ctx.tenantId);
    if(file.data.purpose!=='receipt'||file.data.state!=='ready')throw err.validation('إثبات الدفع لازم يكون ملف إيصال جاهز.');
    if(parseMoney(ctx.body.amount)!==parseMoney(plan.data.plan.monthlyPrice))throw err.validation('المبلغ لا يطابق سعر الباقة.');
    const code='BILL-'+String((await entList(ctx.db,'billing_request',ctx.tenantId)).length+1).padStart(4,'0');
    const row=await entCreate(ctx.db,'billing_request',ctx.tenantId!,{...ctx.body,code,planName:plan.data.plan.name,status:'pending',submittedAt:nowIso(),matched:false,internalNotes:[]});
    await notify(ctx.db,ctx.tenantId!,'طلب الاشتراك قيد المراجعة.');
    return requestRow(row);
  },
  async postBillingRequestsIdResubmit(ctx){
    const row=await entGet(ctx.db,'billing_request',ctx.params.id,ctx.tenantId);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
    if(row.data.status!=='correction')throw err.conflict('ALREADY_REVIEWED','الطلب مش محتاج تصحيح.');
    const updated=await entUpdate(ctx.db,row,{...ctx.body.proof,status:'pending',matched:false,matchReference:undefined,submittedAt:nowIso()});
    return requestRow(updated);
  },
  // help
  async postTickets(ctx){
    const code='T-'+String((await entList(ctx.db,'ticket',ctx.tenantId)).length+1).padStart(4,'0');
    const row=await entCreate(ctx.db,'ticket',ctx.tenantId!,{code,subject:ctx.body.subject,status:'open',priority:'normal',createdAt:nowIso()});
    await entCreate(ctx.db,'ticket_message',ctx.tenantId!,{ticketId:row.id,at:nowIso(),author:ctx.user!.name,text:ctx.body.text,visibility:'customer'});
    return ticketView(row);
  },
  async getTickets(ctx){
    const rows=await entList(ctx.db,'ticket',ctx.tenantId);
    return rows.reverse().map(ticketView);
  },
  async getTicketsIdMessages(ctx){
    await entGet(ctx.db,'ticket',ctx.params.id,ctx.tenantId);
    const rows=await entList(ctx.db,'ticket_message',ctx.tenantId);
    return rows.filter((r:any)=>r.data.ticketId===ctx.params.id&&r.data.visibility==='customer')
      .map((r:any)=>({id:r.id,at:r.data.at,author:r.data.author,text:r.data.text}));
  },
  async postTicketsIdMessages(ctx){
    await entGet(ctx.db,'ticket',ctx.params.id,ctx.tenantId);
    const row=await entCreate(ctx.db,'ticket_message',ctx.tenantId!,{ticketId:ctx.params.id,at:nowIso(),author:ctx.user!.name,text:ctx.body.text,visibility:'customer'});
    return {id:row.id,at:row.data.at,author:row.data.author,text:row.data.text};
  },
  async postFeedback(ctx){
    const tenant=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.tenantId]);
    const row=await entCreate(ctx.db,'feedback',ctx.tenantId!,{...ctx.body,status:'received',industrySlug:tenant!.industry_slug});
    return {id:row.id,title:row.data.title,status:row.data.status};
  },
  async getFeedback(ctx){
    const rows=await entList(ctx.db,'feedback',ctx.tenantId);
    return rows.reverse().map((r:any)=>({id:r.id,title:r.data.title,status:r.data.status}));
  },
  // import/export
  async postImportsPreview(ctx){
    const file=await entGet(ctx.db,'file',ctx.body.fileId,ctx.tenantId);
    if(file.data.state!=='ready'||!file.data.path)throw err.validation('ملف الاستيراد مش جاهز.');
    const text=fs.readFileSync(file.data.path,'utf8');
    const parsed=parseImport(text,ctx.body.entity);
    const row=await entCreate(ctx.db,'import',ctx.tenantId!,{fileId:ctx.body.fileId,entity:ctx.body.entity,rows:parsed.rows,validRows:parsed.rows.length,invalidRows:parsed.issues.length,issues:parsed.issues});
    return {id:row.id,validRows:parsed.rows.length,invalidRows:parsed.issues.length,issues:parsed.issues,version:row.version};
  },
  async postImportsIdCommit(ctx){
    const row=await entGet(ctx.db,'import',ctx.params.id,ctx.tenantId);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المعاينة اتغيرت.');
    const job=await entCreate(ctx.db,'job',ctx.tenantId!,{kind:'import',state:'running'});
    let imported=0;
    try{
      for(const r of row.data.rows){
        if(row.data.entity==='products'){
          const exists=await ctx.db.one(`SELECT id FROM products WHERE tenant_id=$1 AND normalized_name=$2 AND unit=$3`,[ctx.tenantId,normalizeArabic(r.name),r.unit]);
          if(!exists){const id=uuid();await ctx.db.query(`INSERT INTO products(id,tenant_id,name,normalized_name,unit) VALUES($1,$2,$3,$4,$5)`,[id,ctx.tenantId,r.name,normalizeArabic(r.name),r.unit]);
            const {ensureWarehouse}=await import('./store.js');const wh=await ensureWarehouse(ctx.db,ctx.tenantId!);
            await ctx.db.query(`INSERT INTO inventory_balances(tenant_id,product_id,warehouse_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[ctx.tenantId,id,wh]);imported++;}
        }else{
          await entCreate(ctx.db,'party',ctx.tenantId!,{name:r.name,phone:r.phone,customer:r.customer!=='false',supplier:r.supplier==='true'});imported++;
        }
      }
      await entUpdate(ctx.db,job,{state:'done',message:`تم استيراد ${imported} صف.`});
    }catch(e:any){await entUpdate(ctx.db,job,{state:'failed',message:e.message});}
    const updated=await entGet(ctx.db,'job',job.id,ctx.tenantId);
    return jobView(updated);
  },
  async postExports(ctx){
    const job=await entCreate(ctx.db,'job',ctx.tenantId!,{kind:'export',state:'running',report:ctx.body.report});
    try{
      let csv='';
      if(ctx.body.report==='products'){
        const rows=await ctx.db.query(`SELECT p.name,p.unit,COALESCE(b.qty_milli,0) qty FROM products p LEFT JOIN inventory_balances b ON b.product_id=p.id WHERE p.tenant_id=$1`,[ctx.tenantId]);
        csv='name,unit,available\n'+rows.map((r:any)=>`${csvCell(r.name)},${csvCell(r.unit)},${Number(r.qty)/1000}`).join('\n');
      }else if(ctx.body.report==='parties'){
        const rows=await entList(ctx.db,'party',ctx.tenantId);
        csv='name,phone,customer,supplier\n'+rows.map((r:any)=>[r.data.name,r.data.phone||'',r.data.customer,r.data.supplier].map(csvCell).join(',')).join('\n');
      }else if(ctx.body.report==='movements'){
        const rows=await ctx.db.query(`SELECT * FROM stock_movements WHERE tenant_id=$1 ORDER BY created_at`,[ctx.tenantId]);
        csv='at,productId,type,quantityDelta\n'+rows.map((r:any)=>[new Date(r.created_at).toISOString(),r.product_id,r.type,Number(r.qty_delta_milli)/1000].join(',')).join('\n');
      }else{
        csv='report,note\nprofit,"استخدم GET /reports/profit للأرقام التفصيلية"';
      }
      const dir=process.env.UPLOAD_DIR||'./uploads';fs.mkdirSync(dir,{recursive:true});
      const filePath=path.join(dir,`export-${job.id}.csv`);fs.writeFileSync(filePath,'\ufeff'+csv);
      const file=await entCreate(ctx.db,'file',ctx.tenantId!,{purpose:'export',fileName:`export-${ctx.body.report}.csv`,mime:'text/csv',sizeBytes:fs.statSync(filePath).size,state:'ready',path:filePath});
      await entUpdate(ctx.db,job,{state:'done',outputFileId:file.id});
    }catch(e:any){await entUpdate(ctx.db,job,{state:'failed',message:e.message});}
    return jobView(await entGet(ctx.db,'job',job.id,ctx.tenantId));
  },
  async getJobsId(ctx){return jobView(await entGet(ctx.db,'job',ctx.params.id,ctx.tenantId));},
};
export const ticketView=(r:any)=>({id:r.id,code:r.data.code,subject:r.data.subject,status:r.data.status,version:r.version,createdAt:r.data.createdAt});
export const jobView=(r:any)=>({id:r.id,state:r.data.state,...(r.data.outputFileId?{outputFileId:r.data.outputFileId}:{}),...(r.data.message?{message:r.data.message}:{})});
const csvCell=(v:any)=>{const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
function parseImport(text:string,entity:string){
  const issues:any[]=[];const rows:any[]=[];
  const trimmed=text.trim();
  if(trimmed.startsWith('[')||trimmed.startsWith('{')){
    try{const arr=JSON.parse(trimmed);const list=Array.isArray(arr)?arr:[arr];
      list.forEach((r:any,i:number)=>{if(entity==='products'&&(!r.name||!r.unit))issues.push({field:`rows.${i}`,message:'الاسم والوحدة مطلوبان.'});else if(entity==='parties'&&!r.name)issues.push({field:`rows.${i}`,message:'الاسم مطلوب.'});else rows.push(r);});
      return {rows,issues};
    }catch{issues.push({field:'file',message:'JSON غير صالح.'});return {rows,issues};}
  }
  const lines=trimmed.split(/\r?\n/).filter(Boolean);
  if(lines.length<2){issues.push({field:'file',message:'الملف فاضي أو بدون صفوف. Excel الثنائي (.xlsx) غير مدعوم في هذه النسخة؛ صدّر CSV.'});return {rows,issues};}
  const headers=lines[0].split(',').map(h=>h.trim());
  lines.slice(1).forEach((line,i)=>{
    const cells=line.split(',').map(c=>c.trim());const r:any={};headers.forEach((h,j)=>r[h]=cells[j]);
    if(entity==='products'&&(!r.name||!r.unit))issues.push({field:`rows.${i+2}`,message:'الاسم والوحدة مطلوبان.'});
    else if(entity==='parties'&&!r.name)issues.push({field:`rows.${i+2}`,message:'الاسم مطلوب.'});
    else rows.push(r);
  });
  return {rows,issues};
}
