import crypto from 'node:crypto';
import type { Ctx, Handler } from './store.js';
import { entCreate, entList, audit, ensureWarehouse, ensureCashAccount } from './store.js';
import { uuid, err, hashPassword, verifyPassword, signToken, sha, mask, dateOnly, addMonths } from '../shared/core.js';
import { TENANT_PERMISSIONS, OPERATOR_PERMISSIONS } from '../shared/permissions.js';
import { seedPlatform, INDUSTRIES } from '../db/seed-data.js';

export const cookie=(name:string,value:string,path:string,httpOnly=true,maxAge=2592000)=>
 `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; SameSite=Lax${httpOnly?'; HttpOnly':''}${process.env.COOKIE_SECURE==='true'?'; Secure':''}`;
export async function issueSession(ctx:Ctx,user:any,tenantId?:string){
  const refresh=crypto.randomBytes(32).toString('hex');const csrf=crypto.randomBytes(24).toString('hex');
  const id=uuid();
  await ctx.db.query(`INSERT INTO sessions(id,user_id,tenant_id,refresh_hash,csrf,device,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '30 days')`,[id,user!.id,tenantId??null,sha(refresh),csrf,String(ctx.headers['user-agent']||'web').slice(0,120)]);
  ctx.setCookies.push(cookie('supplier_refresh',refresh,'/api/v1/auth'),cookie('supplier_csrf',csrf,'/',false));
  const {token,expiresAt}=signToken({sub:user!.id,scope:'user',tenantId:tenantId??null,sessionId:id});
  return {accessToken:token,expiresAt,userId:user!.id,...(tenantId?{tenantId}:{})};
}
export async function issueOperatorSession(ctx:Ctx,op:any){
  const refresh=crypto.randomBytes(32).toString('hex');const csrf=crypto.randomBytes(24).toString('hex');const id=uuid();
  await ctx.db.query(`INSERT INTO operator_sessions(id,operator_id,refresh_hash,csrf,expires_at) VALUES($1,$2,$3,$4,now()+interval '7 days')`,[id,op!.id,sha(refresh),csrf]);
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

export const identityHandlers:Record<string,Handler>={
  async postAuthRegister(ctx){
    const {name,identifier,password}=ctx.body;
    if(String(password).length<8)throw err.validation('كلمة السر ٨ حروف على الأقل.',[{field:'password',message:'قصيرة.'}]);
    const existing=await ctx.db.one(`SELECT id FROM users WHERE identifier=$1`,[identifier]);
    if(existing)throw err.conflict('DUPLICATE_REFERENCE','الحساب موجود بالفعل.');
    const user={id:uuid(),name,identifier};
    await ctx.db.query(`INSERT INTO users(id,identifier,name,password_hash) VALUES($1,$2,$3,$4)`,[user!.id,identifier,name,hashPassword(password)]);
    return issueSession(ctx,user);
  },
  async postAuthLogin(ctx){
    const {identifier,password}=ctx.body;
    const user=await ctx.db.one(`SELECT * FROM users WHERE identifier=$1 AND active=true`,[identifier]);
    if(!user||!verifyPassword(password,user!.password_hash))throw err.unauth('بيانات الدخول غير صحيحة.');
    await ctx.db.query(`UPDATE users SET last_login_at=now() WHERE id=$1`,[user!.id]);
    const ms=await membershipsOf(ctx.db,user!.id);const active=ms.find((m:any)=>m.active);
    return issueSession(ctx,user,active?.tenant_id);
  },
  async postAuthForgotPassword(ctx){
    const user=await ctx.db.one(`SELECT * FROM users WHERE identifier=$1`,[ctx.body.identifier]);
    if(user){const token=crypto.randomBytes(24).toString('hex');
      await entCreate(ctx.db,'password_reset',null,{userId:user!.id,tokenHash:sha(token),expiresAt:new Date(Date.now()+3600e3).toISOString(),used:false});
      if(process.env.NODE_ENV!=='production')console.log(`[dev] password reset token for ${ctx.body.identifier}: ${token}`);
    }
    return {ok:true};
  },
  async postAuthResetPassword(ctx){
    const rows=await entList(ctx.db,'password_reset',null);
    const row=rows.find((r:any)=>r.data.tokenHash===sha(ctx.body.token)&&!r.data.used&&new Date(r.data.expiresAt)>new Date());
    if(!row)throw err.validation('رابط الاستعادة غير صالح أو منتهي.');
    await ctx.db.query(`UPDATE users SET password_hash=$2 WHERE id=$1`,[row.data.userId,hashPassword(ctx.body.password)]);
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`,[row.data.userId]);
    const {entUpdate}=await import('./store.js');await entUpdate(ctx.db,row,{used:true});
    return {ok:true};
  },
  async postAuthRefresh(ctx){
    const s=ctx.user.session;
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE id=$1`,[s.id]);
    return issueSession(ctx,ctx.user,s.tenant_id||undefined);
  },
  async postAuthLogout(ctx){
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE id=$1`,[ctx.user.session.id]);
    ctx.setCookies.push(cookie('supplier_refresh','','/api/v1/auth',true,0),cookie('supplier_csrf','','/',false,0));
    return {ok:true};
  },
  async getMe(ctx){
    const ms=await membershipsOf(ctx.db,ctx.user!.id);
    return {id:ctx.user!.id,name:ctx.user!.name,memberships:ms.map((m:any)=>({membershipId:m.id,businessName:m.business_name,tenantId:m.tenant_id,role:m.role}))};
  },
  async postBusinesses(ctx){
    await seedPlatform(ctx.db);
    const tenantId=uuid();
    return ctx.db.tx(async(db)=>{
      await db.query(`INSERT INTO tenants(id,name,industry_slug) VALUES($1,$2,$3)`,[tenantId,ctx.body.name,ctx.body.industrySlug]);
      await db.query(`INSERT INTO memberships(id,tenant_id,user_id,role) VALUES($1,$2,$3,'owner')`,[uuid(),tenantId,ctx.user!.id]);
      await ensureWarehouse(db,tenantId);await ensureCashAccount(db,tenantId);await createTrial(db,tenantId);
      await audit(db,tenantId,ctx.user!.id,'business.create',tenantId);
      const t=await db.one(`SELECT * FROM tenants WHERE id=$1`,[tenantId]);
      return businessView(t);
    });
  },
  async postAuthSwitchTenant(ctx){
    const m=await ctx.db.one(`SELECT * FROM memberships WHERE user_id=$1 AND tenant_id=$2 AND active=true`,[ctx.user!.id,ctx.body.tenantId]);
    if(!m)throw err.forbidden('مش عضو في النشاط ده.');
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.body.tenantId]);
    if(t!.status==='suspended')throw err.forbidden('النشاط موقوف مؤقتًا.');
    return issueSession(ctx,ctx.user,ctx.body.tenantId);
  },
  async postInvitationsAccept(ctx){
    const rows=await entList(ctx.db,'invitation',undefined);
    const row=rows.find((r:any)=>r.data.tokenHash===sha(ctx.body.token)&&r.data.status==='pending'&&new Date(r.data.expiresAt)>new Date());
    if(!row)throw err.validation('الدعوة غير صالحة أو منتهية.');
    if(row.data.identifier!==ctx.user.identifier)throw err.forbidden('الدعوة موجهة لحساب آخر.');
    let m=await ctx.db.one(`SELECT * FROM memberships WHERE tenant_id=$1 AND user_id=$2`,[row.tenant_id,ctx.user!.id]);
    if(!m){const id=uuid();await ctx.db.query(`INSERT INTO memberships(id,tenant_id,user_id,role) VALUES($1,$2,$3,$4)`,[id,row.tenant_id,ctx.user!.id,row.data.role]);m=await ctx.db.one(`SELECT m.*,u.name AS user_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.id=$1`,[id]);}
    const {entUpdate}=await import('./store.js');await entUpdate(ctx.db,row,{status:'accepted'});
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
    const user=await ctx.db.one(`SELECT * FROM users WHERE id=$1`,[ctx.user!.id]);
    if(!verifyPassword(ctx.body.currentPassword,user!.password_hash))throw err.validation('كلمة السر الحالية غير صحيحة.');
    await ctx.db.query(`UPDATE users SET password_hash=$2 WHERE id=$1`,[ctx.user!.id,hashPassword(ctx.body.newPassword)]);
    await ctx.db.query(`UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`,[ctx.user!.id,ctx.user.sessionId]);
    return {ok:true};
  },
  async getWorkspace(ctx){
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.tenantId]);
    const industries=await entList(ctx.db,'industry',null);
    const ind=industries.find((i:any)=>i.data.industry?.slug===t!.industry_slug||i.data.profile?.slug===t!.industry_slug);
    const profile=ind?.data.profile||{slug:t!.industry_slug,name:t!.industry_slug,description:'',units:['قطعة','باكت'],fields:[],widgets:[],features:[]};
    const sub=await currentSubscription(ctx.db,ctx.tenantId!);
    const features=await entList(ctx.db,'feature_flag',null);
    const caps=[...(profile.features||[]),...features.filter((f:any)=>f.data.state==='live'&&f.data.draft?.enabled).map((f:any)=>f.data.draft.key)];
    return {tenant:businessView(t),member:memberView({...ctx.membership,user_name:ctx.user!.name}),permissions:[...ctx.permissions],capabilities:[...new Set(caps)],profile,subscription:sub?subscriptionView(sub):{id:uuid(),tenantId:ctx.tenantId,planId:uuid(),planVersion:1,state:'trial',start:dateOnly(),end:addMonths(dateOnly(),1),version:1}};
  },
  async getTenant(ctx){const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.tenantId]);return businessView(t);},
  async patchTenant(ctx){
    const t=await ctx.db.one(`SELECT * FROM tenants WHERE id=$1`,[ctx.tenantId]);
    if(t!.version!==ctx.body.version)throw err.conflict('STALE_VERSION','البيانات اتغيرت، حدّث وحاول تاني.');
    const rows=await ctx.db.query(`UPDATE tenants SET name=$2,industry_slug=$3,version=version+1 WHERE id=$1 RETURNING *`,[ctx.tenantId,ctx.body.name,ctx.body.industrySlug]);
    await audit(ctx.db,ctx.tenantId!,ctx.user!.id,'tenant.update',ctx.tenantId!);
    return businessView(rows[0]);
  },
  async getMembers(ctx){
    const rows=await ctx.db.query(`SELECT m.*,u.name AS user_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 ORDER BY m.created_at`,[ctx.tenantId]);
    return rows.map(memberView);
  },
  async postInvitations(ctx){
    const token=crypto.randomBytes(24).toString('hex');
    const row=await entCreate(ctx.db,'invitation',ctx.tenantId!,{identifier:ctx.body.identifier,role:ctx.body.role,tokenHash:sha(token),status:'pending',expiresAt:new Date(Date.now()+7*86400e3).toISOString()});
    if(process.env.NODE_ENV!=='production')console.log(`[dev] invitation token for ${ctx.body.identifier}: ${token}`);
    return {id:row.id,code:row.id.slice(0,8).toUpperCase()};
  },
  async postInvitationsIdRevoke(ctx){
    const {entGet,entUpdate}=await import('./store.js');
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
    const {auditView}=await import('./store.js');
    if(ctx.query.from)rows=rows.filter((r:any)=>new Date(r.created_at)>=new Date(ctx.query.from));
    if(ctx.query.to)rows=rows.filter((r:any)=>new Date(r.created_at)<new Date(new Date(ctx.query.to).getTime()+86400e3));
    return rows.map(auditView);
  },
  async getNotifications(ctx){
    const rows=await entList(ctx.db,'notification',ctx.tenantId);
    return rows.map((r:any)=>({id:r.id,text:r.data.text,at:r.data.at,read:!r.data.read,...(r.data.link?{link:r.data.link}:{})})).filter((n:any)=>ctx.query.unread===undefined||String(n.read)!==String(ctx.query.unread==='true')).reverse();
  },
  async postNotificationsIdRead(ctx){
    const {entGet,entUpdate}=await import('./store.js');
    const row=await entGet(ctx.db,'notification',ctx.params.id,ctx.tenantId);
    await entUpdate(ctx.db,row,{read:true});return {ok:true};
  },
};
export const businessView=(t:any)=>({id:t!.id,name:t!.name,industrySlug:t!.industry_slug,currency:'EGP',timeZone:t.time_zone,version:t!.version});
export { memberView, createTrial };
