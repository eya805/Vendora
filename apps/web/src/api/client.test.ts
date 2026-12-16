import { describe, expect, it, vi } from 'vitest';
import { HttpApi, session } from './client';
import { ApiError } from './types';
import { IntentStore } from '../lib/intent';

describe('HTTP client and idempotent intent', () => {
  it('sends scoped bearer and idempotency key, and validates envelope', async () => {
    session.supplierToken = 'test-token';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { id: 'x' }, meta: { requestId: 'r1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await new HttpApi('/api/v1').postProducts({ name: 'سكر', unit: 'كيلو' }, '11000000-0000-4100-8100-000000000001');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ Authorization: 'Bearer test-token', 'Idempotency-Key': '11000000-0000-4100-8100-000000000001' });
    vi.unstubAllGlobals(); session.supplierToken = '';
  });
  it('retains same key after 503 and blocks a changed intent', async () => {
    const store = new IntentStore(); const keys: string[] = []; let calls = 0;
    const call = async (key: string) => { keys.push(key); if (++calls === 1) throw new ApiError(503, 'UNAVAILABLE', 'later'); return 'ok'; };
    await expect(store.run('sale:1', { q: 1 }, call)).rejects.toMatchObject({ status: 503 });
    await expect(store.run('sale:1', { q: 2 }, call)).rejects.toMatchObject({ code: 'REQUEST_IN_PROGRESS' });
    await expect(store.run('sale:1', { q: 1 }, call)).resolves.toBe('ok');
    expect(keys[0]).toBe(keys[1]);
  });
  it('fails closed without a token', async () => {
    session.supplierToken = '';
    await expect(new HttpApi().getProducts()).rejects.toMatchObject({ status: 401 });
  });
});
