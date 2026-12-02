import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { auditProject, zipStore } from '../studioPro.js';

process.env.ALLOW_DEV_AUTH = 'true';

/* Studio Phase 6 — all-files static audit, the audit fix loop
 * (proposal-based, max 2 rounds), version diffs, hosted assets. */

const GOOD_HTML = '<!DOCTYPE html><html lang="en"><head><title>Good Site</title><meta name="description" content="A good site"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font-family:sans-serif}</style></head><body><h1>Hello</h1><img src="assets/logo.png" alt="Logo"></body></html>';
const BAD_HTML = '<html><head></head><body><h1>One</h1><h1>Two</h1><img src="http://example.com/x.png"><script src="http://example.com/y.js"></script></body></html>';

describe('auditProject (unit)', () => {
  it('a clean project scores 100 with no failures', () => {
    const r = auditProject([
      { path: 'index.html', content: GOOD_HTML },
      { path: 'styles.css', content: 'body { margin: 0; }' },
      { path: 'app.js', content: 'console.log("ok");' },
    ]);
    expect(r.failed).toEqual([]);
    expect(r.scores.overall).toBe(100);
  });
  it('a flawed project fails the right checks across categories and files', () => {
    const r = auditProject([
      { path: 'index.html', content: BAD_HTML },
      { path: 'app.js', content: 'eval("1+1"); document.write("x");' },
    ]);
    const failedIds = r.failed.map((c) => c.id);
    expect(failedIds).toContain('title');
    expect(failedIds).toContain('meta_description');
    expect(failedIds).toContain('single_h1');
    expect(failedIds).toContain('img_alt');
    expect(failedIds).toContain('no_http_resources');
    expect(failedIds).toContain('no_eval');
    expect(failedIds).toContain('no_document_write');
    expect(r.scores.security).toBeLessThan(100);
    expect(r.note).toContain('Static audit only');
  });
  it('client contract: audit panel, fix button, version diff wiring', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(appJs).toContain("'/audit'");
    expect(appJs).toContain('/audit/fix');
    expect(appJs).toContain('spFixBtn');
    expect(appJs).toContain('data-sp-vdiff');
    expect(appJs).toContain('/diff');
  });
});

describe('audit + fix loop + version diff + hosted assets (HTTP)', () => {
  let app: any;
  const U1 = 999201, U2 = 999202;
  let projectId = 0;
  let aiCalls = 0;
  const FIXED = [
    { path: 'index.html', content: GOOD_HTML },
    { path: 'app.js', content: 'console.log("ok");' },
  ];

  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    const db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider({ name: 'stub-fix', isConfigured: () => true, complete: async () => {
      aiCalls++;
      // Round 1: still flawed (the bad html again). Round 2: fully fixed.
      if (aiCalls === 1) return JSON.stringify({ summary: 'attempt 1', files: [{ path: 'index.html', content: BAD_HTML }, { path: 'app.js', content: 'console.log(1);' }] });
      return JSON.stringify({ summary: 'fixed', files: FIXED });
    } } as any);
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U1, first_name: 'G' } });
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U2, first_name: 'H' } });
    const res = await request(app).post('/api/studio/import').send({ devUser: { id: U1 }, name: 'Audit Fixture', zipBase64: zipStore([
      { path: 'index.html', content: BAD_HTML },
      { path: 'app.js', content: 'eval("1+1");' },
    ]).toString('base64') });
    projectId = res.body.project.id;
  });
  afterAll(async () => {
    const { setChatProvider, geminiProvider } = await import('../chatProvider.js');
    setChatProvider(geminiProvider);
  });

  it('GET /audit reports failures; other users get 404', async () => {
    const r = await request(app).get(`/api/studio/projects/${projectId}/audit`).send({ devUser: { id: U1 } });
    expect(r.status).toBe(200);
    expect(r.body.audit.failed.length).toBeGreaterThan(3);
    expect(r.body.audit.scores.overall).toBeLessThan(100);
    const other = await request(app).get(`/api/studio/projects/${projectId}/audit`).send({ devUser: { id: U2 } });
    expect(other.status).toBe(404);
  });

  it('the fix loop runs 2 rounds, lands as a proposal, and changes nothing until applied', async () => {
    const fix = await request(app).post(`/api/studio/projects/${projectId}/audit/fix`).send({ devUser: { id: U1 } });
    expect(fix.status).toBe(201);
    expect(fix.body.rounds).toBe(2);
    expect(fix.body.after.overall).toBe(100);
    expect(fix.body.remainingFailures).toEqual([]);
    // Proposal only — the live files are still the bad ones.
    let files = await request(app).get(`/api/studio/projects/${projectId}/files`).send({ devUser: { id: U1 } });
    expect(files.body.files.find((f: any) => f.path === 'index.html').content).toContain('http://example.com');
    // Apply through the normal Phase 5 confirm path.
    const applied = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/apply`).send({ devUser: { id: U1 }, proposalId: fix.body.proposalId, confirmDeletions: false });
    expect(applied.status).toBe(200);
    files = await request(app).get(`/api/studio/projects/${projectId}/files`).send({ devUser: { id: U1 } });
    expect(files.body.files.find((f: any) => f.path === 'index.html').content).toContain('Good Site');
    // A clean project needs no fix and no AI call.
    const callsBefore = aiCalls;
    const again = await request(app).post(`/api/studio/projects/${projectId}/audit/fix`).send({ devUser: { id: U1 } });
    expect(again.status).toBe(200);
    expect(again.body.rounds).toBe(0);
    expect(aiCalls).toBe(callsBefore);
  });

  it('version diff compares a snapshot with the previous one', async () => {
    const files = await request(app).get(`/api/studio/projects/${projectId}/files`).send({ devUser: { id: U1 } });
    const versions = files.body.versions;
    expect(versions.length).toBeGreaterThanOrEqual(2);
    const latest = versions[0];
    const diff = await request(app).get(`/api/studio/projects/${projectId}/versions/${latest.id}/diff`).send({ devUser: { id: U1 } });
    expect(diff.status).toBe(200);
    const idx = diff.body.changes.find((c: any) => c.path === 'index.html');
    expect(idx.kind).toBe('modified');
    const oldest = versions[versions.length - 1];
    const noBase = await request(app).get(`/api/studio/projects/${projectId}/versions/${oldest.id}/diff`).send({ devUser: { id: U1 } });
    expect(noBase.body.note).toContain('No earlier version');
  });

  it('published sites serve the project assets live', async () => {
    // Bearer for the multipart upload (same pattern as Phase 4 tests).
    const dev = { id: U1, username: 'u' + U1, first_name: 'G' };
    const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email: 'auditfix@gmail.com', password: 'password-123' });
    await request(app).post('/api/auth/verify-email').send({ email: 'auditfix@gmail.com', code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send({ email: 'auditfix@gmail.com', password: 'password-123' });
    const bearer = { Authorization: `Bearer ${login.body.token}` };
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);
    const up = await request(app).post(`/api/studio/projects/${projectId}/assets`).set(bearer).attach('file', PNG, 'logo.png');
    expect(up.status).toBe(201);
    const pub = await request(app).post('/api/hosting/publish').send({ devUser: { id: U1 }, projectId });
    expect(pub.status).toBe(201);
    const url = pub.body.deployment.url as string;
    const page = await request(app).get(url);
    expect(page.status).toBe(200);
    const got = await request(app).get(url + 'assets/logo.png').buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(got.status).toBe(200);
    expect(Buffer.compare(got.body as Buffer, PNG)).toBe(0);
  });
});
