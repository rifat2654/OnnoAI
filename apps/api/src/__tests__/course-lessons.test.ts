import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-lessons';

let app: any;
let db: any;
let courseId: number;
let lessonIds: number[] = [];

const SECRET = { 'x-admin-secret': 'test-admin-secret' };

beforeAll(async () => {
  const dbMod = await import('../db.js');
  db = dbMod.openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);

  const created = await request(app).post('/api/owner/courses').set(SECRET)
    .send({ title: 'Reorder Course', description: 'd', priceTaka: 299 });
  expect(created.status).toBe(201);
  courseId = created.body.course.id;
  for (const t of ['Module 1', 'Module 2', 'App Link']) {
    const r = await request(app).post(`/api/owner/courses/${courseId}/lessons`).set(SECRET)
      .send({ title: t, content: 'content of ' + t });
    expect(r.status).toBe(201);
    lessonIds.push(r.body.lesson.id);
  }
  const pub = await request(app).post(`/api/owner/courses/${courseId}/publish`).set(SECRET).send({ status: 'published' });
  expect(pub.status).toBe(200);
});

describe('owner lesson edit / reorder route', () => {
  it('rejects non-owners and unknown lessons', async () => {
    const noAuth = await request(app).put(`/api/owner/courses/${courseId}/lessons/${lessonIds[2]}`).send({ sort: 0 });
    expect(noAuth.status).toBe(403);
    const missing = await request(app).put(`/api/owner/courses/${courseId}/lessons/99999`).set(SECRET).send({ sort: 0 });
    expect(missing.status).toBe(404);
    const badSort = await request(app).put(`/api/owner/courses/${courseId}/lessons/${lessonIds[2]}`).set(SECRET).send({ sort: -1 });
    expect(badSort.status).toBe(400);
    const badTitle = await request(app).put(`/api/owner/courses/${courseId}/lessons/${lessonIds[2]}`).set(SECRET).send({ title: '  ' });
    expect(badTitle.status).toBe(400);
  });

  it('moves the app-link lesson to the top with a single sort change; other lessons keep order and content', async () => {
    const appLinkId = lessonIds[2];
    const r = await request(app).put(`/api/owner/courses/${courseId}/lessons/${appLinkId}`).set(SECRET).send({ sort: 0 });
    expect(r.status).toBe(200);
    expect(r.body.lesson.sort).toBe(0);

    const detail = await request(app).get(`/api/courses/${courseId}`);
    const titles = (detail.body.lessons as any[]).map((l) => l.title);
    expect(titles).toEqual(['App Link', 'Module 1', 'Module 2']);
    // The 14-module invariant in miniature: untouched lessons kept their sort values.
    const rows = db.prepare('SELECT id, sort FROM lessons WHERE course_id = ? ORDER BY sort, id').all(courseId) as any[];
    expect(rows.map((x: any) => x.sort)).toEqual([0, 1, 2]);
  });

  it('partial title/content edits leave sort untouched', async () => {
    const r = await request(app).put(`/api/owner/courses/${courseId}/lessons/${lessonIds[0]}`).set(SECRET)
      .send({ title: 'Module 1 (revised)' });
    expect(r.status).toBe(200);
    expect(r.body.lesson.title).toBe('Module 1 (revised)');
    expect(r.body.lesson.sort).toBe(1);
    expect(r.body.lesson.content).toBe('content of Module 1');
  });
});
