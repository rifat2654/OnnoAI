/**
 * Goal Planning & Productivity (2026-12-03 program).
 *
 * Pins: goal/task/milestone CRUD with strict per-user
 * isolation; progress math from real rows; dashboard period
 * counts; calendar; reminders riding Flow's REAL machinery
 * (a due task reminder fires through runDueReminders into a
 * real notification; completing the task closes it); the AI
 * permission rule (ai-plan PROPOSES — tasks exist only after
 * apply); AI item creation; and REAL exports (XLSX/DOCX/PPTX
 * re-opened and inspected, PDF via the real LibreOffice
 * path). No demo data, no fake files.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;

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
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => {
      if (String(req.systemPrompt).includes('planning assistant')) {
        return JSON.stringify({ steps: [
          { title: 'Research the topic', dueDays: 2, priority: 'high' },
          { title: 'Draft the first version', dueDays: 5, priority: 'medium' },
          { title: 'Review and finish', dueDays: null, priority: 'low' },
        ] });
      }
      if (String(req.systemPrompt).includes('structured productivity')) {
        return JSON.stringify({ title: 'Family Budget', currency: 'BDT', rows: [
          { item: 'Rice', category: 'Food', amount: 3200 }, { item: 'Bus fare', category: 'Transport', amount: 800 },
        ] });
      }
      return 'Your next step: finish the draft — it is the highest-impact open task.';
    },
    streamComplete: async (_req: any, cb: any) => { cb.onText('ok'); return { text: 'ok' }; },
  } as any);
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('goals, tasks, milestones', () => {
  let A: any; let B: any; let goalId: number;
  beforeAll(async () => { A = await bearerFor(999601, 'pl-a@test.dev'); B = await bearerFor(999611, 'pl-b@test.dev'); });

  it('goal CRUD + validation', async () => {
    expect((await request(app).post('/api/planner/goals').set(A).send({})).status).toBe(400);
    expect((await request(app).post('/api/planner/goals').set(A).send({ title: 'X', targetDate: 'next week' })).status).toBe(400);
    const g = await request(app).post('/api/planner/goals').set(A).send({ title: 'Learn English', description: 'For freelancing', targetDate: '2027-03-01' });
    expect(g.status).toBe(201);
    goalId = g.body.goal.id;
    expect(g.body.goal.progress).toBe(0);
    const upd = await request(app).patch(`/api/planner/goals/${goalId}`).set(A).send({ category: 'career' });
    expect(upd.body.goal.category).toBe('career');
  });

  it('tasks drive progress; milestones track separately; everything is owner-isolated', async () => {
    const t1 = await request(app).post(`/api/planner/goals/${goalId}/tasks`).set(A).send({ title: 'Watch lesson 1', priority: 'high', dueDate: '2026-12-20' });
    const t2 = await request(app).post(`/api/planner/goals/${goalId}/tasks`).set(A).send({ title: 'Practice speaking' });
    expect(t1.status).toBe(201);
    await request(app).patch(`/api/planner/tasks/${t1.body.task.id}`).set(A).send({ status: 'done' });
    const view = await request(app).get(`/api/planner/goals/${goalId}`).set(A);
    expect(view.body.goal.progress).toBe(50);
    expect(view.body.goal.taskDone).toBe(1);
    const ms = await request(app).post(`/api/planner/goals/${goalId}/milestones`).set(A).send({ title: 'Finish level 1', targetDate: '2027-01-15' });
    expect(ms.status).toBe(201);
    await request(app).patch(`/api/planner/milestones/${ms.body.milestone.id}`).set(A).send({ done: true });
    const view2 = await request(app).get(`/api/planner/goals/${goalId}`).set(A);
    expect(view2.body.goal.milestoneDone).toBe(1);
    // Isolation: B sees nothing of A's goal.
    expect((await request(app).get(`/api/planner/goals/${goalId}`).set(B)).status).toBe(404);
    expect((await request(app).patch(`/api/planner/tasks/${t2.body.task.id}`).set(B).send({ status: 'done' })).status).toBe(404);
    expect((await request(app).get('/api/planner/goals').set(B)).body.goals).toHaveLength(0);
    // Dashboard + calendar read real rows.
    const dash = await request(app).get('/api/planner/dashboard').set(A);
    expect(dash.body.dashboard.tasks).toMatchObject({ total: 2, done: 1, doneDay: 1 });
    const cal = await request(app).get('/api/planner/calendar?month=2026-12').set(A);
    expect(cal.body.tasks.map((t: any) => t.title)).toContain('Watch lesson 1');
    const calMs = await request(app).get('/api/planner/calendar?month=2027-01').set(A);
    expect(calMs.body.milestones).toHaveLength(1);
  });

  it('archive hides the goal from the active list; delete removes it fully', async () => {
    await request(app).patch(`/api/planner/goals/${goalId}`).set(A).send({ status: 'archived' });
    expect((await request(app).get('/api/planner/goals').set(A)).body.goals).toHaveLength(0);
    expect((await request(app).get('/api/planner/goals?all=1').set(A)).body.goals).toHaveLength(1);
    expect((await request(app).delete(`/api/planner/goals/${goalId}`).set(A)).status).toBe(200);
    expect(dbRef.prepare('SELECT COUNT(*) AS n FROM planner_tasks').get()).toMatchObject({ n: 0 });
  });
});

describe('reminders ride the real Flow scheduler', () => {
  it('a due task reminder fires a real notification; completing the task closes its reminder', async () => {
    const A = await bearerFor(999621, 'pl-r@test.dev');
    const g = (await request(app).post('/api/planner/goals').set(A).send({ title: 'Exam prep' })).body.goal;
    const past = new Date(Date.now() - 60_000).toISOString();
    const t = (await request(app).post(`/api/planner/goals/${g.id}/tasks`).set(A).send({ title: 'Revise chapter 4', remindAt: past })).body.task;
    expect(t.reminderId).toBeTruthy();
    const { runDueReminders } = await import('../flow.js');
    const fired = runDueReminders(dbRef);
    expect(fired).toBeGreaterThanOrEqual(1);
    const notif = dbRef.prepare("SELECT * FROM notifications WHERE kind = 'reminder' ORDER BY id DESC").get() as any;
    expect(notif.body).toContain('Revise chapter 4');
    expect(notif.body).toContain('Exam prep');
    // A second task whose reminder is closed by completion never fires.
    const t2 = (await request(app).post(`/api/planner/goals/${g.id}/tasks`).set(A).send({ title: 'Revise chapter 5', remindAt: past })).body.task;
    await request(app).patch(`/api/planner/tasks/${t2.id}`).set(A).send({ status: 'done' });
    const rem = dbRef.prepare('SELECT * FROM reminders WHERE id = ?').get(t2.reminderId) as any;
    expect(rem.done_at).toBeTruthy();
    const before = (dbRef.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'reminder'").get() as any).n;
    runDueReminders(dbRef);
    const after = (dbRef.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'reminder'").get() as any).n;
    expect(after).toBe(before);
  });
});

describe('AI proposes — the user decides', () => {
  it('ai-plan returns steps without creating tasks; apply creates them', async () => {
    const A = await bearerFor(999631, 'pl-ai@test.dev');
    const g = (await request(app).post('/api/planner/goals').set(A).send({ title: 'Write a book' })).body.goal;
    const proposal = await request(app).post(`/api/planner/goals/${g.id}/ai-plan`).set(A).send({});
    expect(proposal.body.applied).toBe(false);
    expect(proposal.body.steps).toHaveLength(3);
    expect((await request(app).get(`/api/planner/goals/${g.id}`).set(A)).body.tasks).toHaveLength(0);
    // Apply without the approved steps is refused — the plan
    // created must be the plan the user saw (E2E finding).
    expect((await request(app).post(`/api/planner/goals/${g.id}/ai-plan`).set(A).send({ apply: true })).status).toBe(400);
    const applied = await request(app).post(`/api/planner/goals/${g.id}/ai-plan`).set(A).send({ apply: true, steps: proposal.body.steps });
    expect(applied.body.tasks).toHaveLength(3);
    expect(applied.body.tasks[0]).toMatchObject({ title: 'Research the topic', priority: 'high' });
    expect(applied.body.tasks[0].dueDate).toBeTruthy();
    const next = await request(app).post(`/api/planner/goals/${g.id}/ai-next`).set(A).send({});
    expect(next.body.suggestion).toContain('next step');
  });
});

describe('Create Things items + real exports', () => {
  let A: any;
  beforeAll(async () => { A = await bearerFor(999641, 'pl-i@test.dev'); });

  it('AI create builds a structured budget; template create works without AI', async () => {
    const ai = await request(app).post('/api/planner/items/ai-create').set(A).send({ type: 'budget', prompt: 'A monthly family budget' });
    expect(ai.status).toBe(201);
    expect(ai.body.item.data.rows).toHaveLength(2);
    const tpl = await request(app).post('/api/planner/items').set(A).send({ type: 'document', title: 'My Report' });
    expect(tpl.status).toBe(201);
    expect(tpl.body.item.data.sections[0].heading).toBe('Introduction');
    (globalThis as any).__budgetId = ai.body.item.id;
    (globalThis as any).__docId = tpl.body.item.id;
  });

  it('XLSX export is a real spreadsheet (re-opened and parsed)', async () => {
    const id = (globalThis as any).__budgetId;
    const r = await request(app).post(`/api/planner/items/${id}/export`).set(A).send({ format: 'xlsx' });
    expect(r.status).toBe(201);
    const file = r.body.file;
    const { readZipBounded } = await import('../ebook.js');
    const fs = await import('node:fs');
    const path = await import('node:path');
    // The export route wrote the file through the files store; read it back through the download route.
    const dl = await request(app).get(`/api/files/${file.id}`).set(A).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    const entries = readZipBounded(dl.body as Buffer);
    const sheet = entries.find((e) => e.name === 'xl/worksheets/sheet1.xml');
    expect(sheet).toBeTruthy();
    const xml = sheet!.data.toString('utf8');
    expect(xml).toContain('Rice');
    expect(xml).toContain('<v>4000</v>'); // 3200 + 800 total as a real number
  });

  it('DOCX and PPTX exports are real Office files; PDF export runs through LibreOffice', async () => {
    const docId = (globalThis as any).__docId;
    const upd = await request(app).patch(`/api/planner/items/${docId}`).set(A)
      .send({ data: { title: 'My Report', sections: [{ heading: 'Findings', body: 'Sales grew steadily.' }] } });
    expect(upd.status).toBe(200);
    const { readZipBounded } = await import('../ebook.js');
    const download = async (fileId: number) => {
      const dl = await request(app).get(`/api/files/${fileId}`).set(A).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(dl.status).toBe(200);
      return dl.body as Buffer;
    };
    const docx = await request(app).post(`/api/planner/items/${docId}/export`).set(A).send({ format: 'docx' });
    expect(docx.status).toBe(201);
    const docxBuf = await download(docx.body.file.id);
    const docEntries = readZipBounded(docxBuf);
    const docXml = docEntries.find((e) => e.name === 'word/document.xml')!.data.toString('utf8');
    expect(docXml).toContain('Sales grew steadily.');
    const pdf = await request(app).post(`/api/planner/items/${docId}/export`).set(A).send({ format: 'pdf' });
    expect(pdf.status).toBe(201);
    const pdfBuf = await download(pdf.body.file.id);
    expect(pdfBuf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(1000);
    const pres = await request(app).post('/api/planner/items').set(A).send({ type: 'presentation', title: 'Pitch', data: { title: 'Pitch', subtitle: 'Q3', slides: [{ title: 'Market', bullets: ['Big', 'Growing'] }] } });
    const pptx = await request(app).post(`/api/planner/items/${pres.body.item.id}/export`).set(A).send({ format: 'pptx' });
    expect(pptx.status).toBe(201);
    const pptxBuf = await download(pptx.body.file.id);
    const pptxEntries = readZipBounded(pptxBuf);
    expect(pptxEntries.some((e) => e.name.includes('slides/slide2.xml'))).toBe(true);
    // Format guard: a budget cannot export as pptx.
    const bad = await request(app).post(`/api/planner/items/${(globalThis as any).__budgetId}/export`).set(A).send({ format: 'pptx' });
    expect(bad.status).toBe(400);
  });
});
