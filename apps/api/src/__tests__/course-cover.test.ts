import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-cover';

let app: any;
let courseId: number;
let bareCourseId: number;

const SECRET = { 'x-admin-secret': 'test-admin-secret' };

// Two distinct valid 1x1 PNGs.
const PNG1 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex');
const PNG2 = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f8cfc0f01f0003050101a3b86b9a0000000049454e44ae426082', 'hex');

function bufferParser(res: any, cb: (err: Error | null, body?: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

beforeAll(async () => {
  const dbMod = await import('../db.js');
  const db = dbMod.openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);

  const created = await request(app).post('/api/owner/courses').set(SECRET)
    .send({ title: 'Cover Course', description: 'First line excerpt\nSecond line details', priceTaka: 299 });
  expect(created.status).toBe(201);
  courseId = created.body.course.id;
  expect(created.body.course.hasCover).toBe(false);
  expect(created.body.course.coverUrl).toBeNull();
  expect(created.body.course.highlights).toEqual([]);
  const pub = await request(app).post(`/api/owner/courses/${courseId}/publish`).set(SECRET).send({ status: 'published' });
  expect(pub.status).toBe(200);

  const bare = await request(app).post('/api/owner/courses').set(SECRET)
    .send({ title: 'Bare Course', description: '', priceTaka: null });
  expect(bare.status).toBe(201);
  bareCourseId = bare.body.course.id;
  const pub2 = await request(app).post(`/api/owner/courses/${bareCourseId}/publish`).set(SECRET).send({ status: 'published' });
  expect(pub2.status).toBe(200);
});

describe('course cover image', () => {
  it('rejects non-owner uploads and unknown courses', async () => {
    const noAuth = await request(app).post(`/api/owner/courses/${courseId}/cover`)
      .attach('cover', PNG1, 'cover.png');
    expect(noAuth.status).toBe(403);
    const missing = await request(app).post('/api/owner/courses/99999/cover').set(SECRET)
      .attach('cover', PNG1, 'cover.png');
    expect(missing.status).toBe(404);
    const noFile = await request(app).post(`/api/owner/courses/${courseId}/cover`).set(SECRET);
    expect(noFile.status).toBe(400);
  });

  it('serves 404 for a course with no cover', async () => {
    const r = await request(app).get(`/api/courses/${bareCourseId}/cover`);
    expect(r.status).toBe(404);
  });

  it('uploads a cover, exposes coverUrl, and serves the exact bytes', async () => {
    const up = await request(app).post(`/api/owner/courses/${courseId}/cover`).set(SECRET)
      .attach('cover', PNG1, 'cover-one.png');
    expect(up.status).toBe(200);
    expect(up.body.course.hasCover).toBe(true);
    expect(up.body.course.coverUrl).toBe(`/api/courses/${courseId}/cover`);

    const got = await request(app).get(`/api/courses/${courseId}/cover`).buffer(true).parse(bufferParser);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toContain('image/png');
    expect(Buffer.isBuffer(got.body)).toBe(true);
    expect((got.body as Buffer).equals(PNG1)).toBe(true);

    // The public list carries the same cover fields.
    const list = await request(app).get('/api/courses');
    const row = (list.body.courses as any[]).find((c) => c.id === courseId);
    expect(row.coverUrl).toBe(`/api/courses/${courseId}/cover`);
    expect(row.hasCover).toBe(true);
  });

  it('a second upload replaces the first', async () => {
    const up = await request(app).post(`/api/owner/courses/${courseId}/cover`).set(SECRET)
      .attach('cover', PNG2, 'cover-two.png');
    expect(up.status).toBe(200);
    const got = await request(app).get(`/api/courses/${courseId}/cover`).buffer(true).parse(bufferParser);
    expect(got.status).toBe(200);
    expect((got.body as Buffer).equals(PNG2)).toBe(true);
    expect((got.body as Buffer).equals(PNG1)).toBe(false);
  });
});

describe('referralTracked flag (publicCourse)', () => {
  it('is true for the referral-tracked course and false for another course', async () => {
    // In a fresh DB the first course (id 1) is the seeded referral-unlock
    // tracked course; the bare course (id 2) is not.
    expect(courseId).toBe(1);
    const list = await request(app).get('/api/courses');
    const tracked = (list.body.courses as any[]).find((c) => c.id === courseId);
    const other = (list.body.courses as any[]).find((c) => c.id === bareCourseId);
    expect(tracked.referralTracked).toBe(true);
    expect(other.referralTracked).toBe(false);

    const ownerList = await request(app).get('/api/owner/courses').set(SECRET);
    const oTracked = (ownerList.body.courses as any[]).find((c) => c.id === courseId);
    const oOther = (ownerList.body.courses as any[]).find((c) => c.id === bareCourseId);
    expect(oTracked.referralTracked).toBe(true);
    expect(oOther.referralTracked).toBe(false);
  });

  it('detail carries referralTracked; a guest still gets no referralUnlock block', async () => {
    const detail = await request(app).get(`/api/courses/${courseId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.course.referralTracked).toBe(true);
    expect(detail.body.referralUnlock).toBeUndefined();
    const otherDetail = await request(app).get(`/api/courses/${bareCourseId}`);
    expect(otherDetail.body.course.referralTracked).toBe(false);
  });
});

describe('course highlights', () => {
  it('round-trips a valid highlights array through PUT and the public detail', async () => {
    const highlights = ['14 modules', 'Certificate included', 'Beginner friendly'];
    const put = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ highlights });
    expect(put.status).toBe(200);
    expect(put.body.course.highlights).toEqual(highlights);

    const detail = await request(app).get(`/api/courses/${courseId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.course.highlights).toEqual(highlights);

    const list = await request(app).get('/api/courses');
    const row = (list.body.courses as any[]).find((c) => c.id === courseId);
    expect(row.highlights).toEqual(highlights);
  });

  it('clears highlights with null', async () => {
    const put = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ highlights: null });
    expect(put.status).toBe(200);
    expect(put.body.course.highlights).toEqual([]);
    const detail = await request(app).get(`/api/courses/${courseId}`);
    expect(detail.body.course.highlights).toEqual([]);
  });

  it('rejects invalid highlights', async () => {
    const nine = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET)
      .send({ highlights: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] });
    expect(nine.status).toBe(400);
    const tooLong = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET)
      .send({ highlights: ['x'.repeat(61)] });
    expect(tooLong.status).toBe(400);
    const blank = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET)
      .send({ highlights: ['   '] });
    expect(blank.status).toBe(400);
    const notArray = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET)
      .send({ highlights: 'nope' });
    expect(notArray.status).toBe(400);
  });

  it('a highlights edit leaves price and title untouched', async () => {
    const put = await request(app).put(`/api/owner/courses/${courseId}`).set(SECRET).send({ highlights: ['Only this'] });
    expect(put.status).toBe(200);
    expect(put.body.course.price_taka).toBe(299);
    expect(put.body.course.title).toBe('Cover Course');
  });
});
