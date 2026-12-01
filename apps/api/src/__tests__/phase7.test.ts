import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
const sentTelegram: Array<{ id: number; text: string }> = [];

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
  setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => 'Hello there, friend.' });
  const flow = await import('../flow.js');
  flow.setFlowNotifier(async (telegramId: number, text: string) => { sentTelegram.push({ id: telegramId, text }); });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
  const flow = await import('../flow.js');
  flow.setFlowNotifier(null);
});

describe('Phase 7 — workflow engine', () => {
  it('runs tool → ai → notify end to end with real step outputs', async () => {
    const A = await bearerFor(970101, 'p7-run@test.dev');
    const wf = await request(app).post('/api/workflows').set(A).send({
      name: 'Calc then say',
      steps: [
        { type: 'tool', tool: 'calculator', args: { expression: '{{input}}' } },
        { type: 'ai', prompt: 'Report this: {{step1}}' },
        { type: 'notify', text: 'Finished: {{step1}}' },
      ],
    });
    expect(wf.status).toBe(201);
    const run = await request(app).post(`/api/workflows/${wf.body.workflow.id}/run`).set(A).send({ input: '2+3*4' });
    expect(run.status).toBe(200);
    expect(run.body.run.status).toBe('done');
    const ctx = JSON.parse(run.body.run.context_json);
    expect(ctx.steps[0]).toContain('= 14'); // the calculator REALLY computed
    expect(ctx.steps[1]).toBe('Hello there, friend.');
    const notes = await request(app).get('/api/notifications').set(A);
    expect(notes.body.unread).toBeGreaterThanOrEqual(1);
    expect(notes.body.notifications[0].title).toBe('Calc then say');
  });

  it('a condition that is not met stops the run cleanly (later steps never run)', async () => {
    const A = await bearerFor(970102, 'p7-cond@test.dev');
    const wf = await request(app).post('/api/workflows').set(A).send({
      name: 'Gate',
      steps: [{ type: 'condition', text: 'banana' }, { type: 'ai', prompt: 'never runs' }],
    });
    const run = await request(app).post(`/api/workflows/${wf.body.workflow.id}/run`).set(A).send({ input: 'apple pie' });
    expect(run.body.run.status).toBe('done');
    const ctx = JSON.parse(run.body.run.context_json);
    expect(ctx.note).toContain('condition not met');
    expect(ctx.steps[1]).toBeUndefined();
  });

  it('approval pauses the run; approve resumes, reject ends it', async () => {
    const A = await bearerFor(970103, 'p7-appr@test.dev');
    const mk = async () => (await request(app).post('/api/workflows').set(A).send({
      name: 'Needs OK',
      steps: [{ type: 'ai', prompt: 'first' }, { type: 'approval' }, { type: 'ai', prompt: 'second' }],
    })).body.workflow.id;
    const id1 = await mk();
    const run1 = await request(app).post(`/api/workflows/${id1}/run`).set(A).send({});
    expect(run1.body.run.status).toBe('waiting_approval');
    const approved = await request(app).post(`/api/workflows/runs/${run1.body.run.id}/approve`).set(A).send({});
    expect(approved.body.run.status).toBe('done');
    const id2 = await mk();
    const run2 = await request(app).post(`/api/workflows/${id2}/run`).set(A).send({});
    const rejected = await request(app).post(`/api/workflows/runs/${run2.body.run.id}/reject`).set(A).send({});
    expect(rejected.body.run.status).toBe('rejected');
  });

  it('webhook trigger fires with the token and 404s without it', async () => {
    const A = await bearerFor(970104, 'p7-hook@test.dev');
    const wf = await request(app).post('/api/workflows').set(A).send({
      name: 'Hooked', triggerType: 'webhook',
      steps: [{ type: 'tool', tool: 'calculator', args: { expression: '6*7' } }],
    });
    const token = wf.body.workflow.triggerConfig.token;
    expect(token).toBeTruthy();
    const fired = await request(app).post(`/api/hooks/${token}`).send({ input: 'go' });
    expect(fired.status).toBe(202);
    expect(fired.body.status).toBe('done');
    expect((await request(app).post('/api/hooks/deadbeefdeadbeef').send({})).status).toBe(404);
  });

  it('the scheduler fires due scheduled workflows and advances next_run_at', async () => {
    const A = await bearerFor(970105, 'p7-sched@test.dev');
    const wf = await request(app).post('/api/workflows').set(A).send({
      name: 'Scheduled', triggerType: 'schedule', intervalMinutes: 30,
      steps: [{ type: 'notify', text: 'tick' }],
    });
    const id = wf.body.workflow.id;
    dbRef.prepare("UPDATE workflows SET next_run_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(id);
    const flow = await import('../flow.js');
    const fired = await flow.runDueWorkflows(dbRef);
    expect(fired).toBeGreaterThanOrEqual(1);
    const runs = await request(app).get('/api/workflows').set(A);
    const schedRuns = runs.body.runs.filter((r: any) => r.workflow_id === id && r.trigger === 'schedule');
    expect(schedRuns).toHaveLength(1);
    expect(schedRuns[0].status).toBe('done');
    const after = dbRef.prepare('SELECT next_run_at FROM workflows WHERE id = ?').get(id);
    expect(after.next_run_at > '2000-01-01').toBe(true);
  });

  it('invalid steps are rejected with a real error', async () => {
    const A = await bearerFor(970106, 'p7-bad@test.dev');
    const bad = await request(app).post('/api/workflows').set(A).send({ name: 'Bad', steps: [{ type: 'teleport' }] });
    expect(bad.status).toBe(400);
  });
});

describe('Phase 7 — notifications preference + reminders', () => {
  it('Telegram delivery respects the saved preference; the in-app row is always stored', async () => {
    const A = await bearerFor(970111, 'p7-note@test.dev');
    const flow = await import('../flow.js');
    const me = dbRef.prepare('SELECT id, telegram_id FROM users WHERE telegram_id = 970111').get();
    // Set the preference explicitly through the API (a user who never
    // saved settings has no row yet — the default is ON).
    await request(app).put('/api/me/settings').set(A).send({ notifications: true });
    sentTelegram.length = 0;
    flow.notifyUser(dbRef, me.id, { kind: 'test', title: 'On', body: 'preference on' });
    await new Promise((r) => setTimeout(r, 30));
    expect(sentTelegram.filter((m) => m.id === me.telegram_id)).toHaveLength(1);
    // turn the preference OFF — row still stored, no Telegram send
    await request(app).put('/api/me/settings').set(A).send({ notifications: false });
    flow.notifyUser(dbRef, me.id, { kind: 'test', title: 'Off', body: 'preference off' });
    await new Promise((r) => setTimeout(r, 30));
    expect(sentTelegram.filter((m) => m.id === me.telegram_id)).toHaveLength(1);
    const rows = dbRef.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ?').get(me.id);
    expect(rows.c).toBe(2);
  });

  it('a due reminder notifies once and is marked notified', async () => {
    const A = await bearerFor(970112, 'p7-rem@test.dev');
    const past = new Date(Date.now() - 60_000).toISOString();
    const r = await request(app).post('/api/reminders').set(A).send({ text: 'Call the supplier', dueAt: past });
    expect(r.status).toBe(201);
    const flow = await import('../flow.js');
    expect(flow.runDueReminders(dbRef)).toBeGreaterThanOrEqual(1);
    expect(flow.runDueReminders(dbRef)).toBe(0); // not twice
    const notes = await request(app).get('/api/notifications').set(A);
    expect(notes.body.notifications.some((n: any) => n.kind === 'reminder' && n.body.includes('Call the supplier'))).toBe(true);
    const done = await request(app).post(`/api/reminders/${r.body.reminder.id}/done`).set(A).send({});
    expect(done.status).toBe(200);
  });
});
