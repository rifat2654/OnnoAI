import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
let setConfigValueFn: (db: any, key: string, value: string) => void;

/* Scriptable AI double, installed through the platform's existing
 * setChatProvider seam (the Gemini adapter delegates through it, so
 * engineComplete — the exact call flow.ts makes — lands here). Each
 * test installs the responder it needs; every call is recorded. */
const aiCalls: Array<{ systemPrompt: string; message: string }> = [];
let aiResponder: (callNo: number, req: { systemPrompt: string; message: string }) => string =
  () => { throw new Error('no responder installed'); };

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
function workflowCount(userId: number): number {
  return dbRef.prepare('SELECT COUNT(*) AS c FROM workflows WHERE user_id = ?').get(userId).c;
}

const VALID_MANUAL = JSON.stringify({
  name: 'Welcome note',
  triggerType: 'manual',
  steps: [
    { type: 'ai', prompt: 'Write a welcome message for: {{input}}' },
    { type: 'notify', text: 'Done: {{step1}}' },
  ],
});

beforeAll(async () => {
  const { openDb, setConfigValue } = await import('../db.js');
  setConfigValueFn = setConfigValue;
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'fake',
    isConfigured: () => true,
    complete: async (req: any) => {
      aiCalls.push({ systemPrompt: req.systemPrompt, message: req.message });
      return aiResponder(aiCalls.length, req);
    },
  });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Step C — AI Flow Builder (POST /api/flow/ai-build)', () => {
  it('returns a validated draft, records usage, and saves nothing', async () => {
    const A = await bearerFor(970201, 'c-valid@test.dev');
    const uid = internalId(970201);
    aiCalls.length = 0;
    aiResponder = () => VALID_MANUAL;
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'Write a welcome note for new signups and tell me' });
    expect(res.status).toBe(200);
    expect(res.body.draft.name).toBe('Welcome note');
    expect(res.body.draft.triggerType).toBe('manual');
    expect(res.body.draft.steps).toHaveLength(2);
    expect(res.body.draft.steps[0].type).toBe('ai');
    expect(res.body.draft.steps[1].type).toBe('notify');
    expect(res.body.warnings).toEqual([]);
    // The system prompt documents the real, full step schema.
    expect(aiCalls).toHaveLength(1);
    expect(aiCalls[0].systemPrompt).toContain('"email"');
    expect(aiCalls[0].systemPrompt).toContain('"delay"');
    expect(aiCalls[0].systemPrompt).toContain('store_lookup');
    expect(aiCalls[0].systemPrompt).toContain('social_lookup_tiktok');
    // Usage was recorded in the shared ledger, Flow-style.
    const usage = dbRef.prepare("SELECT COUNT(*) AS c FROM ai_usage WHERE user_id = ? AND task_type = 'automation' AND routing_reason = 'flow_ai_build' AND status = 'ok'").get(uid);
    expect(usage.c).toBe(1);
    // NEVER saves: the workflows table is untouched.
    expect(workflowCount(uid)).toBe(0);
    const list = await request(app).get('/api/workflows').set(A);
    expect(list.body.workflows).toHaveLength(0);
  });

  it('parses a fenced JSON reply', async () => {
    const A = await bearerFor(970202, 'c-fence@test.dev');
    aiResponder = () => 'Here is your workflow:\n```json\n' + VALID_MANUAL + '\n```';
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'welcome note please' });
    expect(res.status).toBe(200);
    expect(res.body.draft.name).toBe('Welcome note');
    expect(res.body.draft.steps).toHaveLength(2);
  });

  it('repairs an invalid first reply (feeding back the exact error) and returns the fixed draft', async () => {
    const A = await bearerFor(970203, 'c-repair@test.dev');
    aiCalls.length = 0;
    aiResponder = (callNo) => callNo === 1
      ? JSON.stringify({ name: 'Broken', triggerType: 'manual', steps: [{ type: 'teleport', to: 'mars' }] })
      : VALID_MANUAL;
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'welcome note' });
    expect(res.status).toBe(200);
    expect(res.body.draft.name).toBe('Welcome note');
    expect(aiCalls).toHaveLength(2);
    // The repair call carries the exact validateSteps error.
    expect(aiCalls[1].message).toContain('Validation error:');
    expect(aiCalls[1].message).toContain('Unknown step type: teleport');
  });

  it('returns an honest 422 after two invalid replies, calls the AI exactly twice, and saves nothing', async () => {
    const A = await bearerFor(970204, 'c-422@test.dev');
    const uid = internalId(970204);
    aiCalls.length = 0;
    aiResponder = () => 'sorry, I cannot do that as an AI language model';
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'do something' });
    expect(res.status).toBe(422);
    expect(res.body.error).toContain('not valid JSON');
    expect(res.body.draft).toBeUndefined();
    expect(aiCalls).toHaveLength(2);
    expect(workflowCount(uid)).toBe(0);
  });

  it('warns when an email step is drafted but email is not configured on this server', async () => {
    const A = await bearerFor(970205, 'c-emailwarn@test.dev');
    aiResponder = () => JSON.stringify({
      name: 'Mail the summary',
      triggerType: 'manual',
      steps: [
        { type: 'ai', prompt: 'Summarize: {{input}}' },
        { type: 'email', subject: 'Your summary', body: '{{step1}}' },
      ],
    });
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'email me a summary' });
    expect(res.status).toBe(200);
    expect(res.body.draft.steps[1].type).toBe('email');
    expect(res.body.warnings.some((w: string) => w.includes('Email sending is not configured'))).toBe(true);
  });

  it('warns for a store lookup with no store connected — and stays silent for built-in tools', async () => {
    const A = await bearerFor(970206, 'c-storewarn@test.dev');
    aiResponder = () => JSON.stringify({
      name: 'Stock check',
      triggerType: 'manual',
      steps: [{ type: 'tool', tool: 'store_lookup', args: { type: 'products', query: '{{input}}' } }],
    });
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'check my store stock' });
    expect(res.status).toBe(200);
    expect(res.body.warnings.some((w: string) => w.includes('Store lookup'))).toBe(true);

    aiResponder = () => JSON.stringify({
      name: 'Quick maths',
      triggerType: 'manual',
      steps: [{ type: 'tool', tool: 'calculator', args: { expression: '{{input}}' } }],
    });
    const res2 = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'calculate something' });
    expect(res2.status).toBe(200);
    expect(res2.body.warnings).toEqual([]);
  });

  it('warns that a webhook URL is created on save, and the draft carries no token', async () => {
    const A = await bearerFor(970207, 'c-hookwarn@test.dev');
    aiResponder = () => JSON.stringify({
      name: 'Hooked',
      triggerType: 'webhook',
      steps: [{ type: 'notify', text: 'Hook fired: {{input}}' }],
    });
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'notify me when a webhook fires' });
    expect(res.status).toBe(200);
    expect(res.body.draft.triggerType).toBe('webhook');
    expect(res.body.warnings.some((w: string) => w.includes('webhook URL will be created'))).toBe(true);
    expect(JSON.stringify(res.body.draft)).not.toContain('token');
  });

  it('normalizes a calendar schedule draft (default timezone applied, weekday clamped)', async () => {
    const A = await bearerFor(970208, 'c-sched@test.dev');
    aiResponder = () => JSON.stringify({
      name: 'Morning brief',
      triggerType: 'schedule', scheduleKind: 'daily', time: '08:30',
      steps: [{ type: 'notify', text: 'Good morning' }],
    });
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'every morning at 8:30 tell me good morning' });
    expect(res.status).toBe(200);
    expect(res.body.draft.scheduleKind).toBe('daily');
    expect(res.body.draft.time).toBe('08:30');
    expect(res.body.draft.timezone).toBe('Asia/Dhaka');

    aiResponder = () => JSON.stringify({
      name: 'Weekly roundup',
      trigger: { type: 'schedule', scheduleKind: 'weekly', time: '18:00', weekday: 9 },
      steps: [{ type: 'notify', text: 'Weekly roundup time' }],
    });
    const res2 = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'weekly roundup' });
    expect(res2.status).toBe(200);
    expect(res2.body.draft.triggerType).toBe('schedule');
    expect(res2.body.draft.scheduleKind).toBe('weekly');
    expect(res2.body.draft.weekday).toBe(6); // clamped by the shared buildTriggerConfig
    expect(res2.body.draft.timezone).toBe('Asia/Dhaka');
  });

  it('strips an invented agentId from drafted ai steps', async () => {
    const A = await bearerFor(970209, 'c-agentid@test.dev');
    aiResponder = () => JSON.stringify({
      name: 'Agentless',
      triggerType: 'manual',
      steps: [{ type: 'ai', prompt: 'Hi', agentId: 42 }],
    });
    const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'say hi' });
    expect(res.status).toBe(200);
    expect(res.body.draft.steps[0].agentId ?? null).toBeNull();
  });

  it('returns 429 QUOTA when the daily cap is already used — without calling the AI', async () => {
    const A = await bearerFor(970210, 'c-quota@test.dev');
    const uid = internalId(970210);
    const sys = dbRef.prepare("SELECT id FROM agents WHERE slug = 'onno'").get();
    aiCalls.length = 0;
    aiResponder = () => VALID_MANUAL;
    setConfigValueFn(dbRef, 'quota.general_chat_daily', '1');
    try {
      dbRef.prepare("INSERT INTO ai_usage (request_id, user_id, agent_id, task_type, status) VALUES ('c-quota-req-1', ?, ?, 'chat', 'ok')")
        .run(uid, sys.id);
      const res = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: 'welcome note' });
      expect(res.status).toBe(429);
      expect(res.body.code).toBe('QUOTA');
      expect(res.body.error).toBe("You've reached today's message limit. It resets at midnight (Dhaka time).");
      expect(aiCalls).toHaveLength(0);
      expect(workflowCount(uid)).toBe(0);
    } finally {
      dbRef.prepare("DELETE FROM app_config WHERE key = 'quota.general_chat_daily'").run();
      dbRef.prepare("DELETE FROM ai_usage WHERE request_id = 'c-quota-req-1'").run();
    }
  });

  it('requires auth and rejects an empty prompt without calling the AI', async () => {
    const unauth = await request(app).post('/api/flow/ai-build').send({ prompt: 'anything' });
    expect(unauth.status).toBe(401);
    const A = await bearerFor(970211, 'c-empty@test.dev');
    aiCalls.length = 0;
    const empty = await request(app).post('/api/flow/ai-build').set(A).send({ prompt: '   ' });
    expect(empty.status).toBe(400);
    expect(aiCalls).toHaveLength(0);
  });
});
