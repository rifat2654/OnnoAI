import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createHmac } from 'node:crypto';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
let flow: any;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  return { Authorization: `Bearer ${login.body.token}` };
}
async function createWf(A: any, body: any) {
  const r = await request(app).post('/api/workflows').set(A).send(body);
  expect(r.status).toBe(201);
  return r.body.workflow;
}
function expireTrial(telegramId: number) {
  const u = dbRef.prepare('SELECT id FROM users WHERE telegram_id = ?').get(telegramId) as { id: number };
  dbRef.prepare("UPDATE agent_trials SET expires_at = '2000-01-01T00:00:00.000Z' WHERE user_id = ?").run(u.id);
  return u.id;
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => 'AI says hi.' });
  flow = await import('../flow.js');
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Step A — quota gate + grandfathering', () => {
  it('trial cap is 3 enabled workflows: the 4th create is 403 FLOW_QUOTA', async () => {
    const A = await bearerFor(971001, 'sa-quota@test.dev');
    for (let i = 0; i < 3; i++) await createWf(A, { name: 'Q' + i, steps: [{ type: 'notify', text: 'x' }] });
    const fourth = await request(app).post('/api/workflows').set(A).send({ name: 'Q4', steps: [{ type: 'notify', text: 'x' }] });
    expect(fourth.status).toBe(403);
    expect(fourth.body.code).toBe('FLOW_QUOTA');
  });

  it('enabling beyond the cap is blocked; disabling frees a slot', async () => {
    const A = await bearerFor(971002, 'sa-enable@test.dev');
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) ids.push((await createWf(A, { name: 'E' + i, steps: [{ type: 'notify', text: 'x' }] })).id);
    const off = await request(app).put(`/api/workflows/${ids[0]}`).set(A).send({ enabled: false });
    expect(off.status).toBe(200);
    expect(off.body.workflow.enabled).toBe(0);
    const extra = await createWf(A, { name: 'E3', steps: [{ type: 'notify', text: 'x' }] }); // 3 enabled again
    expect(extra.id).toBeGreaterThan(0);
    const reEnable = await request(app).put(`/api/workflows/${ids[0]}`).set(A).send({ enabled: true });
    expect(reEnable.status).toBe(403);
    expect(reEnable.body.code).toBe('FLOW_QUOTA');
  });

  it('an expired-plan user cannot create, but a grandfathered workflow still runs via webhook + schedule', async () => {
    const A = await bearerFor(971003, 'sa-grand@test.dev');
    const hook = await createWf(A, { name: 'Legacy hook', triggerType: 'webhook', steps: [{ type: 'notify', text: 'legacy ran' }] });
    const sched = await createWf(A, { name: 'Legacy sched', triggerType: 'schedule', intervalMinutes: 60, steps: [{ type: 'notify', text: 'legacy sched ran' }] });
    const fresh = await createWf(A, { name: 'New hook', triggerType: 'webhook', steps: [{ type: 'notify', text: 'new ran' }] });
    // Simulate pre-Step-A rows: everything created before the quota
    // existed is grandfathered; the "new" one is not.
    dbRef.prepare('UPDATE workflows SET quota_exempt = 1 WHERE id IN (?, ?)').run(hook.id, sched.id);
    const userId = expireTrial(971003);
    expect(userId).toBeGreaterThan(0);
    // Creation is blocked once the plan is gone.
    const blocked = await request(app).post('/api/workflows').set(A).send({ name: 'Nope', steps: [{ type: 'notify', text: 'x' }] });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('FLOW_QUOTA');
    // Grandfathered webhook still fires; the non-exempt one is gated.
    const tokenOf = (w: any) => JSON.parse(w.trigger_config).token as string;
    const legacyToken = tokenOf(dbRef.prepare('SELECT trigger_config FROM workflows WHERE id = ?').get(hook.id));
    const newToken = tokenOf(dbRef.prepare('SELECT trigger_config FROM workflows WHERE id = ?').get(fresh.id));
    const okRes = await request(app).post(`/api/hooks/${legacyToken}`).send({ input: 'go' });
    expect(okRes.status).toBe(202);
    expect(okRes.body.status).toBe('done');
    const gated = await request(app).post(`/api/hooks/${newToken}`).send({ input: 'go' });
    expect(gated.status).toBe(403);
    expect(gated.body.code).toBe('FLOW_QUOTA');
    // Grandfathered schedule still fires; manual run of the gated
    // workflow is the owner's explicit action and still works.
    dbRef.prepare("UPDATE workflows SET next_run_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(sched.id);
    const fired = await flow.runDueWorkflows(dbRef);
    expect(fired).toBeGreaterThanOrEqual(1);
    const schedRuns = dbRef.prepare("SELECT COUNT(*) AS c FROM workflow_runs WHERE workflow_id = ? AND trigger = 'schedule'").get(sched.id) as { c: number };
    expect(schedRuns.c).toBe(1);
    const manual = await request(app).post(`/api/workflows/${fresh.id}/run`).set(A).send({ input: 'mine' });
    expect(manual.status).toBe(200);
    expect(manual.body.run.status).toBe('done');
  });
});

describe('Step A — step model v2', () => {
  it('condition else branch runs on false, then the main list continues', async () => {
    const A = await bearerFor(971010, 'sa-else@test.dev');
    const wf = await createWf(A, {
      name: 'Else path',
      steps: [
        { type: 'condition', text: 'unicorn', elseSteps: [{ type: 'notify', text: 'ELSE-BRANCH' }] },
        { type: 'notify', text: 'AFTER-CONDITION' },
      ],
    });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: 'plain input' });
    expect(run.body.run.status).toBe('done');
    const notes = await request(app).get('/api/notifications').set(A);
    const bodies = notes.body.notifications.map((n: any) => n.body);
    expect(bodies).toContain('ELSE-BRANCH');
    expect(bodies).toContain('AFTER-CONDITION');
  });

  it("condition onFalse 'continue' proceeds without else steps", async () => {
    const A = await bearerFor(971011, 'sa-cont@test.dev');
    const wf = await createWf(A, {
      name: 'Continue path',
      steps: [
        { type: 'condition', text: 'unicorn', onFalse: 'continue' },
        { type: 'notify', text: 'CONTINUED' },
      ],
    });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: 'plain input' });
    expect(run.body.run.status).toBe('done');
    const ctx = JSON.parse(run.body.run.context_json);
    expect(ctx.steps[0]).toContain('continuing');
    const notes = await request(app).get('/api/notifications').set(A);
    expect(notes.body.notifications.map((n: any) => n.body)).toContain('CONTINUED');
  });

  it('delay pauses as waiting_delay and the maintenance sweep resumes it', async () => {
    const A = await bearerFor(971012, 'sa-delay@test.dev');
    const wf = await createWf(A, {
      name: 'Delayed',
      steps: [{ type: 'delay', minutes: 60 }, { type: 'notify', text: 'AFTER-DELAY' }],
    });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    expect(run.body.run.status).toBe('waiting_delay');
    expect(run.body.run.wake_at).toBeTruthy();
    // Not yet due: the sweep leaves it alone.
    await flow.runFlowMaintenance(dbRef);
    const still = await request(app).get(`/api/workflows/runs/${run.body.run.id}`).set(A);
    expect(still.body.run.status).toBe('waiting_delay');
    // Make it due and sweep again.
    dbRef.prepare("UPDATE workflow_runs SET wake_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(run.body.run.id);
    const sweep = await flow.runFlowMaintenance(dbRef);
    expect(sweep.resumed).toBeGreaterThanOrEqual(1);
    const done = await request(app).get(`/api/workflows/runs/${run.body.run.id}`).set(A);
    expect(done.body.run.status).toBe('done');
    const notes = await request(app).get('/api/notifications').set(A);
    expect(notes.body.notifications.map((n: any) => n.body)).toContain('AFTER-DELAY');
  });

  it('ai step retry succeeds after a transient provider failure; step log records attempts', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    let calls = 0;
    setChatProvider({
      name: 'flaky', isConfigured: () => true,
      complete: async () => { calls++; if (calls === 1) throw new Error('transient boom'); return 'recovered text'; },
    });
    try {
      const A = await bearerFor(971013, 'sa-retry@test.dev');
      const wf = await createWf(A, { name: 'Retry', steps: [{ type: 'ai', prompt: 'say something', retries: 2 }] });
      const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
      expect(run.body.run.status).toBe('done');
      const ctx = JSON.parse(run.body.run.context_json);
      expect(ctx.steps[0]).toBe('recovered text');
      const detail = await request(app).get(`/api/workflows/runs/${run.body.run.id}`).set(A);
      const aiLog = detail.body.steps.find((s: any) => s.step_type === 'ai');
      expect(aiLog.status).toBe('done');
      expect(aiLog.attempts).toBe(2);
    } finally {
      setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => 'AI says hi.' });
    }
  });

  it('ai step without retries still fails the run on a provider error (old behaviour)', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider({ name: 'down', isConfigured: () => true, complete: async () => { throw new Error('provider down'); } });
    try {
      const A = await bearerFor(971014, 'sa-noretry@test.dev');
      const wf = await createWf(A, { name: 'NoRetry', steps: [{ type: 'ai', prompt: 'say something' }] });
      const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
      expect(run.body.run.status).toBe('error');
      expect(run.body.run.error).toContain('provider down');
    } finally {
      setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => 'AI says hi.' });
    }
  });

  it('cancellation: a waiting run cancels via the route and never resumes', async () => {
    const A = await bearerFor(971015, 'sa-cancel@test.dev');
    const wf = await createWf(A, { name: 'Cancellable', steps: [{ type: 'delay', minutes: 30 }, { type: 'notify', text: 'NEVER' }] });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    expect(run.body.run.status).toBe('waiting_delay');
    const cancelled = await request(app).post(`/api/workflows/runs/${run.body.run.id}/cancel`).set(A).send({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.run.status).toBe('cancelled');
    dbRef.prepare("UPDATE workflow_runs SET wake_at = '2000-01-01T00:00:00.000Z' WHERE id = ? AND status = 'waiting_delay'").run(run.body.run.id);
    await flow.runFlowMaintenance(dbRef);
    const after = await request(app).get(`/api/workflows/runs/${run.body.run.id}`).set(A);
    expect(after.body.run.status).toBe('cancelled');
  });

  it('cancellation mid-run stops the engine at the next step boundary', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    let runId = 0;
    setChatProvider({
      name: 'canceller', isConfigured: () => true,
      complete: async () => {
        dbRef.prepare("UPDATE workflow_runs SET status = 'cancelled', finished_at = datetime('now') WHERE id = ?").run(runId);
        return 'step one output';
      },
    });
    try {
      const A = await bearerFor(971016, 'sa-cancel2@test.dev');
      const wf = await createWf(A, { name: 'MidCancel', steps: [{ type: 'ai', prompt: 'go' }, { type: 'notify', text: 'SHOULD-NOT-SEND' }] });
      const wRow = dbRef.prepare('SELECT * FROM workflows WHERE id = ?').get(wf.id);
      const run = flow.createRun(dbRef, wRow, 'manual', '');
      runId = run.id;
      const done = await flow.executeWorkflowRun(dbRef, run.id);
      expect(done.status).toBe('cancelled');
      const notes = await request(app).get('/api/notifications').set(A);
      expect(notes.body.notifications.map((n: any) => n.body)).not.toContain('SHOULD-NOT-SEND');
    } finally {
      setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => 'AI says hi.' });
    }
  });

  it('idempotency: a repeated manual run key returns the existing run', async () => {
    const A = await bearerFor(971017, 'sa-idem@test.dev');
    const wf = await createWf(A, { name: 'Idem', steps: [{ type: 'notify', text: 'once' }] });
    const first = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).set('Idempotency-Key', 'order-42').send({ input: 'x' });
    expect(first.status).toBe(200);
    const second = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).set('Idempotency-Key', 'order-42').send({ input: 'x' });
    expect(second.status).toBe(200);
    expect(second.body.run.id).toBe(first.body.run.id);
    expect(second.body.deduplicated).toBe(true);
    const count = dbRef.prepare('SELECT COUNT(*) AS c FROM workflow_runs WHERE workflow_id = ?').get(wf.id) as { c: number };
    expect(count.c).toBe(1);
    const notes = await request(app).get('/api/notifications').set(A);
    expect(notes.body.notifications.filter((n: any) => n.body === 'once').length).toBe(1);
  });
});

describe('Step A — per-step logs, reaper, approval expiry', () => {
  it('run detail returns per-step logs with paths, statuses and outputs', async () => {
    const A = await bearerFor(971020, 'sa-logs@test.dev');
    const wf = await createWf(A, {
      name: 'Logged',
      steps: [
        { type: 'tool', tool: 'calculator', args: { expression: '6*7' } },
        { type: 'ai', prompt: 'Report {{step1}}' },
        { type: 'notify', text: 'logged done' },
      ],
    });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    const detail = await request(app).get(`/api/workflows/runs/${run.body.run.id}`).set(A);
    expect(detail.status).toBe(200);
    expect(detail.body.steps.length).toBe(3);
    expect(detail.body.steps.map((s: any) => s.step_path)).toEqual(['1', '2', '3']);
    expect(detail.body.steps.every((s: any) => s.status === 'done')).toBe(true);
    expect(detail.body.steps[0].output).toContain('= 42');
    expect(detail.body.steps[1].output).toBe('AI says hi.');
  });

  it('the reaper interrupts runs stuck in running, but leaves fresh ones', async () => {
    const A = await bearerFor(971021, 'sa-reap@test.dev');
    const wf = await createWf(A, { name: 'Reaper', steps: [{ type: 'notify', text: 'x' }] });
    const wRow = dbRef.prepare('SELECT * FROM workflows WHERE id = ?').get(wf.id);
    const stuck = flow.createRun(dbRef, wRow, 'manual', '');
    dbRef.prepare("UPDATE workflow_runs SET started_at = datetime('now', '-3 hours') WHERE id = ?").run(stuck.id);
    const fresh = flow.createRun(dbRef, wRow, 'manual', '');
    const sweep = await flow.runFlowMaintenance(dbRef);
    expect(sweep.reaped).toBeGreaterThanOrEqual(1);
    const s1 = dbRef.prepare('SELECT status FROM workflow_runs WHERE id = ?').get(stuck.id) as { status: string };
    const s2 = dbRef.prepare('SELECT status FROM workflow_runs WHERE id = ?').get(fresh.id) as { status: string };
    expect(s1.status).toBe('interrupted');
    expect(s2.status).toBe('running');
  });

  it('a waiting_approval run past its deadline expires and notifies the owner', async () => {
    const A = await bearerFor(971022, 'sa-expire@test.dev');
    const wf = await createWf(A, { name: 'Needs OK', steps: [{ type: 'approval', timeoutHours: 1 }, { type: 'notify', text: 'approved path' }] });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    expect(run.body.run.status).toBe('waiting_approval');
    expect(run.body.run.wake_at).toBeTruthy();
    dbRef.prepare("UPDATE workflow_runs SET wake_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(run.body.run.id);
    const sweep = await flow.runFlowMaintenance(dbRef);
    expect(sweep.expired).toBeGreaterThanOrEqual(1);
    const after = await request(app).get(`/api/workflows/runs/${run.body.run.id}`).set(A);
    expect(after.body.run.status).toBe('expired');
    const notes = await request(app).get('/api/notifications').set(A);
    expect(notes.body.notifications.some((n: any) => String(n.title).includes('Approval expired'))).toBe(true);
  });
});

describe('Step A — schedules v2', () => {
  it('daily next-run is computed in the workflow timezone (Asia/Dhaka)', () => {
    const from = new Date('2026-01-15T00:00:00.000Z'); // 06:00 in Dhaka
    const next = flow.computeNextRunAt({ scheduleKind: 'daily', time: '09:30', timezone: 'Asia/Dhaka' }, from);
    // 09:30 Dhaka = 03:30 UTC the same day.
    expect(next).toBe('2026-01-15T03:30:00.000Z');
    const next2 = flow.computeNextRunAt({ scheduleKind: 'daily', time: '09:30', timezone: 'Asia/Dhaka' }, new Date(next));
    expect(next2).toBe('2026-01-16T03:30:00.000Z');
  });

  it('weekly + monthly kinds compute a future occurrence; interval is unchanged', () => {
    const from = new Date('2026-01-15T00:00:00.000Z'); // a Thursday
    const weekly = flow.computeNextRunAt({ scheduleKind: 'weekly', time: '10:00', timezone: 'UTC', weekday: 1 }, from);
    expect(new Date(weekly).getTime()).toBeGreaterThan(from.getTime());
    expect(new Date(weekly).getUTCDay()).toBe(1);
    const monthly = flow.computeNextRunAt({ scheduleKind: 'monthly', time: '10:00', timezone: 'UTC', dayOfMonth: 20 }, from);
    expect(new Date(monthly).getUTCDate()).toBe(20);
    const interval = flow.computeNextRunAt({ scheduleKind: 'interval', intervalMinutes: 45 }, from);
    expect(interval).toBe('2026-01-15T00:45:00.000Z');
  });

  it('creating a daily workflow via the API stores next_run_at and exposes the schedule', async () => {
    const A = await bearerFor(971030, 'sa-sched@test.dev');
    const wf = await createWf(A, { name: 'Daily', triggerType: 'schedule', scheduleKind: 'daily', time: '08:15', timezone: 'Asia/Dhaka', steps: [{ type: 'notify', text: 'morning' }] });
    expect(wf.scheduleKind).toBe('daily');
    expect(wf.time).toBe('08:15');
    expect(wf.next_run_at).toBeTruthy();
    expect(new Date(wf.next_run_at).getTime()).toBeGreaterThan(Date.now());
  });
});

describe('Step A — webhook hardening', () => {
  it('HMAC: unsigned and wrongly-signed calls are 401; a correctly signed call runs', async () => {
    const A = await bearerFor(971040, 'sa-hmac@test.dev');
    const wf = await createWf(A, { name: 'Signed hook', triggerType: 'webhook', webhookSecret: 'hook-secret-1', steps: [{ type: 'notify', text: 'signed ran' }] });
    expect(wf.hasWebhookSecret).toBe(true);
    const token = JSON.parse(dbRef.prepare('SELECT trigger_config FROM workflows WHERE id = ?').get(wf.id).trigger_config).token as string;
    const rawBody = JSON.stringify({ input: 'signed hello' });
    const unsigned = await request(app).post(`/api/hooks/${token}`).set('Content-Type', 'application/json').send(rawBody);
    expect(unsigned.status).toBe(401);
    const wrongSig = createHmac('sha256', 'other-secret').update(rawBody).digest('hex');
    const wrong = await request(app).post(`/api/hooks/${token}`).set('Content-Type', 'application/json').set('x-onno-signature', wrongSig).send(rawBody);
    expect(wrong.status).toBe(401);
    const goodSig = createHmac('sha256', 'hook-secret-1').update(rawBody).digest('hex');
    const good = await request(app).post(`/api/hooks/${token}`).set('Content-Type', 'application/json').set('x-onno-signature', goodSig).send(rawBody);
    expect(good.status).toBe(202);
    expect(good.body.status).toBe('done');
  });

  it('per-token rate limit: the 31st call inside a minute is 429', async () => {
    const A = await bearerFor(971041, 'sa-rate@test.dev');
    const wf = await createWf(A, { name: 'Rate hook', triggerType: 'webhook', steps: [{ type: 'notify', text: 'rl' }] });
    const token = JSON.parse(dbRef.prepare('SELECT trigger_config FROM workflows WHERE id = ?').get(wf.id).trigger_config).token as string;
    let lastStatus = 0;
    for (let i = 0; i < 31; i++) {
      const r = await request(app).post(`/api/hooks/${token}`).send({ input: 'x' });
      lastStatus = r.status;
      if (i < 30) expect(r.status).toBe(202);
    }
    expect(lastStatus).toBe(429);
  });

  it('webhook idempotency: a repeated key does not start a second run', async () => {
    const A = await bearerFor(971042, 'sa-widem@test.dev');
    const wf = await createWf(A, { name: 'Hook idem', triggerType: 'webhook', steps: [{ type: 'notify', text: 'hook once' }] });
    const token = JSON.parse(dbRef.prepare('SELECT trigger_config FROM workflows WHERE id = ?').get(wf.id).trigger_config).token as string;
    const first = await request(app).post(`/api/hooks/${token}`).set('Idempotency-Key', 'evt-7').send({ input: 'x' });
    expect(first.status).toBe(202);
    const second = await request(app).post(`/api/hooks/${token}`).set('Idempotency-Key', 'evt-7').send({ input: 'x' });
    expect(second.status).toBe(202);
    expect(second.body.runId).toBe(first.body.runId);
    expect(second.body.deduplicated).toBe(true);
    const count = dbRef.prepare('SELECT COUNT(*) AS c FROM workflow_runs WHERE workflow_id = ?').get(wf.id) as { c: number };
    expect(count.c).toBe(1);
  });
});

describe('Step A — edit, disable, delete, isolation', () => {
  it('PUT edits name + steps; disable stops webhook + schedule but not manual runs', async () => {
    const A = await bearerFor(971050, 'sa-edit@test.dev');
    const wf = await createWf(A, { name: 'Before', triggerType: 'webhook', steps: [{ type: 'notify', text: 'v1' }] });
    const token = JSON.parse(dbRef.prepare('SELECT trigger_config FROM workflows WHERE id = ?').get(wf.id).trigger_config).token as string;
    const edited = await request(app).put(`/api/workflows/${wf.id}`).set(A).send({ name: 'After', steps: [{ type: 'notify', text: 'v2' }] });
    expect(edited.status).toBe(200);
    expect(edited.body.workflow.name).toBe('After');
    const run1 = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    expect(run1.body.run.status).toBe('done');
    const notes1 = await request(app).get('/api/notifications').set(A);
    expect(notes1.body.notifications.map((n: any) => n.body)).toContain('v2');
    const off = await request(app).put(`/api/workflows/${wf.id}`).set(A).send({ enabled: false });
    expect(off.body.workflow.enabled).toBe(0);
    const hookWhileOff = await request(app).post(`/api/hooks/${token}`).send({ input: 'x' });
    expect(hookWhileOff.status).toBe(404);
    const manualWhileOff = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    expect(manualWhileOff.status).toBe(200);
    expect(manualWhileOff.body.run.status).toBe('done');
  });

  it('DELETE removes the workflow, its runs and its run-step logs in one go', async () => {
    const A = await bearerFor(971051, 'sa-del@test.dev');
    const wf = await createWf(A, { name: 'Doomed', steps: [{ type: 'notify', text: 'bye' }] });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    expect(run.body.run.status).toBe('done');
    const del = await request(app).delete(`/api/workflows/${wf.id}`).set(A);
    expect(del.status).toBe(200);
    const counts = dbRef.prepare(`SELECT
      (SELECT COUNT(*) FROM workflows WHERE id = ?) AS w,
      (SELECT COUNT(*) FROM workflow_runs WHERE workflow_id = ?) AS r,
      (SELECT COUNT(*) FROM workflow_run_steps WHERE workflow_id = ?) AS s`).get(wf.id, wf.id, wf.id) as any;
    expect(counts.w).toBe(0);
    expect(counts.r).toBe(0);
    expect(counts.s).toBe(0);
  });

  it('cross-user isolation: run detail, cancel and PUT are owner-scoped', async () => {
    const A = await bearerFor(971052, 'sa-iso-a@test.dev');
    const B = await bearerFor(971053, 'sa-iso-b@test.dev');
    const wf = await createWf(A, { name: 'Mine', steps: [{ type: 'delay', minutes: 5 }, { type: 'notify', text: 'x' }] });
    const run = await request(app).post(`/api/workflows/${wf.id}/run`).set(A).send({ input: '' });
    const runId = run.body.run.id;
    expect((await request(app).get(`/api/workflows/runs/${runId}`).set(B)).status).toBe(404);
    expect((await request(app).post(`/api/workflows/runs/${runId}/cancel`).set(B).send({})).status).toBe(404);
    expect((await request(app).put(`/api/workflows/${wf.id}`).set(B).send({ name: 'Hijack' })).status).toBe(404);
    const still = await request(app).get(`/api/workflows/runs/${runId}`).set(A);
    expect(still.body.run.status).toBe('waiting_delay'); // B's cancel attempt changed nothing
  });
});
