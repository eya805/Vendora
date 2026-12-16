import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpApi, clearOperatorSession, clearSupplierSession, readCookie, session } from './client';
import { ApiError } from './types';
import { IntentStore } from '../lib/intent';

const ok = (data: unknown, status = 200) => new Response(
  JSON.stringify({ data, meta: { requestId: 'r1' } }),
  { status, headers: { 'Content-Type': 'application/json' } },
);
const fault = (status: number, code = 'UNAUTHENTICATED', details?: unknown) => new Response(
  JSON.stringify({ error: { code, message: 'مرفوض', requestId: 'r-err', ...(details ? { details } : {}) } }),
  { status, headers: { 'Content-Type': 'application/json' } },
);
const supplierAuth = { accessToken: 'supplier-new', expiresAt: '2026-12-17T01:00:00Z', userId: 'u1', tenantId: 't1' };
const operatorAuth = { accessToken: 'operator-new', expiresAt: '2026-12-17T01:00:00Z', operatorId: 'op1', role: 'owner', permissions: ['overview.read', 'user.manage'] };
const cookies = () => 'supplier_csrf=csrf-supplier; operator_csrf=csrf-operator';
const api = () => new HttpApi('/api/v1', cookies);

interface Call { url: string; init: RequestInit; headers: Record<string, string> }
function stubFetch(handler: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const call = { url, init, headers: init.headers as Record<string, string> };
    calls.push(call);
    return handler(call, calls.length);
  }));
  return calls;
}

beforeEach(() => { clearSupplierSession(); clearOperatorSession(); });
afterEach(() => vi.unstubAllGlobals());

describe('HTTP client and idempotent intent', () => {
  it('sends scoped bearer, idempotency key, client header, CSRF and credentials', async () => {
    session.supplierToken = 'test-token';
    const calls = stubFetch(() => ok({ id: 'x' }));
    await api().postProducts({ name: 'سكر', unit: 'كيلو' }, '11000000-0000-4100-8100-000000000001');
    expect(calls[0].init.credentials).toBe('include');
    expect(calls[0].headers).toMatchObject({
      Authorization: 'Bearer test-token',
      'Idempotency-Key': '11000000-0000-4100-8100-000000000001',
      'X-Vendora-Client': 'web',
      'X-CSRF-Token': 'csrf-supplier',
    });
  });
  it('retains same key after 503 and blocks a changed intent', async () => {
    const store = new IntentStore(); const keys: string[] = []; let calls = 0;
    const call = async (key: string) => { keys.push(key); if (++calls === 1) throw new ApiError(503, 'UNAVAILABLE', 'later'); return 'ok'; };
    await expect(store.run('sale:1', { q: 1 }, call)).rejects.toMatchObject({ status: 503 });
    await expect(store.run('sale:1', { q: 2 }, call)).rejects.toMatchObject({ code: 'REQUEST_IN_PROGRESS' });
    await expect(store.run('sale:1', { q: 1 }, call)).resolves.toBe('ok');
    expect(keys[0]).toBe(keys[1]);
  });
  it('preserves server field errors without relying on message text', async () => {
    session.supplierToken = 'test-token';
    stubFetch(() => fault(422, 'VALIDATION_ERROR', [{ field: 'name', message: 'مطلوب' }]));
    await expect(api().patchMe({ name: '' })).rejects.toMatchObject({
      status: 422, code: 'VALIDATION_ERROR', requestId: 'r-err', details: [{ field: 'name', message: 'مطلوب' }],
    });
  });
  it('reads only the named CSRF cookie', () => {
    expect(readCookie('a=1; supplier_csrf=abc%3D; b=2', 'supplier_csrf')).toBe('abc=');
    expect(readCookie('a=1', 'supplier_csrf')).toBe('');
  });
});

describe('sessions and refresh', () => {
  it('fails closed when there is no token and refresh is rejected', async () => {
    const calls = stubFetch(() => fault(401));
    await expect(api().getProducts()).rejects.toMatchObject({ status: 401 });
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/auth/refresh']);
  });
  it('recovers a reload through the refresh cookie, without a bearer on refresh', async () => {
    const calls = stubFetch((c) => c.url.endsWith('/auth/refresh') ? ok(supplierAuth) : ok([]));
    await api().getProducts();
    expect(calls[0].headers.Authorization).toBeUndefined();
    expect(calls[0].headers['X-CSRF-Token']).toBe('csrf-supplier');
    expect(calls[0].init.body).toBeUndefined();
    expect(calls[1].headers.Authorization).toBe('Bearer supplier-new');
    expect(session.supplierTenantId).toBe('t1');
  });
  it('refreshes once on 401 and replays a read', async () => {
    session.supplierToken = 'stale';
    const calls = stubFetch((c, n) => c.url.endsWith('/auth/refresh') ? ok(supplierAuth) : n === 1 ? fault(401) : ok([]));
    await api().getProducts();
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/products', '/api/v1/auth/refresh', '/api/v1/products']);
    expect(calls[2].headers.Authorization).toBe('Bearer supplier-new');
  });
  it('replays an idempotent financial write with the exact same key and body', async () => {
    session.supplierToken = 'stale';
    const key = '11000000-0000-4100-8100-000000000002';
    const calls = stubFetch((c, n) => c.url.endsWith('/auth/refresh') ? ok(supplierAuth) : n === 1 ? fault(401) : ok({ available: '170' }));
    await api().postSales({ productId: 'p1', quantity: 30, unitPrice: '29.00', deliveryCost: '90.00' }, key);
    const writes = calls.filter((c) => c.url.endsWith('/sales'));
    expect(writes).toHaveLength(2);
    expect(writes[0].headers['Idempotency-Key']).toBe(key);
    expect(writes[1].headers['Idempotency-Key']).toBe(key);
    expect(writes[1].init.body).toBe(writes[0].init.body);
    expect(calls.filter((c) => c.url.endsWith('/auth/refresh'))).toHaveLength(1);
  });
  it('never auto-replays a write without an idempotency key', async () => {
    session.supplierToken = 'stale';
    const calls = stubFetch((c) => c.url.endsWith('/auth/refresh') ? ok(supplierAuth) : fault(401));
    await expect(api().changePassword({ currentPassword: 'old-password', newPassword: 'new-password-1' }))
      .rejects.toMatchObject({ status: 401, code: 'SESSION_REFRESHED' });
    expect(calls.filter((c) => c.url.endsWith('/me/change-password'))).toHaveLength(1);
    expect(session.supplierToken).toBe('supplier-new');
  });
  it('clears the scoped session when refresh after a 401 fails', async () => {
    session.supplierToken = 'stale'; session.supplierTenantId = 't1'; session.operatorToken = 'op-keep';
    stubFetch(() => fault(401));
    await expect(api().getProducts()).rejects.toMatchObject({ status: 401 });
    expect(session.supplierToken).toBe('');
    expect(session.supplierTenantId).toBe('');
    expect(session.operatorToken).toBe('op-keep');
  });
  it('single-flights parallel refreshes', async () => {
    const client = api();
    const calls = stubFetch(async () => { await new Promise((r) => setTimeout(r, 10)); return ok(supplierAuth); });
    await Promise.all([client.refreshSupplier(), client.refreshSupplier(), client.refreshSupplier()]);
    expect(calls).toHaveLength(1);
  });
  it('keeps supplier and operator tokens and CSRF cookies apart', async () => {
    session.supplierToken = 'supplier-keep';
    const calls = stubFetch((c) => c.url.endsWith('/admin/auth/login') ? ok(operatorAuth) : ok([]));
    const client = api();
    await client.adminLogin({ email: 'op@example.com', password: 'operator-password' });
    await client.getAdminUsers({ search: 'نور', limit: 25 });
    expect(session.supplierToken).toBe('supplier-keep');
    expect(session.operatorPermissions).toEqual(['overview.read', 'user.manage']);
    expect(calls[0].headers.Authorization).toBeUndefined();
    expect(calls[1].url).toContain('/admin/users?');
    expect(calls[1].headers).toMatchObject({ Authorization: 'Bearer operator-new', 'X-CSRF-Token': 'csrf-operator' });
  });
  it('sends the binding admin write shapes with idempotency keys', async () => {
    session.operatorToken = 'op';
    const calls = stubFetch(() => ok({}));
    const client = api(); const key = '11000000-0000-4100-8100-000000000003';
    await client.setAdminUserStatus('u1', { active: false, reason: 'طلب العميل' }, key);
    await client.suspendAdminBusiness('b1', { version: 3, reason: 'مراجعة' }, key);
    await client.adjustAdminSubscription('s1', { version: 2, state: 'active', end: '2027-01-31', reason: 'تجديد' }, key);
    expect(calls.map((c) => [c.url, JSON.parse(String(c.init.body)), c.headers['Idempotency-Key']])).toEqual([
      ['/api/v1/admin/users/u1/status', { active: false, reason: 'طلب العميل' }, key],
      ['/api/v1/admin/businesses/b1/suspend', { version: 3, reason: 'مراجعة' }, key],
      ['/api/v1/admin/subscriptions/s1/adjust', { version: 2, state: 'active', end: '2027-01-31', reason: 'تجديد' }, key],
    ]);
  });
});
