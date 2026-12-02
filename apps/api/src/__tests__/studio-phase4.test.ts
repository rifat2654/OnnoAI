import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { runMultiStageGeneration, zipStore } from '../studioPro.js';

process.env.ALLOW_DEV_AUTH = 'true';

/* Studio Phase 4 — design stage, per-project AI chat, project assets. */

describe('design stage (unit)', () => {
  it('a plan with a design brief yields DESIGN.md in the files and the brief reaches every batch', async () => {
    const seen: string[] = [];
    const plan = { summary: 'Bakery site', files: [{ path: 'index.html', purpose: 'home' }, { path: 'styles.css', purpose: 'css' }], features: ['menu'],
      design: { palette: ['#7a4a21', 'cream'], typography: 'Playfair Display headings', layout: 'centered single column', notes: 'warm and rustic' } };
    const complete = async (sys: string, msg: string) => {
      seen.push(msg);
      if (sys.includes('planning stage')) return JSON.stringify(plan);
      const want = /Generate ONLY these files now, completely and functionally: (.+)$/m.exec(msg)?.[1] ?? '';
      return JSON.stringify({ files: want.split(', ').filter(Boolean).map((path) => ({ path, content: '<html></html>' })), summary: 'b' });
    };
    const r = await runMultiStageGeneration(complete, 'a bakery site please');
    expect(r).not.toBeNull();
    const designFile = r!.files.find((f) => f.path === 'DESIGN.md');
    expect(designFile).toBeTruthy();
    expect(designFile!.content).toContain('#7a4a21');
    expect(designFile!.content).toContain('Playfair Display');
    expect(r!.design).toContain('warm and rustic');
    for (const m of seen.slice(1)) expect(m).toContain('Design brief:');
  });

  it('a plan without a design produces no DESIGN.md — never fabricated', async () => {
    const plan = { summary: 'Plain', files: [{ path: 'index.html', purpose: 'home' }], features: [] };
    const complete = async (sys: string) => sys.includes('planning stage')
      ? JSON.stringify(plan)
      : JSON.stringify({ files: [{ path: 'index.html', content: '<html></html>' }], summary: 'b' });
    const r = await runMultiStageGeneration(complete, 'a plain site');
    expect(r!.files.some((f) => f.path === 'DESIGN.md')).toBe(false);
    expect(r!.design).toBeUndefined();
  });
});

describe('project chat + assets (HTTP)', () => {
  let app: any;
  const U1 = 999001, U2 = 999002;
  let projectId = 0;
  let bearer1: Record<string, string> = {};
  const seenSystems: string[] = [];

  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    const db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider({ name: 'stub-chat', isConfigured: () => true, complete: async (req: any) => { seenSystems.push(String(req.systemPrompt)); return 'Stub reply about your project.'; } } as any);
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U1, first_name: 'C' } });
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U2, first_name: 'D' } });
    const zip = zipStore([{ path: 'index.html', content: '<html><body>chat fixture</body></html>' }]);
    const res = await request(app).post('/api/studio/import').send({ devUser: { id: U1 }, name: 'Chat Fixture', zipBase64: zip.toString('base64') });
    projectId = res.body.project.id;
    // Bearer for multipart uploads (devUser body is not parsed on multipart).
    const dev = { id: U1, username: 'u' + U1, first_name: 'C' };
    const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email: 'chatfix@gmail.com', password: 'password-123' });
    await request(app).post('/api/auth/verify-email').send({ email: 'chatfix@gmail.com', code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send({ email: 'chatfix@gmail.com', password: 'password-123' });
    bearer1 = { Authorization: `Bearer ${login.body.token}` };
  });
  afterAll(async () => {
    const { setChatProvider, geminiProvider } = await import('../chatProvider.js');
    setChatProvider(geminiProvider);
  });

  it('chat persists both sides and the AI context carries the real project', async () => {
    const post = await request(app).post(`/api/studio/projects/${projectId}/chat`).send({ devUser: { id: U1 }, message: 'What files does my project have?' });
    expect(post.status).toBe(201);
    expect(post.body.reply).toContain('Stub reply');
    expect(seenSystems.some((s) => s.includes('Chat Fixture') && s.includes('index.html'))).toBe(true);
    const hist = await request(app).get(`/api/studio/projects/${projectId}/chat`).send({ devUser: { id: U1 } });
    expect(hist.body.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    expect(hist.body.messages[0].content).toContain('What files');
    const other = await request(app).get(`/api/studio/projects/${projectId}/chat`).send({ devUser: { id: U2 } });
    expect(other.status).toBe(404);
    const otherPost = await request(app).post(`/api/studio/projects/${projectId}/chat`).send({ devUser: { id: U2 }, message: 'hi' });
    expect(otherPost.status).toBe(404);
  });

  it('assets: upload (sanitized name), serve via preview byte-exact, reject bad types, delete', async () => {
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const up = await request(app).post(`/api/studio/projects/${projectId}/assets`).set(bearer1).attach('file', PNG, 'My Logo.PNG');
    expect(up.status).toBe(201);
    expect(up.body.asset.name).toBe('my-logo.png');
    const bad = await request(app).post(`/api/studio/projects/${projectId}/assets`).set(bearer1).attach('file', Buffer.from('MZ'), 'evil.exe');
    expect(bad.status).toBe(400);
    const list = await request(app).get(`/api/studio/projects/${projectId}/assets`).send({ devUser: { id: U1 } });
    expect(list.body.assets.map((a: any) => a.name)).toEqual(['my-logo.png']);
    const otherList = await request(app).get(`/api/studio/projects/${projectId}/assets`).send({ devUser: { id: U2 } });
    expect(otherList.status).toBe(404);
    // Served through the owner-scoped preview, byte-exact.
    const mint = await request(app).get(`/api/studio/projects/${projectId}/preview`).send({ devUser: { id: U1 } });
    const got = await request(app).get(mint.body.url + 'assets/my-logo.png').buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(got.status).toBe(200);
    expect(Buffer.compare(got.body as Buffer, PNG)).toBe(0);
    // Delete removes it everywhere.
    const del = await request(app).delete(`/api/studio/projects/${projectId}/assets/${up.body.asset.id}`).send({ devUser: { id: U1 } });
    expect(del.status).toBe(200);
    const gone = await request(app).get(mint.body.url + 'assets/my-logo.png');
    expect(gone.status).toBe(404);
  });
});
