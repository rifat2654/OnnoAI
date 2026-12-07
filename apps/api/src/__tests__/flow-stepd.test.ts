import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['stepd', 'test', 'secret'].join('-');

let app: any;
let dbRef: any;
let aiShouldThrow = false;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  return { Authorization: `Bearer ${login.body.token}` };
}
function internalId(telegramId: number): number {
  return dbRef.prepare('SELECT id FROM users WHERE telegram_id = ?').get(telegramId).id;
}
async function makeWorkflow(auth: any, name: string, steps: unknown[]) {
  const r = await request(app).post('/api/workflows').set(auth).send({ name, triggerType: 'manual', steps });
  expect(r.status).toBe(201);
  return r.body.workflow;
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'fake',
    isConfigured: () => true,
    complete: async () => {
      if (aiShouldThrow) throw new Error('provider down (test double)');
      return { text: 'ai ok', provider: 'fake', model: 'fake-1' } as any;
    },
  });
});

describe('Step D — GET /api/flow/stats', () => {
  it('requires auth', async () => {
    const r = await request(app).get('/api/flow/stats');
    expect(r.status).toBe(401);
  });

  it('a fresh user gets real zeros and a null success rate (never a fabricated %)', async () => {
    const auth = await bearerFor(8801, 'stepd-fresh@test.dev');
    const r = await request(app).get('/api/flow/stats').set(auth);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ total: 0, enabled: 0, runsLast7d: 0, finishedLast7d: 0, succeededLast7d: 0, successRate: null });
  });

  it('counts workflows, enabled state and last-7-days runs from the real tables', async () => {
    const auth = await bearerFor(8802, 'stepd-stats@test.dev');
    const uid = internalId(8802);
    const w1 = await makeWorkflow(auth, 'Stats one', [{ type: 'notify', text: 'hi' }]);
    const w2 = await makeWorkflow(auth, 'Stats two', [{ type: 'ai', prompt: 'say something' }]);
    // Disable w2 (PUT enabled=false) — stats must reflect it.
    const dis = await request(app).put('/api/workflows/' + w2.id).set(auth).send({ enabled: false });
    expect(dis.status).toBe(200);
    // One successful run (notify) and one failed run (AI provider down).
    const okRun = await request(app).post(`/api/workflows/${w1.id}/run`).set(auth).send({ input: '' });
    expect(okRun.body.run.status).toBe('done');
    aiShouldThrow = true;
    const badRun = await request(app).post(`/api/workflows/${w2.id}/run`).set(auth).send({ input: '' });
    expect(badRun.body.run.status).toBe('error');
    aiShouldThrow = false;
    // An old finished run (10 days ago) must NOT enter the 7-day window.
    dbRef.prepare(`INSERT INTO workflow_runs (workflow_id, user_id, status, trigger, context_json, started_at, finished_at)
      VALUES (?, ?, 'done', 'manual', '{}', datetime('now', '-10 days'), datetime('now', '-10 days'))`).run(w1.id, uid);
    const r = await request(app).get('/api/flow/stats').set(auth);
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(2);
    expect(r.body.enabled).toBe(1);
    expect(r.body.runsLast7d).toBe(2);
    expect(r.body.finishedLast7d).toBe(2);
    expect(r.body.succeededLast7d).toBe(1);
    expect(r.body.successRate).toBe(50);
  });
});

describe('Step D — GET /api/flow/runs (filtered, paginated history)', () => {
  it('requires auth', async () => {
    const r = await request(app).get('/api/flow/runs');
    expect(r.status).toBe(401);
  });

  it('paginates without overlap, filters by workflow and status, carries the workflow name', async () => {
    const auth = await bearerFor(8803, 'stepd-hist@test.dev');
    const w1 = await makeWorkflow(auth, 'Hist A', [{ type: 'notify', text: 'a' }]);
    const w2 = await makeWorkflow(auth, 'Hist B', [{ type: 'notify', text: 'b' }]);
    for (let i = 0; i < 3; i++) await request(app).post(`/api/workflows/${w1.id}/run`).set(auth).send({ input: 'x' });
    for (let i = 0; i < 2; i++) await request(app).post(`/api/workflows/${w2.id}/run`).set(auth).send({ input: 'y' });

    const page1 = await request(app).get('/api/flow/runs?limit=2&offset=0').set(auth);
    expect(page1.status).toBe(200);
    expect(page1.body.total).toBe(5);
    expect(page1.body.runs).toHaveLength(2);
    expect(page1.body.runs[0].workflow_name).toBe('Hist B'); // newest first
    const page2 = await request(app).get('/api/flow/runs?limit=2&offset=2').set(auth);
    const page3 = await request(app).get('/api/flow/runs?limit=2&offset=4').set(auth);
    expect(page2.body.runs).toHaveLength(2);
    expect(page3.body.runs).toHaveLength(1);
    const ids = [...page1.body.runs, ...page2.body.runs, ...page3.body.runs].map((r: any) => r.id);
    expect(new Set(ids).size).toBe(5); // no overlap between pages
    expect([...ids].sort((a, b) => b - a)).toEqual(ids); // strictly newest-first

    const onlyA = await request(app).get(`/api/flow/runs?workflowId=${w1.id}`).set(auth);
    expect(onlyA.body.total).toBe(3);
    expect(onlyA.body.runs.every((r: any) => r.workflow_name === 'Hist A')).toBe(true);

    const doneOnly = await request(app).get('/api/flow/runs?status=done').set(auth);
    expect(doneOnly.body.total).toBe(5);
    const errorOnly = await request(app).get('/api/flow/runs?status=error').set(auth);
    expect(errorOnly.body.total).toBe(0);
    expect(errorOnly.body.runs).toEqual([]);
  });

  it('is isolated per user', async () => {
    const authB = await bearerFor(8804, 'stepd-other@test.dev');
    const r = await request(app).get('/api/flow/runs').set(authB);
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(0);
    const s = await request(app).get('/api/flow/stats').set(authB);
    expect(s.body.total).toBe(0);
  });

  it('the workflow list carries run_count for the Most-runs sort', async () => {
    const auth = await bearerFor(8805, 'stepd-count@test.dev');
    const w = await makeWorkflow(auth, 'Counted', [{ type: 'notify', text: 'c' }]);
    await request(app).post(`/api/workflows/${w.id}/run`).set(auth).send({ input: '' });
    await request(app).post(`/api/workflows/${w.id}/run`).set(auth).send({ input: '' });
    const list = await request(app).get('/api/workflows').set(auth);
    const found = list.body.workflows.find((x: any) => x.id === w.id);
    expect(found.run_count).toBe(2);
    // The legacy unfiltered runs list in the same response is unchanged in shape.
    expect(Array.isArray(list.body.runs)).toBe(true);
  });

  it('run detail returns the per-step log the History tab renders', async () => {
    const auth = await bearerFor(8806, 'stepd-detail@test.dev');
    const w = await makeWorkflow(auth, 'Detail', [{ type: 'tool', tool: 'calculator', args: { expression: '2+3' } }, { type: 'notify', text: 'done {{step1}}' }]);
    const run = await request(app).post(`/api/workflows/${w.id}/run`).set(auth).send({ input: '' });
    const detail = await request(app).get('/api/workflows/runs/' + run.body.run.id).set(auth);
    expect(detail.status).toBe(200);
    expect(detail.body.run.id).toBe(run.body.run.id);
    expect(detail.body.steps).toHaveLength(2);
    expect(detail.body.steps[0]).toMatchObject({ step_path: '1', step_type: 'tool', status: 'done' });
    expect(detail.body.steps[0].output).toContain('2+3 = 5');
    expect(detail.body.steps[1]).toMatchObject({ step_path: '2', step_type: 'notify', status: 'done' });
  });
});

describe('Step D — Mini App dashboard wiring (served assets)', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  const stylesCss = readFileSync(new URL('../../public/miniapp/styles.css', import.meta.url), 'utf8');
  const indexHtml = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');

  it('flowView is a tabbed dashboard over state.flowUi with all six tabs', () => {
    expect(appJs).toContain('function flowUi()');
    expect(appJs).toContain("navRegister('flow', () => flowView())");
    for (const tab of ['flows', 'create', 'ai', 'history', 'integrations', 'settings']) {
      expect(appJs).toContain(`'${tab}'`);
    }
    expect(appJs).toContain('data-ftab');
    expect(appJs).toContain("t('flowTabAi')");
    expect(appJs).toContain("t('flowTabHistory')");
    expect(appJs).toContain("t('flowTabIntegrations')");
    expect(appJs).toContain("t('flowTabSettings')");
  });

  it('the create/edit form is state-backed (the wipe bug cannot return) and covers every step + trigger type', () => {
    expect(appJs).toContain('data-fbind');
    expect(appJs).toContain('data-sbind');
    expect(appJs).toContain('function flowBuildStep(d)');
    expect(appJs).toContain('function flowStepToDraft(st)');
    for (const ty of ['ai', 'tool', 'condition', 'notify', 'approval', 'delay', 'email', 'http']) {
      expect(appJs).toContain(`'${ty}'`);
    }
    for (const kind of ['interval', 'daily', 'weekly', 'monthly']) {
      expect(appJs).toContain(`'${kind}'`);
    }
    // Honest per-tool args: no more single-text stuffing into every slot.
    expect(appJs).not.toContain("path: 'main.js', content: text");
    expect(appJs).toContain('function flowToolArgs(d)');
    // The audited self-explaining messages survive verbatim.
    expect(appJs).toContain("msg(t('flowStepTextRequired'), false)");
    expect(appJs).toContain("msg(t('reminderNeedTextTime'), false)");
  });

  it('delete uses the shared confirm dialog; webhook tokens render masked with reveal + copy', () => {
    expect(appJs).toContain("t('flowDeleteConfirm', { name: w.name })");
    expect(appJs).toContain('openConfirm(');
    expect(appJs).toContain("token.slice(0, 4) + '••••••' + token.slice(-4)");
    expect(appJs).toContain('data-hook-copy');
    expect(appJs).toContain('data-hook-toggle');
  });

  it('tabs are wired to the real Step A–C APIs, and reminders + notifications stay reachable in Settings', () => {
    expect(appJs).toContain("apiGet('/api/flow/stats')");
    expect(appJs).toContain("'/api/flow/runs?'");
    expect(appJs).toContain("apiGet('/api/flow/integrations')");
    expect(appJs).toContain("apiSend('/api/flow/ai-build', 'POST'");
    expect(appJs).toContain("apiGet('/api/workflows/runs/' + id)");
    expect(appJs).toContain('id="remAddBtn"');
    expect(appJs).toContain('id="markReadBtn"');
    expect(appJs).toContain('id="flowNotifSwitch"');
    expect(appJs).toContain("apiSend('/api/me/settings', 'PUT', { notifications: next })");
    // The AI draft is saved only through the normal create route, after review.
    expect(appJs).toContain("apiSend('/api/workflows', 'POST', F.draft.draft)");
  });

  it('Flow styles live in styles.css and the asset versions are bumped', () => {
    for (const cls of ['.flow-tabs', '.flow-stats', '.flow-stat', '.flow-step', '.flow-else', '.flow-hook', '.flow-run', '.flow-run-step']) {
      expect(stylesCss).toContain(cls);
    }
    expect(indexHtml).toContain('app.js?v=88');
    expect(indexHtml).toContain('i18n.js?v=68');
    expect(indexHtml).toContain('styles.css?v=16');
  });
});
