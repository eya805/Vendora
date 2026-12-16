import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setup, makeTenant, makeAdmin, key, auth } from './helpers.js';

let db:any, req:any, token:string, tenantId:string, productId:string;
beforeAll(async()=>{
  ({db,req}=await setup());
  ({token,tenantId}=await makeTenant(req,'owner2@test.local'));
  const p=await req.post('/api/v1/products').set(auth(token)).set('Idempotency-Key',key())
    .send({name:'أكواب ورق',unit:'باكت'});
  productId=p.body.data.id;
  await req.post('/api/v1/purchases').set(auth(token)).set('Idempotency-Key',key())
    .send({productId,quantity:100,goodsTotal:'2400.00',inboundFreight:'100.00'});
});
afterAll(async()=>{await db.close();});

async function uploadFile(purpose:string,fileName:string,mime:string,content:Buffer){
  const up=await req.post('/api/v1/files/uploads').set(auth(token)).set('Idempotency-Key',key())
    .send({purpose,fileName,mime,sizeBytes:content.length});
  expect(up.status).toBe(200);
  const put=await req.put(up.body.data.uploadUrl).set('Content-Type',mime).send(content);
  expect(put.status).toBe(200);
  const done=await req.post(`/api/v1/files/${up.body.data.id}/complete`).set(auth(token)).set('Idempotency-Key',key()).send({});
  expect(done.status).toBe(200);
  expect(done.body.data.state).toBe('ready');
  return up.body.data.id;
}

describe('invoices, returns, parties, payments',()=>{
  it('draft -> preview -> confirm reduces stock; return restores; void reverses',async()=>{
    const draftBody={lines:[{productId,quantity:'10',unitPrice:'29.00',discount:'0.00'}],deliveryCharge:'0.00',deliveryCost:'10.00'};
    const draft=await req.post('/api/v1/sales-invoices').set(auth(token)).set('Idempotency-Key',key()).send(draftBody);
    expect(draft.status).toBe(200);
    const invId=draft.body.data.header.id, version=draft.body.data.header.version;
    const preview=await req.post('/api/v1/sales-invoices/preview').set(auth(token)).send(draftBody);
    expect(preview.status).toBe(200);
    expect(preview.body.data.total).toBe('290.00');
    const confirm=await req.post(`/api/v1/sales-invoices/${invId}/confirm`).set(auth(token)).set('Idempotency-Key',key())
      .send({version,previewToken:preview.body.data.previewToken});
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.header.status).toBe('posted');
    let prod=await req.get(`/api/v1/products/${productId}`).set(auth(token));
    expect(prod.body.data.available).toBe('90');
    const lineId=confirm.body.data.lines[0].id;
    const ret=await req.post('/api/v1/sales-returns').set(auth(token)).set('Idempotency-Key',key())
      .send({invoiceId:invId,version:confirm.body.data.header.version,reason:'العميل رجّع',lines:[{originalLineId:lineId,quantity:'2',condition:'resalable'}]});
    expect(ret.status).toBe(200);
    prod=await req.get(`/api/v1/products/${productId}`).set(auth(token));
    expect(prod.body.data.available).toBe('92');
    // void a fresh quick sale invoice
    const sale=await req.post('/api/v1/sales').set(auth(token)).set('Idempotency-Key',key())
      .send({productId,quantity:2,unitPrice:'29.00',deliveryCost:'0.00'});
    const inv=await req.get(`/api/v1/sales-invoices/${sale.body.data.invoiceId}`).set(auth(token));
    const voided=await req.post(`/api/v1/sales-invoices/${sale.body.data.invoiceId}/void`).set(auth(token)).set('Idempotency-Key',key())
      .send({version:inv.body.data.header.version,reason:'غلطة إدخال'});
    expect(voided.status).toBe(200);
    prod=await req.get(`/api/v1/products/${productId}`).set(auth(token));
    expect(prod.body.data.available).toBe('92');
  });

  it('party + collection payment + statement',async()=>{
    const party=await req.post('/api/v1/parties').set(auth(token)).set('Idempotency-Key',key())
      .send({name:'محل النور',customer:true,supplier:false});
    expect(party.status).toBe(200);
    const accounts=await req.get('/api/v1/cash-accounts').set(auth(token));
    expect(accounts.body.data.length).toBeGreaterThan(0);
    const pay=await req.post('/api/v1/payments').set(auth(token)).set('Idempotency-Key',key())
      .send({partyId:party.body.data.id,accountId:accounts.body.data[0].id,type:'collection',amount:'100.00'});
    expect(pay.status).toBe(200);
    const st=await req.get(`/api/v1/parties/${party.body.data.id}/statement`).set(auth(token));
    expect(st.status).toBe(200);
  });

  it('profit report responds for owner',async()=>{
    const r=await req.get('/api/v1/reports/profit').set(auth(token));
    expect(r.status).toBe(200);
  });
});

describe('files, import, export',()=>{
  it('CSV import preview/commit creates product; export job produces file',async()=>{
    const csv=Buffer.from('name,unit\nمناديل ورق,كرتونة\n','utf8');
    const fileId=await uploadFile('import','products.csv','text/csv',csv);
    const preview=await req.post('/api/v1/imports/preview').set(auth(token)).send({fileId,entity:'products'});
    expect(preview.status).toBe(200);
    expect(preview.body.data.validRows).toBe(1);
    const commit=await req.post(`/api/v1/imports/${preview.body.data.id}/commit`).set(auth(token)).set('Idempotency-Key',key())
      .send({version:preview.body.data.version});
    expect(commit.status).toBe(202);
    expect(commit.body.data.state).toBe('done');
    const list=await req.get('/api/v1/products').set(auth(token));
    expect(list.body.data.some((p:any)=>p.name==='مناديل ورق')).toBe(true);
    const exp=await req.post('/api/v1/exports').set(auth(token)).set('Idempotency-Key',key()).send({report:'products'});
    expect(exp.status).toBe(202);
    expect(exp.body.data.state).toBe('done');
    const job=await req.get(`/api/v1/jobs/${exp.body.data.id}`).set(auth(token));
    expect(job.body.data.outputFileId).toBeTruthy();
    const dl=await req.get(`/api/v1/files/${job.body.data.outputFileId}/download`).set(auth(token));
    const content=await req.get(dl.body.data.url);
    expect(content.text).toContain('أكواب ورق');
  });
});

describe('billing manual flow + operator scope',()=>{
  it('receipt upload -> request -> operator match/approve -> active subscription',async()=>{
    const plans=await req.get('/api/v1/public/plans');
    expect(plans.status).toBe(200);
    const plan=plans.body.data[0];
    const pdf=Buffer.from('%PDF-1.4 fake receipt content for tests');
    const fileId=await uploadFile('receipt','receipt.pdf','application/pdf',pdf);
    const created=await req.post('/api/v1/billing/requests').set(auth(token)).set('Idempotency-Key',key())
      .send({planId:plan.id,planVersion:plan.version,channel:'instapay',reference:'REF-123',amount:plan.monthlyPrice,paidAt:new Date().toISOString(),fileId});
    expect(created.status).toBe(200);
    expect(created.body.data.status).toBe('pending');
    // password-only operator login, bootstrapped from explicit values
    const {token:opToken}=await makeAdmin(db,req);
    // scope separation
    expect((await req.get('/api/v1/admin/overview').set(auth(token))).status).toBe(403);
    expect((await req.get('/api/v1/products').set(auth(opToken))).status).toBe(403);
    const queue=await req.get('/api/v1/admin/payments?status=pending').set(auth(opToken));
    expect(queue.status).toBe(200);
    const row=queue.body.data.find((r:any)=>r.request.id===created.body.data.id);
    expect(row).toBeTruthy();
    const overview=await req.get('/api/v1/admin/overview').set(auth(opToken));
    expect(overview.status).toBe(200);
    expect(overview.body.data.queue).toHaveLength(1);
    expect(overview.body.data.queue[0].request.id).toBe(created.body.data.id);
    expect(overview.body.data.queue[0].tenantId).toBe(tenantId);
    expect(overview.body.data.queue[0].businessName).toBeTruthy();
    expect(overview.body.data.queue[0].label).toBeUndefined();
    const matched=await req.post(`/api/v1/admin/payments/${created.body.data.id}/match`).set(auth(opToken)).set('Idempotency-Key',key())
      .send({version:row.request.version,receivingEntryRef:'ENTRY-1',amount:plan.monthlyPrice,receivedAt:new Date().toISOString()});
    expect(matched.status).toBe(200);
    expect(matched.body.data.matched).toBe(true);
    const approved=await req.post(`/api/v1/admin/payments/${created.body.data.id}/approve`).set(auth(opToken)).set('Idempotency-Key',key())
      .send({version:matched.body.data.row.request.version,expectedStart:matched.body.data.start,expectedEnd:matched.body.data.end});
    expect(approved.status).toBe(200);
    expect(approved.body.data.subscription.state).toBe('active');
    const sub=await req.get('/api/v1/billing/subscription').set(auth(token));
    expect(sub.body.data.state).toBe('active');
  });
});
