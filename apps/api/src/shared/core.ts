import crypto from 'node:crypto';
import { z } from 'zod';

export class ApiError extends Error {
  constructor(public status:number, public code:string, message:string, public details?:{field:string;message:string}[]) { super(message); }
}
export const err = {
  validation:(msg='راجع البيانات المدخلة.',details?:any)=>new ApiError(422,'VALIDATION_ERROR',msg,details),
  notFound:(msg='العنصر غير موجود.')=>new ApiError(404,'NOT_FOUND',msg),
  forbidden:(msg='ليس لديك صلاحية لهذه العملية.')=>new ApiError(403,'FORBIDDEN',msg),
  unauth:(msg='سجّل الدخول أولًا.')=>new ApiError(401,'UNAUTHENTICATED',msg),
  conflict:(code:string,msg:string,details?:any)=>new ApiError(409,code,msg,details),
};
export const uuid=()=>crypto.randomUUID();
export const sha=(s:string)=>crypto.createHash('sha256').update(s).digest('hex');
export const stable=(v:any):string=> v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
export const hashPassword=(pw:string)=>{const salt=crypto.randomBytes(16).toString('hex');const h=crypto.scryptSync(pw,salt,64).toString('hex');return `scrypt:${salt}:${h}`;};
export const verifyPassword=(pw:string,stored:string)=>{const[,salt,h]=stored.split(':');if(!salt||!h)return false;const c=crypto.scryptSync(pw,salt,64);return crypto.timingSafeEqual(c,Buffer.from(h,'hex'));};
const secret=()=>process.env.JWT_SECRET||'local-dev-secret-change-me-32chars!!';
const b64=(o:any)=>Buffer.from(JSON.stringify(o)).toString('base64url');
export function signToken(payload:any,ttlSec=3600){const now=Math.floor(Date.now()/1000);const body={...payload,iat:now,exp:now+ttlSec};const h=b64({alg:'HS256',typ:'JWT'}),p=b64(body);const sig=crypto.createHmac('sha256',secret()).update(`${h}.${p}`).digest('base64url');return {token:`${h}.${p}.${sig}`,expiresAt:new Date((now+ttlSec)*1000).toISOString()};}
export function verifyToken(token:string){const[h,p,sig]=token.split('.');if(!h||!p||!sig)throw err.unauth();const exp=crypto.createHmac('sha256',secret()).update(`${h}.${p}`).digest('base64url');if(sig.length!==exp.length||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(exp)))throw err.unauth('توكن غير صالح.');const body=JSON.parse(Buffer.from(p,'base64url').toString());if(body.exp<Math.floor(Date.now()/1000))throw err.unauth('انتهت الجلسة.');return body;}
// money: piasters bigint; qty: milliunits bigint
export function parseMoney(v:any,field='amount'):bigint{
  if(typeof v==='number') v=String(v);
  if(typeof v!=='string'||!/^-?\d+(\.\d{1,2})?$/.test(v.trim())) throw err.validation('المبلغ لازم يكون نصًا عشريًا بخانتين كحد أقصى.',[{field,message:'صيغة مبلغ غير صحيحة.'}]);
  const neg=v.trim().startsWith('-');const[a,b='']=v.trim().replace('-','').split('.');const r=BigInt(a)*100n+BigInt((b+'00').slice(0,2));return neg?-r:r;
}
export const fmtMoney=(p:bigint|string|number)=>{let v=BigInt(p);const neg=v<0n;if(neg)v=-v;return `${neg?'-':''}${v/100n}.${String(v%100n).padStart(2,'0')}`;};
export function parseQty(v:any,field='quantity',allowZero=false):bigint{
  if(typeof v==='number')v=String(v);
  if(typeof v!=='string'||!/^\d+(\.\d{1,3})?$/.test(v.trim()))throw err.validation('الكمية غير صحيحة.',[{field,message:'كمية موجبة حتى ٣ خانات عشرية.'}]);
  const[a,b='']=v.trim().split('.');const r=BigInt(a)*1000n+BigInt((b+'000').slice(0,3));if(r<0n||(!allowZero&&r===0n))throw err.validation('الكمية لازم تكون أكبر من صفر.',[{field,message:'كمية موجبة.'}]);return r;
}
export const fmtQty=(m:bigint|string|number)=>{let v=BigInt(m);const neg=v<0n;if(neg)v=-v;const whole=v/1000n,frac=String(v%1000n).padStart(3,'0').replace(/0+$/,'');return `${neg?'-':''}${whole}${frac?'.'+frac:''}`;};
export const avgCost=(valueP:bigint,qtyMilli:bigint)=> qtyMilli===0n?undefined:(()=>{const scaled=(valueP*10000n*1000n)/qtyMilli; /* piasters->EGP 6dp: value/100 / (qty/1000) *1e6 = value*10000/qtyMilli... check: (v/100)*1000/q = v*10/q EGP; *1e6 => v*1e7/q */ const s=(valueP*10000000n)/qtyMilli;const neg=s<0n;const a=neg?-s:s;return `${neg?'-':''}${a/1000000n}.${String(a%1000000n).padStart(6,'0')}`;})();
// COGS rounding half away from zero
export function proportional(valueP:bigint,partMilli:bigint,totalMilli:bigint):bigint{
  if(partMilli===totalMilli)return valueP;
  const num=valueP*partMilli;let q=num/totalMilli;const r=num%totalMilli;const ar=r<0n?-r:r;
  if(ar*2n>=totalMilli)q+=num<0n?-1n:1n;return q;
}
export const normalizeArabic=(s:string)=>s.trim().replace(/\s+/g,' ')
  .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/ـ/g,'').toLowerCase();
export const mask=(s?:string)=>!s?'***':s.length<=4?'***':s.slice(0,2)+'***'+s.slice(-2);
export const nowIso=()=>new Date().toISOString();
export const dateOnly=(d=new Date())=>d.toISOString().slice(0,10);
export function addMonths(dateStr:string,months:number){const d=new Date(dateStr+'T00:00:00Z');const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);}
export const moneyStr=z.string().regex(/^-?\d+(\.\d{1,2})?$/);
export const qtyStr=z.union([z.string().regex(/^\d+(\.\d{1,3})?$/),z.number().positive()]);
export function paginate<T>(rows:T[],limitRaw:any,cursorRaw:any){
  let limit=Number(limitRaw??25);if(!Number.isInteger(limit)||limit<1||limit>100)throw err.validation('limit من 1 إلى 100.');
  let start=0;if(cursorRaw){try{start=Number(Buffer.from(String(cursorRaw),'base64url').toString())||0;}catch{throw err.validation('cursor غير صالح.');}}
  const page=rows.slice(start,start+limit);const next=start+limit<rows.length?Buffer.from(String(start+limit)).toString('base64url'):null;
  return {page,nextCursor:next};
}
export const stripUndefined=(o:any)=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined));
