import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setup, makeTenant, key, auth, WEB } from './helpers.js';

let db:any, req:any, token:string, tenantId:string, productId:string;
const purchaseKey=key();

beforeAll(async()=>{
  ({db,req}=await setup());
  ({token,tenantId}=await makeTenant(req));
});
afterAll(async()=>{await db.close();});

describe('P0 acceptance',()=>{
  it('creates product and rejects Arabic-normalized duplicate',async()=>{
    const r=await req.post('/api/v1/products').set(auth(token)).set('Idempotency-Key',key())
      .send({name:'أكواب ورق ٨ أونصة',unit:'باكت'});
    expect(r.status).toBe(200);
    expect(r.body.data.available).toBe('0');
    productId=r.body.data.id;
    const dup=await req.post('/api/v1/products').set(auth(token)).set('Idempotency-Key',key())
      .send({name:'اكواب  ورق 8 أونصة',unit:'باكت'});
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_REFERENCE');
    const list=await req.get('/api/v1/products').set(auth(token));
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.requestId).toBeTruthy();
  });

  it('purchase 200 x goods 4800 + freight 200 => avg 25, value 5000',async()=>{
    const r=await req.post('/api/v1/purchases').set(auth(token)).set('Idempotency-Key',purchaseKey)
      .send({productId,quantity:200,goodsTotal:'4800.00',inboundFreight:'200.00'});
    expect(r.status).toBe(200);
    expect(r.body.data.available).toBe('200');
    expect(r.body.data.stockValue).toBe('5000.00');
    expect(r.body.data.averageCost).toBe('25.000000');
  });

  it('idempotent replay returns same result without double stock; conflict on different body',async()=>{
    const replay=await req.post('/api/v1/purchases').set(auth(token)).set('Idempotency-Key',purchaseKey)
      .send({productId,quantity:200,goodsTotal:'4800.00',inboundFreight:'200.00'});
    expect(replay.status).toBe(200);
    expect(replay.body.data.available).toBe('200');
    const list=await req.get('/api/v1/products').set(auth(token));
    expect(list.body.data[0].available).toBe('200');
    const conflict=await req.post('/api/v1/purchases').set(auth(token)).set('Idempotency-Key',purchaseKey)
      .send({productId,quantity:201,goodsTotal:'4800.00',inboundFreight:'200.00'});
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('sale 30 x 29 delivery 90 => gross 120 afterDelivery 30',async()=>{
    const r=await req.post('/api/v1/sales').set(auth(token)).set('Idempotency-Key',key())
      .send({productId,quantity:30,unitPrice:'29.00',deliveryCost:'90.00'});
    expect(r.status).toBe(200);
    expect(r.body.data.available).toBe('170');
    expect(r.body.data.salesTotal).toBe('870.00');
    expect(r.body.data.costOfGoods).toBe('750.00');
    expect(r.body.data.grossProfit).toBe('120.00');
    expect(r.body.data.afterDelivery).toBe('30.00');
  });

  it('oversell 171 vs 170 => 409 INSUFFICIENT_STOCK and no change',async()=>{
    const r=await req.post('/api/v1/sales').set(auth(token)).set('Idempotency-Key',key())
      .send({productId,quantity:171,unitPrice:'29.00',deliveryCost:'0.00'});
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');
    const list=await req.get('/api/v1/products').set(auth(token));
    expect(list.body.data[0].available).toBe('170');
    expect(list.body.data[0].value).toBe('4250.00');
  });

  it('concurrent last-unit sales: only one succeeds',async()=>{
    const p=await req.post('/api/v1/products').set(auth(token)).set('Idempotency-Key',key())
      .send({name:'غطاء بلاستيك',unit:'كرتونة'});
    const pid=p.body.data.id;
    await req.post('/api/v1/purchases').set(auth(token)).set('Idempotency-Key',key())
      .send({productId:pid,quantity:1,goodsTotal:'10.00',inboundFreight:'0.00'});
    const sale=()=>req.post('/api/v1/sales').set(auth(token)).set('Idempotency-Key',key())
      .send({productId:pid,quantity:1,unitPrice:'15.00',deliveryCost:'0.00'});
    const [a,b]=await Promise.all([sale(),sale()]);
    expect([a.status,b.status].sort()).toEqual([200,409]);
    const got=await req.get(`/api/v1/products/${pid}`).set(auth(token));
    expect(got.body.data.available).toBe('0');
  });

  it('rejects extra fields and missing idempotency key',async()=>{
    const extra=await req.post('/api/v1/products').set(auth(token)).set('Idempotency-Key',key())
      .send({name:'س',unit:'قطعة',hack:true});
    expect(extra.status).toBe(422);
    const noKey=await req.post('/api/v1/products').set(auth(token)).send({name:'س',unit:'قطعة'});
    expect(noKey.status).toBe(422);
  });
});

describe('isolation, permissions, refresh',()=>{
  it('tenant isolation: other tenant cannot see product',async()=>{
    const other=await makeTenant(req,'other@test.local');
    const got=await req.get(`/api/v1/products/${productId}`).set(auth(other.token));
    expect(got.status).toBe(404);
    const list=await req.get('/api/v1/products').set(auth(other.token));
    expect(list.body.data).toHaveLength(0);
  });

  it('sales role sees no cost/profit fields; viewer cannot sell',async()=>{
    const {randomUUID}=await import('node:crypto');
    const mk=async(email:string,role:string)=>{
      const reg=await req.post('/api/v1/auth/register').set('Idempotency-Key',key())
        .send({name:role,identifier:email,password:'password123'});
      await db.query(`INSERT INTO memberships(id,tenant_id,user_id,role) VALUES($1,$2,$3,$4)`,
        [randomUUID(),tenantId,reg.body.data.userId,role]);
      const sw=await req.post('/api/v1/auth/switch-tenant').set(auth(reg.body.data.accessToken)).send({tenantId});
      return sw.body.data.accessToken;
    };
    const salesToken=await mk('sales@test.local','sales');
    const list=await req.get('/api/v1/products').set(auth(salesToken));
    expect(list.status).toBe(200);
    expect(list.body.data[0].value).toBeUndefined();
    expect(list.body.data[0].averageCost).toBeUndefined();
    const sale=await req.post('/api/v1/sales').set(auth(salesToken)).set('Idempotency-Key',key())
      .send({productId,quantity:1,unitPrice:'29.00',deliveryCost:'0.00'});
    expect(sale.status).toBe(200);
    expect(sale.body.data.costOfGoods).toBeUndefined();
    expect(sale.body.data.grossProfit).toBeUndefined();
    expect(sale.body.data.afterDelivery).toBeUndefined();
    const viewerToken=await mk('viewer@test.local','viewer');
    const denied=await req.post('/api/v1/sales').set(auth(viewerToken)).set('Idempotency-Key',key())
      .send({productId,quantity:1,unitPrice:'29.00',deliveryCost:'0.00'});
    expect(denied.status).toBe(403);
  });

  it('refresh requires the web client header, checks CSRF when sent, and rotates',async()=>{
    const login=await req.post('/api/v1/auth/login').send({identifier:'hazem@test.local',password:'password123'});
    expect(login.status).toBe(200);
    const cookies=(login.headers['set-cookie'] as string[]).map(c=>c.split(';')[0]);
    const csrf=cookies.find(c=>c.startsWith('supplier_csrf='))!.split('=')[1];
    const noClient=await req.post('/api/v1/auth/refresh').set('Cookie',cookies.join('; '));
    expect(noClient.status).toBe(403);
    const badCsrf=await req.post('/api/v1/auth/refresh').set(WEB).set('Cookie',cookies.join('; ')).set('X-CSRF-Token','wrong');
    expect(badCsrf.status).toBe(403);
    const badOrigin=await req.post('/api/v1/auth/refresh').set(WEB).set('Cookie',cookies.join('; ')).set('Origin','https://evil.example');
    expect(badOrigin.status).toBe(403);
    const ok=await req.post('/api/v1/auth/refresh').set(WEB).set('Cookie',cookies.join('; ')).set('X-CSRF-Token',decodeURIComponent(csrf));
    expect(ok.status).toBe(200);
    expect(ok.body.data.accessToken).toBeTruthy();
    // the access token of the rotated-away session is dead too
    expect((await req.get('/api/v1/me').set(auth(login.body.data.accessToken))).status).toBe(401);
    const reuse=await req.post('/api/v1/auth/refresh').set(WEB).set('Cookie',cookies.join('; ')).set('X-CSRF-Token',decodeURIComponent(csrf));
    expect(reuse.status).toBe(401);
  });
});
