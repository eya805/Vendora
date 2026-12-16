import type { Ctx, Handler } from './store.js';
import { entCreate, entGet, entList, entUpdate, audit, ensureWarehouse, ensureCashAccount, cashEntry, view } from './store.js';
import { uuid, err, parseMoney, fmtMoney, parseQty, fmtQty, avgCost, proportional, normalizeArabic, nowIso } from '../shared/core.js';

export const canCost=(ctx:Ctx)=>ctx.permissions.has('catalog.cost');
export const canProfit=(ctx:Ctx)=>ctx.permissions.has('reports.profit')&&canCost(ctx);
export async function productRow(db:any,tenantId:string,id:string){
  const p=await db.one(`SELECT p.*,COALESCE(b.qty_milli,0) AS qty,COALESCE(b.value_piasters,0) AS value,COALESCE(b.version,1) AS balance_version FROM products p LEFT JOIN inventory_balances b ON b.product_id=p.id AND b.tenant_id=p.tenant_id WHERE p.id=$1 AND p.tenant_id=$2`,[id,tenantId]);
  if(!p)throw err.notFound('الصنف غير موجود.');
  return p;
}
export function productView(ctx:Ctx,p:any){
  const qty=BigInt(p.qty??0),value=BigInt(p.value??0);
  return {id:p.id,name:p.name,unit:p.unit,available:fmtQty(qty),version:p.version,archived:p.archived,
    ...(canCost(ctx)?{value:fmtMoney(value),...(qty>0n?{averageCost:avgCost(value,qty)}:{})}:{}),
    ...(p.sku?{sku:p.sku}:{}),...(p.barcode?{barcode:p.barcode}:{}),
    ...(p.reorder_level_milli!=null?{reorderLevel:fmtQty(BigInt(p.reorder_level_milli))}:{}),
    ...(p.category_id?{categoryId:p.category_id}:{}),fields:p.fields||[]};
}
async function lockBalance(db:any,tenantId:string,productId:string){
  const warehouseId=await ensureWarehouse(db,tenantId);
  await db.query(`INSERT INTO inventory_balances(tenant_id,product_id,warehouse_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[tenantId,productId,warehouseId]);
  const bal=await db.one(`SELECT * FROM inventory_balances WHERE tenant_id=$1 AND product_id=$2 AND warehouse_id=$3 FOR UPDATE`,[tenantId,productId,warehouseId]);
  return {warehouseId,bal};
}
export async function applyMovement(db:any,ctx:Ctx,args:{productId:string,documentId?:string,type:string,qtyDelta:bigint,valueDelta:bigint,reason?:string}){
  const {warehouseId,bal}=await lockBalance(db,ctx.tenantId!,args.productId);
  const qty=BigInt(bal.qty_milli)+args.qtyDelta;
  if(qty<0n)throw err.conflict('INSUFFICIENT_STOCK',`المتاح ${fmtQty(BigInt(bal.qty_milli))} فقط.`,[{field:'quantity',message:'قلّل الكمية المطلوبة.'}]);
  const value=BigInt(bal.value_piasters)+args.valueDelta;
  await db.query(`UPDATE inventory_balances SET qty_milli=$4,value_piasters=$5,version=version+1 WHERE tenant_id=$1 AND product_id=$2 AND warehouse_id=$3`,[ctx.tenantId,args.productId,warehouseId,qty.toString(),value.toString()]);
  const movementId=uuid();
  await db.query(`INSERT INTO stock_movements(id,tenant_id,product_id,warehouse_id,document_id,type,qty_delta_milli,value_delta_piasters,balance_after_milli,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [movementId,ctx.tenantId,args.productId,warehouseId,args.documentId??null,args.type,args.qtyDelta.toString(),args.valueDelta.toString(),qty.toString(),args.reason??null]);
  return {movementId,qty,value,warehouseId,beforeQty:BigInt(bal.qty_milli),beforeValue:BigInt(bal.value_piasters)};
}
export async function nextCode(db:any,tenantId:string,kind:string){
  const rows=await db.query(`SELECT count(*)::int AS c FROM invoices WHERE tenant_id=$1 AND kind=$2`,[tenantId,kind]);
  const prefix=kind==='sale'?'S':'P';return `${prefix}-${new Date().getFullYear()}-${String(rows[0].c+1).padStart(4,'0')}`;
}
export async function createInvoice(db:any,ctx:Ctx,kind:string,data:any,status='posted',partyId?:string,total=0n,due=0n){
  const id=uuid();const code=await nextCode(db,ctx.tenantId!,kind);
  await db.query(`INSERT INTO invoices(id,tenant_id,kind,code,party_id,status,total_piasters,due_piasters,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [id,ctx.tenantId,kind,code,partyId??null,status,total.toString(),due.toString(),JSON.stringify(data)]);
  return {id,code};
}
export async function addLine(db:any,ctx:Ctx,invoiceId:string,line:any){
  const id=uuid();
  await db.query(`INSERT INTO invoice_lines(id,tenant_id,invoice_id,product_id,data) VALUES($1,$2,$3,$4,$5::jsonb)`,[id,ctx.tenantId,invoiceId,line.productId,JSON.stringify({...line,id})]);
  return id;
}

export const inventoryHandlers:Record<string,Handler>={
  async getProducts(ctx){
    let rows=await ctx.db.query(`SELECT p.*,COALESCE(b.qty_milli,0) AS qty,COALESCE(b.value_piasters,0) AS value FROM products p LEFT JOIN inventory_balances b ON b.product_id=p.id AND b.tenant_id=p.tenant_id WHERE p.tenant_id=$1 ORDER BY p.created_at,p.id`,[ctx.tenantId]);
    if(ctx.query.search){const q=normalizeArabic(String(ctx.query.search));rows=rows.filter((p:any)=>p.normalized_name.includes(q));}
    if(ctx.query.archived!==undefined)rows=rows.filter((p:any)=>String(p.archived)===String(ctx.query.archived));
    else rows=rows.filter((p:any)=>!p.archived);
    return rows.map((p:any)=>productView(ctx,p));
  },
  async postProducts(ctx){
    const name=String(ctx.body.name||'').trim();const unit=String(ctx.body.unit||'').trim();
    if(!name||!unit)throw err.validation('الاسم والوحدة مطلوبان.');
    const id=uuid();
    try{
      await ctx.db.tx(async(db)=>{
        await db.query(`INSERT INTO products(id,tenant_id,name,normalized_name,unit) VALUES($1,$2,$3,$4,$5)`,[id,ctx.tenantId,name,normalizeArabic(name),unit]);
        const wh=await ensureWarehouse(db,ctx.tenantId!);
        await db.query(`INSERT INTO inventory_balances(tenant_id,product_id,warehouse_id) VALUES($1,$2,$3)`,[ctx.tenantId,id,wh]);
        await entCreate(db,'product_unit',ctx.tenantId!,{productId:id,name:unit,factor:'1'});
      });
    }catch(e:any){if(String(e.message).includes('unique')||e.code==='23505')throw err.conflict('DUPLICATE_REFERENCE','الصنف موجود بالفعل بنفس الاسم والوحدة.');throw e;}
    return productView(ctx,await productRow(ctx.db,ctx.tenantId!,id));
  },
  async getProductsId(ctx){return productView(ctx,await productRow(ctx.db,ctx.tenantId!,ctx.params.id));},
  async patchProductsId(ctx){
    const p=await productRow(ctx.db,ctx.tenantId!,ctx.params.id);
    if(p.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الصنف اتغير، حدّث وحاول تاني.');
    if(ctx.body.categoryId)await entGet(ctx.db,'product_category',ctx.body.categoryId,ctx.tenantId);
    try{
      await ctx.db.query(`UPDATE products SET name=$2,normalized_name=$3,sku=$4,barcode=$5,reorder_level_milli=$6,category_id=$7,fields=$8::jsonb,version=version+1 WHERE id=$1 AND tenant_id=$9`,
      [p.id,ctx.body.name,normalizeArabic(ctx.body.name),ctx.body.sku??p.sku,ctx.body.barcode??p.barcode,ctx.body.reorderLevel?parseQty(ctx.body.reorderLevel,'reorderLevel',true).toString():p.reorder_level_milli,ctx.body.categoryId??p.category_id,JSON.stringify(ctx.body.fields??p.fields??[]),ctx.tenantId]);
    }catch(e:any){if(e.code==='23505'||String(e.message).includes('unique'))throw err.conflict('DUPLICATE_REFERENCE','الاسم مكرر.');throw e;}
    return productView(ctx,await productRow(ctx.db,ctx.tenantId!,p.id));
  },
  async postProductsIdArchive(ctx){
    const p=await productRow(ctx.db,ctx.tenantId!,ctx.params.id);
    if(p.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الصنف اتغير.');
    if(BigInt(p.qty)!==0n)throw err.conflict('STOCK_NOT_ZERO','صفّر الرصيد قبل الأرشفة.');
    await ctx.db.query(`UPDATE products SET archived=true,version=version+1 WHERE id=$1`,[p.id]);
    return productView(ctx,await productRow(ctx.db,ctx.tenantId!,p.id));
  },
  async getProductsIdUnits(ctx){
    await productRow(ctx.db,ctx.tenantId!,ctx.params.id);
    const rows=await entList(ctx.db,'product_unit',ctx.tenantId);
    return rows.filter((r:any)=>r.data.productId===ctx.params.id).map((r:any)=>({id:r.id,name:r.data.name,factor:r.data.factor,...(r.data.barcode?{barcode:r.data.barcode}:{})}));
  },
  async postProductsIdUnits(ctx){
    const p=await productRow(ctx.db,ctx.tenantId!,ctx.params.id);
    if(p.version!==ctx.body.version)throw err.conflict('STALE_VERSION','الصنف اتغير.');
    parseQty(ctx.body.factor,'factor');
    const existing=await entList(ctx.db,'product_unit',ctx.tenantId);
    if(ctx.body.barcode&&existing.some((r:any)=>r.data.barcode===ctx.body.barcode))throw err.conflict('DUPLICATE_REFERENCE','الباركود مستخدم.');
    const row=await entCreate(ctx.db,'product_unit',ctx.tenantId!,{productId:p.id,name:ctx.body.name,factor:String(ctx.body.factor),...(ctx.body.barcode?{barcode:ctx.body.barcode}:{})});
    await ctx.db.query(`UPDATE products SET version=version+1 WHERE id=$1`,[p.id]);
    return {id:row.id,name:row.data.name,factor:row.data.factor,...(row.data.barcode?{barcode:row.data.barcode}:{})};
  },
  async getProductCategories(ctx){
    const rows=await entList(ctx.db,'product_category',ctx.tenantId);
    return rows.map((r:any)=>({id:r.id,name:r.data.name}));
  },
  async postProductCategories(ctx){
    const rows=await entList(ctx.db,'product_category',ctx.tenantId);
    if(rows.some((r:any)=>normalizeArabic(r.data.name)===normalizeArabic(ctx.body.name)))throw err.conflict('DUPLICATE_REFERENCE','التصنيف موجود.');
    const row=await entCreate(ctx.db,'product_category',ctx.tenantId!,{name:ctx.body.name});
    return {id:row.id,name:row.data.name};
  },
  async postPurchases(ctx){
    if(!canCost(ctx))throw err.forbidden('الشراء السريع يحتاج صلاحية الاطلاع على التكلفة.');
    const qty=parseQty(ctx.body.quantity);const goods=parseMoney(ctx.body.goodsTotal,'goodsTotal');const freight=parseMoney(ctx.body.inboundFreight,'inboundFreight');
    if(goods<0n||freight<0n)throw err.validation('المبالغ لا تكون سالبة.');
    return ctx.db.tx(async(db)=>{
      const p=await productRow(db,ctx.tenantId!,ctx.body.productId);
      const total=goods+freight;
      const inv=await createInvoice(db,ctx,'purchase',{quick:true,lines:[],inboundFreight:fmtMoney(freight),freightPayee:'carrier',costOfGoods:fmtMoney(total)},'posted',undefined,total,0n);
      const lineId=await addLine(db,ctx,inv.id,{productId:p.id,name:p.name,unit:p.unit,factor:'1',quantity:fmtQty(qty),baseQuantity:fmtQty(qty),unitPrice:fmtMoney(qty? (goods*1000n)/qty:0n),discount:'0.00',lineTotal:fmtMoney(goods),allocatedFreight:fmtMoney(freight),cost:fmtMoney(total)});
      const r=await applyMovement(db,ctx,{productId:p.id,documentId:inv.id,type:'in',qtyDelta:qty,valueDelta:total});
      const accountId=await ensureCashAccount(db,ctx.tenantId!);
      await cashEntry(db,ctx.tenantId!,accountId,-total,inv.code);
      await audit(db,ctx.tenantId!,ctx.user.id,'purchase.quick',inv.id);
      return {invoiceId:inv.id,movementId:r.movementId,available:fmtQty(r.qty),stockValue:fmtMoney(r.value),averageCost:avgCost(r.value,r.qty)};
    });
  },
  async postSales(ctx){
    const qty=parseQty(ctx.body.quantity);const unitPrice=parseMoney(ctx.body.unitPrice,'unitPrice');const delivery=parseMoney(ctx.body.deliveryCost,'deliveryCost');
    if(unitPrice<0n||delivery<0n)throw err.validation('المبالغ لا تكون سالبة.');
    return ctx.db.tx(async(db)=>{
      const p=await productRow(db,ctx.tenantId!,ctx.body.productId);
      // lock first via applyMovement path: check under lock by locking balance row
      const {bal}=await lockBalance(db,ctx.tenantId!,p.id);
      const beforeQty=BigInt(bal.qty_milli),beforeValue=BigInt(bal.value_piasters);
      if(qty>beforeQty)throw err.conflict('INSUFFICIENT_STOCK',`المتاح ${fmtQty(beforeQty)} ${p.unit} فقط.`,[{field:'quantity',message:'قلّل الكمية المطلوبة.'}]);
      const salesTotal=(unitPrice*qty+500n)/1000n; // round to piaster
      const cogs=proportional(beforeValue,qty,beforeQty);
      const gross=salesTotal-cogs;const after=gross-delivery;
      const inv=await createInvoice(db,ctx,'sale',{quick:true,lines:[],deliveryCharge:'0.00',deliveryCost:fmtMoney(delivery),costOfGoods:fmtMoney(cogs),grossProfit:fmtMoney(gross),afterDelivery:fmtMoney(after)},'posted',undefined,salesTotal,0n);
      await addLine(db,ctx,inv.id,{productId:p.id,name:p.name,unit:p.unit,factor:'1',quantity:fmtQty(qty),baseQuantity:fmtQty(qty),unitPrice:fmtMoney(unitPrice),discount:'0.00',lineTotal:fmtMoney(salesTotal),cost:fmtMoney(cogs)});
      const r=await applyMovement(db,ctx,{productId:p.id,documentId:inv.id,type:'out',qtyDelta:-qty,valueDelta:-cogs});
      const accountId=await ensureCashAccount(db,ctx.tenantId!);
      await cashEntry(db,ctx.tenantId!,accountId,salesTotal-delivery,inv.code);
      await audit(db,ctx.tenantId!,ctx.user.id,'sale.quick',inv.id);
      return {invoiceId:inv.id,movementId:r.movementId,available:fmtQty(r.qty),salesTotal:fmtMoney(salesTotal),
        ...(canCost(ctx)?{costOfGoods:fmtMoney(cogs)}:{}),
        ...(canProfit(ctx)?{grossProfit:fmtMoney(gross),afterDelivery:fmtMoney(after)}:{})};
    });
  },
  async getInventoryBalances(ctx){
    let rows=await ctx.db.query(`SELECT b.*,p.name FROM inventory_balances b JOIN products p ON p.id=b.product_id WHERE b.tenant_id=$1 ORDER BY p.created_at`,[ctx.tenantId]);
    if(ctx.query.productId)rows=rows.filter((r:any)=>r.product_id===ctx.query.productId);
    return rows.map((r:any)=>({productId:r.product_id,available:fmtQty(BigInt(r.qty_milli)),version:r.version,...(canCost(ctx)?{value:fmtMoney(BigInt(r.value_piasters)),...(BigInt(r.qty_milli)>0n?{averageCost:avgCost(BigInt(r.value_piasters),BigInt(r.qty_milli))}:{})}:{})}));
  },
  async getInventoryMovements(ctx){
    let rows=await ctx.db.query(`SELECT * FROM stock_movements WHERE tenant_id=$1 ORDER BY created_at DESC,id DESC`,[ctx.tenantId]);
    if(ctx.query.productId)rows=rows.filter((r:any)=>r.product_id===ctx.query.productId);
    if(ctx.query.from)rows=rows.filter((r:any)=>new Date(r.created_at)>=new Date(ctx.query.from));
    if(ctx.query.to)rows=rows.filter((r:any)=>new Date(r.created_at)<new Date(new Date(ctx.query.to).getTime()+86400e3));
    return rows.map((r:any)=>({id:r.id,productId:r.product_id,documentId:r.document_id||r.id,type:r.type,quantityDelta:fmtQty(BigInt(r.qty_delta_milli)),balance:fmtQty(BigInt(r.balance_after_milli)),...(canCost(ctx)?{valueDelta:fmtMoney(BigInt(r.value_delta_piasters))}:{}),at:new Date(r.created_at).toISOString()}));
  },
  async postInventoryAdjustments(ctx){
    if(!Array.isArray(ctx.body.lines)||ctx.body.lines.length>500)throw err.validation('سطور الجرد بحد أقصى ٥٠٠.');
    if(ctx.body.lines.some((l:any)=>l.unitCost!==undefined)&&!canCost(ctx))throw err.forbidden('إدخال تكلفة يحتاج صلاحية الاطلاع على التكلفة.');
    return ctx.db.tx(async(db)=>{
      const movements:any[]=[];const adjId=uuid();
      for(const line of ctx.body.lines){
        const p=await productRow(db,ctx.tenantId!,line.productId);
        const {bal}=await lockBalance(db,ctx.tenantId!,p.id);
        if(bal.version!==line.balanceVersion)throw err.conflict('STALE_VERSION','الرصيد اتغير، أعد الجرد.');
        const beforeQty=BigInt(bal.qty_milli),beforeValue=BigInt(bal.value_piasters);
        let delta:bigint,valueDelta:bigint;
        if(ctx.body.type==='opening'||ctx.body.type==='count'){
          const counted=parseQty(line.counted,'counted',true);delta=counted-beforeQty;
          if(delta>0n){const unitCost=line.unitCost?parseMoney(line.unitCost,'unitCost'):(beforeQty>0n?proportional(beforeValue,1000n,beforeQty):0n);valueDelta=(unitCost*delta+500n)/1000n;}
          else if(delta<0n)valueDelta=-proportional(beforeValue,-delta,beforeQty);
          else valueDelta=0n;
        }else{ // damage: counted = damaged qty
          const damaged=parseQty(line.counted,'counted');delta=-damaged;
          if(damaged>beforeQty)throw err.conflict('INSUFFICIENT_STOCK','التالف أكبر من المتاح.');
          valueDelta=-proportional(beforeValue,damaged,beforeQty);
        }
        const type=ctx.body.type==='opening'?'opening':ctx.body.type==='damage'?'damage':'count';
        const r=await applyMovement(db,ctx,{productId:p.id,documentId:adjId,type,qtyDelta:delta,valueDelta,reason:ctx.body.reason});
        movements.push({id:r.movementId,productId:p.id,documentId:adjId,type,quantityDelta:fmtQty(delta),balance:fmtQty(r.qty),...(canCost(ctx)?{valueDelta:fmtMoney(valueDelta)}:{}),at:nowIso()});
      }
      await entCreate(db,'adjustment',ctx.tenantId!,{type:ctx.body.type,reason:ctx.body.reason,lines:ctx.body.lines},undefined,adjId);
      await audit(db,ctx.tenantId!,ctx.user.id,'inventory.adjust',adjId,'ok',ctx.body.reason);
      return {id:adjId,movements};
    });
  },
  async getReportsLowStock(ctx){
    const rows=await ctx.db.query(`SELECT p.*,COALESCE(b.qty_milli,0) AS qty,COALESCE(b.value_piasters,0) AS value FROM products p LEFT JOIN inventory_balances b ON b.product_id=p.id AND b.tenant_id=p.tenant_id WHERE p.tenant_id=$1 AND p.archived=false`,[ctx.tenantId]);
    return rows.filter((p:any)=>p.reorder_level_milli!=null&&BigInt(p.qty)<=BigInt(p.reorder_level_milli))
      .map((p:any)=>({productId:p.id,name:p.name,available:fmtQty(BigInt(p.qty)),...(canCost(ctx)?{value:fmtMoney(BigInt(p.value))}:{})}));
  },
  async getReportsDeadStock(ctx){
    const days=Number(ctx.query.days||30);const cutoff=Date.now()-days*86400e3;
    const rows=await ctx.db.query(`SELECT p.*,COALESCE(b.qty_milli,0) AS qty,COALESCE(b.value_piasters,0) AS value,(SELECT max(created_at) FROM stock_movements m WHERE m.product_id=p.id AND m.tenant_id=p.tenant_id AND m.type='out') AS last_sale FROM products p LEFT JOIN inventory_balances b ON b.product_id=p.id AND b.tenant_id=p.tenant_id WHERE p.tenant_id=$1 AND p.archived=false`,[ctx.tenantId]);
    return rows.filter((p:any)=>BigInt(p.qty)>0n&&(!p.last_sale||new Date(p.last_sale).getTime()<cutoff))
      .map((p:any)=>({productId:p.id,name:p.name,available:fmtQty(BigInt(p.qty)),...(p.last_sale?{lastSaleAt:new Date(p.last_sale).toISOString()}:{}),...(canCost(ctx)?{value:fmtMoney(BigInt(p.value))}:{})}));
  },
};
export { lockBalance };
