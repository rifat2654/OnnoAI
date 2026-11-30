import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-avatar';

let app: any;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('Custom profile photo', () => {
  it('uploads, serves, replaces, removes — own photo only, images only', async () => {
    const A = await bearerFor(990001, 'ava-a@gmail.com');
    const B = await bearerFor(990002, 'ava-b@gmail.com');

    // no photo yet
    let s = await request(app).get('/api/me/summary').set(A);
    expect(s.body.profile.avatarUrl).toBeNull();

    // non-image rejected with a clear error
    const bad = await request(app).post('/api/me/avatar').set(A).attach('avatar', Buffer.from('hello'), 'note.txt');
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/image/i);

    // upload a PNG → unguessable URL, served, and in the summary
    const up = await request(app).post('/api/me/avatar').set(A).attach('avatar', PNG, 'me.png');
    expect(up.status).toBe(200);
    expect(up.body.avatarUrl).toMatch(/^\/api\/avatars\/\d+-[a-f0-9]{16}\.png$/);
    const served = await request(app).get(up.body.avatarUrl);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toMatch(/image\/png/);
    s = await request(app).get('/api/me/summary').set(A);
    expect(s.body.profile.avatarUrl).toBe(up.body.avatarUrl);

    // replace with a JPG → new URL, old URL dies
    const up2 = await request(app).post('/api/me/avatar').set(A).attach('avatar', JPG, 'me.jpg');
    expect(up2.status).toBe(200);
    expect(up2.body.avatarUrl).not.toBe(up.body.avatarUrl);
    expect((await request(app).get(up.body.avatarUrl)).status).toBe(404);
    expect((await request(app).get(up2.body.avatarUrl)).status).toBe(200);

    // B sets and removes their own photo — A's photo is untouched
    const upB = await request(app).post('/api/me/avatar').set(B).attach('avatar', PNG, 'b.png');
    expect(upB.status).toBe(200);
    expect((await request(app).delete('/api/me/avatar').set(B)).status).toBe(200);
    const sB = await request(app).get('/api/me/summary').set(B);
    expect(sB.body.profile.avatarUrl).toBeNull();
    expect((await request(app).get(upB.body.avatarUrl)).status).toBe(404);
    expect((await request(app).get(up2.body.avatarUrl)).status).toBe(200); // A's still fine

    // A removes → back to Telegram fallback (null)
    expect((await request(app).delete('/api/me/avatar').set(A)).status).toBe(200);
    s = await request(app).get('/api/me/summary').set(A);
    expect(s.body.profile.avatarUrl).toBeNull();

    // auth required; traversal-ish names refused
    expect((await request(app).post('/api/me/avatar').attach('avatar', PNG, 'x.png')).status).toBe(401);
    expect((await request(app).delete('/api/me/avatar')).status).toBe(401);
    expect((await request(app).get('/api/avatars/..%2Fsecret.png')).status).toBe(404);
  });

  it('falls back to the imported Telegram photo when no custom upload exists', async () => {
    const { openDb } = await import('../db.js');
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const db2 = openDb(':memory:');
    const mod = await import('../app.js');
    const app2 = mod.createApp(db2);
    const dev = { id: 990003, username: 'u990003', first_name: 'Tg' };
    const reg = await request(app2).post('/api/auth/register').send({ devUser: dev, email: 'ava-c@gmail.com', password: 'password-123' });
    await request(app2).post('/api/auth/verify-email').send({ email: 'ava-c@gmail.com', code: reg.body.devCode });
    const login = await request(app2).post('/api/auth/login').send({ email: 'ava-c@gmail.com', password: 'password-123' });
    const bearer = { Authorization: `Bearer ${login.body.token}` };
    // Simulate a completed Telegram-photo import (file on disk + columns set):
    const row = db2.prepare('SELECT id FROM users WHERE telegram_id = 990003').get() as { id: number };
    mkdirSync('/tmp/onno-test-uploads-avatar/avatars', { recursive: true });
    writeFileSync(`/tmp/onno-test-uploads-avatar/avatars/${row.id}-tgABC123.jpg`, JPG);
    db2.prepare('UPDATE users SET telegram_photo_file = ?, telegram_photo_uid = ? WHERE id = ?')
      .run(`${row.id}-tgABC123.jpg`, 'ABC123', row.id);
    let s = await request(app2).get('/api/me/summary').set(bearer);
    expect(s.body.profile.avatarUrl).toBe(`/api/avatars/${row.id}-tgABC123.jpg`);
    expect(s.body.profile.hasCustomAvatar).toBe(false); // Telegram photo only → no "Remove photo"
    expect((await request(app2).get(s.body.profile.avatarUrl)).status).toBe(200);
    // Telegram file_unique_ids can contain '_' and '-' — those files must serve too:
    writeFileSync(`/tmp/onno-test-uploads-avatar/avatars/${row.id}-tgAB_C-12.jpg`, JPG);
    expect((await request(app2).get(`/api/avatars/${row.id}-tgAB_C-12.jpg`)).status).toBe(200);
    // Custom upload wins; removing it reverts to the Telegram photo:
    const up = await request(app2).post('/api/me/avatar').set(bearer).attach('avatar', PNG, 'mine.png');
    s = await request(app2).get('/api/me/summary').set(bearer);
    expect(s.body.profile.avatarUrl).toBe(up.body.avatarUrl);
    expect(s.body.profile.hasCustomAvatar).toBe(true);
    await request(app2).delete('/api/me/avatar').set(bearer);
    s = await request(app2).get('/api/me/summary').set(bearer);
    expect(s.body.profile.avatarUrl).toBe(`/api/avatars/${row.id}-tgABC123.jpg`);
  });
});
