import { describe, expect, it } from 'vitest';
import { MemoryStorage, MockApi, MOCK_OPERATOR_ID } from './mock';
import { ApiError } from './types';
import { formatMoney, parseMoney, parseQuantity } from '../lib/numbers';

const key = () => crypto.randomUUID();

describe('contract mock P0', () => {
  it('runs the architecture acceptance example exactly and persists', async () => {
    const storage = new MemoryStorage(); const api = new MockApi(storage);
    const product = (await api.postProducts({ name: 'أكواب ورق ٨ أونصة', unit: 'باكت' }, key())).data;
    expect(product).toMatchObject({ available: '0', version: 1, archived: false });
    expect(product.averageCost).toBeUndefined();
    const purchaseKey = key();
    const body = { productId: product.id, quantity: 200, goodsTotal: '4800.00', inboundFreight: '200.00' };
    const purchase = await api.postPurchases(body, purchaseKey);
    expect(purchase.data).toMatchObject({ available: '200', stockValue: '5000.00', averageCost: '25.000000' });
    expect((await api.postPurchases(body, purchaseKey)).data).toEqual(purchase.data);
    const sale = await api.postSales({ productId: product.id, quantity: 30, unitPrice: '29.00', deliveryCost: '90.00' }, key());
    expect(sale.data).toMatchObject({ available: '170', salesTotal: '870.00', costOfGoods: '750.00', grossProfit: '120.00', afterDelivery: '30.00' });
    await expect(api.postSales({ productId: product.id, quantity: 171, unitPrice: '29.00', deliveryCost: '0.00' }, key()))
      .rejects.toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', details: [{ field: 'quantity', message: 'قلّل الكمية المطلوبة.' }] });
    expect((await new MockApi(storage).getProducts()).data[0].available).toBe('170');
  });
  it('rejects duplicates, extra fields and idempotency conflicts', async () => {
    const api = new MockApi(new MemoryStorage()); const k = key();
    await api.postProducts({ name: 'سكر', unit: 'كيلو' }, k);
    await expect(api.postProducts({ name: ' سكر ', unit: 'كيلو' }, key())).rejects.toMatchObject({ status: 409 });
    await expect(api.postProducts({ name: 'أرز', unit: 'كيلو' }, k)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    await expect(api.postProducts({ name: 'شاي', unit: 'باكت', sku: 'x' } as never, key())).rejects.toBeInstanceOf(ApiError);
  });
  it('uses piastres, proportional rounding and drains final stock value', async () => {
    const api = new MockApi(new MemoryStorage());
    const p = (await api.postProducts({ name: 'صنف', unit: 'قطعة' }, key())).data;
    await api.postPurchases({ productId: p.id, quantity: 3, goodsTotal: '1.00', inboundFreight: '0.00' }, key());
    expect((await api.postSales({ productId: p.id, quantity: 1, unitPrice: '1.00', deliveryCost: '0.00' }, key())).data.costOfGoods).toBe('0.33');
    const last = await api.postSales({ productId: p.id, quantity: 2, unitPrice: '1.00', deliveryCost: '0.00' }, key());
    expect(last.data).toMatchObject({ available: '0', costOfGoods: '0.67' });
  });
  it('paginates with opaque cursor and search', async () => {
    const api = new MockApi(new MemoryStorage());
    for (const name of ['أ', 'ب', 'ج']) await api.postProducts({ name, unit: 'قطعة' }, key());
    const first = await api.getProducts({ limit: 2 });
    expect(first.data).toHaveLength(2); expect(first.meta.nextCursor).toBeTruthy();
    expect((await api.getProducts({ limit: 2, cursor: first.meta.nextCursor! })).data).toHaveLength(1);
    expect((await api.getProducts({ search: 'ب' })).data.map(x=>x.name)).toEqual(['ب']);
  });
});

describe('admin contract mock', () => {
  it('assigns, matches, approves once and guards version/reference', async () => {
    const api = new MockApi(new MemoryStorage());
    const row = (await api.getAdminPayments({ status: 'pending', order: 'oldest' })).data.find((r) => r.request.code === 'TR-1042')!;
    let review = (await api.postAdminPaymentsIdAssign(row.request.id, { version: 1, reviewerId: MOCK_OPERATOR_ID }, key())).data;
    expect(review.row.request.version).toBe(2);
    await expect(api.postAdminPaymentsIdMatch(row.request.id, { version: 1, receivingEntryRef: 'E1', amount: '249.00', receivedAt: '2026-12-16T10:00:00Z' }, key())).rejects.toMatchObject({ code: 'STALE_VERSION' });
    review = (await api.postAdminPaymentsIdMatch(row.request.id, { version: 2, receivingEntryRef: 'E1', amount: '249.00', receivedAt: '2026-12-16T10:00:00Z' }, key())).data;
    expect(review).toMatchObject({ matched: true, start: '2027-01-01T00:00:00.000Z', end: '2027-02-01T00:00:00.000Z' });
    const approved = await api.postAdminPaymentsIdApprove(row.request.id, { version: review.row.request.version, expectedStart: review.start!, expectedEnd: review.end! }, key());
    expect(approved.data.request.status).toBe('approved');
    const other = (await api.getAdminPayments({ status: 'pending' })).data.find((r) => r.request.code === 'TR-1043')!;
    await expect(api.postAdminPaymentsIdMatch(other.request.id, { version: other.request.version, receivingEntryRef: 'E1', amount: '249.00', receivedAt: '2026-12-16T10:00:00Z' }, key())).rejects.toMatchObject({ code: 'DUPLICATE_REFERENCE' });
  });
  it('requires customer reason and bundles internal notes', async () => {
    const api = new MockApi(new MemoryStorage());
    const row = (await api.getAdminPayments({ status: 'pending' })).data[0];
    await expect(api.postAdminPaymentsIdRequestCorrection(row.request.id, { version: row.request.version, customerReason: ' ' }, key())).rejects.toMatchObject({status:422});
    const r = await api.postAdminPaymentsIdRequestCorrection(row.request.id, { version: row.request.version, customerReason: 'الإيصال غير واضح.', internalNote: 'راجع الصورة.' }, key());
    expect(r.data.row.request.status).toBe('correction'); expect(r.data.internalNotes).toContain('راجع الصورة.');
  });
});

describe('Arabic number input', () => {
  it('parses Arabic-Indic and formats one numeral system', () => {
    expect(parseMoney('٤٬٨٠٠')).toBe('4800.00');
    expect(parseMoney('29.5')).toBe('29.50');
    expect(parseMoney('1.234')).toBeNull();
    expect(parseQuantity('٢٠٠')).toBe(200);
    expect(formatMoney('4800.00')).toContain('٤');
  });
});
