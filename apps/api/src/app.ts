import express from 'express';
import crypto from 'node:crypto';
import type { Db } from './db/client.js';
import operations from './contracts/operations.json' with { type: 'json' };
import schemas from './contracts/schemas.json' with { type: 'json' };
import {
  ApiError, err, uuid, sha, stable, verifyToken, hmacSha, jwtSecret,
  normalizeIdentifier, UUID_RE, isValidDateOnly, timingSafeStringEqual, verifyPassword,
} from './shared/core.js';
import { TENANT_PERMISSIONS, OPERATOR_PERMISSIONS } from './shared/permissions.js';
import type { Ctx, Handler } from './modules/store.js';
import { entGet, entUpdate, putFileContent, getFileContent, maxFileBytes, fileTooLargeMessage, onVercel } from './modules/store.js';
import { identityHandlers, currentSubscription, issueSession, cookieConfig } from './modules/identity.js';
import { inventoryHandlers } from './modules/inventory.js';
import { commerceHandlers } from './modules/commerce.js';
import { platformHandlers } from './modules/platform.js';
import { adminHandlers } from './modules/admin.js';

export const handlers: Record<string, Handler> = {
  ...identityHandlers, ...inventoryHandlers, ...commerceHandlers, ...platformHandlers, ...adminHandlers,
};
export const operationList = operations as any[];
const schemaMap = schemas as Record<string, any>;

// --- runtime validator -------------------------------------------------------
// schemas.json carries the full OpenAPI component schemas (types, required
// and closed properties, enums, patterns, lengths, formats, nested objects
// and arrays), not a reduced required/props summary.
function validate(schema: any, value: any, field: string, issues: { field: string; message: string }[], depth = 0): void {
  if (!schema || depth > 20) return;
  if (schema.$ref) { validate(schemaMap[schema.$ref.split('/').pop()], value, field, issues, depth + 1); return; }
  if (value === undefined) return;
  if (schema.allOf) { schema.allOf.forEach((s: any) => validate(s, value, field, issues, depth + 1)); return; }
  if (schema.anyOf || schema.oneOf) {
    const options = schema.anyOf || schema.oneOf;
    const ok = options.some((s: any) => { const tmp: any[] = []; validate(s, value, field, tmp, depth + 1); return tmp.length === 0; });
    if (!ok) issues.push({ field, message: 'القيمة لا تطابق أي صيغة مسموحة.' });
    return;
  }
  if (value === null) {
    if (schema.type !== 'null' && !schema.nullable) issues.push({ field, message: 'القيمة لا يمكن أن تكون فارغة.' });
    return;
  }
  if (schema.enum && !schema.enum.includes(value))
    issues.push({ field, message: `القيمة يجب أن تكون واحدة من: ${schema.enum.join(', ')}` });
  const t = schema.type;
  if (t === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) { issues.push({ field, message: 'يجب أن يكون كائنًا.' }); return; }
    for (const req of schema.required || [])
      if (value[req] === undefined) issues.push({ field: field ? `${field}.${req}` : req, message: 'حقل مطلوب.' });
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (!(k in props)) {
        if (schema.additionalProperties === false) issues.push({ field: field ? `${field}.${k}` : k, message: 'حقل غير معروف.' });
        continue;
      }
      validate(props[k], v, field ? `${field}.${k}` : k, issues, depth + 1);
    }
  } else if (t === 'array') {
    if (!Array.isArray(value)) { issues.push({ field, message: 'يجب أن تكون قائمة.' }); return; }
    if (schema.minItems && value.length < schema.minItems) issues.push({ field, message: `على الأقل ${schema.minItems} عنصر.` });
    const max = schema.maxItems ?? 1000;
    if (value.length > max) { issues.push({ field, message: `على الأكثر ${max} عنصر.` }); return; }
    value.forEach((v, i) => validate(schema.items, v, `${field}.${i}`, issues, depth + 1));
  } else if (t === 'string') {
    if (typeof value !== 'string') { issues.push({ field, message: 'يجب أن يكون نصًا.' }); return; }
    if (schema.minLength && value.length < schema.minLength) issues.push({ field, message: `على الأقل ${schema.minLength} حرف.` });
    if (schema.maxLength && value.length > schema.maxLength) issues.push({ field, message: `على الأكثر ${schema.maxLength} حرف.` });
    if (schema.pattern && !(new RegExp(schema.pattern).test(value))) issues.push({ field, message: 'الصيغة غير صحيحة.' });
    if (schema.format === 'uuid' && !UUID_RE.test(value)) issues.push({ field, message: 'يجب أن يكون UUID.' });
    if (schema.format === 'date' && !isValidDateOnly(value)) issues.push({ field, message: 'تاريخ صالح بصيغة YYYY-MM-DD.' });
    if (schema.format === 'date-time' && (!/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(Date.parse(value))))
      issues.push({ field, message: 'وقت غير صالح.' });
    if (schema.format === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) issues.push({ field, message: 'بريد غير صالح.' });
  } else if (t === 'integer' || t === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (t === 'integer' && !Number.isInteger(value)))
      issues.push({ field, message: t === 'integer' ? 'يجب أن يكون عددًا صحيحًا.' : 'يجب أن يكون رقمًا.' });
    else {
      if (schema.minimum !== undefined && value < schema.minimum) issues.push({ field, message: `الحد الأدنى ${schema.minimum}.` });
      if (schema.maximum !== undefined && value > schema.maximum) issues.push({ field, message: `الحد الأقصى ${schema.maximum}.` });
    }
  } else if (t === 'boolean') {
    if (typeof value !== 'boolean') issues.push({ field, message: 'يجب أن يكون true أو false.' });
  }
}
export function validateBody(schemaName: string | null, body: any) {
  if (!schemaName) {
    if (body !== undefined && body !== null && (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length))
      throw err.validation('هذا الطلب لا يقبل حقولًا.');
    return;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw err.validation('الجسم يجب أن يكون كائن JSON.');
  const issues: { field: string; message: string }[] = [];
  validate(schemaMap[schemaName], body, '', issues);
  if (issues.length) throw err.validation('بيانات غير صالحة.', issues.slice(0, 50));
}

function validateParamsAndQuery(req: any) {
  for (const [k, v] of Object.entries(req.params || {})) {
    if ((k === 'id' || k.endsWith('Id')) && !UUID_RE.test(String(v))) throw err.notFound();
    if (String(v).length > 240) throw err.notFound();
  }
  for (const [k, v] of Object.entries(req.query || {})) {
    if (typeof v !== 'string' || v.length > 500) throw err.validation('معامل بحث غير صالح.', [{ field: k, message: 'قيمة غير صالحة.' }]);
    if ((k.endsWith('Id') || ['assignedTo', 'assigneeId', 'reviewerId'].includes(k)) && v && !UUID_RE.test(v))
      throw err.validation('معامل بحث غير صالح.', [{ field: k, message: 'يجب أن يكون UUID.' }]);
    if (k === 'limit' && (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 100))
      throw err.validation('limit من 1 إلى 100.', [{ field: k, message: 'من 1 إلى 100.' }]);
    if (k === 'days' && (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 3650))
      throw err.validation('days غير صالحة.', [{ field: k, message: 'من 1 إلى 3650.' }]);
    if (['active', 'unread', 'archived'].includes(k) && !['true', 'false'].includes(v))
      throw err.validation('معامل بحث غير صالح.', [{ field: k, message: 'true أو false.' }]);
    if (['from', 'to'].includes(k) && !isValidDateOnly(v) && Number.isNaN(Date.parse(v)))
      throw err.validation('تاريخ غير صالح.', [{ field: k, message: 'تاريخ غير صالح.' }]);
  }
}

const parseCookies = (req: any) => Object.fromEntries(String(req.headers.cookie || '').split(';').map(s => s.trim()).filter(Boolean).map(s => {
  const i = s.indexOf('='); if (i < 0) return [s, ''];
  try { return [s.slice(0, i), decodeURIComponent(s.slice(i + 1))]; } catch { return [s.slice(0, i), s.slice(i + 1)]; }
}));

// --- CORS --------------------------------------------------------------------
// Same-origin always works. Cross-origin is an explicit allowlist from
// CORS_ORIGINS (comma separated exact origins); a wildcard is refused
// because the web app sends credentials.
export function corsOrigins(): string[] {
  const raw = String(process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return raw.map((value) => {
    if (value === '*') throw new Error('CORS_ORIGINS must list exact origins; "*" is not allowed with credentials.');
    return new URL(value).origin;
  });
}
function originAllowed(req: any, origin: string, allowlist: string[]) {
  if (allowlist.includes(origin)) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

// --- DB-backed fixed-window rate limiting ------------------------------------
// Shared across instances (unlike an in-memory map), keyed by IP+operation.
// Behind a proxy set TRUST_PROXY so req.ip is the client, not the proxy.
async function rateLimit(db: Db, res: any, key: string, max: number) {
  const windowMinute = Math.floor(Date.now() / 60000);
  const rows = await db.query(
    `INSERT INTO rate_limits(key,window_minute,count) VALUES($1,$2,1)
     ON CONFLICT(key,window_minute) DO UPDATE SET count=rate_limits.count+1 RETURNING count`,
    [key, String(windowMinute)]);
  if (rows[0]?.count === 1)
    await db.query(`DELETE FROM rate_limits WHERE key=$1 AND window_minute<$2`, [key, String(windowMinute - 1440)]).catch(() => {});
  if ((rows[0]?.count ?? 0) > max) {
    res.setHeader('Retry-After', String(60 - Math.floor((Date.now() % 60000) / 1000)));
    throw new ApiError(429, 'RATE_LIMITED', 'طلبات كثيرة، استنى شوية.');
  }
}
function rateBudget(op: any): number | null {
  if (op.permission === 'refresh') return 60;
  if (op.path.includes('/auth/') || op.operationId === 'postPublicLeads') return 30;
  if (op.scope === 'public') return 120;
  return null;
}

export function createApp(db: Db) {
  jwtSecret(); cookieConfig();
  const allowlist = corsOrigins();
  const app = express();
  app.disable('x-powered-by');
  // On Vercel the function always sits behind Vercel's proxy, so trust it by
  // default there or every client would share one rate-limit bucket.
  // TRUST_PROXY=false still turns it off explicitly.
  const trustProxy = process.env.TRUST_PROXY ?? (onVercel() ? 'true' : '');
  if (trustProxy === 'true') app.set('trust proxy', 1);
  else if (/^\d+$/.test(trustProxy)) app.set('trust proxy', Number(trustProxy));

  app.use((req: any, res, next) => {
    req.requestId = uuid();
    res.setHeader('X-Request-Id', req.requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api/') || req.path === '/health') {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
    }
    const origin = req.headers.origin;
    if (origin) {
      if (!originAllowed(req, origin, allowlist)) {
        if (req.path.startsWith('/api/'))
          return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'مصدر غير مسموح.', requestId: req.requestId } });
      } else {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, X-CSRF-Token, X-Vendora-Client');
        res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After');
        res.setHeader('Access-Control-Max-Age', '600');
        res.setHeader('Vary', 'Origin, Access-Control-Request-Headers');
      }
    }
    if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) return res.status(204).end();
    next();
  });

  app.get('/health', async (req: any, res) => {
    try { await db.query('SELECT 1'); res.json({ data: { ok: true }, meta: { requestId: req.requestId } }); }
    catch { res.status(503).json({ error: { code: 'UNAVAILABLE', message: 'قاعدة البيانات غير متاحة.', requestId: req.requestId } }); }
  });

  // Signed file transfer (outside the contract operations). Tokens are
  // random, hashed at rest, expiring and single-purpose; the bytes go to
  // file_contents in the database, never to a local disk. The raw parser
  // stops at the same limit the reservation enforced (4MiB on Vercel, under
  // the platform's 4.5MB body cap; 20MiB elsewhere).
  app.put('/api/v1/files/uploads/:id/content', express.raw({ type: '*/*', limit: maxFileBytes() }), async (req: any, res) => {
    const requestId = req.requestId;
    try {
      await rateLimit(db, res, `${req.ip}:file-upload`, 120);
      if (!UUID_RE.test(req.params.id)) throw err.notFound();
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      // Row lock + one transaction: two concurrent PUTs with the same token
      // cannot both pass the pending check, and bytes and state move together.
      const id = await db.tx(async (tx) => {
        const row = await tx.one(`SELECT * FROM entities WHERE kind='file' AND id=$1 FOR UPDATE`, [req.params.id]);
        if (!row) throw err.notFound();
        const data = row.data;
        const token = String(req.query.token || '');
        if (!data.uploadTokenHash || !timingSafeStringEqual(data.uploadTokenHash, sha(token))) throw err.forbidden('رابط الرفع غير صالح.');
        if (!data.uploadExpiresAt || new Date(data.uploadExpiresAt) < new Date()) throw err.forbidden('رابط الرفع منتهي.');
        if (data.state !== 'pending') throw err.conflict('ALREADY_REVIEWED', 'الملف اترفع قبل كده.');
        const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (contentType && contentType !== data.mime && contentType !== 'application/octet-stream')
          throw err.validation('نوع المحتوى لا يطابق الملف المحجوز.');
        if (body.length !== data.sizeBytes) throw err.validation('حجم الملف لا يطابق الحجم المحجوز.');
        await putFileContent(tx, row.id, row.tenant_id, body);
        await entUpdate(tx, row, { actualSize: body.length, state: 'scanning', uploadTokenHash: undefined, uploadExpiresAt: undefined });
        return row.id;
      });
      res.json({ data: { id, state: 'scanning' }, meta: { requestId } });
    } catch (e: any) { sendError(res, e, requestId); }
  });
  app.get('/api/v1/files/:id/content', async (req: any, res) => {
    const requestId = req.requestId;
    try {
      await rateLimit(db, res, `${req.ip}:file-download`, 120);
      if (!UUID_RE.test(req.params.id)) throw err.notFound();
      const row = await db.one(`SELECT * FROM entities WHERE kind='file' AND id=$1`, [req.params.id]);
      if (!row) throw err.notFound();
      const data = row.data;
      const token = String(req.query.token || '');
      if (!data.downloadTokenHash || !timingSafeStringEqual(data.downloadTokenHash, sha(token))
        || !data.downloadExpiresAt || new Date(data.downloadExpiresAt) < new Date())
        throw err.forbidden('رابط التنزيل منتهي.');
      if (data.state !== 'ready') throw err.conflict('FILE_NOT_READY', 'الملف مش جاهز.');
      const content = await getFileContent(db, row.id, row.tenant_id);
      if (!content) throw err.notFound('الملف غير موجود.');
      const mimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv', 'text/plain', 'application/json', 'text/html'];
      res.setHeader('Content-Type', mimes.includes(data.mime) ? data.mime : 'application/octet-stream');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      const name = String(data.fileName || 'file').replace(/[\r\n"\\]/g, '').slice(0, 200) || 'file';
      res.setHeader('Content-Disposition', `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.setHeader('Content-Length', String(content.length));
      res.end(content);
    } catch (e: any) { sendError(res, e, requestId); }
  });

  app.use(express.json({ limit: '1mb' }));

  const missing = operationList.filter(op => !handlers[op.operationId]);
  if (missing.length) throw new Error('Missing handlers: ' + missing.map(o => o.operationId).join(', '));

  for (const op of operationList) {
    const expressPath = '/api/v1' + op.path.replace(/\{(\w+)\}/g, ':$1');
    (app as any)[op.method.toLowerCase()](expressPath, async (req: any, res: any) => {
      const requestId = req.requestId;
      let idem: any = null;
      try {
        const budget = rateBudget(op);
        if (budget) await rateLimit(db, res, `${req.ip}:${op.operationId}`, budget);
        // Identifiers/emails are trimmed+lowercased before validation, here
        // and again in handlers, so casing can never split an account.
        if (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
          for (const f of ['identifier', 'email']) if (typeof req.body[f] === 'string') req.body[f] = normalizeIdentifier(req.body[f]);
        validateParamsAndQuery(req);
        const ctx: Ctx = { db, body: req.body ?? {}, query: req.query, params: req.params, headers: req.headers, setCookies: [], requestId, permissions: new Set() };
        await authenticate(ctx, op, req, allowlist);
        validateBody(op.request, req.body);

        if (op.idempotency) {
          const claimed = await claimIdempotency(ctx, op, req);
          if (claimed.replay) {
            if (ctx.setCookies.length) res.setHeader('Set-Cookie', ctx.setCookies);
            return res.status(claimed.status).json({ data: claimed.data, meta: { requestId, replayed: true } });
          }
          idem = claimed.idem;
        }
        let result = await handlers[op.operationId](ctx);
        let nextCursor: string | undefined;
        if (op.array && Array.isArray(result)) {
          const limit = req.query.limit ? Number(req.query.limit) : 25;
          let offset = 0;
          if (req.query.cursor) {
            const decoded = Buffer.from(String(req.query.cursor), 'base64url').toString();
            if (!/^\d{1,7}$/.test(decoded)) throw err.validation('cursor غير صالح.');
            offset = Number(decoded);
          }
          if (offset + limit < result.length) nextCursor = Buffer.from(String(offset + limit)).toString('base64url');
          result = result.slice(offset, offset + limit);
        }
        if (ctx.setCookies.length) res.setHeader('Set-Cookie', ctx.setCookies);
        if (idem)
          await db.query(
            `UPDATE idempotency_keys SET state='completed',status=$7,response=$8::jsonb
             WHERE scope=$1 AND actor_id=$2 AND tenant_id=$3 AND operation_id=$4 AND path=$5 AND key=$6`,
            [idem.scope, idem.actor, idem.tenant, op.operationId, idem.path, idem.key, op.status,
             JSON.stringify(storableResult(op, result) ?? null)]);
        res.status(op.status).json({ data: result, meta: { requestId, ...(nextCursor ? { nextCursor } : {}) } });
      } catch (e: any) {
        if (idem)
          await db.query(
            `DELETE FROM idempotency_keys WHERE scope=$1 AND actor_id=$2 AND tenant_id=$3 AND operation_id=$4 AND path=$5 AND key=$6 AND state='in_progress'`,
            [idem.scope, idem.actor, idem.tenant, op.operationId, idem.path, idem.key]).catch(() => {});
        sendError(res, e, requestId);
      }
    });
  }
  app.use((req: any, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'المسار غير موجود.', requestId: req.requestId || uuid() } }));
  app.use((e: any, req: any, res: any, _next: any) => {
    const requestId = req?.requestId || uuid();
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'JSON غير صالح.', requestId } });
    if (e?.type === 'entity.too.large') {
      // A file PUT gets the real file limit, in Arabic, not a bare 413.
      const message = /^\/api\/v1\/files\/uploads\/[^/]+\/content$/.test(req?.path || '') ? fileTooLargeMessage() : 'الطلب أكبر من المسموح.';
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message, requestId } });
    }
    sendError(res, e, requestId);
  });
  return app;
}

function sendError(res: any, e: any, requestId: string) {
  if (res.headersSent) return;
  if (e instanceof ApiError)
    return res.status(e.status).json({ error: { code: e.code, message: e.message, requestId, ...(e.details ? { details: e.details } : {}) } });
  // No stack, SQL, parameters or driver detail reaches the client.
  console.error(`[${requestId}] internal error`, e?.name || 'Error', e?.code || '');
  return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'حصل خطأ داخلي.', requestId } });
}

// --- idempotency -------------------------------------------------------------
// Access tokens and signed upload URLs are never stored. For those two
// operations only a non-sensitive reference is kept and a replay mints a
// fresh credential after re-checking the caller.
const SENSITIVE_IDEMPOTENCY = new Set(['postAuthRegister', 'postFilesUploads']);
function storableResult(op: any, result: any) {
  if (op.operationId === 'postAuthRegister') return { userId: result.userId };
  if (op.operationId === 'postFilesUploads') return { id: result.id };
  return result;
}
async function replaySensitive(ctx: Ctx, op: any, stored: any) {
  if (op.operationId === 'postAuthRegister') {
    const user = await ctx.db.one(`SELECT * FROM users WHERE id=$1 AND active=true`, [stored.userId]);
    if (!user || !verifyPassword(String(ctx.body.password ?? ''), user.password_hash)) throw err.unauth('بيانات الدخول غير صحيحة.');
    return issueSession(ctx, user);
  }
  const file = await entGet(ctx.db, 'file', stored.id, ctx.tenantId);
  if (file.data.state !== 'pending') throw err.conflict('ALREADY_REVIEWED', 'الملف اترفع قبل كده.');
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 900e3).toISOString();
  await entUpdate(ctx.db, file, { uploadTokenHash: sha(token), uploadExpiresAt: expiresAt });
  return { id: file.id, uploadUrl: `/api/v1/files/uploads/${file.id}/content?token=${token}`, expiresAt };
}

/** A stored replay is re-redacted under today's permissions, so a demoted
 *  member cannot recover cost/profit fields by resending an old key. */
function redactForPermissions(ctx: Ctx, op: any, data: any): any {
  if (op.scope !== 'tenant' || !data || typeof data !== 'object') return data;
  const cost = ctx.permissions.has('catalog.cost');
  const profit = cost && ctx.permissions.has('reports.profit');
  if (cost && profit) return data;
  const drop = new Set<string>([
    ...(cost ? [] : ['costOfGoods', 'stockValue', 'averageCost', 'valueDelta', 'allocatedFreight', 'cost', 'value']),
    ...(profit ? [] : ['grossProfit', 'afterDelivery', 'replacementGap', 'profit', 'operatingResult']),
  ]);
  const walk = (v: any): any => Array.isArray(v) ? v.map(walk)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).filter(([k]) => !drop.has(k)).map(([k, x]) => [k, walk(x)]))
      : v;
  return walk(data);
}

async function claimIdempotency(ctx: Ctx, op: any, req: any) {
  const db = ctx.db;
  const key = req.headers['idempotency-key'];
  if (!key || !UUID_RE.test(String(key))) throw err.validation('Idempotency-Key مطلوب ويجب أن يكون UUID.');
  const identity = typeof req.body?.identifier === 'string' ? `:${hmacSha(normalizeIdentifier(req.body.identifier)).slice(0, 32)}` : '';
  const scope = ctx.tenantId || ctx.operator?.id || ctx.user?.id || `public${identity}`;
  const actor = ctx.operator?.id || ctx.user?.id || 'public';
  const tenant = ctx.tenantId || '';
  const path = req.path.replace(/^\/api\/v1/, '');
  // HMAC, not a bare hash: bodies can contain passwords/tokens, and a leaked
  // idempotency table must not be brute-forceable without the server secret.
  const hash = hmacSha(stable({ body: req.body ?? {}, params: req.params }));
  const where = `scope=$1 AND actor_id=$2 AND tenant_id=$3 AND operation_id=$4 AND path=$5 AND key=$6`;
  const args = [scope, actor, tenant, op.operationId, path, String(key)];

  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await db.one(`SELECT * FROM idempotency_keys WHERE ${where}`, args);
    if (!existing) {
      const inserted = await db.query(
        `INSERT INTO idempotency_keys(scope,actor_id,tenant_id,operation_id,path,key,request_hash,state)
         VALUES($1,$2,$3,$4,$5,$6,$7,'in_progress') ON CONFLICT DO NOTHING RETURNING key`,
        [...args, hash]);
      if (inserted[0]) return { idem: { scope, actor, tenant, path, key: String(key) } };
      continue; // a concurrent twin claimed it first
    }
    if (!timingSafeStringEqual(existing.request_hash, hash))
      throw err.conflict('IDEMPOTENCY_CONFLICT', 'نفس المفتاح مستخدم مع بيانات مختلفة.');
    let row: any = existing;
    if (row.state !== 'completed') {
      if (new Date(row.created_at).getTime() < Date.now() - 5 * 60000) {
        // Abandoned by a crashed process; let this retry take the key over.
        await db.query(`DELETE FROM idempotency_keys WHERE ${where} AND state='in_progress'`, args);
        continue;
      }
      for (let i = 0; i < 20 && row?.state !== 'completed'; i++) {
        await new Promise(r => setTimeout(r, 100));
        row = await db.one(`SELECT * FROM idempotency_keys WHERE ${where}`, args);
      }
      if (!row) continue;
      if (row.state !== 'completed') throw err.conflict('REQUEST_IN_PROGRESS', 'الطلب لسه بيتنفذ.');
    }
    const stored = typeof row.response === 'string' ? JSON.parse(row.response) : row.response;
    const data = SENSITIVE_IDEMPOTENCY.has(op.operationId) ? await replaySensitive(ctx, op, stored) : redactForPermissions(ctx, op, stored);
    return { replay: true, status: row.status, data };
  }
  throw err.conflict('REQUEST_IN_PROGRESS', 'الطلب لسه بيتنفذ.');
}

// --- authentication / authorization ------------------------------------------
const MUST_CHANGE_ALLOWED = new Set([
  'getMe', 'patchMe', 'postMeChangePassword', 'getMeSessions', 'postMeSessionsIdRevoke', 'postAuthSwitchTenant',
]);

async function authenticate(ctx: Ctx, op: any, req: any, allowlist: string[]) {
  const db = ctx.db;
  if (op.scope === 'public') return;

  if (op.permission === 'refresh') {
    // Cookie-authenticated endpoints: a cross-site form cannot set the custom
    // client header, Origin is checked when present, and a CSRF token, when
    // the client can send one, must match the session.
    if (req.headers['x-vendora-client'] !== 'web') throw err.forbidden('طلب ويب غير موثّق.');
    const origin = req.headers.origin;
    if (origin && !originAllowed(req, origin, allowlist)) throw err.forbidden('طلب من مصدر مختلف.');
    const cookies = parseCookies(req);
    const isOp = op.scope === 'operator';
    const refresh = cookies[isOp ? 'operator_refresh' : 'supplier_refresh'];
    if (!refresh || refresh.length > 512) throw err.unauth('جلسة التحديث غير موجودة.');
    const s = isOp
      ? await db.one(`SELECT * FROM operator_sessions WHERE refresh_hash=$1 AND revoked_at IS NULL AND expires_at>now()`, [sha(refresh)])
      : await db.one(`SELECT * FROM sessions WHERE refresh_hash=$1 AND revoked_at IS NULL AND expires_at>now()`, [sha(refresh)]);
    if (!s) throw err.unauth('الجلسة منتهية.');
    const csrf = req.headers['x-csrf-token'];
    if (csrf !== undefined) {
      const stored = String(s.csrf || '');
      // Current sessions store sha256(csrf); 48-hex values are pre-upgrade rows.
      const matches = stored.length === 64
        ? timingSafeStringEqual(stored, sha(String(csrf)))
        : timingSafeStringEqual(stored, String(csrf));
      if (!matches) throw err.forbidden('CSRF token غير صحيح.');
    }
    if (isOp) {
      const operator = await db.one(`SELECT * FROM operators WHERE id=$1 AND state='active'`, [s.operator_id]);
      if (!operator) throw err.unauth();
      ctx.operator = { ...operator, session: s, sessionId: s.id };
    } else {
      const user = await db.one(`SELECT * FROM users WHERE id=$1 AND active=true`, [s.user_id]);
      if (!user) throw err.unauth();
      ctx.user = { ...user, session: s, sessionId: s.id };
      ctx.tenantId = s.tenant_id || undefined;
    }
    return;
  }

  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) throw err.unauth();
  let payload: any;
  try { payload = verifyToken(auth.slice(7)); } catch { throw err.unauth('التوكن غير صالح أو منتهي.'); }
  // Bearer tokens are not self-contained here: the named session must still
  // exist, unrevoked and unexpired, so logout/revocation/deactivation bite
  // immediately instead of at token expiry.
  if (!UUID_RE.test(String(payload.sessionId || ''))) throw err.unauth('التوكن غير صالح.');

  if (op.scope === 'operator') {
    if (payload.scope !== 'operator') throw err.forbidden('توكن مشغّل مطلوب.');
    const session = await db.one(
      `SELECT * FROM operator_sessions WHERE id=$1 AND operator_id=$2 AND revoked_at IS NULL AND expires_at>now()`,
      [payload.sessionId, payload.sub]);
    if (!session) throw err.unauth('الجلسة منتهية أو ملغاة.');
    const operator = await db.one(`SELECT * FROM operators WHERE id=$1 AND state='active'`, [payload.sub]);
    if (!operator) throw err.unauth();
    ctx.operator = { ...operator, session, sessionId: session.id };
    if (op.permission && !(OPERATOR_PERMISSIONS[operator.role] || []).includes(op.permission)) throw err.forbidden();
    return;
  }

  if (payload.scope !== 'user') throw err.forbidden();
  const session = await db.one(
    `SELECT * FROM sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now()`,
    [payload.sessionId, payload.sub]);
  if (!session) throw err.unauth('الجلسة منتهية أو ملغاة.');
  if ((payload.tenantId ?? null) !== (session.tenant_id ?? null)) throw err.unauth('التوكن غير صالح.');
  const user = await db.one(`SELECT * FROM users WHERE id=$1 AND active=true`, [payload.sub]);
  if (!user) throw err.unauth();
  ctx.user = { ...user, session, sessionId: session.id };

  if (user.must_change_password && !MUST_CHANGE_ALLOWED.has(op.operationId))
    throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'غيّر كلمة السر المؤقتة الأول.');
  if (op.scope === 'user') return;

  let tenantId = payload.tenantId;
  if (!tenantId) {
    const ms = await db.query(`SELECT * FROM memberships WHERE user_id=$1 AND active=true`, [user.id]);
    if (ms.length === 1) tenantId = ms[0].tenant_id;
    else throw err.forbidden('اختار نشاط الأول (switch-tenant).');
  }
  const membership = await db.one(`SELECT * FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND active=true`, [tenantId, user.id]);
  if (!membership) throw err.forbidden('مش عضو في النشاط ده.');
  const tenant = await db.one(`SELECT * FROM tenants WHERE id=$1`, [tenantId]);
  if (!tenant) throw err.notFound('النشاط غير موجود.');
  ctx.tenantId = tenantId; ctx.membership = membership; ctx.role = membership.role;
  ctx.permissions = new Set(TENANT_PERMISSIONS[membership.role] || []);
  if (op.permission && !ctx.permissions.has(op.permission)) throw err.forbidden();
  const write = op.method.toLowerCase() !== 'get';
  if (write && tenant.status === 'suspended') throw err.forbidden('النشاط موقوف مؤقتًا، البيانات محفوظة.');
  if (write) {
    const sub = await currentSubscription(db, tenantId);
    const allowedWhenExpired = /^\/(billing|tickets|feedback|files)\b/.test(op.path);
    const usable = sub && (sub.data.state === 'trial' || sub.data.state === 'active')
      && sub.data.end >= new Date().toISOString().slice(0, 10);
    if (!usable && !allowedWhenExpired)
      throw new ApiError(402, 'SUBSCRIPTION_EXPIRED', 'الاشتراك منتهي، جدّد عشان تكمل كتابة. القراءة شغالة.');
  }
}
