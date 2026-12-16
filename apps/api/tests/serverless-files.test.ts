import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { makeTenant, key, auth } from './helpers.js';
import { createPgliteDb } from '../src/db/pglite.js';
import { databasePoolMax } from '../src/db/client.js';
import { createServerlessHandler } from '../src/serverless.js';
import { createApp } from '../src/app.js';

// The Vercel entry, exercised for real with an injected, still-unmigrated
// PGlite database: cold-start init, retry, and files whose bytes live in
// the database instead of on a disk that serverless does not have.
let db: any, req: any, attempts = 0, token: string;

beforeAll(async () => {
  db = await createPgliteDb();
  const handler = createServerlessHandler({
    makeDb: async () => {
      attempts++;
      if (attempts === 1) throw new Error('database briefly unreachable');
      return db;
    },
  });
  req = request(handler);
});
afterAll(async () => { await db.close(); });

async function upload(purpose: string, fileName: string, mime: string, content: Buffer) {
  const up = await req.post('/api/v1/files/uploads').set(auth(token)).set('Idempotency-Key', key())
    .send({ purpose, fileName, mime, sizeBytes: content.length });
  expect(up.status).toBe(200);
  expect((await req.put(up.body.data.uploadUrl).set('Content-Type', mime).send(content)).status).toBe(200);
  const done = await req.post(`/api/v1/files/${up.body.data.id}/complete`).set(auth(token)).set('Idempotency-Key', key()).send({});
  expect(done.status).toBe(200);
  return { id: up.body.data.id, state: done.body.data.state };
}

describe('serverless entry', () => {
  it('a failed cold start is a 503, is not cached, and concurrent first requests share one init', async () => {
    const first = await req.get('/health');
    expect(first.status).toBe(503);
    expect(first.body.error.code).toBe('UNAVAILABLE');

    const [health, plans, industries] = await Promise.all([
      req.get('/health'), req.get('/api/v1/public/plans'), req.get('/api/v1/public/industries'),
    ]);
    expect(health.status).toBe(200);
    expect(health.body.data.ok).toBe(true);
    expect(plans.status).toBe(200);
    expect(industries.status).toBe(200);
    expect(attempts).toBe(2); // one failure, one shared init
    // Migrations + seed ran under the lock exactly once, on a bare database.
    expect(await db.query(`SELECT id FROM entities WHERE kind='industry'`)).toHaveLength(4);
    expect(await db.query(`SELECT id FROM entities WHERE kind='plan'`)).toHaveLength(2);
    expect((await req.get('/api/v1/nope')).status).toBe(404);
  });

  it('missing configuration is a clear 503 naming variables, never values', async () => {
    const saved = { db: process.env.DATABASE_URL, jwt: process.env.JWT_SECRET };
    delete process.env.DATABASE_URL;
    process.env.JWT_SECRET = 'short-canary';
    try {
      const res = await request(createServerlessHandler()).get('/health');
      expect(res.status).toBe(503);
      expect(res.body.error.message).toContain('DATABASE_URL');
      expect(res.body.error.message).toContain('JWT_SECRET');
      expect(JSON.stringify(res.body)).not.toContain('short-canary');
    } finally {
      if (saved.db === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = saved.db;
      process.env.JWT_SECRET = saved.jwt;
    }
  });

  it('pool defaults small on Vercel and stays overridable', () => {
    expect(databasePoolMax({})).toBe(10);
    expect(databasePoolMax({ VERCEL: '1' })).toBe(5);
    expect(databasePoolMax({ VERCEL: '1', DATABASE_POOL_MAX: '3' })).toBe(3);
    expect(databasePoolMax({ VERCEL: '1', DATABASE_POOL_MAX: 'nonsense' })).toBe(5);
    expect(databasePoolMax({ DATABASE_POOL_MAX: '500' })).toBe(50);
  });
});

describe('files in the database', () => {
  it('binary upload round-trips byte for byte through file_contents, with no disk path', async () => {
    ({ token } = await makeTenant(req, 'serverless-files@test.local'));
    const pdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n'), Buffer.from([0, 1, 2, 255, 254, 128, 10, 13]), Buffer.from('إيصال'),
    ]);
    const file = await upload('receipt', 'receipt.pdf', 'application/pdf', pdf);
    expect(file.state).toBe('ready');

    const entity = await db.one(`SELECT data,tenant_id FROM entities WHERE id=$1`, [file.id]);
    expect(entity.data.path).toBeUndefined();
    const stored = await db.query(`SELECT tenant_id,octet_length(content) AS n FROM file_contents WHERE file_id=$1`, [file.id]);
    expect(stored).toHaveLength(1);
    expect(stored[0].tenant_id).toBe(entity.tenant_id);
    expect(stored[0].n).toBe(pdf.length);

    const dl = await req.get(`/api/v1/files/${file.id}/download`).set(auth(token));
    const content = await req.get(dl.body.data.url).buffer(true)
      .parse((res: any, cb: any) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(content.status).toBe(200);
    expect(content.headers['content-length']).toBe(String(pdf.length));
    expect(Buffer.isBuffer(content.body) && content.body.equals(pdf)).toBe(true);
  });

  it('magic-byte rejection deletes the bytes instead of keeping them', async () => {
    const file = await upload('receipt', 'fake.pdf', 'application/pdf', Buffer.from('not a pdf at all'));
    expect(file.state).toBe('rejected');
    expect(await db.query(`SELECT file_id FROM file_contents WHERE file_id=$1`, [file.id])).toHaveLength(0);
  });

  it('invoice printout and export are generated into the database too', async () => {
    const p = await req.post('/api/v1/products').set(auth(token)).set('Idempotency-Key', key())
      .send({ name: 'أكواب ورق', unit: 'باكت' });
    const productId = p.body.data.id;
    await req.post('/api/v1/purchases').set(auth(token)).set('Idempotency-Key', key())
      .send({ productId, quantity: 100, goodsTotal: '2400.00', inboundFreight: '100.00' });
    const sale = await req.post('/api/v1/sales').set(auth(token)).set('Idempotency-Key', key())
      .send({ productId, quantity: 2, unitPrice: '29.00', deliveryCost: '0.00' });
    expect(sale.status).toBe(200);

    const link = await req.get(`/api/v1/sales-invoices/${sale.body.data.invoiceId}/pdf`).set(auth(token));
    expect(link.status).toBe(200);
    const dl = await req.get(link.body.data.url).set(auth(token));
    const html = await req.get(dl.body.data.url);
    expect(html.status).toBe(200);
    expect(html.text).toContain('فاتورة');

    const exp = await req.post('/api/v1/exports').set(auth(token)).set('Idempotency-Key', key()).send({ report: 'products' });
    expect(exp.body.data.state).toBe('done');
    const job = await req.get(`/api/v1/jobs/${exp.body.data.id}`).set(auth(token));
    expect(await db.query(`SELECT file_id FROM file_contents WHERE file_id=$1`, [job.body.data.outputFileId])).toHaveLength(1);
    // Nothing in this database points at a local path any more.
    const files = await db.query(`SELECT data FROM entities WHERE kind='file'`);
    expect(files.every((f: any) => f.data.path === undefined)).toBe(true);
  });

  it('on Vercel the file limit is 4MiB with an Arabic message, and the proxy is trusted', async () => {
    process.env.VERCEL = '1';
    try {
      const app = createApp(db);
      expect(app.get('trust proxy')).toBe(1);
      const vercel = request(app);
      const tooBig = await vercel.post('/api/v1/files/uploads').set(auth(token)).set('Idempotency-Key', key())
        .send({ purpose: 'receipt', fileName: 'big.pdf', mime: 'application/pdf', sizeBytes: 4 * 1024 * 1024 + 1 });
      expect(tooBig.status).toBe(422);
      expect(tooBig.body.error.message).toContain('٤ ميجابايت');

      const reserved = await vercel.post('/api/v1/files/uploads').set(auth(token)).set('Idempotency-Key', key())
        .send({ purpose: 'receipt', fileName: 'big.pdf', mime: 'application/pdf', sizeBytes: 4 * 1024 * 1024 });
      expect(reserved.status).toBe(200);
      const put = await vercel.put(reserved.body.data.uploadUrl).set('Content-Type', 'application/pdf')
        .send(Buffer.alloc(4 * 1024 * 1024 + 1));
      expect(put.status).toBe(413);
      expect(put.body.error.message).toContain('٤ ميجابايت');
    } finally { delete process.env.VERCEL; }
  });
});
