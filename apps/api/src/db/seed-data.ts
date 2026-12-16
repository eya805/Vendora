import type { Db } from './client.js';
import { entCreate, entList } from '../modules/store.js';
import { hashPassword, uuid } from '../shared/core.js';

export const INDUSTRIES=[
 {slug:'packaging',name:'تغليف المطاعم',summary:'أكواب وعلب وباكتات',status:'live',examples:['أكواب ورق ٨ أونصة'],units:['باكت','كرتونة','قطعة'],widgets:['low-stock','after-delivery'],features:['quick-sale'],fields:[]},
 {slug:'cleaning',name:'منظفات وورقيات',summary:'نقل موزع وخصم كمية',status:'live',examples:['مناديل'],units:['كرتونة','لتر','كيلو'],widgets:['low-stock'],features:['quick-sale'],fields:[]},
 {slug:'mobile-accessories',name:'إكسسوارات الموبايل',summary:'موديل وتوافق',status:'pilot',examples:['جراب'],units:['قطعة'],widgets:[],features:[],fields:[{key:'model',label:'الموديل',kind:'text',required:false}]},
 {slug:'other',name:'نشاط آخر',summary:'اسم صنف ووحدة',status:'live',examples:['صنف'],units:['قطعة','باكت','كرتونة','كيلو','لتر','علبة','رزمة'],widgets:[],features:['quick-sale'],fields:[]},
];
export async function seedPlatform(db:Db){
  if((await entList(db,'industry',null)).length===0)
    for(const i of INDUSTRIES) await entCreate(db,'industry',null,{...i,profile:{slug:i.slug,name:i.name,description:i.summary,units:i.units,fields:i.fields,widgets:i.widgets,features:i.features},state:'published',trialCount:0,interestedCount:0});
  if((await entList(db,'plan',null)).length===0){
    await entCreate(db,'plan',null,{plan:{id:uuid(),version:1,name:'الأساسية',monthlyPrice:'199.00',seats:3,features:['inventory','invoices'],description:'للمورد الصغير'},state:'published',affectedCount:0});
    await entCreate(db,'plan',null,{plan:{id:uuid(),version:1,name:'النمو',monthlyPrice:'399.00',seats:10,features:['inventory','invoices','reports','imports'],description:'لفريق أكبر'},state:'published',affectedCount:0});
  }
  if((await entList(db,'platform_settings',null)).length===0){
    const settings={title:'بضاعتي',supportContact:'support@example.com',faq:[{question:'إزاي أبدأ؟',answer:'ضيف صنف وسجل شراء وبيعة.'}],paymentInstructions:'حوّل على إنستاباي أو محفظة ثم ارفع الإيصال.',audience:'all'};
    await entCreate(db,'platform_settings',null,{settings,liveSettings:settings,status:'live'});
  }
  const ops=await db.query(`SELECT id FROM operators WHERE email=$1`,['owner@supplier.local']);
  if(!ops[0]){
    await db.query(`INSERT INTO operators(id,email,name,password_hash,role,state) VALUES($1,$2,$3,$4,'owner','active')`,[uuid(),'owner@supplier.local','مالك المنصة',hashPassword(process.env.OPERATOR_PASSWORD||'operator123')]);
    await db.query(`INSERT INTO operators(id,email,name,password_hash,role,state) VALUES($1,$2,$3,$4,'reviewer','active')`,[uuid(),'reviewer@supplier.local','مراجع',hashPassword(process.env.OPERATOR_PASSWORD||'operator123')]);
    await db.query(`INSERT INTO operators(id,email,name,password_hash,role,state) VALUES($1,$2,$3,$4,'support','active')`,[uuid(),'support@supplier.local','دعم',hashPassword(process.env.OPERATOR_PASSWORD||'operator123')]);
  }
}
