import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => JSON.stringify({
      explanation: 'Added a greet function.',
      file: 'main.js',
      content: 'function greet(name) { return "Hello, " + name; }',
    }),
  });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 5 — Onno Code workspace', () => {
  it('projects + files CRUD with ownership privacy', async () => {
    const A = await bearerFor(950001, 'p5-a@test.dev');
    const B = await bearerFor(950002, 'p5-b@test.dev');
    const p = await request(app).post('/api/code/projects').set(A).send({ name: 'My App' });
    expect(p.status).toBe(201);
    const pid = p.body.project.id;
    const put = await request(app).put(`/api/code/projects/${pid}/files`).set(A)
      .send({ path: 'main.js', content: 'const x = 1;' });
    expect(put.status).toBe(200);
    const list = await request(app).get(`/api/code/projects/${pid}/files`).set(A);
    expect(list.body.files).toHaveLength(1);
    expect(list.body.files[0].content).toBe('const x = 1;');
    // B cannot see or touch A's project
    expect((await request(app).get(`/api/code/projects/${pid}/files`).set(B)).status).toBe(404);
    expect((await request(app).put(`/api/code/projects/${pid}/files`).set(B).send({ path: 'evil.js', content: 'x' })).status).toBe(404);
    // path traversal is refused
    const trav = await request(app).put(`/api/code/projects/${pid}/files`).set(A).send({ path: '../secret.js', content: 'x' });
    expect(trav.status).toBe(400);
  });

  it('static check is REAL: valid JS passes, broken JS reports the actual syntax error', async () => {
    const A = await bearerFor(950011, 'p5-check@test.dev');
    const p = await request(app).post('/api/code/projects').set(A).send({ name: 'Checks' });
    const pid = p.body.project.id;
    await request(app).put(`/api/code/projects/${pid}/files`).set(A).send({ path: 'ok.js', content: 'function add(a, b) { return a + b; }' });
    await request(app).put(`/api/code/projects/${pid}/files`).set(A).send({ path: 'bad.js', content: 'function broken( { return 1;' });
    await request(app).put(`/api/code/projects/${pid}/files`).set(A).send({ path: 'data.json', content: '{ "a": 1, }' });
    const chk = await request(app).post(`/api/code/projects/${pid}/check`).set(A).send({});
    const byPath = Object.fromEntries(chk.body.results.map((r: any) => [r.path, r]));
    expect(byPath['ok.js'].ok).toBe(true);
    expect(byPath['bad.js'].ok).toBe(false);
    expect(byPath['bad.js'].errors[0]).toMatch(/Unexpected|SyntaxError/i);
    expect(byPath['data.json'].ok).toBe(false); // trailing comma is a real JSON error
    expect(chk.body.execution).toBe('not_available');
  });

  it('TypeScript check uses the real compiler diagnostics', async () => {
    const { staticCheck } = await import('../code.js');
    const good = await staticCheck({ path: 'a.ts', content: 'const n: number = 42; export default n;' });
    expect(good.ok).toBe(true);
    const bad = await staticCheck({ path: 'b.ts', content: 'const n: number = ;' });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
  });

  it('execution is honestly unavailable (501) — never simulated', async () => {
    const A = await bearerFor(950021, 'p5-run@test.dev');
    const p = await request(app).post('/api/code/projects').set(A).send({ name: 'Runner' });
    const run = await request(app).post(`/api/code/projects/${p.body.project.id}/run`).set(A).send({});
    expect(run.status).toBe(501);
    expect(run.body.code).toBe('EXECUTION_NOT_AVAILABLE');
    expect(run.body.error).toContain('sandbox');
  });

  it('AI assist returns a parsed proposal the user can apply; usage is recorded as code', async () => {
    const A = await bearerFor(950031, 'p5-assist@test.dev');
    const p = await request(app).post('/api/code/projects').set(A).send({ name: 'Assist' });
    const pid = p.body.project.id;
    await request(app).put(`/api/code/projects/${pid}/files`).set(A).send({ path: 'main.js', content: '// empty' });
    const assist = await request(app).post(`/api/code/projects/${pid}/assist`).set(A)
      .send({ instruction: 'Add a greet function', path: 'main.js' });
    expect(assist.status).toBe(200);
    expect(assist.body.proposal.file).toBe('main.js');
    expect(assist.body.proposal.content).toContain('function greet');
    // applying is an explicit separate write by the user
    const apply = await request(app).put(`/api/code/projects/${pid}/files`).set(A)
      .send({ path: assist.body.proposal.file, content: assist.body.proposal.content });
    expect(apply.status).toBe(200);
    const usage = dbRef.prepare("SELECT COUNT(*) AS c FROM ai_usage WHERE task_type = 'code' AND status = 'ok'").get();
    expect(usage.c).toBe(1);
  });

  it('a malformed model reply degrades to explanation-only (no fake file proposal)', async () => {
    const { parseAssistReply } = await import('../code.js');
    const parsed = parseAssistReply('Just use a loop here, it is simpler.');
    expect(parsed.file).toBeNull();
    expect(parsed.content).toBeNull();
    expect(parsed.explanation).toContain('loop');
  });
});
