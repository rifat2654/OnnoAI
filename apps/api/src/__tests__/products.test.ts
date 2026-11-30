import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

// Env must be set BEFORE config.ts is loaded, so app/db are imported dynamically in beforeAll.
process.env.ADMIN_SECRET = 'test-owner-secret-123456';
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads';

const SECRET = { 'x-admin-secret': 'test-owner-secret-123456' };
let app: any;

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

const NEW = { section: 'books', category: 'eBook', title: 'My First eBook', description: 'A real owner product', priceTaka: 200, discountPriceTaka: 150 };

describe('Owner product management', () => {
  it('forbids product management without owner credentials', async () => {
    expect((await request(app).get('/api/owner/products')).status).toBe(403);
    expect((await request(app).post('/api/owner/products').send(NEW)).status).toBe(403);
  });

  it('validates price, discount and category', async () => {
    expect((await request(app).post('/api/owner/products').set(SECRET).send({ ...NEW, discountPriceTaka: 200 })).status).toBe(400);
    expect((await request(app).post('/api/owner/products').set(SECRET).send({ ...NEW, category: 'Software' })).status).toBe(400);
    expect((await request(app).post('/api/owner/products').set(SECRET).send({ ...NEW, priceTaka: -5 })).status).toBe(400);
  });

  it('draft is hidden from customers; publish makes it visible; unpublish hides it again', async () => {
    const created = await request(app).post('/api/owner/products').set(SECRET).send(NEW);
    expect(created.status).toBe(201);
    const id = created.body.product.id;
    expect(created.body.product.status).toBe('draft');
    expect((await request(app).get('/api/products')).body.products).toHaveLength(0);
    expect((await request(app).get(`/api/products/${id}`)).status).toBe(404);

    await request(app).post(`/api/owner/products/${id}/publish`).set(SECRET);
    const list = (await request(app).get('/api/products?section=books')).body.products;
    expect(list).toHaveLength(1);
    expect(list[0].effectivePriceTaka).toBe(150);
    expect(list[0].isFree).toBe(false);
    // search + category filter work
    expect((await request(app).get('/api/products?q=eBook')).body.products).toHaveLength(1);
    expect((await request(app).get('/api/products?q=nomatch')).body.products).toHaveLength(0);
    expect((await request(app).get('/api/products?category=Guide')).body.products).toHaveLength(0);

    await request(app).post(`/api/owner/products/${id}/unpublish`).set(SECRET);
    expect((await request(app).get('/api/products')).body.products).toHaveLength(0);

    // paid download is blocked while payments are not activated
    await request(app).post(`/api/owner/products/${id}/publish`).set(SECRET);
    const dl = await request(app).get(`/api/products/${id}/download`);
    expect(dl.status).toBe(404); // no file uploaded yet
    await request(app).post(`/api/owner/products/${id}/file`).set(SECRET).attach('file', Buffer.from('%PDF-fake'), 'book.pdf');
    expect((await request(app).get(`/api/products/${id}/download`)).status).toBe(402);

    // delete works and removes it everywhere
    await request(app).delete(`/api/owner/products/${id}`).set(SECRET);
    expect((await request(app).get('/api/owner/products').set(SECRET)).body.products).toHaveLength(0);
  });

  it('free product file downloads for customers after publish', async () => {
    const created = await request(app).post('/api/owner/products').set(SECRET)
      .send({ section: 'market', category: 'Template', title: 'Free Template', description: '', priceTaka: 0 });
    const id = created.body.product.id;
    await request(app).post(`/api/owner/products/${id}/file`).set(SECRET).attach('file', Buffer.from('hello-template'), 'template.txt');
    await request(app).post(`/api/owner/products/${id}/publish`).set(SECRET);
    const dl = await request(app).get(`/api/products/${id}/download`);
    expect(dl.status).toBe(200);
    expect(dl.text).toContain('hello-template');
  });

  it('rejects disallowed file types', async () => {
    const created = await request(app).post('/api/owner/products').set(SECRET)
      .send({ section: 'market', category: 'Other', title: 'X', description: '', priceTaka: 0 });
    const id = created.body.product.id;
    const r = await request(app).post(`/api/owner/products/${id}/file`).set(SECRET).attach('file', Buffer.from('MZ'), 'virus.exe');
    expect(r.status).toBe(400);
  });
});
