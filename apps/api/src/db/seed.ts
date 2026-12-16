import { createDb } from './client.js';
import { seedPlatform } from './seed-data.js';
import { uuid, hashPassword, normalizeArabic, dateOnly, addMonths } from '../shared/core.js';
import { ensureWarehouse, ensureCashAccount, entCreate } from '../modules/store.js';
const db=createDb();
await db.migrate(); await seedPlatform(db);
const email='demo@supplier.local';
let user=await db.one(`SELECT * FROM users WHERE identifier=$1`,[email]);
if(!user){
  const userId=uuid(), tenantId=uuid();
  await db.query(`INSERT INTO users(id,identifier,name,password_hash) VALUES($1,$2,$3,$4)`,[userId,email,'حازم (تجريبي)',hashPassword('demo12345')]);
  await db.query(`INSERT INTO tenants(id,name,industry_slug) VALUES($1,$2,'packaging')`,[tenantId,'مخزن حازم التجريبي']);
  await db.query(`INSERT INTO memberships(id,tenant_id,user_id,role) VALUES($1,$2,$3,'owner')`,[uuid(),tenantId,userId]);
  const wh=await ensureWarehouse(db,tenantId); await ensureCashAccount(db,tenantId);
  const plans=await db.query(`SELECT data FROM entities WHERE kind='plan'`);
  const plan=(typeof plans[0].data==='string'?JSON.parse(plans[0].data):plans[0].data).plan;
  await entCreate(db,'subscription',tenantId,{tenantId,planId:plan.id,planVersion:plan.version,state:'trial',start:dateOnly(),end:addMonths(dateOnly(),1)},'trial');
  const productId=uuid();
  await db.query(`INSERT INTO products(id,tenant_id,name,normalized_name,unit,reorder_level_milli) VALUES($1,$2,$3,$4,'باكت',20000)`,
    [productId,tenantId,'أكواب ورق ٨ أونصة',normalizeArabic('أكواب ورق ٨ أونصة')]);
  await db.query(`INSERT INTO inventory_balances(tenant_id,product_id,warehouse_id,qty_milli,value_piasters) VALUES($1,$2,$3,170000,425000)`,[tenantId,productId,wh]);
  await db.query(`INSERT INTO stock_movements(id,tenant_id,product_id,warehouse_id,type,qty_delta_milli,value_delta_piasters,occurred_on) VALUES($1,$2,$3,$4,'opening',170000,425000,$5)`,
    [uuid(),tenantId,productId,wh,dateOnly()]);
  console.log('Demo seeded.');
}else console.log('Demo already exists, skipped.');
console.log('Demo login: demo@supplier.local / demo12345');
console.log('Operator login: owner@supplier.local / '+(process.env.OPERATOR_PASSWORD||'operator123')+'  (OTP in dev: '+(process.env.OPERATOR_DEMO_OTP||'printed to console')+')');
await db.close();
