import fs from 'node:fs';
import type { Ctx, Handler } from './store.js';
import { entCreate, entGet, entList, entUpdate, audit, ensureCashAccount, cashEntry, cashBalance, uploadPathFor, escapeHtml } from './store.js';
import { uuid, err, parseMoney, fmtMoney, parseQty, fmtQty, proportional, hmacSha, stable, nowIso, dateOnly, queryRange } from '../shared/core.js';
import { productRow, applyMovement, lockBalance, createInvoice, addLine, canCost, canProfit } from './inventory.js';

async function unitFactor(db:any,ctx:Ctx,product:any,unitId?:string){
  if(!unitId)return {factor:1000n,name:product.unit};
  const rows=await entList(db,'product_unit',ctx.tenantId);
  const u=rows.find((r:any)=>r.id===unitId&&r.data.productId===product.id);
  if(!u)throw err.validation('الوحدة غير تابعة للصنف.');
  return {factor:parseQty(u.data.factor,'factor'),name:u.data.name};
}
function allocate(total:bigint,weights:bigint[]):bigint[]{
  const sum=weights.reduce((a,b)=>a+b,0n);
  if(total===0n)return weights.map(()=>0n);
  if(sum===0n)throw err.validation('لا يمكن توزيع النقل على سطور قيمتها صفر.');
  const parts=weights.map(w=>({q:(total*w)/sum,r:(total*w)%sum}));
  let left=total-parts.reduce((a,p)=>a+p.q,0n);
  const order=parts.map((p,i)=>i).sort((a,b)=>parts[b].r>parts[a].r?1:-1);
  for(const i of order){if(left<=0n)break;parts[i].q+=1n;left-=1n;}
  return parts.map(p=>p.q);
}
async function prepareLines(db:any,ctx:Ctx,kind:string,draft:any){
  const lines:any[]=[];
  for(const l of draft.lines){
    const p=await productRow(db,ctx.tenantId!,l.productId);
    const {factor,name:unitName}=await unitFactor(db,ctx,p,l.unitId);
    const qty=parseQty(l.quantity);const baseQty=(qty*factor)/1000n;
    const bonusBase=l.bonus?(parseQty(l.bonus,'bonus',true)*factor)/1000n:0n;
    const unitPrice=parseMoney(l.unitPrice,'unitPrice');const discount=parseMoney(l.discount,'discount');
    const gross=(unitPrice*qty+500n)/1000n;const lineTotal=gross-discount;
    if(lineTotal<0n)throw err.validation('خصم السطر أكبر من قيمته.');
    lines.push({product:p,unitId:l.unitId,unitName,factor,qty,baseQty,bonusBase,unitPrice,discount,lineTotal});
  }
  return lines;
}
async function previewInvoice(ctx:Ctx,kind:string,draft:any){
  const lines=await prepareLines(ctx.db,ctx,kind,draft);
  const alerts:string[]=[];let total=0n,cogs=0n;
  if(kind==='sale'){
    const byProduct=new Map<string,bigint>();
    for(const l of lines)byProduct.set(l.product.id,(byProduct.get(l.product.id)||0n)+l.baseQty);
    for(const [pid,need] of byProduct){
      const p=await productRow(ctx.db,ctx.tenantId!,pid);
      if(need>BigInt(p.qty))alerts.push(`المتاح من ${p.name} ${fmtQty(BigInt(p.qty))} فقط.`);
      else cogs+=proportional(BigInt(p.value),need,BigInt(p.qty));
    }
    total=lines.reduce((s,l)=>s+l.lineTotal,0n)+parseMoney(draft.deliveryCharge||'0.00');
  }else{
    total=lines.reduce((s,l)=>s+l.lineTotal,0n)+parseMoney(draft.inboundFreight||'0.00');
  }
  const deliveryCost=parseMoney(draft.deliveryCost||'0.00');const deliveryCharge=parseMoney(draft.deliveryCharge||'0.00');
  const after=kind==='sale'?(total-deliveryCharge)-cogs+deliveryCharge-deliveryCost:0n;
  // replacement gap
  let replacementGap:bigint|undefined;
  if(kind==='sale'){
    const quotes=await entList(ctx.db,'replacement_quote',ctx.tenantId);let repl=0n,ok=true;
    for(const l of lines){const q=quotes.filter((r:any)=>r.data.productId===l.product.id).sort((a:any,b:any)=>String(b.data.quotedAt).localeCompare(String(a.data.quotedAt)))[0];
      if(!q){ok=false;break;}repl+=(parseMoney(q.data.unitCost)*l.baseQty+500n)/1000n;}
    if(ok)replacementGap=(total-deliveryCharge)+deliveryCharge-deliveryCost-repl;
  }
  const token=hmacSha(stable({kind,draft,user:ctx.user.id,tenant:ctx.tenantId}));
  return {total:fmtMoney(total),...(canCost(ctx)&&kind==='sale'?{costOfGoods:fmtMoney(cogs)}:{}),
    ...(canProfit(ctx)&&kind==='sale'?{afterDelivery:fmtMoney(after),...(replacementGap!==undefined?{replacementGap:fmtMoney(replacementGap)}:{})}:{}),
    alerts,previewToken:token};
}
async function invoiceView(ctx:Ctx,inv:any){
  const lines=await ctx.db.query(`SELECT * FROM invoice_lines WHERE invoice_id=$1 AND tenant_id=$2 ORDER BY id`,[inv.id,ctx.tenantId]);
  const payments=await entList(ctx.db,'payment',ctx.tenantId);
  const returns=await entList(ctx.db,'return',ctx.tenantId);
  const d=inv.data||{};
  const partyName=inv.party_id?(await entList(ctx.db,'party',ctx.tenantId)).find((r:any)=>r.id===inv.party_id)?.data.name:undefined;
  const due=BigInt(inv.due_piasters),total=BigInt(inv.total_piasters);
  const paymentStatus=inv.status==='draft'?'unpaid':due===0n?'paid':due<total?'partial':(inv.party_id?'credit':'unpaid');
  return {header:{id:inv.id,code:inv.code,kind:inv.kind,...(inv.party_id?{partyId:inv.party_id}:{}),...(partyName?{partyName}:{}),status:inv.status,total:fmtMoney(total),due:fmtMoney(due),paymentStatus,version:inv.version,createdAt:new Date(inv.created_at).toISOString()},
    lines:lines.map((l:any)=>{const x={...l.data};if(!canCost(ctx)){delete x.cost;delete x.allocatedFreight;}return x;}),
    ...(d.inboundFreight?{inboundFreight:d.inboundFreight}:{}),...(d.freightPayee?{freightPayee:d.freightPayee}:{}),
    ...(d.deliveryCharge?{deliveryCharge:d.deliveryCharge}:{}),...(d.deliveryCost?{deliveryCost:d.deliveryCost}:{}),
    ...(d.dueDate?{dueDate:d.dueDate}:{}),...(d.supplierRef?{supplierRef:d.supplierRef}:{}),
    ...(canCost(ctx)&&d.costOfGoods?{costOfGoods:d.costOfGoods}:{}),
    ...(canProfit(ctx)&&d.grossProfit?{grossProfit:d.grossProfit}:{}),
    ...(canProfit(ctx)&&d.afterDelivery?{afterDelivery:d.afterDelivery}:{}),
    payments:payments.filter((r:any)=>(r.data.details?.allocations||[]).some((a:any)=>a.invoiceId===inv.id)).map((r:any)=>paymentView(r)),
    returns:returns.filter((r:any)=>r.data.invoiceId===inv.id).map((r:any)=>returnView(r))};
}
async function getInvoice(db:any,ctx:Ctx,id:string,kind?:string){
  const inv=await db.one(`SELECT * FROM invoices WHERE id=$1 AND tenant_id=$2 ${kind?'AND kind=$3':''}`,kind?[id,ctx.tenantId,kind]:[id,ctx.tenantId]);
  if(!inv)throw err.notFound('المستند غير موجود.');return inv;
}
async function postInvoice(db:any,ctx:Ctx,inv:any){
  const draft=inv.data.draft;const kind=inv.kind;
  const lines=await prepareLines(db,ctx,kind,draft);
  let total=0n,cogsTotal=0n;
  const freight=kind==='purchase'?parseMoney(draft.inboundFreight||'0.00'):0n;
  const freightAlloc=kind==='purchase'?allocate(freight,lines.map(l=>l.lineTotal)):lines.map(()=>0n);
  // lock in product order
  const sorted=[...lines].sort((a,b)=>a.product.id.localeCompare(b.product.id));
  for(const l of sorted)await lockBalance(db,ctx.tenantId!,l.product.id);
  if(kind==='sale'){
    const need=new Map<string,bigint>();for(const l of lines)need.set(l.product.id,(need.get(l.product.id)||0n)+l.baseQty);
    for(const [pid,q] of need){const p=await productRow(db,ctx.tenantId!,pid);if(q>BigInt(p.qty))throw err.conflict('INSUFFICIENT_STOCK',`المتاح من ${p.name} ${fmtQty(BigInt(p.qty))} فقط.`);}
  }
  const lineViews:any[]=[];
  for(let i=0;i<lines.length;i++){
    const l=lines[i];let cost=0n;
    if(kind==='purchase'){
      cost=l.lineTotal+freightAlloc[i];
      await applyMovement(db,ctx,{productId:l.product.id,documentId:inv.id,type:'in',qtyDelta:l.baseQty+l.bonusBase,valueDelta:cost});
    }else{
      const p=await productRow(db,ctx.tenantId!,l.product.id);
      cost=proportional(BigInt(p.value),l.baseQty,BigInt(p.qty));cogsTotal+=cost;
      await applyMovement(db,ctx,{productId:l.product.id,documentId:inv.id,type:'out',qtyDelta:-BigInt(l.baseQty),valueDelta:-cost});
    }
    const lv={productId:l.product.id,name:l.product.name,unit:l.unitName,factor:fmtQty(l.factor),quantity:fmtQty(l.qty),baseQuantity:fmtQty(l.baseQty),unitPrice:fmtMoney(l.unitPrice),discount:fmtMoney(l.discount),lineTotal:fmtMoney(l.lineTotal),...(l.bonusBase?{bonus:fmtQty(l.bonusBase)}:{}),...(kind==='purchase'?{allocatedFreight:fmtMoney(freightAlloc[i])}:{}),cost:fmtMoney(cost)};
    const lineId=await addLine(db,ctx,inv.id,lv);lineViews.push({id:lineId,...lv});
  }
  const goodsTotal=lines.reduce((s,l)=>s+l.lineTotal,0n);
  let due=0n;const accountId=await ensureCashAccount(db,ctx.tenantId!);
  const data={...inv.data};
  if(kind==='sale'){
    const deliveryCharge=parseMoney(draft.deliveryCharge||'0.00'),deliveryCost=parseMoney(draft.deliveryCost||'0.00');
    total=goodsTotal+deliveryCharge;
    data.deliveryCharge=fmtMoney(deliveryCharge);data.deliveryCost=fmtMoney(deliveryCost);
    data.costOfGoods=fmtMoney(cogsTotal);data.grossProfit=fmtMoney(goodsTotal-cogsTotal);data.afterDelivery=fmtMoney(goodsTotal-cogsTotal+deliveryCharge-deliveryCost);
    if(draft.customerId)due=total;else await cashEntry(db,ctx.tenantId!,accountId,total-deliveryCost,inv.code);
    if(draft.customerId&&deliveryCost>0n)await cashEntry(db,ctx.tenantId!,accountId,-deliveryCost,inv.code);
  }else{
    total=goodsTotal+freight;data.inboundFreight=fmtMoney(freight);data.freightPayee=draft.freightPayee;data.supplierRef=draft.supplierRef;
    if(draft.freightPayee==='supplier')due=total;
    else {due=goodsTotal;if(freight>0n)await cashEntry(db,ctx.tenantId!,accountId,-freight,inv.code);}
    // supplier invoices start as payable unless quick cash (party always present in draft)
  }
  await db.query(`UPDATE invoices SET status='posted',total_piasters=$2,due_piasters=$3,data=$4::jsonb,version=version+1 WHERE id=$1`,[inv.id,total.toString(),due.toString(),JSON.stringify(data)]);
  await audit(db,ctx.tenantId!,ctx.user.id,`${kind}.post`,inv.id);
  return getInvoice(db,ctx,inv.id,kind);
}
async function voidInvoice(ctx:Ctx,kind:string){
  return ctx.db.tx(async(db)=>{
    const inv=await getInvoice(db,ctx,ctx.params.id,kind);
    if(inv.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المستند اتغير.');
    if(inv.status!=='posted')throw err.conflict('ALREADY_REVIEWED','المستند مش مرحّل.');
    const returns=await entList(db,'return',ctx.tenantId);
    if(returns.some((r:any)=>r.data.invoiceId===inv.id))throw err.conflict('HAS_RETURNS','فيه مرتجعات مرتبطة، عالجها الأول.');
    const payments=await entList(db,'payment',ctx.tenantId);
    if(payments.some((r:any)=>r.data.status==='posted'&&(r.data.details?.allocations||[]).some((a:any)=>a.invoiceId===inv.id)))
      throw err.conflict('HAS_PAYMENTS','فيه دفعات غير مفكوكة مرتبطة بالمستند.');
    const movements=await db.query(`SELECT * FROM stock_movements WHERE document_id=$1 AND tenant_id=$2 ORDER BY created_at`,[inv.id,ctx.tenantId]);
    for(const m of movements){
      await applyMovement(db,ctx,{productId:m.product_id,documentId:inv.id,type:'reversal',qtyDelta:-BigInt(m.qty_delta_milli),valueDelta:-BigInt(m.value_delta_piasters),reason:ctx.body.reason});
    }
    // reverse cash entries tied to code
    const entries=await entList(db,'cash_entry',ctx.tenantId);
    for(const e of entries.filter((r:any)=>r.data.reference===inv.code&&!r.data.reversedBy)){
      await cashEntry(db,ctx.tenantId!,e.data.accountId,-BigInt(e.data.amountPiasters),inv.code+':void');
      await entUpdate(db,e,{reversedBy:'void'});
    }
    await db.query(`UPDATE invoices SET status='void',due_piasters=0,version=version+1 WHERE id=$1`,[inv.id]);
    await audit(db,ctx.tenantId!,ctx.user.id,`${kind}.void`,inv.id,'ok',ctx.body.reason);
    return invoiceView(ctx,await getInvoice(db,ctx,inv.id,kind));
  });
}
const returnView=(r:any)=>({id:r.id,invoiceId:r.data.invoiceId,credit:r.data.credit,returnedAt:r.data.returnedAt,...(r.data.priceVariance?{priceVariance:r.data.priceVariance}:{})});
async function createReturn(ctx:Ctx,kind:string){
  return ctx.db.tx(async(db)=>{
    const inv=await getInvoice(db,ctx,ctx.body.invoiceId,kind);
    if(inv.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المستند اتغير.');
    if(inv.status!=='posted')throw err.conflict('ALREADY_REVIEWED','المستند مش مرحّل.');
    let credit=0n,variance=0n;
    for(const rl of ctx.body.lines){
      const line=await db.one(`SELECT * FROM invoice_lines WHERE id=$1 AND invoice_id=$2 AND tenant_id=$3`,[rl.originalLineId,inv.id,ctx.tenantId]);
      if(!line)throw err.notFound('سطر المستند غير موجود.');
      const factor=parseQty(line.data.factor||'1');const qty=(parseQty(rl.quantity)*factor)/1000n;
      const originalBase=parseQty(line.data.baseQuantity);
      if(BigInt(line.returned_milli)+qty>originalBase)throw err.conflict('RETURN_EXCEEDS','المرتجع أكبر من المتبقي في السطر.');
      const lineTotal=parseMoney(line.data.lineTotal);const lineCredit=proportional(lineTotal,qty,originalBase);
      credit+=lineCredit;
      if(kind==='sale'){
        const cost=parseMoney(line.data.cost||'0.00');const costBack=proportional(cost,qty,originalBase);
        await applyMovement(db,ctx,{productId:line.product_id,documentId:inv.id,type:'return',qtyDelta:qty,valueDelta:costBack,reason:ctx.body.reason});
        if(rl.condition==='damaged')await applyMovement(db,ctx,{productId:line.product_id,documentId:inv.id,type:'damage',qtyDelta:-qty,valueDelta:-costBack,reason:'تالف من مرتجع'});
      }else{
        const p=await productRow(db,ctx.tenantId!,line.product_id);
        if(qty>BigInt(p.qty))throw err.conflict('INSUFFICIENT_STOCK','الكمية المتاحة أقل من مرتجع الشراء.');
        const valueOut=proportional(BigInt(p.value),qty,BigInt(p.qty));
        variance+=lineCredit-valueOut;
        await applyMovement(db,ctx,{productId:line.product_id,documentId:inv.id,type:'return',qtyDelta:-qty,valueDelta:-valueOut,reason:ctx.body.reason});
      }
      await db.query(`UPDATE invoice_lines SET returned_milli=returned_milli+$2 WHERE id=$1`,[line.id,qty.toString()]);
    }
    const due=BigInt(inv.due_piasters);const newDue=due>credit?due-credit:0n;
    await db.query(`UPDATE invoices SET due_piasters=$2,version=version+1 WHERE id=$1`,[inv.id,newDue.toString()]);
    const row=await entCreate(db,'return',ctx.tenantId!,{invoiceId:inv.id,kind,credit:fmtMoney(credit),creditPiasters:credit.toString(),returnedAt:nowIso(),reason:ctx.body.reason,lines:ctx.body.lines,...(kind==='purchase'?{priceVariance:fmtMoney(variance),priceVariancePiasters:variance.toString()}:{})});
    await audit(db,ctx.tenantId!,ctx.user.id,`${kind}.return`,inv.id,'ok',ctx.body.reason);
    return returnView(row);
  });
}
const partyView=async(ctx:Ctx,row:any)=>{
  const invoices=await ctx.db.query(`SELECT * FROM invoices WHERE tenant_id=$1 AND party_id=$2 AND status='posted'`,[ctx.tenantId,row.id]);
  const returns=await entList(ctx.db,'return',ctx.tenantId);
  let receivable=0n,payable=0n;
  for(const inv of invoices){if(inv.kind==='sale')receivable+=BigInt(inv.due_piasters);else payable+=BigInt(inv.due_piasters);}
  // unallocated payments / return credit beyond due handled as negative via payments below
  const payments=await entList(ctx.db,'payment',ctx.tenantId);
  for(const p of payments.filter((r:any)=>r.data.status==='posted'&&r.data.details?.partyId===row.id)){
    const allocated=(p.data.details.allocations||[]).reduce((s:bigint,a:any)=>s+parseMoney(a.amount),0n);
    const unalloc=parseMoney(p.data.details.amount)-allocated;
    if(p.data.details.type==='collection')receivable-=unalloc;
    if(p.data.details.type==='vendor_payment')payable-=unalloc;
    if(p.data.details.type==='customer_refund')receivable+=parseMoney(p.data.details.amount);
    if(p.data.details.type==='vendor_refund')payable+=parseMoney(p.data.details.amount);
  }
  return {id:row.id,name:row.data.name,...(row.data.phone?{phone:row.data.phone}:{}),customer:row.data.customer,supplier:row.data.supplier,version:row.version,receivable:fmtMoney(receivable),payable:fmtMoney(payable)};
};
const paymentView=(r:any)=>({id:r.id,code:r.data.code,at:r.data.at,status:r.data.status,details:r.data.details,version:r.version});
const expenseView=(r:any)=>({id:r.id,at:r.data.at,details:r.data.details,version:r.version,status:r.data.status});

export const commerceHandlers:Record<string,Handler>={
  async getSalesInvoices(ctx){return listInvoices(ctx,'sale');},
  async getPurchaseInvoices(ctx){return listInvoices(ctx,'purchase');},
  async getSalesInvoicesId(ctx){return invoiceView(ctx,await getInvoice(ctx.db,ctx,ctx.params.id,'sale'));},
  async getPurchaseInvoicesId(ctx){return invoiceView(ctx,await getInvoice(ctx.db,ctx,ctx.params.id,'purchase'));},
  async postSalesInvoicesPreview(ctx){return previewInvoice(ctx,'sale',ctx.body);},
  async postPurchaseInvoicesPreview(ctx){return previewInvoice(ctx,'purchase',ctx.body);},
  async postSalesInvoices(ctx){return createDraft(ctx,'sale');},
  async postPurchaseInvoices(ctx){return createDraft(ctx,'purchase');},
  async putSalesInvoicesId(ctx){return editDraft(ctx,'sale');},
  async putPurchaseInvoicesId(ctx){return editDraft(ctx,'purchase');},
  async postSalesInvoicesIdConfirm(ctx){return confirmInvoice(ctx,'sale');},
  async postPurchaseInvoicesIdPost(ctx){return confirmInvoice(ctx,'purchase');},
  async postSalesInvoicesIdVoid(ctx){return voidInvoice(ctx,'sale');},
  async postPurchaseInvoicesIdVoid(ctx){return voidInvoice(ctx,'purchase');},
  async postSalesReturns(ctx){return createReturn(ctx,'sale');},
  async postPurchaseReturns(ctx){return createReturn(ctx,'purchase');},
  async getSalesReturnsId(ctx){const r=await entGet(ctx.db,'return',ctx.params.id,ctx.tenantId);if(r.data.kind!=='sale')throw err.notFound();return returnView(r);},
  async getPurchaseReturnsId(ctx){const r=await entGet(ctx.db,'return',ctx.params.id,ctx.tenantId);if(r.data.kind!=='purchase')throw err.notFound();return returnView(r);},
  async getSalesInvoicesIdPdf(ctx){return pdfLink(ctx,'sale');},
  async getPurchaseInvoicesIdPdf(ctx){return pdfLink(ctx,'purchase');},
  // parties
  async getParties(ctx){
    let rows=await entList(ctx.db,'party',ctx.tenantId);
    if(ctx.query.kind==='customer')rows=rows.filter((r:any)=>r.data.customer);
    if(ctx.query.kind==='supplier')rows=rows.filter((r:any)=>r.data.supplier);
    if(ctx.query.search)rows=rows.filter((r:any)=>r.data.name.includes(ctx.query.search));
    return Promise.all(rows.map((r:any)=>partyView(ctx,r)));
  },
  async postParties(ctx){
    if(!ctx.body.customer&&!ctx.body.supplier)throw err.validation('اختار عميل أو مورد على الأقل.');
    const row=await entCreate(ctx.db,'party',ctx.tenantId!,ctx.body);
    return partyView(ctx,row);
  },
  async getPartiesId(ctx){return partyView(ctx,await entGet(ctx.db,'party',ctx.params.id,ctx.tenantId));},
  async patchPartiesId(ctx){
    const row=await entGet(ctx.db,'party',ctx.params.id,ctx.tenantId);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الطرف اتغير.');
    const updated=await entUpdate(ctx.db,row,ctx.body.changes);
    return partyView(ctx,updated);
  },
  async getPartiesIdStatement(ctx){
    const party=await entGet(ctx.db,'party',ctx.params.id,ctx.tenantId);
    const side=ctx.query.side;const {from,to}=queryRange(ctx.query);
    const kind=side==='customer'?'sale':'purchase';
    const invoices=await ctx.db.query(`SELECT * FROM invoices WHERE tenant_id=$1 AND party_id=$2 AND kind=$3 AND status='posted' ORDER BY created_at`,[ctx.tenantId,party.id,kind]);
    const payments=await entList(ctx.db,'payment',ctx.tenantId);
    const returns=await entList(ctx.db,'return',ctx.tenantId);
    const all:any[]=[];
    for(const inv of invoices)all.push({at:new Date(inv.created_at),reference:inv.code,direction:'debit',amount:BigInt(inv.total_piasters)});
    for(const r of returns.filter((x:any)=>x.data.kind===kind&&invoices.some((i:any)=>i.id===x.data.invoiceId)))
      all.push({at:new Date(r.data.returnedAt),reference:'مرتجع',direction:'credit',amount:BigInt(r.data.creditPiasters||'0')});
    for(const p of payments.filter((x:any)=>x.data.status==='posted'&&x.data.details?.partyId===party.id&&((side==='customer'&&x.data.details.type==='collection')||(side==='supplier'&&x.data.details.type==='vendor_payment'))))
      all.push({at:new Date(p.data.at),reference:p.data.code,direction:'credit',amount:parseMoney(p.data.details.amount)});
    all.sort((a,b)=>a.at-b.at);
    let opening=0n;const entries:any[]=[];let running=0n;
    for(const e of all){const signed=e.direction==='debit'?e.amount:-e.amount;
      if(e.at<from){opening+=signed;running+=signed;}
      else if(e.at<to){running+=signed;entries.push({at:e.at.toISOString(),reference:e.reference,direction:e.direction,amount:fmtMoney(e.amount),runningBalance:fmtMoney(running)});}}
    return {side,opening:fmtMoney(opening),closing:fmtMoney(running),entries};
  },
  // cash
  async getCashAccounts(ctx){
    await ensureCashAccount(ctx.db,ctx.tenantId!);
    const rows=await entList(ctx.db,'cash_account',ctx.tenantId);
    return Promise.all(rows.map(async(r:any)=>({id:r.id,name:r.data.name,kind:r.data.kind,balance:fmtMoney(await cashBalance(ctx.db,ctx.tenantId!,r.id))})));
  },
  async postCashAccounts(ctx){
    const row=await entCreate(ctx.db,'cash_account',ctx.tenantId!,ctx.body);
    return {id:row.id,name:row.data.name,kind:row.data.kind,balance:'0.00'};
  },
  async postCashTransfers(ctx){
    const amount=parseMoney(ctx.body.amount);if(amount<=0n)throw err.validation('المبلغ موجب.');
    if(ctx.body.fromAccountId===ctx.body.toAccountId)throw err.validation('التحويل بين حسابين مختلفين.');
    await entGet(ctx.db,'cash_account',ctx.body.fromAccountId,ctx.tenantId);
    await entGet(ctx.db,'cash_account',ctx.body.toAccountId,ctx.tenantId);
    const row=await entCreate(ctx.db,'cash_transfer',ctx.tenantId!,ctx.body);
    await cashEntry(ctx.db,ctx.tenantId!,ctx.body.fromAccountId,-amount,'transfer:'+row.id);
    await cashEntry(ctx.db,ctx.tenantId!,ctx.body.toAccountId,amount,'transfer:'+row.id);
    return {id:row.id,code:row.id.slice(0,8).toUpperCase()};
  },
  async getPayments(ctx){
    let rows=await entList(ctx.db,'payment',ctx.tenantId);
    if(ctx.query.accountId)rows=rows.filter((r:any)=>r.data.details.accountId===ctx.query.accountId);
    if(ctx.query.partyId)rows=rows.filter((r:any)=>r.data.details.partyId===ctx.query.partyId);
    return rows.reverse().map(paymentView);
  },
  async getPaymentsId(ctx){return paymentView(await entGet(ctx.db,'payment',ctx.params.id,ctx.tenantId));},
  async postPayments(ctx){
    return ctx.db.tx(async(db)=>{
      await entGet(db,'party',ctx.body.partyId,ctx.tenantId);
      await entGet(db,'cash_account',ctx.body.accountId,ctx.tenantId);
      const amount=parseMoney(ctx.body.amount);if(amount<=0n)throw err.validation('المبلغ موجب.');
      const allocations=ctx.body.allocations||[];
      if((ctx.body.type==='customer_refund'||ctx.body.type==='vendor_refund')){
        if(!ctx.body.returnId)throw err.validation('الرد يحتاج مرتجعًا مرتبطًا.');
        if(allocations.length)throw err.validation('الرد لا يقبل توزيعات.');
        await entGet(db,'return',ctx.body.returnId,ctx.tenantId);
      }
      if(new Set(allocations.map((a:any)=>a.invoiceId)).size!==allocations.length)throw err.validation('فاتورة مكررة في التوزيع.');
      let allocated=0n;
      for(const a of allocations){
        const inv=await getInvoice(db,ctx,a.invoiceId);
        const expectedKind=ctx.body.type==='collection'?'sale':'purchase';
        if(inv.kind!==expectedKind||inv.party_id!==ctx.body.partyId||inv.status!=='posted')throw err.validation('التوزيع على فاتورة غير مطابقة للطرف والجهة.');
        const amt=parseMoney(a.amount);if(amt<=0n||amt>BigInt(inv.due_piasters))throw err.validation('التوزيع أكبر من المستحق.');
        allocated+=amt;
        await db.query(`UPDATE invoices SET due_piasters=due_piasters-$2,version=version+1 WHERE id=$1`,[inv.id,amt.toString()]);
      }
      if(allocated>amount)throw err.validation('التوزيع أكبر من الدفعة.');
      const code='PAY-'+String((await entList(db,'payment',ctx.tenantId)).length+1).padStart(4,'0');
      const row=await entCreate(db,'payment',ctx.tenantId!,{code,at:nowIso(),status:'posted',details:ctx.body});
      const sign=(ctx.body.type==='collection'||ctx.body.type==='vendor_refund')?amount:-amount;
      await cashEntry(db,ctx.tenantId!,ctx.body.accountId,sign,code);
      await audit(db,ctx.tenantId!,ctx.user.id,'payment.post',row.id);
      return paymentView(row);
    });
  },
  async postPaymentsIdReverse(ctx){
    return ctx.db.tx(async(db)=>{
      const row=await entGet(db,'payment',ctx.params.id,ctx.tenantId);
      if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الدفعة اتغيرت.');
      if(row.data.status!=='posted')throw err.conflict('ALREADY_REVIEWED','الدفعة معكوسة بالفعل.');
      for(const a of row.data.details.allocations||[])
        await db.query(`UPDATE invoices SET due_piasters=due_piasters+$2,version=version+1 WHERE id=$1 AND tenant_id=$3`,[a.invoiceId,parseMoney(a.amount).toString(),ctx.tenantId]);
      const amount=parseMoney(row.data.details.amount);
      const sign=(row.data.details.type==='collection'||row.data.details.type==='vendor_refund')?-amount:amount;
      await cashEntry(db,ctx.tenantId!,row.data.details.accountId,sign,row.data.code+':reverse');
      const updated=await entUpdate(db,row,{status:'reversed',reason:ctx.body.reason});
      return paymentView(updated);
    });
  },
  async getExpenses(ctx){
    let rows=await entList(ctx.db,'expense',ctx.tenantId);
    if(ctx.query.accountId)rows=rows.filter((r:any)=>r.data.details.accountId===ctx.query.accountId);
    return rows.reverse().map(expenseView);
  },
  async postExpenses(ctx){
    await entGet(ctx.db,'cash_account',ctx.body.accountId,ctx.tenantId);
    const amount=parseMoney(ctx.body.amount);if(amount<=0n)throw err.validation('المبلغ موجب.');
    const row=await entCreate(ctx.db,'expense',ctx.tenantId!,{at:nowIso(),status:'posted',details:ctx.body});
    await cashEntry(ctx.db,ctx.tenantId!,ctx.body.accountId,-amount,'expense:'+row.id);
    return expenseView(row);
  },
  async postExpensesIdReverse(ctx){
    const row=await entGet(ctx.db,'expense',ctx.params.id,ctx.tenantId);
    if(row.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المصروف اتغير.');
    if(row.data.status!=='posted')throw err.conflict('ALREADY_REVIEWED','المصروف معكوس بالفعل.');
    await cashEntry(ctx.db,ctx.tenantId!,row.data.details.accountId,parseMoney(row.data.details.amount),'expense:'+row.id+':reverse');
    return expenseView(await entUpdate(ctx.db,row,{status:'reversed',reason:ctx.body.reason}));
  },
  // pricing
  async putCustomerPrices(ctx){
    await productRow(ctx.db,ctx.tenantId!,ctx.body.productId);
    await entGet(ctx.db,'party',ctx.body.partyId,ctx.tenantId);
    const rows=await entList(ctx.db,'customer_price',ctx.tenantId);
    const existing=rows.find((r:any)=>r.data.productId===ctx.body.productId&&r.data.partyId===ctx.body.partyId);
    if(existing){const u=await entUpdate(ctx.db,existing,{unitPrice:ctx.body.unitPrice});return {productId:u.data.productId,partyId:u.data.partyId,unitPrice:u.data.unitPrice};}
    const row=await entCreate(ctx.db,'customer_price',ctx.tenantId!,ctx.body);
    return {productId:row.data.productId,partyId:row.data.partyId,unitPrice:row.data.unitPrice};
  },
  async getCustomerPrices(ctx){
    const rows=await entList(ctx.db,'customer_price',ctx.tenantId);
    return rows.filter((r:any)=>r.data.partyId===ctx.query.partyId).map((r:any)=>({productId:r.data.productId,partyId:r.data.partyId,unitPrice:r.data.unitPrice}));
  },
  async postReplacementQuotes(ctx){
    await productRow(ctx.db,ctx.tenantId!,ctx.body.productId);
    if(ctx.body.supplierId)await entGet(ctx.db,'party',ctx.body.supplierId,ctx.tenantId);
    const row=await entCreate(ctx.db,'replacement_quote',ctx.tenantId!,ctx.body);
    return {productId:row.data.productId,unitCost:row.data.unitCost,quotedAt:row.data.quotedAt,...(row.data.supplierId?{supplierId:row.data.supplierId}:{})};
  },
  async getReplacementQuotes(ctx){
    const rows=await entList(ctx.db,'replacement_quote',ctx.tenantId);
    return rows.filter((r:any)=>r.data.productId===ctx.query.productId).map((r:any)=>({productId:r.data.productId,unitCost:r.data.unitCost,quotedAt:r.data.quotedAt,...(r.data.supplierId?{supplierId:r.data.supplierId}:{})}));
  },
  // reports
  async getReportsProfit(ctx){return profitReport(ctx);},
  async getReportsDashboard(ctx){
    const p=await profitReport(ctx);
    const payments=await entList(ctx.db,'payment',ctx.tenantId);
    const receipts=payments.filter((r:any)=>r.data.status==='posted'&&r.data.details.type==='collection').reduce((s:bigint,r:any)=>s+parseMoney(r.data.details.amount),0n);
    const low=await ctx.db.query(`SELECT count(*)::int c FROM products p LEFT JOIN inventory_balances b ON b.product_id=p.id AND b.tenant_id=p.tenant_id WHERE p.tenant_id=$1 AND p.reorder_level_milli IS NOT NULL AND COALESCE(b.qty_milli,0)<=p.reorder_level_milli`,[ctx.tenantId]);
    const invoices=await ctx.db.query(`SELECT * FROM invoices WHERE tenant_id=$1 AND status='posted' ORDER BY created_at DESC LIMIT 5`,[ctx.tenantId]);
    return {sales:p.sales,receipts:fmtMoney(receipts),lowStockCount:low[0].c,afterDelivery:p.afterDelivery,recent:invoices.map((i:any)=>({label:i.code,value:fmtMoney(BigInt(i.total_piasters))}))};
  },
  async getReportsBreakdown(ctx){
    const {from,to}=queryRange(ctx.query);
    const invoices=await ctx.db.query(`SELECT * FROM invoices WHERE tenant_id=$1 AND kind='sale' AND status='posted'`,[ctx.tenantId]);
    const inRange=invoices.filter((i:any)=>new Date(i.created_at)>=from&&new Date(i.created_at)<to);
    const map=new Map<string,{id:string,name:string,sales:bigint,profit:bigint}>();
    if(ctx.query.groupBy==='customer'){
      const parties=await entList(ctx.db,'party',ctx.tenantId);
      for(const inv of inRange){const id=inv.party_id||'cash';const name=parties.find((r:any)=>r.id===id)?.data.name||'نقدي';
        const cur=map.get(id)||{id,name,sales:0n,profit:0n};cur.sales+=BigInt(inv.total_piasters);cur.profit+=parseMoney(inv.data.afterDelivery||'0.00');map.set(id,cur);}
    }else{
      for(const inv of inRange){
        const lines=await ctx.db.query(`SELECT * FROM invoice_lines WHERE invoice_id=$1 AND tenant_id=$2`,[inv.id,ctx.tenantId]);
        for(const l of lines){const cur=map.get(l.product_id)||{id:l.product_id,name:l.data.name,sales:0n,profit:0n};
          cur.sales+=parseMoney(l.data.lineTotal);cur.profit+=parseMoney(l.data.lineTotal)-parseMoney(l.data.cost||'0.00');map.set(l.product_id,cur);}
      }
    }
    return [...map.values()].map(v=>({id:v.id,name:v.name,sales:fmtMoney(v.sales),profit:fmtMoney(v.profit)}));
  },
};
async function listInvoices(ctx:Ctx,kind:string){
  let rows=await ctx.db.query(`SELECT * FROM invoices WHERE tenant_id=$1 AND kind=$2 ORDER BY created_at DESC`,[ctx.tenantId,kind]);
  if(ctx.query.status)rows=rows.filter((r:any)=>r.status===ctx.query.status);
  if(ctx.query.partyId)rows=rows.filter((r:any)=>r.party_id===ctx.query.partyId);
  if(ctx.query.search)rows=rows.filter((r:any)=>r.code.includes(ctx.query.search));
  if(ctx.query.from)rows=rows.filter((r:any)=>new Date(r.created_at)>=new Date(ctx.query.from));
  if(ctx.query.to)rows=rows.filter((r:any)=>new Date(r.created_at)<new Date(new Date(ctx.query.to).getTime()+86400e3));
  const parties=await entList(ctx.db,'party',ctx.tenantId);
  return rows.map((inv:any)=>{const due=BigInt(inv.due_piasters),total=BigInt(inv.total_piasters);
    return {id:inv.id,code:inv.code,kind:inv.kind,...(inv.party_id?{partyId:inv.party_id,partyName:parties.find((r:any)=>r.id===inv.party_id)?.data.name}:{}),status:inv.status,total:fmtMoney(total),due:fmtMoney(due),paymentStatus:inv.status==='draft'?'unpaid':due===0n?'paid':due<total?'partial':'credit',version:inv.version,createdAt:new Date(inv.created_at).toISOString()};})
    .filter((r:any)=>!ctx.query.paymentStatus||r.paymentStatus===ctx.query.paymentStatus);
}
async function createDraft(ctx:Ctx,kind:string){
  const draft=ctx.body;
  await prepareLines(ctx.db,ctx,kind,draft); // validate refs
  const partyId=kind==='sale'?draft.customerId:draft.supplierId;
  if(partyId)await entGet(ctx.db,'party',partyId,ctx.tenantId);
  const inv=await ctx.db.tx(async(db)=>{
    const created=await createInvoice(db,ctx,kind,{draft},'draft',partyId,0n,0n);
    return getInvoice(db,ctx,created.id,kind);
  });
  // draft lines shown from draft content
  const lines=await prepareLines(ctx.db,ctx,kind,draft);
  const viewInv=await invoiceView(ctx,inv);
  viewInv.lines=lines.map((l:any)=>({id:uuid(),productId:l.product.id,name:l.product.name,unit:l.unitName,factor:fmtQty(l.factor),quantity:fmtQty(l.qty),baseQuantity:fmtQty(l.baseQty),unitPrice:fmtMoney(l.unitPrice),discount:fmtMoney(l.discount),lineTotal:fmtMoney(l.lineTotal)}));
  return viewInv;
}
async function editDraft(ctx:Ctx,kind:string){
  const inv=await getInvoice(ctx.db,ctx,ctx.params.id,kind);
  if(inv.status!=='draft')throw err.conflict('ALREADY_REVIEWED','المستند اترحّل خلاص.');
  if(inv.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المسودة اتغيرت.');
  await prepareLines(ctx.db,ctx,kind,ctx.body.draft);
  const partyId=kind==='sale'?ctx.body.draft.customerId:ctx.body.draft.supplierId;
  if(partyId)await entGet(ctx.db,'party',partyId,ctx.tenantId);
  const updated=await ctx.db.query(`UPDATE invoices SET data=$2::jsonb,party_id=$3,version=version+1 WHERE id=$1 AND tenant_id=$4 AND version=$5 RETURNING id`,[inv.id,JSON.stringify({draft:ctx.body.draft}),partyId??null,ctx.tenantId,inv.version]);
  if(!updated[0])throw err.conflict('STALE_VERSION','المسودة اتغيرت.');
  return createDraftView(ctx,kind,await getInvoice(ctx.db,ctx,inv.id,kind));
}
async function createDraftView(ctx:Ctx,kind:string,inv:any){
  const v=await invoiceView(ctx,inv);
  if(inv.data.draft){const lines=await prepareLines(ctx.db,ctx,kind,inv.data.draft);
    v.lines=lines.map((l:any)=>({id:uuid(),productId:l.product.id,name:l.product.name,unit:l.unitName,factor:fmtQty(l.factor),quantity:fmtQty(l.qty),baseQuantity:fmtQty(l.baseQty),unitPrice:fmtMoney(l.unitPrice),discount:fmtMoney(l.discount),lineTotal:fmtMoney(l.lineTotal)}));}
  return v;
}
async function confirmInvoice(ctx:Ctx,kind:string){
  return ctx.db.tx(async(db)=>{
    const inv=await getInvoice(db,ctx,ctx.params.id,kind);
    if(inv.status!=='draft')throw err.conflict('ALREADY_REVIEWED','المستند اترحّل خلاص.');
    if(inv.version!==ctx.body.version)throw err.conflict('STALE_VERSION','المسودة اتغيرت، عاين من جديد.');
    const preview=await previewInvoice({...ctx,db},kind,inv.data.draft);
    if(preview.previewToken!==ctx.body.previewToken)throw err.conflict('PREVIEW_EXPIRED','المعاينة انتهت، عاين من جديد.');
    if(preview.alerts.length)throw err.conflict('INSUFFICIENT_STOCK',preview.alerts[0]);
    const posted=await postInvoice(db,ctx,inv);
    return invoiceView({...ctx,db},posted);
  });
}
async function pdfLink(ctx:Ctx,kind:string){
  const inv=await getInvoice(ctx.db,ctx,ctx.params.id,kind);
  const v=await invoiceView(ctx,inv);
  const file=uploadPathFor(`invoice-${inv.id}.html`);
  const rows=v.lines.map((l:any)=>`<tr><td>${escapeHtml(l.name)}</td><td>${escapeHtml(l.quantity)} ${escapeHtml(l.unit)}</td><td>${escapeHtml(l.lineTotal)}</td></tr>`).join('');
  fs.writeFileSync(file,`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>${escapeHtml(inv.code)}</title><h1>فاتورة ${escapeHtml(inv.code)}</h1><table>${rows}</table><p>الإجمالي: ${v.header.total} جنيه</p></html>`);
  const row=await entCreate(ctx.db,'file',ctx.tenantId!,{purpose:'invoice-pdf',invoiceKind:kind,fileName:`invoice-${inv.code}.html`,mime:'text/html',sizeBytes:fs.statSync(file).size,state:'ready',path:file});
  return {url:`/api/v1/files/${row.id}/download`,expiresAt:new Date(Date.now()+3600e3).toISOString()};
}
async function profitReport(ctx:Ctx){
  const {from,to}=queryRange(ctx.query);
  const invoices=await ctx.db.query(`SELECT * FROM invoices WHERE tenant_id=$1 AND kind='sale' AND status='posted'`,[ctx.tenantId]);
  const inRange=invoices.filter((i:any)=>new Date(i.created_at)>=from&&new Date(i.created_at)<to);
  let sales=0n,cogs=0n,deliveryIncome=0n,deliveryCost=0n;
  for(const inv of inRange){
    const charge=parseMoney(inv.data.deliveryCharge||'0.00');
    sales+=BigInt(inv.total_piasters)-charge;deliveryIncome+=charge;
    deliveryCost+=parseMoney(inv.data.deliveryCost||'0.00');
    cogs+=parseMoney(inv.data.costOfGoods||'0.00');
  }
  const returns=await entList(ctx.db,'return',ctx.tenantId);
  let returnCredit=0n,purchaseVariance=0n;
  for(const r of returns.filter((x:any)=>new Date(x.data.returnedAt)>=from&&new Date(x.data.returnedAt)<to)){
    if(r.data.kind==='sale')returnCredit+=BigInt(r.data.creditPiasters||'0');
    if(r.data.kind==='purchase')purchaseVariance+=BigInt(r.data.priceVariancePiasters||'0');
  }
  sales-=returnCredit;
  const expenses=await entList(ctx.db,'expense',ctx.tenantId);
  const exp=expenses.filter((r:any)=>r.data.status==='posted'&&new Date(r.data.at)>=from&&new Date(r.data.at)<to).reduce((s:bigint,r:any)=>s+parseMoney(r.data.details.amount),0n);
  const movements=await ctx.db.query(`SELECT * FROM stock_movements WHERE tenant_id=$1 AND type='damage'`,[ctx.tenantId]);
  const stockLoss=movements.filter((m:any)=>new Date(m.created_at)>=from&&new Date(m.created_at)<to).reduce((s:bigint,m:any)=>s-BigInt(m.value_delta_piasters),0n);
  const after=sales-cogs+deliveryIncome-deliveryCost;
  const operating=after-exp-stockLoss+purchaseVariance;
  return {sales:fmtMoney(sales),costOfGoods:fmtMoney(cogs),deliveryIncome:fmtMoney(deliveryIncome),deliveryCost:fmtMoney(deliveryCost),afterDelivery:fmtMoney(after),expenses:fmtMoney(exp),stockLoss:fmtMoney(stockLoss),purchaseVariance:fmtMoney(purchaseVariance),operatingResult:fmtMoney(operating)};
}
export { invoiceView, getInvoice, returnView, paymentView };
