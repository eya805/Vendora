import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setup, makeTenant, key, auth, WEB, ADMIN } from './helpers.js';
import { bootstrapAdmin } from '../src/db/bootstrap-admin.js';

let db: any, req: any, opToken: string;
let account: any, userToken: string;

beforeAll(async () => {
  process.env.CORS_ORIGINS = 'https://app.test.local';
  ({ db, req } = await setup());
});
afterAll(async () => { delete process.env.CORS_ORIGINS; await db.close(); });

describe('bootstrap and operator login', () => {
  it('refuses weak/missing values, creates the first operator once, never resets it', async () => {
    await expect(bootstrapAdmin(db, { email: ADMIN.email, name: ADMIN.name, password: 'short' })).rejects.toThrow(/14/);
    await expect(bootstrapAdmin(db, { name: ADMIN.name, password: ADMIN.password })).rejects.toThrow(/ADMIN_EMAIL/);
    const created = await bootstrapAdmin(db, { ...ADMIN, email: '  Admin@Test.Local ' });
    expect(created.email).toBe(ADMIN.email);
    await expect(bootstrapAdmin(db, { email: 'second@test.local', name: 'ثاني', password: 'another-test-password' }))
      .rejects.toThrow(/already exist/);
    const ops = await db.query(`SELECT id FROM operators`);
    expect(ops).toHaveLength(1);
  });

  it('login returns OperatorSession directly; there is no OTP endpoint', async () => {
    const bad = await req.post('/api/v1/admin/auth/login').send({ email: ADMIN.email, password: 'wrong-password-14' });
    expect(bad.status).toBe(401);
    const login = await req.post('/api/v1/admin/auth/login').send({ email: 'ADMIN@test.local', password: ADMIN.password });
    expect(login.status).toBe(200);
    expect(login.body.data.accessToken).toBeTruthy();
    expect(login.body.data.operatorId).toBeTruthy();
    expect(login.body.data.role).toBe('owner');
    expect(login.body.data.permissions).toContain('user.manage');
    expect(login.body.data.challengeId).toBeUndefined();
    expect(login.headers['cache-control']).toBe('no-store');
    expect(login.headers['x-content-type-options']).toBe('nosniff');
    opToken = login.body.data.accessToken;
    expect((await req.post('/api/v1/admin/auth/verify').send({ challengeId: key(), code: '000000' })).status).toBe(404);
    expect((await req.post('/api/v1/admin/auth/step-up/verify').set(auth(opToken)).send({})).status).toBe(404);
  });

  it('step-up re-checks the password and is bound to the session', async () => {
    expect((await req.post('/api/v1/admin/auth/step-up').set(auth(opToken)).send({ password: 'wrong-password-14' })).status).toBe(401);
    const ok = await req.post('/api/v1/admin/auth/step-up').set(auth(opToken)).send({ password: ADMIN.password });
    expect(ok.status).toBe(200);
    expect(ok.body.data.verificationToken).toBeTruthy();
    const settings = await req.get('/api/v1/admin/settings').set(auth(opToken));
    const published = await req.post('/api/v1/admin/settings/publish').set(auth(opToken)).set('Idempotency-Key', key())
      .send({ version: settings.body.data.version, reason: 'اختبار', verificationToken: ok.body.data.verificationToken });
    expect(published.status).toBe(200);
  });
});

describe('admin-managed account', () => {
  const accountKey = key();
  const body = {
    name: 'منى الموردة', identifier: '  Mona@Test.Local ', temporaryPassword: 'temporary-pass-1',
    businessName: 'مخزن منى', industrySlug: 'packaging',
  };

  it('creates user+tenant+owner+trial atomically, rejects duplicates and unknown sectors', async () => {
    const badSector = await req.post('/api/v1/admin/accounts').set(auth(opToken)).set('Idempotency-Key', key())
      .send({ ...body, identifier: 'x@test.local', industrySlug: 'nope' });
    expect(badSector.status).toBe(422);
    expect(await db.query(`SELECT id FROM users WHERE identifier='x@test.local'`)).toHaveLength(0);

    const created = await req.post('/api/v1/admin/accounts').set(auth(opToken)).set('Idempotency-Key', accountKey).send(body);
    expect(created.status).toBe(200);
    account = created.body.data;
    expect(account.identifier).toBe('mona@test.local');
    expect(account.active).toBe(true);
    expect(account.mustChangePassword).toBe(true);
    expect(account.business.name).toBe('مخزن منى');
    expect(account.business.currency).toBe('EGP');
    expect(account.subscription.state).toBe('trial');
    expect(account.subscription.tenantId).toBe(account.business.id);
    expect(JSON.stringify(account)).not.toContain('temporary-pass');

    const replay = await req.post('/api/v1/admin/accounts').set(auth(opToken)).set('Idempotency-Key', accountKey).send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.data.userId).toBe(account.userId);
    const dup = await req.post('/api/v1/admin/accounts').set(auth(opToken)).set('Idempotency-Key', key()).send(body);
    expect(dup.status).toBe(409);
    const users = await req.get('/api/v1/admin/users').set(auth(opToken));
    const row = users.body.data.find((u: any) => u.id === account.userId);
    expect(row.name).toBe('منى الموردة');
    expect(row.mustChangePassword).toBe(true);
    expect(row.maskedContact).toBeTruthy();
    expect(JSON.stringify(users.body)).not.toContain('password_hash');
  });

  it('must-change blocks tenant work until the password is changed', async () => {
    const login = await req.post('/api/v1/auth/login').send({ identifier: 'MONA@test.local', password: 'temporary-pass-1' });
    expect(login.status).toBe(200);
    userToken = login.body.data.accessToken;
    const me = await req.get('/api/v1/me').set(auth(userToken));
    expect(me.body.data).toMatchObject({ name: 'منى الموردة', identifier: 'mona@test.local', mustChangePassword: true });
    expect(me.body.data.memberships[0]).toMatchObject({ businessName: 'مخزن منى', role: 'owner' });

    const blocked = await req.get('/api/v1/products').set(auth(userToken));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const renamed = await req.patch('/api/v1/me').set(auth(userToken)).send({ name: 'منى' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.name).toBe('منى');
    const switched = await req.post('/api/v1/auth/switch-tenant').set(auth(userToken)).send({ tenantId: account.business.id });
    expect(switched.status).toBe(200);
    userToken = switched.body.data.accessToken;

    const same = await req.post('/api/v1/me/change-password').set(auth(userToken))
      .send({ currentPassword: 'temporary-pass-1', newPassword: 'temporary-pass-1' });
    expect(same.status).toBe(422);
    const changed = await req.post('/api/v1/me/change-password').set(auth(userToken))
      .send({ currentPassword: 'temporary-pass-1', newPassword: 'mona-new-password' });
    expect(changed.status).toBe(200);
    expect((await req.get('/api/v1/me').set(auth(userToken))).body.data.mustChangePassword).toBe(false);
    expect((await req.get('/api/v1/products').set(auth(userToken))).status).toBe(200);
    expect((await req.post('/api/v1/auth/login').send({ identifier: 'mona@test.local', password: 'temporary-pass-1' })).status).toBe(401);
  });

  it('token scopes do not cross', async () => {
    expect((await req.get('/api/v1/products').set(auth(opToken))).status).toBe(403);
    expect((await req.get('/api/v1/admin/overview').set(auth(userToken))).status).toBe(403);
    expect((await req.post('/api/v1/admin/accounts').set(auth(userToken)).set('Idempotency-Key', key()).send({})).status).toBe(403);
  });

  it('subscription adjust checks version and date; extend-trial cannot downgrade active', async () => {
    const id = account.subscription.id;
    const invalid = await req.post(`/api/v1/admin/subscriptions/${id}/adjust`).set(auth(opToken)).set('Idempotency-Key', key())
      .send({ version: 1, state: 'active', end: '2027-02-31', reason: 'تاريخ غلط' });
    expect(invalid.status).toBe(422);
    const stale = await req.post(`/api/v1/admin/subscriptions/${id}/adjust`).set(auth(opToken)).set('Idempotency-Key', key())
      .send({ version: 99, state: 'active', end: '2027-06-30', reason: 'قديم' });
    expect(stale.status).toBe(409);
    const adjusted = await req.post(`/api/v1/admin/subscriptions/${id}/adjust`).set(auth(opToken)).set('Idempotency-Key', key())
      .send({ version: 1, state: 'active', end: '2027-06-30', reason: 'دفع نقدي مؤكد' });
    expect(adjusted.status).toBe(200);
    expect(adjusted.body.data).toMatchObject({ state: 'active', end: '2027-06-30', version: 2 });
    const extend = await req.post(`/api/v1/admin/subscriptions/${id}/extend-trial`).set(auth(opToken)).set('Idempotency-Key', key())
      .send({ version: 2, end: '2027-07-31', reason: 'محاولة' });
    expect(extend.status).toBe(409);
    const audits = await db.query(`SELECT action FROM audit_log WHERE reference=$1`, [id]);
    expect(audits.map((a: any) => a.action)).toContain('subscription.adjust');
  });

  it('deactivation kills live sessions; reactivation allows a fresh login', async () => {
    const login = await req.post('/api/v1/auth/login').send({ identifier: 'mona@test.local', password: 'mona-new-password' });
    const token = login.body.data.accessToken;
    const cookies = (login.headers['set-cookie'] as string[]).map(c => c.split(';')[0]);
    expect((await req.get('/api/v1/me').set(auth(token))).status).toBe(200);

    const off = await req.post(`/api/v1/admin/users/${account.userId}/status`).set(auth(opToken)).set('Idempotency-Key', key())
      .send({ active: false, reason: 'طلب العميلة' });
    expect(off.status).toBe(200);
    expect(off.body.data.active).toBe(false);
    expect((await req.get('/api/v1/me').set(auth(token))).status).toBe(401);
    expect((await req.post('/api/v1/auth/refresh').set(WEB).set('Cookie', cookies.join('; '))).status).toBe(401);
    expect((await req.post('/api/v1/auth/login').send({ identifier: 'mona@test.local', password: 'mona-new-password' })).status).toBe(401);

    const on = await req.post(`/api/v1/admin/users/${account.userId}/status`).set(auth(opToken)).set('Idempotency-Key', key())
      .send({ active: true, reason: 'رجعت' });
    expect(on.body.data.active).toBe(true);
    expect((await req.post('/api/v1/auth/login').send({ identifier: 'mona@test.local', password: 'mona-new-password' })).status).toBe(200);
  });
});

describe('validation, CORS, idempotency and file isolation', () => {
  it('full schema validation and safe path handling', async () => {
    const tenant = await makeTenant(req, 'valid@test.local');
    expect((await req.post('/api/v1/auth/register').set('Idempotency-Key', key())
      .send({ name: 'قصير', identifier: 'short@test.local', password: 'short' })).status).toBe(422);
    expect((await req.get('/api/v1/products/not-a-uuid').set(auth(tenant.token))).status).toBe(404);
    expect((await req.post('/api/v1/purchases').set(auth(tenant.token)).set('Idempotency-Key', key())
      .send({ productId: key(), quantity: '200', goodsTotal: '4800.00', inboundFreight: '200.00' })).status).toBe(422);
    expect((await req.get('/api/v1/products?limit=500').set(auth(tenant.token))).status).toBe(422);
    const internal = await req.get('/api/v1/products').set(auth('not.a.token'));
    expect(internal.status).toBe(401);
    expect(JSON.stringify(internal.body)).not.toContain('stack');
  });

  it('CORS is an exact allowlist with credentials and the client headers', async () => {
    const ok = await req.options('/api/v1/auth/login')
      .set('Origin', 'https://app.test.local')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-vendora-client,content-type');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('https://app.test.local');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect(ok.headers['access-control-allow-headers']).toContain('X-Vendora-Client');
    expect(ok.headers['access-control-allow-headers']).toContain('Idempotency-Key');
    const denied = await req.options('/api/v1/auth/login').set('Origin', 'https://evil.example');
    expect(denied.status).toBe(403);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('register replay mints a fresh session and stores no token', async () => {
    const k = key();
    const body = { name: 'تكرار', identifier: 'replay@test.local', password: 'replay-password' };
    const first = await req.post('/api/v1/auth/register').set('Idempotency-Key', k).send(body);
    const replay = await req.post('/api/v1/auth/register').set('Idempotency-Key', k).send(body);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body.data.userId).toBe(first.body.data.userId);
    expect(replay.body.data.accessToken).not.toBe(first.body.data.accessToken);
    const rows = await db.query(`SELECT response,request_hash FROM idempotency_keys WHERE key=$1`, [k]);
    expect(JSON.stringify(rows[0].response)).not.toContain('accessToken');
    expect(JSON.stringify(rows)).not.toContain('replay-password');
  });

  it('upload tokens are single-use and files stay inside their tenant', async () => {
    const a = await makeTenant(req, 'files-a@test.local');
    const b = await makeTenant(req, 'files-b@test.local');
    const pdf = Buffer.from('%PDF-1.4 tenant a receipt');
    const up = await req.post('/api/v1/files/uploads').set(auth(a.token)).set('Idempotency-Key', key())
      .send({ purpose: 'receipt', fileName: '../../receipt.pdf', mime: 'application/pdf', sizeBytes: pdf.length });
    expect(up.status).toBe(200);
    expect((await req.put(up.body.data.uploadUrl).set('Content-Type', 'application/pdf').send(pdf)).status).toBe(200);
    expect((await req.put(up.body.data.uploadUrl).set('Content-Type', 'application/pdf').send(pdf)).status).toBe(403);
    const done = await req.post(`/api/v1/files/${up.body.data.id}/complete`).set(auth(a.token)).set('Idempotency-Key', key()).send({});
    expect(done.body.data.state).toBe('ready');
    expect((await req.get(`/api/v1/files/${up.body.data.id}`).set(auth(b.token))).status).toBe(404);
    expect((await req.get(`/api/v1/files/${up.body.data.id}/download`).set(auth(b.token))).status).toBe(404);
    const dl = await req.get(`/api/v1/files/${up.body.data.id}/download`).set(auth(a.token));
    expect((await req.get(dl.body.data.url.replace(/token=.*/, 'token=wrong'))).status).toBe(403);
    const content = await req.get(dl.body.data.url);
    expect(content.status).toBe(200);
    expect(content.headers['content-disposition']).toContain('attachment');
    expect(content.headers['cache-control']).toBe('no-store');
  });

  it('revoking a session kills its bearer token immediately', async () => {
    const login = await req.post('/api/v1/auth/login').send({ identifier: 'mona@test.local', password: 'mona-new-password' });
    const token = login.body.data.accessToken;
    const sessions = await req.get('/api/v1/me/sessions').set(auth(token));
    const current = sessions.body.data.find((s: any) => s.current);
    expect((await req.post(`/api/v1/me/sessions/${current.id}/revoke`).set(auth(token)).send({})).status).toBe(200);
    expect((await req.get('/api/v1/me').set(auth(token))).status).toBe(401);
  });
});
