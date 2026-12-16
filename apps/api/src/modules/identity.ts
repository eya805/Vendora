import crypto from 'node:crypto';
import type { Ctx, Handler } from './store.js';
import { entCreate, entGet, entList, entUpdate, audit, auditView, ensureWarehouse, ensureCashAccount } from './store.js';
import { ApiError, uuid, err, hashPassword, verifyPassword, verifyPasswordOrDummy, signToken, sha, dateOnly, addMonths, normalizeIdentifier, requireText, requirePassword } from '../shared/core.js';
import { OPERATOR_PERMISSIONS } from '../shared/permissions.js';
import { seedPlatform } from '../db/seed-data.js';

/**
 * Cookie policy from the environment:
 * - COOKIE_SAME_SITE: Lax (default, same-site/same-origin and localhost),
 *   Strict, or None for a genuinely cross-site web app.
 * - COOKIE_SECURE: true/false. Unset means Secure in production only, so
 *   plain-http localhost keeps working. SameSite=None always forces Secure,
 *   because browsers reject None cookies without it.
 */
export function cookieConfig(){
  const raw=String(process.env.COOKIE_SAME_SITE||'Lax').trim().toLowerCase();
  const sameSite=raw==='lax'?'Lax':raw==='strict'?'Strict':raw==='none'?'None':null;
  if(!sameSite)throw new Error('COOKIE_SAME_SITE must be Lax, Strict or None.');
  const secure=sameSite==='None'||(process.env.COOKIE_SECURE!==undefined
    ? process.env.COOKIE_SECURE==='true'
    : process.env.NODE_ENV==='production');
  return {sameSite,secure};
}
export const cookie=(name:string,value:string,path:string,httpOnly=true,maxAge=2592000)=>{
  const {sameSite,secure}=cookieConfig();
  return `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; SameSite=${sameSite}${httpOnly?'; HttpOnly':''}${secure?'; Secure':''}`;
};
export async function issueSession(ctx:Ctx,user:any,tenantId?:string){
  const refresh=crypto.randomBytes(32).toString('hex');const csrf=crypto.randomBytes(24).toString('hex');
  const id=uuid();
  await ctx.db.query(`INSERT INTO sessions(id,user_id,tenant_id,refresh_hash,csrf,device,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '30 days')`,[id,user!.id,tenantId??null,sha(refresh),sha(csrf),String(ctx.headers['user-agent']||'web').slice(0,120)]);
  ctx.setCookies.push(cookie('supplier_refresh',refresh,'/api/v1/auth'),cookie('supplier_csrf',csrf,'/',false));
  const {token,expiresAt}=signToken({sub:user!.id,scope:'user',tenantId:tenantId??null,sessionId:id});
  return {accessToken:token,expiresAt,userId:user!.id,...(tenantId?{tenantId}:{})};
}
export async function issueOperatorSession(ctx:Ctx,op:any){
  const refresh=crypto.randomBytes(32).toString('hex');const csrf=crypto.randomBytes(24).toString('hex');const id=uuid();
  await ctx.db.query(`INSERT INTO operator_sessions(id,operator_id,refresh_hash,csrf,expires_at) VALUES($1,$2,$3,$4,now()+interval '7 days')`,[id,op!.id,sha(refresh),sha(csrf)]);
  ctx.setCookies.push(cookie('operator_refresh',refresh,'/api/v1/admin/auth'),cookie('operator_csrf',csrf,'/',false));
  const {token,expiresAt}=signToken({sub:op!.id,scope:'operator',role:op.role,sessionId:id});
  return {accessToken:token,expiresAt,operatorId:op!.id,role:op.role,permissions:OPERATOR_PERMISSIONS[op.role]||[]};
}
const memberView=(m:any)=>({id:m.id,userId:m.user_id,name:m.user_name||m.name||'',role:m.role,active:m.active,version:m.version});
export async function membershipsOf(db:any,userId:string){
  return db.query(`SELECT m.*,t.name AS business_name,u.name AS user_name FROM memberships m JOIN tenants t ON t.id=m.tenant_id JOIN users u ON u.id=m.user_id WHERE m.user_id=$1 ORDER BY m.created_at`,[userId]);
}
async function createTrial(db:any,tenantId:string){
  const plans=await entList(db,'plan',null);const plan=plans.find((p:any)=>p.data.state==='published')?.data.plan;
  const start=dateOnly();const end=addMonths(start,1);
  const sub=await entCreate(db,'subscription',tenantId,{tenantId,planId:plan?.id||uuid(),planVersion:plan?.version||1,state:'trial',start,end},'trial');
  return sub;
}
export const subscriptionView=(row:any)=>({id:row.id,tenantId:row.data.tenantId,planId:row.data.planId,planVersion:row.data.planVersion,state:row.data.state,start:row.data.start,end:row.data.end,version:row.version});
export async function currentSubscription(db:any,tenantId:string){
  const rows=await entList(db,'subscription',tenantId);return rows[rows.length-1];
}

export async function requireIndustry(db:any,slug:any){
  const value=requireText(slug,'industrySlug');
  const rows=await entList(db,'industry',null);
  const row=rows.find((r:any)=>r.data.state==='published'&&(r.data.industry?.slug||r.data.profile?.slug||r.data.slug)===value);
  if(!row)throw err.validation('القطاع غير موجود.',[{field:'industrySlug',message:'قطاع غير معروف أو غير منشور.'}]);
  return value;
}
/** Tenant + owner membership + warehouse + cash account + trial, inside the
 *  caller's transaction. Shared by self-service signup and admin accounts. */
export async function createTenantWithOwner(db:any,userId:string,name:string,industrySlug:string){
  const tenantId=uuid();
  await db.query(`INSERT INTO tenants(id,name,industry_slug) VALUES($1,$2,$3)`,[tenantId,name,industrySlug]);
  await db.query(`INSERT INTO memberships(id,tenant_id,user_id,role) VALUES($1,$2,$3,'owner')`,[uuid(),tenantId,userId]);
  await ensureWarehouse(db,tenantId);await ensureCashAccount(db,tenantId);
  const subscription=await createTrial(db,tenantId);
  const tenant=await db.one(`SELECT * FROM tenants WHERE id=$1`,[tenantId]);
  return {tenant,subscription};
}
export async function identityView(db:any,user:any){
  const ms=await membershipsOf(db,user.id);
  return {id:user.id,name:user.name,identifier:user.identifier,mustChangePassword:!!user.must_change_password,
    memberships:ms.filter((m:any)=>m.active).map((m:any)=>({membershipId:m.id,businessName:m.business_name,tenantId:m.tenant_id,role:m.role}))};
}
export const identityHandlers:Record<string,Handler>={
  async postAuthRegister(ctx){
    const name=requireText(ctx.body.name,'name');
    const identifier=normalizeIdentifier(ctx.body.identifier);
    if(!identifier||identifier.length>240)throw err.validation('المعرّف مطلوب.',[{field:'identifier',message:'معرّف غير صالح.'}]);
    const password=requirePassword(ctx.body.password);
    const existing=await ctx.db.one(`SELECT id FROM users WHERE lower(btrim(identifier))=$1`,[identifier]);
    if(existing)throw err.conflict('DUPLICATE_REFERENCE','الحساب موجود بالفعل.');
    const user={id:uuid(),name,identifier};
    try{
      await ctx.db.query(`INSERT INTO users(id,identifier,name,password_hash) VALUES($1,$2,$3,$4)`,[user.id,identifier,name,hashPassword(password)]);
    }catch(e:any){if(e.code==='23505')throw err.conflict('DUPLICATE_REFERENCE','الحساب موجود بالفعل.');throw e;}
    return issueSession(ctx,user);
  },
  async postAuthLogin(ctx){
    const identifier=normalizeIdentifier(ctx.body.identifier);
    const user=await ctx.db.one(`SELECT * FROM users WHERE lower(btrim(identifier))=$1`,[identifier]);
    // Same scrypt work and same message for unknown, inactive and wrong
    // password, so the endpoint does not enumerate accounts.
    if(!verifyPasswordOrDummy(ctx.body.password,user?.password_hash)||!user?.active)
      throw err.unauth('بيانات الدخول غير صحيحة.');
    await ctx.db.query(`UPDATE users SET last_login_at=now() WHERE id=$1`,[user.id]);
    const ms=await membershipsOf(ctx.db,user.id);const active=ms.find((m:any)=>m.active);
    return issueSession(ctx,user,active?.tenant_id);
  },
  async postAuthForgotPassword(ctx){
    // No email/SMS provider is wired yet, so no reset link can actually be
    // delivered and nothing is printed to logs. The hashed, expiring token
    // is recorded for the future mailer; the response is uniform either way.
    const user=await ctx.db.one(`SELECT * FROM users WHERE lower(btrim(identifier))=$1 AND active=true`,[normalizeIdentifier(ctx.body.identifier)]);
    if(user){const token=crypto.randomBytes(32).toString('hex');
      await entCreate(ctx.db,'password_reset',null,{userId:user.id,tokenHash:sha(token),expiresAt:new Date(Date.now()+3600e3).toISOString(),used:false});
    }
    return {ok:true};
  },
  async postAuthResetPassword(ctx){
    const password=requirePassword(ctx.body.password);
    const rows=await entList(ctx.db,'password_reset',null);
    const row=rows.find((r:any)=>r.data.tokenHash===sha(String(ctx.body.token))&&!r.data.used&&new Date(r.data.expiresAt)>new Date());
    if(!row)throw err.validation('رابط الاستعادة غير صالح أو منتهي.');
    await ctx.db.tx(async(db)=>{
      await entUpdate(db,row,{used:true});
      await db.query(`UPDATE users SET password_hash=$2,must_change_password=false WHERE id=$1`,[row.data.userId,hashPassword(password)]);
      await db.query(`UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`,[row.data.userId]);
    });
    return {ok:true};
  },
  async postAuthRefresh(ctx){
    const s=ctx.user.session;
    // Atomic rotation: only one of two concurrent refreshes can win, and a
    // replayed old refresh cookie finds the session already revoked.
    const revoked=await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL RETURNING id`,[s.id]);
    if(!revoked[0])throw err.unauth('الجلسة منتهية.');
    return issueSession(ctx,ctx.user,s.tenant_id||undefined);
  },
  async postAuthLogout(ctx){
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE id=$1`,[ctx.user.session.id]);
    ctx.setCookies.push(cookie('supplier_refresh','','/api/v1/auth',true,0),cookie('supplier_csrf','','/',false,0));
    return {ok:true};
  },
  async getMe(ctx){
    return identityView(ctx.db,ctx.user);
  },
  async patchMe(ctx){
    const name=requireText(ctx.body.name,'name');
    const rows=await ctx.db.query(`UPDATE users SET name=$2 WHERE id=$1 AND active=true RETURNING *`,[ctx.user.id,name]);
    if(!rows[0])throw err.unauth();
    return identityView(ctx.db,rows[0]);
  },
  async postBusinesses(ctx){
    await seedPlatform(ctx.db);
    const name=requireText(ctx.body.name,'name');
    return ctx.db.tx(async(db)=>{
      const industrySlug=await requireIndustry(db,ctx.body.industrySlug);
      const {tenant}=await createTenantWithOwner(db,ctx.user.id,name,industrySlug);
      await audit(db,tenant.id,ctx.user.id,'business.create',tenant.id);
      return businessView(tenant);
    });
  },
  async postAuthSwitchTenant(ctx){
    const m=await ctx.db.one(`SELECT * FROM memberships WHERE user_id=$1 AND tenant_id=$2 AND active=true`,[ctx.user.id,ctx.body.tenantId]);
    if(!m)throw err.forbidden('مش عضو في النشاط ده.');
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.body.tenantId]);
    if(!t)throw err.notFound('النشاط غير موجود.');
    if(t.status==='suspended')throw err.forbidden('النشاط موقوف مؤقتًا.');
    // The old access/refresh pair dies with the switch.
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL`,[ctx.user.sessionId]);
    return issueSession(ctx,ctx.user,ctx.body.tenantId);
  },
  async postInvitationsAccept(ctx){
    const rows=await entList(ctx.db,'invitation',undefined);
    const row=rows.find((r:any)=>r.data.tokenHash===sha(ctx.body.token)&&r.data.status==='pending'&&new Date(r.data.expiresAt)>new Date());
    if(!row)throw err.validation('الدعوة غير صالحة أو منتهية.');
    if(normalizeIdentifier(row.data.identifier)!==normalizeIdentifier(ctx.user.identifier))throw err.forbidden('الدعوة موجهة لحساب آخر.');
    let m=await ctx.db.one(`SELECT * FROM memberships WHERE tenant_id=$1 AND user_id=$2`,[row.tenant_id,ctx.user!.id]);
    if(!m){const id=uuid();await ctx.db.query(`INSERT INTO memberships(id,tenant_id,user_id,role) VALUES($1,$2,$3,$4)`,[id,row.tenant_id,ctx.user!.id,row.data.role]);m=await ctx.db.one(`SELECT m.*,u.name AS user_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.id=$1`,[id]);}
    await entUpdate(ctx.db,row,{status:'accepted'});
    return memberView(m);
  },
  async getMeSessions(ctx){
    const rows=await ctx.db.query(`SELECT * FROM sessions WHERE user_id=$1 AND revoked_at IS NULL ORDER BY last_seen_at DESC`,[ctx.user!.id]);
    return rows.map((s:any)=>({id:s.id,device:s.device||'web',lastSeenAt:new Date(s.last_seen_at).toISOString(),current:s.id===ctx.user.sessionId}));
  },
  async postMeSessionsIdRevoke(ctx){
    const r=await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2 RETURNING id`,[ctx.params.id,ctx.user!.id]);
    if(!r[0])throw err.notFound();return {ok:true};
  },
  async postMeChangePassword(ctx){
    const user=await ctx.db.one(`SELECT * FROM users WHERE id=$1`,[ctx.user.id]);
    if(!user||!verifyPassword(String(ctx.body.currentPassword??''),user.password_hash))throw err.validation('كلمة السر الحالية غير صحيحة.');
    const next=requirePassword(ctx.body.newPassword,'newPassword');
    if(next===ctx.body.currentPassword)throw err.validation('كلمة السر الجديدة لازم تختلف عن الحالية.',[{field:'newPassword',message:'نفس كلمة السر الحالية.'}]);
    await ctx.db.query(`UPDATE users SET password_hash=$2,must_change_password=false WHERE id=$1`,[ctx.user.id,hashPassword(next)]);
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`,[ctx.user.id,ctx.user.sessionId]);
    return {ok:true};
  },
  async getWorkspace(ctx){
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.tenantId]);
    const industries=await entList(ctx.db,'industry',null);
    const ind=industries.find((i:any)=>i.data.industry?.slug===t!.industry_slug||i.data.profile?.slug===t!.industry_slug);
    const profile=ind?.data.profile||{slug:t!.industry_slug,name:t!.industry_slug,description:'',units:['قطعة','باكت'],fields:[],widgets:[],features:[]};
    const sub=await currentSubscription(ctx.db,ctx.tenantId!);
    if(!sub)throw new ApiError(409,'SUBSCRIPTION_MISSING','النشاط من غير اشتراك مسجل، كلم الدعم.');
    const features=await entList(ctx.db,'feature_flag',null);
    const caps=[...(profile.features||[]),...features.filter((f:any)=>f.data.state==='live'&&f.data.draft?.enabled).map((f:any)=>f.data.draft.key)];
    return {tenant:businessView(t),member:memberView({...ctx.membership,user_name:ctx.user!.name}),permissions:[...ctx.permissions],capabilities:[...new Set(caps)],profile,subscription:subscriptionView(sub)};
  },
  async getTenant(ctx){const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.tenantId]);return businessView(t);},
  async patchTenant(ctx){
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.tenantId]);
    if(!t)throw err.notFound('النشاط غير موجود.');
    if(t.version!==ctx.body.version)throw err.conflict('STALE_VERSION','البيانات اتغيرت، حدّث وحاول تاني.');
    const name=requireText(ctx.body.name,'name');
    const industrySlug=await requireIndustry(ctx.db,ctx.body.industrySlug);
    const rows=await ctx.db.query(`UPDATE tenants SET name=$2,industry_slug=$3,version=version+1 WHERE id=$1 AND version=$4 RETURNING *`,[ctx.tenantId,name,industrySlug,t.version]);
    if(!rows[0])throw err.conflict('STALE_VERSION','البيانات اتغيرت، حدّث وحاول تاني.');
    await audit(ctx.db,ctx.tenantId!,ctx.user.id,'tenant.update',ctx.tenantId!);
    return businessView(rows[0]);
  },
  async getMembers(ctx){
    const rows=await ctx.db.query(`SELECT m.*,u.name AS user_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 ORDER BY m.created_at`,[ctx.tenantId]);
    return rows.map(memberView);
  },
  async postInvitations(ctx){
    // Invitation delivery needs an email/SMS provider that is not wired yet;
    // the token is stored hashed and never printed or returned.
    const token=crypto.randomBytes(32).toString('hex');
    const row=await entCreate(ctx.db,'invitation',ctx.tenantId!,{identifier:normalizeIdentifier(ctx.body.identifier),role:ctx.body.role,tokenHash:sha(token),status:'pending',expiresAt:new Date(Date.now()+7*86400e3).toISOString()});
    return {id:row.id,code:row.id.slice(0,8).toUpperCase()};
  },
  async postInvitationsIdRevoke(ctx){
    const row=await entGet(ctx.db,'invitation',ctx.params.id,ctx.tenantId);
    await entUpdate(ctx.db,row,{status:'revoked',reason:ctx.body.reason});return {ok:true};
  },
  async patchMembersId(ctx){
    const m=await ctx.db.one(`SELECT m.*,u.name AS user_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.id=$1 AND m.tenant_id=$2`,[ctx.params.id,ctx.tenantId]);
    if(!m)throw err.notFound();if(m.version!==ctx.body.version)throw err.conflict('STALE_VERSION','العضوية اتغيرت.');
    if(m.role==='owner'&&ctx.body.role!=='owner'){const owners=await ctx.db.query(`SELECT id FROM memberships WHERE tenant_id=$1 AND role='owner' AND active=true`,[ctx.tenantId]);if(owners.length<=1)throw err.conflict('LAST_OWNER','لازم يفضل مالك واحد على الأقل.');}
    const rows=await ctx.db.query(`UPDATE memberships SET role=$2,version=version+1 WHERE id=$1 RETURNING *`,[m.id,ctx.body.role]);
    return memberView({...rows[0],user_name:m.user_name});
  },
  async postMembersIdRevoke(ctx){
    const m=await ctx.db.one(`SELECT m.*,u.name AS user_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.id=$1 AND m.tenant_id=$2`,[ctx.params.id,ctx.tenantId]);
    if(!m)throw err.notFound();if(m.version!==ctx.body.version)throw err.conflict('STALE_VERSION','العضوية اتغيرت.');
    if(m.role==='owner'){const owners=await ctx.db.query(`SELECT id FROM memberships WHERE tenant_id=$1 AND role='owner' AND active=true`,[ctx.tenantId]);if(owners.length<=1)throw err.conflict('LAST_OWNER','لازم يفضل مالك واحد على الأقل.');}
    const rows=await ctx.db.query(`UPDATE memberships SET active=false,version=version+1 WHERE id=$1 RETURNING *`,[m.id]);
    await audit(ctx.db,ctx.tenantId!,ctx.user!.id,'membership.revoke',m.id,'ok',ctx.body.reason);
    return memberView({...rows[0],user_name:m.user_name});
  },
  async getAudit(ctx){
    let rows=await ctx.db.query(`SELECT * FROM audit_log WHERE tenant_id=$1 ORDER BY created_at DESC`,[ctx.tenantId]);
    if(ctx.query.from)rows=rows.filter((r:any)=>new Date(r.created_at)>=new Date(ctx.query.from));
    if(ctx.query.to)rows=rows.filter((r:any)=>new Date(r.created_at)<new Date(new Date(ctx.query.to).getTime()+86400e3));
    return rows.map(auditView);
  },
  async getNotifications(ctx){
    const rows=await entList(ctx.db,'notification',ctx.tenantId);
    const all=rows.map((r:any)=>({id:r.id,text:r.data.text,at:r.data.at,read:!!r.data.read,...(r.data.link?{link:r.data.link}:{})})).reverse();
    if(ctx.query.unread===undefined)return all;
    const wantUnread=String(ctx.query.unread)==='true';
    return all.filter((n:any)=>wantUnread?!n.read:n.read);
  },
  async postNotificationsIdRead(ctx){
    const row=await entGet(ctx.db,'notification',ctx.params.id,ctx.tenantId);
    await entUpdate(ctx.db,row,{read:true});return {ok:true};
  },
};
export const businessView=(t:any)=>({id:t!.id,name:t!.name,industrySlug:t!.industry_slug,currency:'EGP',timeZone:t.time_zone,version:t!.version});
export { memberView, createTrial };
