import crypto from 'node:crypto';
import type { Ctx, Handler } from './store.js';
import { entCreate, entGet, entList, entUpdate, audit, auditView, notify } from './store.js';
import { uuid, err, hashPassword, verifyPassword, sha, mask, fmtMoney, parseMoney, nowIso, dateOnly, addMonths, signToken } from '../shared/core.js';
import { OPERATOR_PERMISSIONS } from '../shared/permissions.js';
import { issueOperatorSession, subscriptionView, currentSubscription } from './identity.js';
import { requestRow, industryView, planView, ticketView } from './platform.js';
import { seedPlatform } from '../db/seed-data.js';

async function challenge(ctx:Ctx,operator:any,purpose='login'){
  const code=process.env.OPERATOR_DEMO_OTP||String(crypto.randomInt(100000,999999));
  const row=await entCreate(ctx.db,'operator_challenge',null,{operatorId:operator.id,codeHash:sha(code),purpose,expiresAt:new Date(Date.now()+600e3).toISOString(),used:false});
  if(process.env.NODE_ENV!=='production')console.log(`[dev] operator ${purpose} code for ${operator.email}: ${code}`);
  return {challengeId:row.id,expiresAt:row.data.expiresAt,maskedDestination:mask(operator.email)};
}
async function verifyChallenge(ctx:Ctx,purpose?:string){
  const rows=await entList(ctx.db,'operator_challenge',null);
  const row=rows.find((r:any)=>r.id===ctx.body.challengeId&&!r.data.used&&new Date(r.data.expiresAt)>new Date()&&(!purpose||r.data.purpose===purpose));
  if(!row||row.data.codeHash!==sha(String(ctx.body.code)))throw err.unauth('كود التحقق غير صحيح أو منتهي.');
  await entUpdate(ctx.db,row,{used:true});
  const op=await ctx.db.one(`SELECT * FROM operators WHERE id=$1 AND state='active'`,[row.data.operatorId]);
  if(!op)throw err.unauth();
  return op;
}
const orgView=async(ctx:Ctx,t:any)=>{
  const owner=await ctx.db.one(`SELECT u.identifier FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.role='owner' AND m.active=true LIMIT 1`,[t!.id]);
  const sub=await currentSubscription(ctx.db,t!.id);
  return {id:t!.id,code:t!.id.slice(0,8).toUpperCase(),name:t!.name,industrySlug:t!.industry_slug,ownerMasked:mask(owner?.identifier),status:t!.status,version:t!.version,...(sub?{subscription:subscriptionView(sub)}:{})};
};
const operatorView=(o:any)=>({id:o.id,name:o.name,role:o.role,state:o.state,version:o.version,...(o.last_access_at?{lastAccess:new Date(o.last_access_at).toISOString()}:{})});
async function reviewView(ctx:Ctx,row:any){
  const tenant=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[row.tenant_id]);
  const dup=(await entList(ctx.db,'billing_request',undefined)).some((r:any)=>r.id!==row.id&&r.data.reference===row.data.reference&&r.data.channel===row.data.channel);
  return {row:{request:requestRow(row),tenantId:row.tenant_id,businessName:tenant?.name||'',channel:row.data.channel,...(row.data.reviewerId?{reviewerId:row.data.reviewerId}:{}),duplicate:dup},
    maskedReference:mask(row.data.reference),paidAt:row.data.paidAt,expected:row.data.amount,matched:!!row.data.matched,
    ...(row.data.start?{start:row.data.start}:{}),...(row.data.end?{end:row.data.end}:{}),
    internalNotes:row.data.internalNotes||[],...(row.data.matchReference?{matchReference:row.data.matchReference}:{})};
}
async function allBilling(ctx:Ctx){return entList(ctx.db,'billing_request',undefined);}

export const adminHandlers:Record<string,Handler>={
  async postAdminAuthLogin(ctx){
    await seedPlatform(ctx.db);
    const op=await ctx.db.one(`SELECT * FROM operators WHERE email=$1 AND state='active'`,[ctx.body.email]);
    if(!op||!verifyPassword(ctx.body.password,op!.password_hash))throw err.unauth('بيانات الدخول غير صحيحة.');
    return challenge(ctx,op,'login');
  },
  async postAdminAuthVerify(ctx){
    const op=await verifyChallenge(ctx,'login');
    await ctx.db.query(`UPDATE operators SET last_access_at=now() WHERE id=$1`,[op!.id]);
    return issueOperatorSession(ctx,op);
  },
  async postAdminAuthRecovery(ctx){
    const op=await ctx.db.one(`SELECT * FROM operators WHERE email=$1`,[ctx.body.identifier]);
    if(op){const token=crypto.randomBytes(24).toString('hex');
      await entCreate(ctx.db,'operator_reset',null,{operatorId:op!.id,tokenHash:sha(token),expiresAt:new Date(Date.now()+3600e3).toISOString(),used:false});
      if(process.env.NODE_ENV!=='production')console.log(`[dev] operator reset token: ${token}`);}
    return {ok:true};
  },
  async postAdminAuthReset(ctx){
    const rows=await entList(ctx.db,'operator_reset',null);
    const row=rows.find((r:any)=>r.data.tokenHash===sha(ctx.body.token)&&!r.data.used&&new Date(r.data.expiresAt)>new Date());
    if(!row)throw err.validation('رابط الاستعادة غير صالح.');
    await ctx.db.query(`UPDATE operators SET password_hash=$2 WHERE id=$1`,[row.data.operatorId,hashPassword(ctx.body.password)]);
    await ctx.db.query(`UPDATE operator_sessions SET revoked_at=now() WHERE operator_id=$1`,[row.data.operatorId]);
    await entUpdate(ctx.db,row,{used:true});return {ok:true};
  },
  async postAdminAuthAccept(ctx){
    const rows=await entList(ctx.db,'operator_invite',null);
    const row=rows.find((r:any)=>r.data.tokenHash===sha(ctx.body.token)&&r.data.status==='pending');
    if(!row)throw err.validation('الدعوة غير صالحة.');
    const op=await ctx.db.one(`SELECT * FROM operators WHERE id=$1`,[row.data.operatorId]);
    await ctx.db.query(`UPDATE operators SET name=$2,password_hash=$3,state='active',version=version+1 WHERE id=$1`,[op!.id,ctx.body.name,hashPassword(ctx.body.password)]);
    await entUpdate(ctx.db,row,{status:'accepted'});
    return challenge(ctx,{...op,email:op!.email},'login');
  },
  async postAdminAuthRefresh(ctx){
    await ctx.db.query(`UPDATE operator_sessions SET revoked_at=now() WHERE id=$1`,[ctx.operator.session.id]);
    return issueOperatorSession(ctx,ctx.operator);
  },
  async postAdminAuthLogout(ctx){
    await ctx.db.query(`UPDATE operator_sessions SET revoked_at=now() WHERE id=$1`,[ctx.operator.session.id]);
    const {cookie}=await import('./identity.js');
    ctx.setCookies.push(cookie('operator_refresh','','/api/v1/admin/auth',true,0),cookie('operator_csrf','','/',false,0));
    return {ok:true};
  },
  async postAdminAuthStepUp(ctx){return challenge(ctx,ctx.operator,'step-up');},
  async postAdminAuthStepUpVerify(ctx){
    const op=await verifyChallenge(ctx,'step-up');
    if(op!.id!==ctx.operator.id)throw err.forbidden();
    const {token,expiresAt}=signToken({sub:op!.id,scope:'step-up'},600);
    return {verificationToken:token,expiresAt};
  },
  async getAdminOverview(ctx){
    const tenants=await ctx.db.query(`SELECT * FROM tenants`);
    const subs=await entList(ctx.db,'subscription',undefined);
    const requests=await allBilling(ctx);
    const tickets=await entList(ctx.db,'ticket',undefined);
    const queue=requests.filter((r:any)=>r.data.status==='pending').slice(0,10).map((r:any)=>({label:r.data.code,value:1}));
    return {activePaid:subs.filter((s:any)=>s.data.state==='active').length,trials:subs.filter((s:any)=>s.data.state==='trial').length,
      pending:requests.filter((r:any)=>r.data.status==='pending').length,
      expiring:subs.filter((s:any)=>s.data.end<=addMonths(dateOnly(),1)).length,
      openTickets:tickets.filter((t:any)=>t.data.status!=='resolved').length,queue};
  },
  async getAdminBusinesses(ctx){
    let rows=await ctx.db.query(`SELECT * FROM tenants ORDER BY created_at DESC`);
    if(ctx.query.search)rows=rows.filter((t:any)=>t!.name.includes(ctx.query.search));
    if(ctx.query.industrySlug)rows=rows.filter((t:any)=>t!.industry_slug===ctx.query.industrySlug);
    if(ctx.query.status)rows=rows.filter((t:any)=>t!.status===ctx.query.status);
    const out=await Promise.all(rows.map((t:any)=>orgView(ctx,t)));
    return ctx.query.subscriptionState?out.filter((o:any)=>o.subscription?.state===ctx.query.subscriptionState):out;
  },
  async getAdminBusinessesId(ctx){
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.params.id]);if(!t)throw err.notFound();
    return orgView(ctx,t);
  },
  async getAdminBusinessesIdMembers(ctx){
    const rows=await ctx.db.query(`SELECT m.*,u.identifier FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 ORDER BY m.created_at`,[ctx.params.id]);
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.params.id]);
    return rows.map((m:any)=>({membership:{id:m.id,tenantId:m.tenant_id,businessName:t?.name||'',role:m.role,active:m.active,version:m.version},userId:m.user_id,contactMasked:mask(m.identifier)}));
  },
  async postAdminBusinessesIdSuspend(ctx){return setTenantStatus(ctx,'suspended');},
  async postAdminBusinessesIdRestore(ctx){return setTenantStatus(ctx,'active');},
  async getAdminUsers(ctx){
    let rows=await ctx.db.query(`SELECT * FROM users ORDER BY created_at DESC`);
    if(ctx.query.search)rows=rows.filter((u:any)=>u.identifier.includes(ctx.query.search)||u.name.includes(ctx.query.search));
    if(ctx.query.active!==undefined)rows=rows.filter((u:any)=>String(u.active)===String(ctx.query.active));
    return Promise.all(rows.map((u:any)=>userSummary(ctx,u)));
  },
  async getAdminUsersId(ctx){
    const u=await ctx.db.one(`SELECT * FROM users WHERE id=$1`,[ctx.params.id]);if(!u)throw err.notFound();
    return userSummary(ctx,u);
  },
  async postAdminUsersIdRevokeSessions(ctx){
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`,[ctx.params.id]);
    await audit(ctx.db,null,ctx.operator.id,'user.revoke-sessions',ctx.params.id,'ok',ctx.body.reason);
    return {ok:true};
  },
  async postAdminMembershipsIdRevoke(ctx){
    const m=await ctx.db.one(`SELECT m.*,t.name AS business_name FROM memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.id=$1`,[ctx.params.id]);
    if(!m)throw err.notFound();if(m.version!==ctx.body.version)throw err.conflict('STALE_VERSION','العضوية اتغيرت.');
    const rows=await ctx.db.query(`UPDATE memberships SET active=false,version=version+1 WHERE id=$1 RETURNING *`,[m.id]);
    return {id:m.id,tenantId:m.tenant_id,businessName:m.business_name,role:m.role,active:false,version:rows[0].version};
  },
  async getAdminSubscriptions(ctx){
    let rows=await entList(ctx.db,'subscription',undefined);
    if(ctx.query.tenantId)rows=rows.filter((r:any)=>r.tenant_id===ctx.query.tenantId);
    if(ctx.query.state)rows=rows.filter((r:any)=>r.data.state===ctx.query.state);
    if(ctx.query.planId)rows=rows.filter((r:any)=>r.data.planId===ctx.query.planId);
    return rows.reverse().map(subscriptionView);
  },
  async postAdminSubscriptionsIdExtendTrial(ctx){
    const row=await entGet(ctx.db,'subscription',ctx.params.id,undefined);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الاشتراك اتغير.');
    const updated=await entUpdate(ctx.db,row,{end:ctx.body.end,state:'trial'},'trial');
    await audit(ctx.db,row.tenant_id,ctx.operator.id,'subscription.extend-trial',row.id,'ok',ctx.body.reason);
    return subscriptionView(updated);
  },
  async getAdminPayments(ctx){
    let rows=await allBilling(ctx);
    if(ctx.query.status)rows=rows.filter((r:any)=>r.data.status===ctx.query.status);
    if(ctx.query.tenantId)rows=rows.filter((r:any)=>r.tenant_id===ctx.query.tenantId);
    if(ctx.query.channel)rows=rows.filter((r:any)=>r.data.channel===ctx.query.channel);
    if(ctx.query.reviewerId)rows=rows.filter((r:any)=>r.data.reviewerId===ctx.query.reviewerId);
    const views=await Promise.all(rows.map(async(r:any)=>(await reviewView(ctx,r)).row));
    return ctx.query.order==='oldest'?views:views.reverse();
  },
  async getAdminPaymentsId(ctx){return reviewView(ctx,await entGet(ctx.db,'billing_request',ctx.params.id,undefined));},
  async getAdminPaymentsIdProof(ctx){
    const row=await entGet(ctx.db,'billing_request',ctx.params.id,undefined);
    const file=await entGet(ctx.db,'file',row.data.fileId,row.tenant_id);
    const token=crypto.randomBytes(24).toString('hex');
    await entUpdate(ctx.db,file,{downloadTokenHash:sha(token),downloadExpiresAt:new Date(Date.now()+900e3).toISOString()});
    return {url:`/api/v1/files/${file.id}/content?token=${token}`,expiresAt:new Date(Date.now()+900e3).toISOString()};
  },
  async postAdminPaymentsIdAssign(ctx){
    const row=await entGet(ctx.db,'billing_request',ctx.params.id,undefined);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
    const updated=await entUpdate(ctx.db,row,{reviewerId:ctx.body.reviewerId});
    return reviewView(ctx,updated);
  },
  async postAdminPaymentsIdMatch(ctx){
    const row=await entGet(ctx.db,'billing_request',ctx.params.id,undefined);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
    if(row.data.status!=='pending')throw err.conflict('ALREADY_REVIEWED','الطلب اتحسم.');
    if(parseMoney(ctx.body.amount)!==parseMoney(row.data.amount))throw err.validation('المبلغ المطابق لا يساوي مبلغ الطلب.');
    const dup=(await allBilling(ctx)).some((r:any)=>r.id!==row.id&&r.data.matchReference===ctx.body.receivingEntryRef&&r.data.status==='approved');
    if(dup)throw err.conflict('DUPLICATE_REFERENCE','مرجع القيد مستخدم في طلب معتمد.');
    const sub=await currentSubscription(ctx.db,row.tenant_id);
    const today=dateOnly();
    const start=sub&&sub.data.end>today?sub.data.end:today;
    const end=addMonths(start,1);
    const updated=await entUpdate(ctx.db,row,{matched:true,matchReference:ctx.body.receivingEntryRef,receivedAt:ctx.body.receivedAt,start,end});
    return reviewView(ctx,updated);
  },
  async postAdminPaymentsIdApprove(ctx){
    return ctx.db.tx(async(db)=>{
      const row=await entGet(db,'billing_request',ctx.params.id,undefined);
      if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
      if(row.data.status!=='pending'||!row.data.matched)throw err.conflict('ALREADY_REVIEWED','لازم مطابقة الأول.');
      if(row.data.start!==ctx.body.expectedStart||row.data.end!==ctx.body.expectedEnd)throw err.conflict('STALE_VERSION','الفترة اتغيرت، راجع من جديد.');
      const updated=await entUpdate(db,row,{status:'approved'},'approved');
      const sub=await entCreate(db,'subscription',row.tenant_id,{tenantId:row.tenant_id,planId:row.data.planId,planVersion:row.data.planVersion,state:'active',start:row.data.start,end:row.data.end,billingRequestId:row.id},'active');
      const auditId=await audit(db,row.tenant_id,ctx.operator.id,'billing.approve',row.id);
      await notify(db,row.tenant_id,'تم تفعيل اشتراكك.');
      return {request:requestRow(updated),subscription:subscriptionView(sub),auditId};
    });
  },
  async postAdminPaymentsIdRequestCorrection(ctx){return decideBilling(ctx,'correction');},
  async postAdminPaymentsIdReject(ctx){return decideBilling(ctx,'rejected');},
  async postAdminPaymentsIdRefunds(ctx){
    const row=await entGet(ctx.db,'billing_request',ctx.params.id,undefined);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
    if(row.data.status!=='approved')throw err.conflict('ALREADY_REVIEWED','الرد على طلب معتمد فقط.');
    const refunds=await entList(ctx.db,'finance_refund',row.tenant_id);
    const already=refunds.filter((r:any)=>r.data.billingRequestId===row.id).reduce((s:bigint,r:any)=>s+parseMoney(r.data.amount),0n);
    if(already+parseMoney(ctx.body.amount)>parseMoney(row.data.amount))throw err.validation('مجموع الردود أكبر من التحويل.');
    const refund=await entCreate(ctx.db,'finance_refund',row.tenant_id,{billingRequestId:row.id,amount:ctx.body.amount,reference:ctx.body.reference,reason:ctx.body.reason,at:nowIso()});
    await audit(ctx.db,row.tenant_id,ctx.operator.id,'billing.refund',row.id,'ok',ctx.body.reason);
    return {id:refund.id,amount:ctx.body.amount,at:refund.data.at};
  },
  async getAdminPlans(ctx){
    await seedPlatform(ctx.db);
    const rows=await entList(ctx.db,'plan',null);
    return rows.map(planAdminView);
  },
  async postAdminPlans(ctx){
    const row=await entCreate(ctx.db,'plan',null,{plan:{id:uuid(),version:1,...ctx.body},state:'draft',affectedCount:0});
    return planAdminView(row);
  },
  async putAdminPlansId(ctx){
    const row=await findPlan(ctx,ctx.params.id);
    if(row.data.plan.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الباقة اتغيرت.');
    if(row.data.state==='published')throw err.conflict('ALREADY_REVIEWED','اعمل نسخة جديدة للسعر المنشور.');
    const updated=await entUpdate(ctx.db,row,{plan:{...row.data.plan,...ctx.body.draft,version:row.data.plan.version+1}});
    return planAdminView(updated);
  },
  async postAdminPlansIdNewVersion(ctx){
    const row=await findPlan(ctx,ctx.params.id);
    const created=await entCreate(ctx.db,'plan',null,{plan:{id:row.data.plan.id,version:row.data.plan.version+1,...ctx.body.draft},state:'draft',affectedCount:0});
    return planAdminView(created);
  },
  async postAdminPlansIdPublish(ctx){
    const row=await findPlan(ctx,ctx.params.id);
    if(row.data.plan.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الباقة اتغيرت.');
    const updated=await entUpdate(ctx.db,row,{state:'published',publish:ctx.body},'published');
    await audit(ctx.db,null,ctx.operator.id,'plan.publish',row.id,'ok',ctx.body.reason);
    return planAdminView(updated);
  },
  async postAdminPlansIdArchive(ctx){
    const row=await findPlan(ctx,ctx.params.id);
    if(row.data.plan.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الباقة اتغيرت.');
    const updated=await entUpdate(ctx.db,row,{state:'archived'},'archived');
    return planAdminView(updated);
  },
  async getAdminLeads(ctx){
    let rows=await entList(ctx.db,'lead',null);
    if(ctx.query.status)rows=rows.filter((r:any)=>r.data.status===ctx.query.status);
    if(ctx.query.source)rows=rows.filter((r:any)=>r.data.source===ctx.query.source);
    if(ctx.query.industrySlug)rows=rows.filter((r:any)=>r.data.industrySlug===ctx.query.industrySlug);
    return rows.reverse().map(leadView);
  },
  async patchAdminLeadsId(ctx){
    const row=await entGet(ctx.db,'lead',ctx.params.id,null);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
    const updated=await entUpdate(ctx.db,row,{status:ctx.body.status,assignedTo:ctx.body.assignedTo,followUpAt:ctx.body.followUpAt,optOut:ctx.body.optOut,note:ctx.body.note});
    return leadView(updated);
  },
  async getAdminLeadsIdContact(ctx){
    const row=await entGet(ctx.db,'lead',ctx.params.id,null);
    if(!row.data.consent||row.data.optOut)throw err.forbidden('مفيش موافقة تواصل.');
    return {contact:row.data.contact,consent:true};
  },
  async getAdminIndustries(ctx){
    await seedPlatform(ctx.db);
    const rows=await entList(ctx.db,'industry',null);
    return Promise.all(rows.map((r:any)=>sectorView(ctx,r)));
  },
  async postAdminIndustries(ctx){
    const row=await entCreate(ctx.db,'industry',null,{...ctx.body,industry:{id:uuid(),slug:ctx.body.slug,name:ctx.body.name,summary:ctx.body.summary,status:ctx.body.status,examples:ctx.body.examples},
      profile:{slug:ctx.body.slug,name:ctx.body.name,description:ctx.body.summary,units:ctx.body.units,fields:ctx.body.fields,widgets:ctx.body.widgets,features:ctx.body.features},state:'draft',trialCount:0,interestedCount:0});
    return sectorView(ctx,row);
  },
  async putAdminIndustriesId(ctx){
    const row=await entGet(ctx.db,'industry',ctx.params.id,null);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','القطاع اتغير.');
    const c=ctx.body.changes;
    const updated=await entUpdate(ctx.db,row,{...c,industry:{id:row.data.industry?.id||row.id,slug:c.slug,name:c.name,summary:c.summary,status:c.status,examples:c.examples},
      profile:{slug:c.slug,name:c.name,description:c.summary,units:c.units,fields:c.fields,widgets:c.widgets,features:c.features}});
    return sectorView(ctx,updated);
  },
  async postAdminIndustriesIdPublish(ctx){
    const row=await entGet(ctx.db,'industry',ctx.params.id,null);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','القطاع اتغير.');
    const updated=await entUpdate(ctx.db,row,{state:'published'},'published');
    return sectorView(ctx,updated);
  },
  async getAdminFeedback(ctx){
    const groups=await feedbackGroups(ctx);
    return ctx.query.status?groups.filter((g:any)=>g.status===ctx.query.status):groups;
  },
  async postAdminFeedbackIdMerge(ctx){
    const row=await entGet(ctx.db,'feedback_group',ctx.params.id,null).catch(async()=>null);
    const source=row||(await entList(ctx.db,'feedback',undefined)).find((r:any)=>r.id===ctx.params.id);
    if(!source)throw err.notFound();
    const target=await entGet(ctx.db,'feedback_group',ctx.body.targetId,null);
    await entUpdate(ctx.db,source,{status:'closed',mergedInto:ctx.body.targetId});
    return feedbackGroupView(target);
  },
  async patchAdminFeedbackId(ctx){
    let row=await entGet(ctx.db,'feedback_group',ctx.params.id,null).catch(()=>null);
    if(!row){
      const fb=(await entList(ctx.db,'feedback',undefined)).find((r:any)=>r.id===ctx.params.id);
      if(!fb)throw err.notFound();
      row=await entCreate(ctx.db,'feedback_group',null,{title:fb.data.title,status:ctx.body.status,publicDraft:ctx.body.publicDraft,feedbackIds:[fb.id]},undefined,fb.id);
      return feedbackGroupView(row);
    }
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
    return feedbackGroupView(await entUpdate(ctx.db,row,{status:ctx.body.status,publicDraft:ctx.body.publicDraft}));
  },
  async postAdminFeedbackIdPublish(ctx){
    const row=await entGet(ctx.db,'feedback_group',ctx.params.id,null);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
    const updated=await entUpdate(ctx.db,row,{publishedAt:nowIso()});
    return feedbackGroupView(updated);
  },
  async getAdminTickets(ctx){
    let rows=await entList(ctx.db,'ticket',undefined);
    if(ctx.query.tenantId)rows=rows.filter((r:any)=>r.tenant_id===ctx.query.tenantId);
    if(ctx.query.status)rows=rows.filter((r:any)=>r.data.status===ctx.query.status);
    if(ctx.query.priority)rows=rows.filter((r:any)=>r.data.priority===ctx.query.priority);
    return rows.reverse().map(caseView);
  },
  async getAdminTicketsId(ctx){
    const rows=await entList(ctx.db,'ticket',undefined);
    const row=rows.find((r:any)=>r.id===ctx.params.id);if(!row)throw err.notFound();
    return caseView(row);
  },
  async patchAdminTicketsId(ctx){
    const rows=await entList(ctx.db,'ticket',undefined);
    const row=rows.find((r:any)=>r.id===ctx.params.id);if(!row)throw err.notFound();
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','التذكرة اتغيرت.');
    const updated=await entUpdate(ctx.db,row,{priority:ctx.body.priority,status:ctx.body.status,assigneeId:ctx.body.assigneeId});
    return caseView(updated);
  },
  async getAdminTicketsIdMessages(ctx){
    const rows=await entList(ctx.db,'ticket_message',undefined);
    return rows.filter((r:any)=>r.data.ticketId===ctx.params.id)
      .map((r:any)=>({message:{id:r.id,at:r.data.at,author:r.data.author,text:r.data.text},visibility:r.data.visibility}));
  },
  async postAdminTicketsIdMessages(ctx){
    const tickets=await entList(ctx.db,'ticket',undefined);
    const ticket=tickets.find((r:any)=>r.id===ctx.params.id);if(!ticket)throw err.notFound();
    const row=await entCreate(ctx.db,'ticket_message',ticket.tenant_id,{ticketId:ticket.id,at:nowIso(),author:ctx.operator.name,text:ctx.body.text,visibility:ctx.body.visibility});
    if(ctx.body.visibility==='customer')await notify(ctx.db,ticket.tenant_id,'رد جديد على تذكرة الدعم.');
    return {message:{id:row.id,at:row.data.at,author:row.data.author,text:row.data.text},visibility:row.data.visibility};
  },
  async getAdminAnalytics(ctx){
    const from=new Date(ctx.query.from),to=new Date(new Date(ctx.query.to).getTime()+86400e3);
    const requests=(await allBilling(ctx)).filter((r:any)=>r.data.status==='approved'&&new Date(r.data.submittedAt)>=from&&new Date(r.data.submittedAt)<to);
    const collections=requests.reduce((s:bigint,r:any)=>s+parseMoney(r.data.amount),0n);
    const refunds=(await entList(ctx.db,'finance_refund',undefined)).filter((r:any)=>new Date(r.data.at)>=from&&new Date(r.data.at)<to)
      .reduce((s:bigint,r:any)=>s+parseMoney(r.data.amount),0n);
    const subs=await entList(ctx.db,'subscription',undefined);
    const plans=await entList(ctx.db,'plan',null);
    let mrr=0n;for(const s of subs.filter((x:any)=>x.data.state==='active')){const p=plans.find((r:any)=>r.data.plan.id===s.data.planId);if(p)mrr+=parseMoney(p.data.plan.monthlyPrice);}
    const trials=subs.filter((s:any)=>new Date(s.created_at)>=from&&new Date(s.created_at)<to);
    const paidTrials=trials.filter((s:any)=>subs.some((x:any)=>x.tenant_id===s.tenant_id&&x.data.state==='active')).length;
    const seriesMap=new Map<string,{collections:bigint,refunds:bigint}>();
    for(const r of requests){const d=String(r.data.submittedAt).slice(0,10);const cur=seriesMap.get(d)||{collections:0n,refunds:0n};cur.collections+=parseMoney(r.data.amount);seriesMap.set(d,cur);}
    return {collections:fmtMoney(collections),refunds:fmtMoney(refunds),net:fmtMoney(collections-refunds),mrr:fmtMoney(mrr),
      startedTrials:trials.length,paidTrials,conversion:trials.length?paidTrials/trials.length:null,
      renewals:requests.length,cancellations:subs.filter((s:any)=>s.data.state==='cancelled').length,
      series:[...seriesMap.entries()].map(([date,v])=>({date,collections:fmtMoney(v.collections),refunds:fmtMoney(v.refunds)})),
      byIndustry:[]};
  },
  async getAdminFeatures(ctx){
    const rows=await entList(ctx.db,'feature_flag',null);
    return rows.map(flagView);
  },
  async postAdminFeatures(ctx){
    const row=await entCreate(ctx.db,'feature_flag',null,{draft:ctx.body,state:'draft',eligible:0,history:[]});
    return flagView(row);
  },
  async putAdminFeaturesId(ctx){
    const row=await entGet(ctx.db,'feature_flag',ctx.params.id,null);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الميزة اتغيرت.');
    const tenants=await ctx.db.query(`SELECT count(*)::int c FROM tenants`);
    const updated=await entUpdate(ctx.db,row,{draft:ctx.body.changes,eligible:ctx.body.changes.audience==='tenant'?1:tenants[0].c,history:[...(row.data.history||[]),row.data.draft]});
    return flagView(updated);
  },
  async postAdminFeaturesIdPublish(ctx){
    const row=await entGet(ctx.db,'feature_flag',ctx.params.id,null);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الميزة اتغيرت.');
    return flagView(await entUpdate(ctx.db,row,{state:'live'},'live'));
  },
  async postAdminFeaturesIdRollback(ctx){
    const row=await entGet(ctx.db,'feature_flag',ctx.params.id,null);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الميزة اتغيرت.');
    const history=row.data.history||[];const prev=history[history.length-1];
    return flagView(await entUpdate(ctx.db,row,{state:'reverted',...(prev?{draft:prev}:{})},'reverted'));
  },
  async getAdminTeam(ctx){
    const rows=await ctx.db.query(`SELECT * FROM operators ORDER BY created_at`);
    return rows.map(operatorView);
  },
  async getAdminTeamPermissions(ctx){
    return Object.entries(OPERATOR_PERMISSIONS).map(([role,grants])=>({role,grants}));
  },
  async postAdminTeamInvitations(ctx){
    const existing=await ctx.db.one(`SELECT * FROM operators WHERE email=$1`,[ctx.body.email]);
    if(existing)throw err.conflict('DUPLICATE_REFERENCE','المشغّل موجود.');
    const id=uuid();
    await ctx.db.query(`INSERT INTO operators(id,email,name,password_hash,role,state) VALUES($1,$2,$3,$4,$5,'invited')`,[id,ctx.body.email,ctx.body.email,hashPassword(crypto.randomBytes(16).toString('hex')),ctx.body.role]);
    const token=crypto.randomBytes(24).toString('hex');
    await entCreate(ctx.db,'operator_invite',null,{operatorId:id,tokenHash:sha(token),status:'pending'});
    if(process.env.NODE_ENV!=='production')console.log(`[dev] operator invite token for ${ctx.body.email}: ${token}`);
    const op=await ctx.db.one(`SELECT * FROM operators WHERE id=$1`,[id]);
    return operatorView(op);
  },
  async patchAdminTeamId(ctx){
    const op=await ctx.db.one(`SELECT * FROM operators WHERE id=$1`,[ctx.params.id]);if(!op)throw err.notFound();
    if(op!.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المشغّل اتغير.');
    const rows=await ctx.db.query(`UPDATE operators SET role=$2,version=version+1 WHERE id=$1 RETURNING *`,[op!.id,ctx.body.role]);
    await audit(ctx.db,null,ctx.operator.id,'operator.role',op!.id,'ok',ctx.body.reason);
    return operatorView(rows[0]);
  },
  async postAdminTeamIdRevoke(ctx){
    const op=await ctx.db.one(`SELECT * FROM operators WHERE id=$1`,[ctx.params.id]);if(!op)throw err.notFound();
    if(op!.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المشغّل اتغير.');
    const rows=await ctx.db.query(`UPDATE operators SET state='revoked',version=version+1 WHERE id=$1 RETURNING *`,[op!.id]);
    await ctx.db.query(`UPDATE operator_sessions SET revoked_at=now() WHERE operator_id=$1`,[op!.id]);
    return operatorView(rows[0]);
  },
  async getAdminAudit(ctx){
    let rows=await ctx.db.query(`SELECT * FROM audit_log ORDER BY created_at DESC`);
    if(ctx.query.tenantId)rows=rows.filter((r:any)=>r.tenant_id===ctx.query.tenantId);
    if(ctx.query.operatorId)rows=rows.filter((r:any)=>r.actor===ctx.query.operatorId);
    if(ctx.query.action)rows=rows.filter((r:any)=>r.action===ctx.query.action);
    if(ctx.query.reference)rows=rows.filter((r:any)=>r.reference===ctx.query.reference);
    if(ctx.query.from)rows=rows.filter((r:any)=>new Date(r.created_at)>=new Date(ctx.query.from));
    if(ctx.query.to)rows=rows.filter((r:any)=>new Date(r.created_at)<new Date(new Date(ctx.query.to).getTime()+86400e3));
    return rows.map(auditView);
  },
  async getAdminAuditId(ctx){
    const row=await ctx.db.one(`SELECT * FROM audit_log WHERE id=$1`,[ctx.params.id]);if(!row)throw err.notFound();
    return {event:auditView(row),beforeRedacted:'[محجوب]',afterRedacted:JSON.stringify(row.data||{}).slice(0,500)};
  },
  async getAdminSettings(ctx){
    await seedPlatform(ctx.db);
    const row=(await entList(ctx.db,'platform_settings',null))[0];
    return {version:row.version,settings:row.data.settings,status:row.data.status};
  },
  async putAdminSettingsDraft(ctx){
    const row=(await entList(ctx.db,'platform_settings',null))[0];
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الإعدادات اتغيرت.');
    const updated=await entUpdate(ctx.db,row,{settings:ctx.body.settings,status:'draft'});
    return {version:updated.version,settings:updated.data.settings,status:updated.data.status};
  },
  async postAdminSettingsPublish(ctx){
    const {verifyToken}=await import('../shared/core.js');
    let payload:any;try{payload=verifyToken(ctx.body.verificationToken);}catch{throw err.forbidden('تحقق حديث مطلوب للنشر.');}
    if(payload.scope!=='step-up'||payload.sub!==ctx.operator.id)throw err.forbidden('تحقق حديث مطلوب للنشر.');
    const row=(await entList(ctx.db,'platform_settings',null))[0];
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الإعدادات اتغيرت.');
    const updated=await entUpdate(ctx.db,row,{liveSettings:row.data.settings,status:'live'},'live');
    await audit(ctx.db,null,ctx.operator.id,'settings.publish',row.id,'ok',ctx.body.reason);
    return {version:updated.version,settings:updated.data.settings,status:updated.data.status};
  },
  async getAdminHealth(ctx){
    let dbState='healthy';try{await ctx.db.query('SELECT 1');}catch{dbState='down';}
    const jobs=await entList(ctx.db,'job',undefined);
    return {services:[{name:'api',state:'healthy',checkedAt:nowIso()},{name:'database',state:dbState,checkedAt:nowIso()},{name:'backup',state:'unknown'}],
      measuredAt:nowIso(),queueSize:jobs.filter((j:any)=>j.data.state==='queued'||j.data.state==='running').length,
      failedCount:jobs.filter((j:any)=>j.data.state==='failed').length};
  },
  async getAdminJobs(ctx){
    let rows=await entList(ctx.db,'job',undefined);
    if(ctx.query.state)rows=rows.filter((r:any)=>r.data.state===ctx.query.state);
    return rows.reverse().map(jobInfoView);
  },
  async getAdminJobsId(ctx){
    const rows=await entList(ctx.db,'job',undefined);
    const row=rows.find((r:any)=>r.id===ctx.params.id);if(!row)throw err.notFound();
    return jobInfoView(row);
  },
  async postAdminJobsIdRetry(ctx){
    const rows=await entList(ctx.db,'job',undefined);
    const row=rows.find((r:any)=>r.id===ctx.params.id);if(!row)throw err.notFound();
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المهمة اتغيرت.');
    if(row.data.state!=='failed')throw err.conflict('ALREADY_REVIEWED','إعادة المحاولة للمهام الفاشلة فقط.');
    const updated=await entUpdate(ctx.db,row,{state:'queued',message:undefined});
    return jobInfoView(updated);
  },
};
async function setTenantStatus(ctx:Ctx,status:string){
  const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.params.id]);if(!t)throw err.notFound();
  if(t!.version!==ctx.body.version)throw err.conflict('STALE_VERSION','النشاط اتغير.');
  const rows=await ctx.db.query(`UPDATE tenants SET status=$2,version=version+1 WHERE id=$1 RETURNING *`,[t!.id,status]);
  await audit(ctx.db,t!.id,ctx.operator.id,`tenant.${status}`,t!.id,'ok',ctx.body.reason);
  return orgView(ctx,rows[0]);
}
async function userSummary(ctx:Ctx,u:any){
  const ms=await ctx.db.query(`SELECT m.*,t.name AS business_name FROM memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=$1`,[u.id]);
  return {id:u.id,code:u.id.slice(0,8).toUpperCase(),maskedContact:mask(u.identifier),...(u.last_login_at?{lastLogin:new Date(u.last_login_at).toISOString()}:{}),active:u.active,
    memberships:ms.map((m:any)=>({id:m.id,tenantId:m.tenant_id,businessName:m.business_name,role:m.role,active:m.active,version:m.version}))};
}
async function decideBilling(ctx:Ctx,status:string){
  const row=await entGet(ctx.db,'billing_request',ctx.params.id,undefined);
  if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطلب اتغير.');
  if(row.data.status!=='pending')throw err.conflict('ALREADY_REVIEWED','الطلب اتحسم.');
  const notes=[...(row.data.internalNotes||[]),...(ctx.body.internalNote?[ctx.body.internalNote]:[])];
  const updated=await entUpdate(ctx.db,row,{status,reason:ctx.body.customerReason,internalNotes:notes,matched:false},status);
  await notify(ctx.db,row.tenant_id,status==='correction'?'طلب الاشتراك محتاج تصحيح.':'تم رفض طلب الاشتراك.');
  return reviewView(ctx,updated);
}
async function findPlan(ctx:Ctx,id:string){
  const rows=await entList(ctx.db,'plan',null);
  const row=rows.find((r:any)=>r.id===id||r.data.plan.id===id);
  if(!row)throw err.notFound('الباقة غير موجودة.');return row;
}
const planAdminView=(r:any)=>({plan:r.data.plan,state:r.data.state,affectedCount:r.data.affectedCount||0});
const leadView=(r:any)=>({id:r.id,source:r.data.source,maskedContact:mask(r.data.contact),consent:!!r.data.consent,duplicate:!!r.data.duplicate,status:r.data.status,version:r.version,
  ...(r.data.industrySlug?{industrySlug:r.data.industrySlug}:{}),...(r.data.assignedTo?{assignedTo:r.data.assignedTo}:{}),
  ...(r.data.followUpAt?{followUpAt:r.data.followUpAt}:{}),...(r.data.note?{note:r.data.note}:{})});
async function sectorView(ctx:Ctx,r:any){
  const leads=await entList(ctx.db,'lead',null);
  const tenants=await ctx.db.query(`SELECT count(*)::int c FROM tenants WHERE industry_slug=$1`,[r.data.profile?.slug||r.data.slug]);
  return {industry:industryView(r),profile:r.data.profile,trialCount:tenants[0].c,
    interestedCount:leads.filter((l:any)=>l.data.industrySlug===(r.data.profile?.slug||r.data.slug)).length,
    version:r.version,state:r.data.state};
}
const caseView=(r:any)=>({ticket:ticketView(r),tenantId:r.tenant_id,...(r.data.assigneeId?{assigneeId:r.data.assigneeId}:{}),priority:r.data.priority||'normal'});
const flagView=(r:any)=>({id:r.id,version:r.version,draft:r.data.draft,eligible:r.data.eligible||0,state:r.data.state});
const jobInfoView=(r:any)=>({id:r.id,kind:r.data.kind||'job',state:r.data.state,retryable:r.data.state==='failed',version:r.version});
async function feedbackGroups(ctx:Ctx){
  const groups=await entList(ctx.db,'feedback_group',null);
  const feedback=await entList(ctx.db,'feedback',undefined);
  const byTitle=new Map<string,any>();
  for(const g of groups)byTitle.set(g.data.title,feedbackGroupView(g));
  for(const f of feedback){
    if(f.data.status==='closed')continue;
    const cur=byTitle.get(f.data.title)||{id:f.id,title:f.data.title,distinctBusinesses:0,sectors:[],examples:[],status:f.data.status,version:f.version,tenants:new Set()};
    cur.tenants?.add(f.tenant_id);cur.distinctBusinesses=cur.tenants?cur.tenants.size:cur.distinctBusinesses;
    if(f.data.industrySlug&&!cur.sectors.includes(f.data.industrySlug))cur.sectors.push(f.data.industrySlug);
    if(cur.examples.length<3)cur.examples.push(f.data.description);
    byTitle.set(f.data.title,cur);
  }
  return [...byTitle.values()].map(({tenants,...rest}:any)=>rest);
}
const feedbackGroupView=(r:any)=>({id:r.id,title:r.data.title,distinctBusinesses:r.data.distinctBusinesses||1,sectors:r.data.sectors||[],examples:r.data.examples||[],status:r.data.status,version:r.version});
