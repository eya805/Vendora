import { averageCost, moneyToPiasters, piastersToMoney, proportionalCost } from '../lib/numbers';
import {
  ApiError, type Approved, type Envelope, type Overview, type PaymentQuery, type Product,
  type ProductQuery, type Review, type VendoraApi,
} from './types';

export const MOCK_OPERATOR_ID = '11000000-0000-4100-8100-000000000010';
/** Provisional mock-only code: the contract does not assign a duplicate-product code. */
export const MOCK_DUPLICATE_PRODUCT_CODE = 'DUPLICATE_PRODUCT';

interface StoredProduct { id: string; name: string; unit: string; quantity: number; stockPiasters: string; version: number; archived: boolean; seq: number }
interface StoredReview extends Review { nextStart: string; planId: string; receivingEntryRef?: string }
interface State {
  products: StoredProduct[]; movements: unknown[]; reviews: StoredReview[]; seq: number;
  idempotency: Record<string, { fingerprint: string; response: Envelope<unknown> }>;
}
export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export class MemoryStorage implements StorageLike {
  private values = new Map<string, string>();
  getItem(k: string) { return this.values.get(k) ?? null; }
  setItem(k: string, v: string) { this.values.set(k, v); }
  removeItem(k: string) { this.values.delete(k); }
}

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const moneyRe = /^(0|[1-9][0-9]{0,11})\.[0-9]{2}$/;
const id = (n: number) => `11000000-0000-4100-8100-${String(n).padStart(12, '0')}`;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const envelope = <T,>(data: T, nextCursor?: string | null): Envelope<T> => ({
  data: clone(data), meta: { requestId: crypto.randomUUID(), ...(nextCursor !== undefined ? { nextCursor } : {}) },
});
function fail(status: number, code: string, message: string, details: { field: string; message: string }[] = []): never {
  throw new ApiError(status, code, message, details, crypto.randomUUID());
}
function exact(body: object, required: string[], optional: string[] = []) {
  const keys = Object.keys(body);
  const bad = keys.filter((k) => ![...required, ...optional].includes(k));
  const missing = required.filter((k) => !keys.includes(k));
  if (bad.length || missing.length) fail(422, 'VALIDATION_ERROR', 'راجع البيانات المرسلة.', [...bad, ...missing].map((field) => ({ field, message: 'حقل غير صحيح أو ناقص.' })));
}
function validKey(key: string) { if (!uuidRe.test(key)) fail(400, 'BAD_REQUEST', 'مفتاح العملية غير صحيح.'); }
function text(value: unknown, field: string, max = 240) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max) fail(422, 'VALIDATION_ERROR', 'راجع الحقل.', [{ field, message: 'قيمة غير صحيحة.' }]);
  return value as string;
}
function money(value: unknown, field: string) {
  if (typeof value !== 'string' || !moneyRe.test(value)) fail(422, 'VALIDATION_ERROR', 'راجع المبلغ.', [{ field, message: 'اكتب مبلغًا صحيحًا.' }]);
  return value as string;
}
function quantity(value: unknown) {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 99999999) fail(422, 'VALIDATION_ERROR', 'راجع الكمية.', [{ field: 'quantity', message: 'الكمية لازم تكون عددًا صحيحًا موجبًا.' }]);
  return value as number;
}
const normalizeName = (s: string) => s.trim().replace(/\s+/g, ' ');
const shortHash=(s:string)=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.codePointAt(0)!,16777619);return (h>>>0).toString(36)};
function encodeCursor(offset: number, fingerprint: string) { return btoa(JSON.stringify({ offset, fingerprint: shortHash(fingerprint) })); }
function decodeCursor(cursor: string | undefined, fingerprint: string) {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(atob(cursor)) as { offset: number; fingerprint: string };
    if (parsed.fingerprint !== shortHash(fingerprint) || !Number.isInteger(parsed.offset) || parsed.offset < 0) throw new Error();
    return parsed.offset;
  } catch { return fail(422, 'VALIDATION_ERROR', 'رابط الصفحة غير صحيح.', [{ field: 'cursor', message: 'ابدأ القائمة من الأول.' }]); }
}
function page<T>(items: T[], query: { cursor?: string; limit?: number }, fingerprint: string) {
  const limit = query.limit ?? 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(422, 'VALIDATION_ERROR', 'حد القائمة غير صحيح.', [{ field: 'limit', message: 'من ١ إلى ١٠٠.' }]);
  const offset = decodeCursor(query.cursor, fingerprint);
  const data = items.slice(offset, offset + limit);
  return envelope(data, offset + limit < items.length ? encodeCursor(offset + limit, fingerprint) : null);
}
function addMonth(iso: string): string {
  const d = new Date(iso); const day = d.getUTCDate();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last)); return first.toISOString();
}

function reviewFixture(n: number, code: string, businessName: string, patch: Partial<StoredReview> = {}, rowPatch: Record<string, unknown> = {}, reqPatch: Record<string, unknown> = {}): StoredReview {
  return {
    row: {
      request: { id: id(n), code, planName: 'أساسي', amount: '249.00', status: 'pending', submittedAt: '2026-12-16T08:00:00Z', version: 1, ...reqPatch },
      tenantId: id(n + 100), businessName, channel: 'instapay', duplicate: false, ...rowPatch,
    } as Review['row'],
    maskedReference: `••${code.slice(-4)}`, paidAt: '2026-12-16T07:55:00Z', expected: '249.00', matched: false,
    internalNotes: [], nextStart: '2027-01-01T00:00:00.000Z', planId: id(900), ...patch,
  };
}
function initialState(): State {
  const reviews = [
    reviewFixture(8, 'TR-1042', 'النور للتوريدات'),
    reviewFixture(11, 'TR-1041', 'مخازن السلام للجملة', { expected: '499.00' }, { channel: 'wallet', duplicate: true }, { amount: '499.00', planName: 'متقدم', submittedAt: '2026-12-16T07:00:00Z' }),
    reviewFixture(12, 'TR-1043', 'شركة الفتح للتجارة', {}, { reviewerId: MOCK_OPERATOR_ID }, { submittedAt: '2026-12-16T09:00:00Z' }),
    reviewFixture(13, 'TR-1040', 'مخازن الدلتا', { matched: true, start: '2027-01-01T00:00:00.000Z', end: '2027-02-01T00:00:00.000Z', receivingEntryRef: 'ENTRY-1040' }, { reviewerId: MOCK_OPERATOR_ID }, { version: 2, submittedAt: '2026-12-15T08:00:00Z' }),
    reviewFixture(14, 'TR-1044', 'الأمل للمستلزمات', {}, {}, { amount: '240.00', submittedAt: '2026-12-16T10:00:00Z' }),
    reviewFixture(15, 'TR-1038', 'توزيع الدلتا', { internalNotes: ['الإيصال غير واضح.'] }, {}, { status: 'correction', reason: 'صورة الإيصال غير واضحة.', version: 2 }),
    reviewFixture(16, 'TR-1037', 'المصرية للتغليف', {}, { channel: 'wallet' }, { status: 'rejected', reason: 'لم نجد التحويل في الحساب المستلم.', version: 2 }),
    reviewFixture(17, 'TR-1036', 'أولاد رجب للمستلزمات', { matched: true, start: '2026-12-01T00:00:00.000Z', end: '2027-01-01T00:00:00.000Z', receivingEntryRef: 'ENTRY-1036' }, {}, { status: 'approved', version: 3 }),
  ];
  return { products: [], movements: [], reviews, seq: 0, idempotency: {} };
}

export class MockApi implements VendoraApi {
  private state: State;
  private storageKey = 'vendora-contract-mock-v1';
  constructor(private storage: StorageLike = typeof localStorage !== 'undefined' ? localStorage : new MemoryStorage()) {
    const saved = storage.getItem(this.storageKey);
    try { const parsed = saved ? JSON.parse(saved) as State : null; this.state = parsed && Array.isArray(parsed.products) && Array.isArray(parsed.reviews) ? parsed : initialState(); } catch { this.state = initialState(); }
  }
  reset() { this.state = initialState(); this.save(); }
  private save() { this.storage.setItem(this.storageKey, JSON.stringify(this.state)); }
  private idempotent<T>(operation: string, key: string, body: unknown, run: () => Envelope<T>): Envelope<T> {
    validKey(key);
    const mapKey = `${operation}:${key}`; const fingerprint = JSON.stringify(body);
    const old = this.state.idempotency[mapKey];
    if (old) {
      if (old.fingerprint !== fingerprint) fail(409, 'IDEMPOTENCY_CONFLICT', 'الطلب الأصلي مختلف. راجعه قبل عملية جديدة.');
      return clone(old.response) as Envelope<T>;
    }
    const response = run();
    this.state.idempotency[mapKey] = { fingerprint, response: clone(response) as Envelope<unknown> };
    this.save(); return response;
  }
  private productView(p: StoredProduct): Product {
    return {
      id: p.id, name: p.name, unit: p.unit, available: String(p.quantity), version: p.version, archived: p.archived,
      ...(p.quantity > 0 ? { averageCost: averageCost(BigInt(p.stockPiasters), p.quantity), value: piastersToMoney(BigInt(p.stockPiasters)) } : {}),
    };
  }
  async getProducts(query: ProductQuery = {}) {
    let items = [...this.state.products].sort((a, b) => a.seq - b.seq || a.id.localeCompare(b.id));
    if (query.archived !== undefined) items = items.filter((p) => p.archived === query.archived);
    if (query.search) { const s = normalizeName(query.search).toLowerCase(); items = items.filter((p) => p.name.toLowerCase().includes(s)); }
    return page(items.map((p) => this.productView(p)), query, JSON.stringify({ ...query, cursor: undefined }));
  }
  async postProducts(body: { name: string; unit: string }, key: string) {
    return this.idempotent('postProducts', key, body, () => {
      exact(body, ['name', 'unit']);
      const name = normalizeName(text(body.name, 'name')); const unit = normalizeName(text(body.unit, 'unit'));
      if (!name || !unit) fail(422, 'VALIDATION_ERROR', 'الاسم والوحدة مطلوبان.', [{ field: !name ? 'name' : 'unit', message: 'الحقل مطلوب.' }]);
      if (this.state.products.some((p) => normalizeName(p.name) === name && normalizeName(p.unit) === unit))
        fail(409, MOCK_DUPLICATE_PRODUCT_CODE, 'الصنف موجود بنفس الاسم والوحدة.', [{ field: 'name', message: 'غيّر الاسم أو اختر الصنف الموجود.' }]);
      const p: StoredProduct = { id: crypto.randomUUID(), name, unit, quantity: 0, stockPiasters: '0', version: 1, archived: false, seq: ++this.state.seq };
      this.state.products.push(p); return envelope(this.productView(p));
    });
  }
  private findProduct(productId: string) {
    const p = this.state.products.find((x) => x.id === productId);
    if (!p) fail(404, 'NOT_FOUND', 'الصنف غير موجود.');
    return p!;
  }
  async postPurchases(body: { productId: string; quantity: number; goodsTotal: string; inboundFreight: string }, key: string) {
    return this.idempotent('postPurchases', key, body, () => {
      exact(body, ['productId', 'quantity', 'goodsTotal', 'inboundFreight']);
      const p = this.findProduct(text(body.productId, 'productId')); const q = quantity(body.quantity);
      const goods = moneyToPiasters(money(body.goodsTotal, 'goodsTotal')); const freight = moneyToPiasters(money(body.inboundFreight, 'inboundFreight'));
      if (goods === 0n && freight > 0n) fail(422, 'VALIDATION_ERROR', 'لا يمكن توزيع النقل على بضاعة بقيمة صفر.', [{ field: 'goodsTotal', message: 'اكتب قيمة البضاعة.' }]);
      const total = goods + freight;
      p.quantity += q; p.stockPiasters = String(BigInt(p.stockPiasters) + total);
      const invoiceId = crypto.randomUUID(); const movementId = crypto.randomUUID();
      this.state.movements.push({ invoiceId, movementId, kind: 'purchase', productId: p.id, quantity: q, stockDelta: String(total) });
      return envelope({ invoiceId, movementId, available: String(p.quantity), stockValue: piastersToMoney(BigInt(p.stockPiasters)), averageCost: averageCost(BigInt(p.stockPiasters), p.quantity) });
    });
  }
  async postSales(body: { productId: string; quantity: number; unitPrice: string; deliveryCost: string }, key: string) {
    return this.idempotent('postSales', key, body, () => {
      exact(body, ['productId', 'quantity', 'unitPrice', 'deliveryCost']);
      const p = this.findProduct(text(body.productId, 'productId')); const q = quantity(body.quantity);
      const unitPrice = moneyToPiasters(money(body.unitPrice, 'unitPrice')); const delivery = moneyToPiasters(money(body.deliveryCost, 'deliveryCost'));
      if (q > p.quantity) fail(409, 'INSUFFICIENT_STOCK', `المتاح ${p.quantity} ${p.unit} فقط.`, [{ field: 'quantity', message: 'قلّل الكمية المطلوبة.' }]);
      const stock = BigInt(p.stockPiasters); const cogs = proportionalCost(stock, q, p.quantity);
      const sales = unitPrice * BigInt(q); const gross = sales - cogs;
      p.quantity -= q; p.stockPiasters = String(stock - cogs);
      const invoiceId = crypto.randomUUID(); const movementId = crypto.randomUUID();
      this.state.movements.push({ invoiceId, movementId, kind: 'sale', productId: p.id, quantity: q, stockDelta: String(-cogs) });
      return envelope({ invoiceId, movementId, available: String(p.quantity), salesTotal: piastersToMoney(sales), costOfGoods: piastersToMoney(cogs), grossProfit: piastersToMoney(gross), afterDelivery: piastersToMoney(gross - delivery) });
    });
  }

  private reviewView(r: StoredReview): Review {
    const { nextStart: _next, planId: _plan, receivingEntryRef: _ref, ...view } = r; return clone(view);
  }
  private findReview(reviewId: string) {
    const r = this.state.reviews.find((x) => x.row.request.id === reviewId);
    if (!r) fail(404, 'NOT_FOUND', 'طلب الدفع غير موجود.');
    return r!;
  }
  async getAdminOverview(from: string, to: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) fail(422, 'VALIDATION_ERROR', 'الفترة غير صحيحة.');
    const pending = this.state.reviews.filter((r) => r.row.request.status === 'pending').sort((a, b) => a.row.request.submittedAt.localeCompare(b.row.request.submittedAt));
    const data: Overview = { activePaid: 24, trials: 7, pending: pending.length, expiring: 2, openTickets: 2, queue: pending.slice(0, 5).map((r) => clone(r.row)) };
    return envelope(data);
  }
  async getAdminPayments(query: PaymentQuery = {}) {
    let items = [...this.state.reviews];
    if (query.status) items = items.filter((r) => r.row.request.status === query.status);
    if (query.channel) items = items.filter((r) => r.row.channel === query.channel);
    if (query.tenantId) items = items.filter((r) => r.row.tenantId === query.tenantId);
    if (query.reviewerId) items = items.filter((r) => r.row.reviewerId === query.reviewerId);
    const dir = query.order === 'newest' ? -1 : 1;
    items.sort((a, b) => dir * (a.row.request.submittedAt.localeCompare(b.row.request.submittedAt) || a.row.request.id.localeCompare(b.row.request.id)));
    return page(items.map((r) => clone(r.row)), query, JSON.stringify({ ...query, cursor: undefined }));
  }
  async getAdminPaymentsId(reviewId: string) { return envelope(this.reviewView(this.findReview(reviewId))); }
  async getAdminPaymentsIdProof(reviewId: string) {
    const r = this.findReview(reviewId);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="100%" height="100%" fill="#ffffff"/><text x="320" y="180" text-anchor="middle" font-size="28" font-family="sans-serif">Vendora mock proof</text><text x="320" y="230" text-anchor="middle" font-size="22" font-family="sans-serif">${r.row.request.code} · ${r.maskedReference}</text></svg>`;
    return envelope({ url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, expiresAt: new Date(Date.now() + 5 * 60000).toISOString() });
  }
  private checkVersion(r: StoredReview, version: number) {
    if (!Number.isInteger(version) || version < 1 || version > 99999999) fail(422, 'VALIDATION_ERROR', 'نسخة الطلب غير صحيحة.', [{ field: 'version', message: 'حدّث الطلب.' }]);
    if (version !== r.row.request.version) fail(409, 'STALE_VERSION', 'الطلب اتغيّر. حدّثه وراجعه من جديد.');
  }
  private pending(r: StoredReview) { if (r.row.request.status !== 'pending') fail(409, 'ALREADY_REVIEWED', 'تم اتخاذ قرار في الطلب بالفعل.'); }
  async postAdminPaymentsIdAssign(reviewId: string, body: { version: number; reviewerId: string }, key: string) {
    return this.idempotent(`assign:${reviewId}`, key, body, () => {
      exact(body, ['version', 'reviewerId']); const r = this.findReview(reviewId); this.pending(r); this.checkVersion(r, body.version);
      if (!uuidRe.test(body.reviewerId)) fail(422, 'VALIDATION_ERROR', 'المراجع غير صحيح.', [{ field: 'reviewerId', message: 'معرّف غير صحيح.' }]);
      r.row.reviewerId = body.reviewerId; r.row.request.version++; return envelope(this.reviewView(r));
    });
  }
  async postAdminPaymentsIdMatch(reviewId: string, body: { version: number; receivingEntryRef: string; amount: string; receivedAt: string }, key: string) {
    return this.idempotent(`match:${reviewId}`, key, body, () => {
      exact(body, ['version', 'receivingEntryRef', 'amount', 'receivedAt']);
      const r = this.findReview(reviewId); this.pending(r); this.checkVersion(r, body.version);
      const ref = text(body.receivingEntryRef, 'receivingEntryRef').trim(); if (!ref) fail(422,'VALIDATION_ERROR','مرجع القيد مطلوب.',[{field:'receivingEntryRef',message:'اكتب المرجع.'}]); if (r.matched) fail(409,'ALREADY_REVIEWED','تمت مطابقة الطلب بالفعل.'); money(body.amount, 'amount');
      if (Number.isNaN(new Date(body.receivedAt).getTime())) fail(422, 'VALIDATION_ERROR', 'تاريخ الاستلام غير صحيح.', [{ field: 'receivedAt', message: 'اختر تاريخًا صحيحًا.' }]);
      if (this.state.reviews.some((x) => x !== r && x.receivingEntryRef === ref)) fail(409, 'DUPLICATE_REFERENCE', 'قيد الاستلام مستخدم في طلب آخر.', [{ field: 'receivingEntryRef', message: 'راجع مرجع القيد.' }]);
      // Mock choice (contract does not specify): received amount must equal expected.
      if (body.amount !== r.expected) fail(422, 'VALIDATION_ERROR', 'المبلغ المستلم لا يساوي المتوقع.', [{ field: 'amount', message: `المتوقع ${r.expected}.` }]);
      r.matched = true; r.receivingEntryRef = ref; r.start = r.nextStart; r.end = addMonth(r.nextStart); r.row.request.version++;
      return envelope(this.reviewView(r));
    });
  }
  async postAdminPaymentsIdApprove(reviewId: string, body: { version: number; expectedStart: string; expectedEnd: string }, key: string) {
    return this.idempotent(`approve:${reviewId}`, key, body, () => {
      exact(body, ['version', 'expectedStart', 'expectedEnd']);
      const r = this.findReview(reviewId); this.pending(r); this.checkVersion(r, body.version);
      if (!r.matched || !r.start || !r.end) fail(409, 'LIFECYCLE_CONFLICT', 'طابق قيد الاستلام قبل الاعتماد.');
      if (body.expectedStart !== r.start || body.expectedEnd !== r.end) fail(409, 'STALE_VERSION', 'فترة التجديد اتغيّرت. راجعها من جديد.');
      r.row.request.status = 'approved'; r.row.request.version++;
      const data: Approved = {
        request: clone(r.row.request),
        subscription: { id: crypto.randomUUID(), tenantId: r.row.tenantId, planId: r.planId, planVersion: 1, state: 'active', start: r.start, end: r.end, version: 1 },
        auditId: crypto.randomUUID(),
      };
      return envelope(data);
    });
  }
  private decision(reviewId: string, body: { version: number; customerReason: string; internalNote?: string }, status: 'correction' | 'rejected') {
    exact(body, ['version', 'customerReason'], ['internalNote']);
    const r = this.findReview(reviewId); this.pending(r); this.checkVersion(r, body.version);
    const reason = text(body.customerReason, 'customerReason', 4000).trim();
    if (!reason) fail(422, 'VALIDATION_ERROR', 'السبب مطلوب.', [{ field: 'customerReason', message: 'اكتب سببًا واضحًا للعميل.' }]);
    if (body.internalNote !== undefined) {
      const note = text(body.internalNote, 'internalNote', 4000).trim();
      if (note.length > 240) fail(422, 'VALIDATION_ERROR', 'الملاحظة الداخلية طويلة.', [{ field: 'internalNote', message: 'بحد أقصى ٢٤٠ حرفًا حتى يُحسم تعارض العقد.' }]);
      if (note) r.internalNotes.push(note);
    }
    r.row.request.status = status; r.row.request.reason = reason; r.row.request.version++;
    if (status === 'correction') { r.matched = false; delete r.start; delete r.end; delete r.receivingEntryRef; }
    return envelope(this.reviewView(r));
  }
  async postAdminPaymentsIdRequestCorrection(reviewId: string, body: { version: number; customerReason: string; internalNote?: string }, key: string) {
    return this.idempotent(`correction:${reviewId}`, key, body, () => this.decision(reviewId, body, 'correction'));
  }
  async postAdminPaymentsIdReject(reviewId: string, body: { version: number; customerReason: string; internalNote?: string }, key: string) {
    return this.idempotent(`reject:${reviewId}`, key, body, () => this.decision(reviewId, body, 'rejected'));
  }
}
