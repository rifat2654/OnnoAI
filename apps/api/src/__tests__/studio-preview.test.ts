import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { zipStore } from '../studioPro.js';
import { mintPreviewToken, verifyPreviewToken, injectConsoleBridge } from '../preview.js';

process.env.ALLOW_DEV_AUTH = 'true';

const here = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');

const INDEX = '<!doctype html><html><head><title>Shop</title><link rel="stylesheet" href="styles.css"></head><body><h1>Multi-file shop</h1><script src="app.js"></script></body></html>';
const CSS = 'body { color: rebeccapurple; } /* PREVIEW_CSS_MARKER */';
const JS = 'console.log("PREVIEW_JS_MARKER");';

describe('Studio served draft preview (Phase 2)', () => {
  let app: any;
  const U1 = 997001, U2 = 997002;
  let projectId = 0;
  let previewUrl = '';

  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    const db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U1, first_name: 'P' } });
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U2, first_name: 'Q' } });
    const zip = zipStore([
      { path: 'index.html', content: INDEX },
      { path: 'styles.css', content: CSS },
      { path: 'app.js', content: JS },
    ]);
    const res = await request(app).post('/api/studio/import').send({ devUser: { id: U1 }, name: 'Preview Fixture', zipBase64: zip.toString('base64') });
    expect(res.status).toBe(201);
    projectId = res.body.project.id;
  });

  it('the mint endpoint is owner-only and returns a token URL', async () => {
    const other = await request(app).get(`/api/studio/projects/${projectId}/preview`).send({ devUser: { id: U2 } });
    expect(other.status).toBe(404);
    const anon = await request(app).get(`/api/studio/projects/${projectId}/preview`);
    expect(anon.status).toBe(401);
    const ok = await request(app).get(`/api/studio/projects/${projectId}/preview`).send({ devUser: { id: U1 } });
    expect(ok.status).toBe(200);
    expect(ok.body.url).toContain(`/preview/${projectId}/`);
    expect(ok.body.expiresInSec).toBe(600);
    previewUrl = ok.body.url;
  });

  it('index.html is served WITH the console bridge; linked css/js are served exactly (the old srcdoc failure case)', async () => {
    const idx = await request(app).get(previewUrl);
    expect(idx.status).toBe(200);
    expect(idx.text).toContain('Multi-file shop');
    expect(idx.text).toContain('__onnoConsole'); // bridge injected into HTML only
    expect(idx.headers['content-type']).toContain('text/html');
    const css = await request(app).get(previewUrl + 'styles.css');
    expect(css.status).toBe(200);
    expect(css.headers['content-type']).toContain('text/css');
    expect(css.text).toBe(CSS); // byte-exact: the stylesheet the page links to really loads
    const js = await request(app).get(previewUrl + 'app.js');
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.text).toBe(JS);
    expect(js.text).not.toContain('__onnoConsole'); // no bridge in non-HTML files
  });

  it('a tampered token, a foreign-project token and path traversal all fail closed', async () => {
    const tampered = previewUrl.replace(/.\/$/, 'x/'); // flip a signature char, keep the trailing slash
    expect((await request(app).get(tampered)).status).toBe(404);
    const foreign = mintPreviewToken(1, projectId + 999);
    expect((await request(app).get(`/preview/${projectId}/${foreign.token}/`)).status).toBe(404);
    expect((await request(app).get(previewUrl + '..%2f..%2fsecret.txt')).status).toBe(404);
  });

  it('token verification: roundtrip binds user + project; an expired token is rejected', () => {
    const { token } = mintPreviewToken(42, 7);
    expect(verifyPreviewToken(token, 7)).toBe(42);
    expect(verifyPreviewToken(token, 8)).toBeNull();
    const key = createHash('sha256').update('onno-preview-v1:' + (process.env.BOT_TOKEN ?? '')).digest();
    const payload = `42.7.${Date.now() - 1000}`;
    const sig = createHmac('sha256', key).update(payload).digest();
    const expired = Buffer.from(payload, 'utf8').toString('base64url') + '.' + sig.toString('base64url');
    expect(verifyPreviewToken(expired, 7)).toBeNull();
  });

  it('bridge injection lands after <head>, else after <html>, else prepended', () => {
    expect(injectConsoleBridge('<html><head><title>t</title></head>')).toMatch(/<head><script>/);
    expect(injectConsoleBridge('<html lang="en"><body>x</body></html>')).toMatch(/<html lang="en"><script>/);
    expect(injectConsoleBridge('<p>fragment</p>')).toMatch(/^<script>/);
  });

  it('client contract: served preview + width switcher + console listener are wired', () => {
    expect(appJs).toContain("'/preview'");
    expect(appJs).toContain('/preview');
    expect(appJs).toContain('data-sp-width');
    expect(appJs).toContain('__onnoConsoleHandler');
    expect(appJs).toContain("d.__onnoConsole !== 1");
    expect(appJs).toContain('studioConsoleLines');
  });
});
