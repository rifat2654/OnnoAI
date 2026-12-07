import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-courseapp';

let app: any;

beforeAll(async () => {
  const dbMod = await import('../db.js');
  const db = dbMod.openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('hosted interactive course app (/course-app/)', () => {
  it('serves the app shell at /course-app/ with the course title', async () => {
    const r = await request(app).get('/course-app/');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.text).toContain('অটোমেশন');
    expect(r.text).toContain('/course-app/assets/');
  });

  it('serves the bundled JS with a JS content type and the images relatively referenced', async () => {
    const shell = await request(app).get('/course-app/');
    const jsPath = /\/course-app\/assets\/[^"]+\.js/.exec(shell.text)?.[0];
    expect(jsPath).toBeTruthy();
    const js = await request(app).get(jsPath!);
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toContain('javascript');
    const img = await request(app).get('/course-app/src/assets/images/onno_ai_hero_cover_1796548044983.jpg');
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toContain('image/jpeg');
  });

  it('does not shadow API routes or the Mini App', async () => {
    const health = await request(app).get('/api/courses');
    expect(health.status).toBe(200);
    const mini = await request(app).get('/app/');
    expect(mini.status).toBe(200);
    expect(mini.text).toContain('app.js?v=');
  });

  it('lesson content is linkified in the Mini App (course app + video links are tappable)', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');
    expect(appJs).toContain('function linkify(escaped)');
    expect(appJs).toContain('${linkify(esc(l.content))}');
  });
});
