import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createServer, type Server } from 'node:http';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['stepb', 'test', 'admin', 'secret'].join('-');
process.env.VAULT_MASTER_KEY = Buffer.alloc(32, 7).toString('base64');

/* Mailer double: flow.ts imports { sendMail, mailerConfigured } from
 * mailer.js, so the whole file runs against this controlled double —
 * no real email is ever sent. codeEmail is provided because app.ts
 * imports it from the same module. */
const mailerState = vi.hoisted(() => ({
  configured: true,
  sendResult: true,
  calls: [] as Array<{ to: string; subject: string; text: string }>,
}));
vi.mock('../mailer.js', () => ({
  mailerConfigured: () => mailerState.configured,
  sendMail: async (to: string, subject: string, text: string) => {
    mailerState.calls.push({ to, subject, text });
    return mailerState.sendResult;
  },
  codeEmail: (kind: string, code: string) => ({ subject: `ONNO AI ${kind} code`, text: `Your code is ${code}` }),
  verifySmtp: async () => undefined,
}));

/* node:https double: delegates to the real implementation unless a
 * test installs `httpsState.fake` (used for the stalled-request
 * timeout test, where a real public TLS endpoint that stalls cannot
 * be stood up locally — the SSRF guard rightly forbids pointing the
 * transport at a local server). */
const httpsState = vi.hoisted(() => ({ fake: null as null | ((opts: any, cb: any) => any) }));
vi.mock('node:https', async (importOriginal) => {
  const orig: any = await importOriginal();
  return {
    ...orig,
    request: (opts: any, cb: any) => (httpsState.fake ? httpsState.fake(opts, cb) : orig.request(opts, cb)),
  };
});

let app: any;
let dbRef: any;
let flow: any;
let flowHttp: any;
let vault: any;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  return { Authorization: `Bearer ${login.body.token}` };
}
const uidOf = (telegramId: number): number =>
  (dbRef.prepare('SELECT id FROM users WHERE telegram_id = ?').get(telegramId) as { id: number }).id;

async function runWorkflow(userId: number, steps: any[], input = '') {
  const w = flow.createWorkflow(dbRef, userId, { name: 'StepB test', triggerType: 'manual', steps });
  const run = flow.createRun(dbRef, w, 'manual', input);
  return flow.executeWorkflowRun(dbRef, run.id);
}

/* A REAL local HTTP server. The engine-level HTTP tests reach it
 * through an injected transport double (setFlowHttpRequestForTests —
 * the flowHttp production transport is https-only and SSRF-guarded,
 * so it can never call 127.0.0.1 by design). The double plays the
 * role of "the network answered"; everything above it — engine,
 * interpolation, context, step logs — runs for real. The guard
 * itself is unit-tested below against the real implementation. */
let server: Server;
let serverPort = 0;
const localTransport = async (input: any) => {
  const u = new URL(input.url);
  const res = await fetch(`http://127.0.0.1:${serverPort}${u.pathname}${u.search}`, {
    method: input.method,
    headers: input.headers,
    body: input.body,
  });
  const text = await res.text();
  return { status: res.status, statusText: res.statusText, body: text.slice(0, 20_000), truncated: text.length > 20_000 };
};

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  flow = await import('../flow.js');
  flowHttp = await import('../flowHttp.js');
  vault = await import('../vault.js');

  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        method: req.method,
        path: req.url,
        body: Buffer.concat(chunks).toString('utf8'),
        xTest: req.headers['x-test'] ?? null,
      }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  serverPort = (server.address() as { port: number }).port;
});
afterAll(async () => {
  flow.setFlowHttpRequestForTests(null);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  delete process.env.VAULT_MASTER_KEY;
});
beforeEach(() => {
  mailerState.configured = true;
  mailerState.sendResult = true;
  mailerState.calls.length = 0;
  httpsState.fake = null;
});

/* ---------------- validateSteps ---------------- */

describe('Step B — validateSteps for email/http', () => {
  it('rejects an invalid literal email recipient', () => {
    const v = flow.validateSteps([{ type: 'email', to: 'not-an-email', subject: 'Hi', body: 'Body' }]);
    expect(v.error).toMatch(/not a valid email address/);
  });
  it('accepts a valid email step and a templated recipient (validated at runtime)', () => {
    expect(flow.validateSteps([{ type: 'email', to: 'owner@example.com', subject: 'Hi', body: 'B' }]).error).toBeUndefined();
    expect(flow.validateSteps([{ type: 'email', to: '{{input}}', subject: 'Hi', body: 'B' }]).error).toBeUndefined();
    expect(flow.validateSteps([{ type: 'email', subject: 'Hi', body: 'B' }]).error).toBeUndefined();
  });
  it('rejects an email step without a subject', () => {
    expect(flow.validateSteps([{ type: 'email', body: 'B' }]).error).toMatch(/subject/);
  });
  it('rejects http:// URLs, bad methods and bad URLs for the http step', () => {
    expect(flow.validateSteps([{ type: 'http', url: 'http://example.com/x' }]).error).toMatch(/https/);
    expect(flow.validateSteps([{ type: 'http', url: 'https://example.com/x', method: 'PATCH' }]).error).toMatch(/GET, POST, PUT or DELETE/);
    expect(flow.validateSteps([{ type: 'http', url: 'not a url' }]).error).toMatch(/not a valid URL/);
  });
  it('accepts a valid http step and drops host/content-length headers', () => {
    const v = flow.validateSteps([{
      type: 'http', method: 'post', url: 'https://api.example.com/do',
      headers: { 'x-api-key': 'k', Host: 'evil.example', 'Content-Length': '5' }, body: '{}',
    }]);
    expect(v.error).toBeUndefined();
    const step = v.steps![0] as any;
    expect(step.method).toBe('POST');
    expect(step.headers).toEqual({ 'x-api-key': 'k' });
  });
  it('the create route validates too: bad email step → 400, good steps → 201', async () => {
    const A = await bearerFor(972001, 'sb-route@test.dev');
    const bad = await request(app).post('/api/workflows').set(A).send({
      name: 'Bad', steps: [{ type: 'email', to: 'nope', subject: 's', body: 'b' }],
    });
    expect(bad.status).toBe(400);
    const good = await request(app).post('/api/workflows').set(A).send({
      name: 'Good', steps: [
        { type: 'email', to: 'owner@example.com', subject: 's', body: 'b' },
        { type: 'http', method: 'GET', url: 'https://api.example.com/x' },
      ],
    });
    expect(good.status).toBe(201);
    expect(good.body.workflow.steps.map((s: any) => s.type)).toEqual(['email', 'http']);
  });
});

/* ---------------- email step ---------------- */

describe('Step B — email step execution', () => {
  it('sends via the mailer with interpolation and logs the step', async () => {
    const A = await bearerFor(972002, 'sb-mail@test.dev');
    expect(A).toBeTruthy();
    mailerState.calls.length = 0; // registration itself mails a code via sendMail — ignore that call
    const uid = uidOf(972002);
    const run = await runWorkflow(uid, [
      { type: 'email', to: 'friend@example.com', subject: 'Report for {{input}}', body: 'Hello {{input}}, your report is ready.' },
    ], 'Rifat');
    expect(run.status).toBe('done');
    expect(mailerState.calls).toHaveLength(1);
    expect(mailerState.calls[0]).toEqual({ to: 'friend@example.com', subject: 'Report for Rifat', text: 'Hello Rifat, your report is ready.' });
    const steps = flow.listRunSteps(dbRef, uid, run.id);
    expect(steps).toHaveLength(1);
    expect(steps[0].step_type).toBe('email');
    expect(steps[0].status).toBe('done');
    expect(steps[0].output).toContain('Email sent to friend@example.com');
    const ctx = JSON.parse(run.context_json);
    expect(ctx.steps[0]).toContain('Email sent to friend@example.com');
  });

  it('falls back to the workflow owner’s account email when no recipient is set', async () => {
    await bearerFor(972003, 'sb-fallback@test.dev');
    mailerState.calls.length = 0; // ignore the registration code email (same address, would mask the assertion)
    const uid = uidOf(972003);
    const run = await runWorkflow(uid, [{ type: 'email', subject: 'Hi', body: 'Body' }]);
    expect(run.status).toBe('done');
    expect(mailerState.calls).toHaveLength(1);
    expect(mailerState.calls[0].to).toBe('sb-fallback@test.dev');
  });

  it('fails honestly when email is not configured on the server', async () => {
    await bearerFor(972004, 'sb-noconfig@test.dev');
    mailerState.calls.length = 0; // ignore the registration code email
    const uid = uidOf(972004);
    mailerState.configured = false;
    const run = await runWorkflow(uid, [{ type: 'email', to: 'a@b.co', subject: 'Hi', body: 'Body' }]);
    expect(run.status).toBe('error');
    expect(run.error).toMatch(/not configured/);
    expect(mailerState.calls).toHaveLength(0); // nothing was even attempted as a fake send
    const steps = flow.listRunSteps(dbRef, uid, run.id);
    expect(steps[0].status).toBe('error');
    expect(steps[0].error).toMatch(/not configured/);
  });

  it('fails honestly when the mail service rejects the send', async () => {
    await bearerFor(972005, 'sb-reject@test.dev');
    const uid = uidOf(972005);
    mailerState.sendResult = false;
    const run = await runWorkflow(uid, [{ type: 'email', to: 'a@b.co', subject: 'Hi', body: 'Body' }]);
    expect(run.status).toBe('error');
    expect(run.error).toMatch(/could not be sent/);
  });

  it('fails honestly when there is no recipient anywhere (user without an account email)', async () => {
    const info = dbRef.prepare("INSERT INTO users (telegram_id, first_name) VALUES (972006, 'NoMail')").run();
    const uid = Number(info.lastInsertRowid);
    const run = await runWorkflow(uid, [{ type: 'email', subject: 'Hi', body: 'Body' }]);
    expect(run.status).toBe('error');
    expect(run.error).toMatch(/no recipient/);
    expect(mailerState.calls).toHaveLength(0);
  });

  it('fails when a templated recipient interpolates to an invalid address', async () => {
    await bearerFor(972007, 'sb-badtempl@test.dev');
    mailerState.calls.length = 0; // ignore the registration code email
    const uid = uidOf(972007);
    const run = await runWorkflow(uid, [{ type: 'email', to: '{{input}}', subject: 'Hi', body: 'Body' }], 'not-an-email');
    expect(run.status).toBe('error');
    expect(run.error).toMatch(/not a valid email address/);
    expect(mailerState.calls).toHaveLength(0);
  });
});

/* ---------------- http step (engine level) ---------------- */

describe('Step B — http step execution (local test server)', () => {
  beforeAll(() => { flow.setFlowHttpRequestForTests(localTransport as any); });
  afterAll(() => { flow.setFlowHttpRequestForTests(null); });

  it('GET succeeds against the local server; status + body land in context and the step log', async () => {
    await bearerFor(972010, 'sb-http@test.dev');
    const uid = uidOf(972010);
    const run = await runWorkflow(uid, [
      { type: 'http', method: 'GET', url: 'https://api.example.test/echo?x=1' },
      { type: 'notify', text: 'done' },
    ]);
    expect(run.status).toBe('done');
    const ctx = JSON.parse(run.context_json);
    expect(ctx.steps[0]).toContain('HTTP 200');
    expect(ctx.steps[0]).toContain('"method":"GET"');
    expect(ctx.steps[0]).toContain('"path":"/echo?x=1"');
    const steps = flow.listRunSteps(dbRef, uid, run.id);
    const httpLog = steps.find((s: any) => s.step_type === 'http');
    expect(httpLog.status).toBe('done');
    expect(httpLog.output).toContain('HTTP 200');
  });

  it('POST interpolates body and headers from the run input', async () => {
    await bearerFor(972011, 'sb-httppost@test.dev');
    const uid = uidOf(972011);
    const run = await runWorkflow(uid, [
      { type: 'http', method: 'POST', url: 'https://api.example.test/submit', headers: { 'x-test': 'tok-{{input}}' }, body: '{"q":"{{input}}"}' },
    ], 'hello-42');
    expect(run.status).toBe('done');
    const ctx = JSON.parse(run.context_json);
    expect(ctx.steps[0]).toContain('"body":"{\\"q\\":\\"hello-42\\"}"');
    expect(ctx.steps[0]).toContain('"xTest":"tok-hello-42"');
  });

  it('a blocked URL error from the transport fails the step and the run', async () => {
    await bearerFor(972012, 'sb-httpblock@test.dev');
    const uid = uidOf(972012);
    flow.setFlowHttpRequestForTests(async () => { throw new flowHttp.FlowHttpBlockedError('HTTP step blocked: test double'); });
    try {
      const run = await runWorkflow(uid, [{ type: 'http', method: 'GET', url: 'https://api.example.test/x' }]);
      expect(run.status).toBe('error');
      expect(run.error).toMatch(/blocked/);
      const steps = flow.listRunSteps(dbRef, uid, run.id);
      expect(steps[0].status).toBe('error');
      expect(steps[0].error).toMatch(/blocked/);
    } finally {
      flow.setFlowHttpRequestForTests(localTransport as any);
    }
  });
});

/* ---------------- SSRF guard (real implementation) ---------------- */

describe('Step B — SSRF guard (flowHttp, real code)', () => {
  it('isBlockedIp covers the private / loopback / reserved ranges, v4 and v6', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '198.18.0.5', '203.0.113.9', '224.0.0.1',
      '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', 'ff02::1', '2001:db8::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '64:ff9b::a9fe:a9fe', '2001:0000::1']) {
      expect(flowHttp.isBlockedIp(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8']) {
      expect(flowHttp.isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('blocks non-https schemes, credential URLs and IP-literal private hosts before any connection', async () => {
    await expect(flowHttp.assertFlowUrlAllowed('http://example.com/')).rejects.toThrow(/only https/);
    await expect(flowHttp.assertFlowUrlAllowed('https://user:pass@example.com/')).rejects.toThrow(/embedded credentials/);
    await expect(flowHttp.assertFlowUrlAllowed('https://127.0.0.1/admin')).rejects.toThrow(/blocked/);
    await expect(flowHttp.assertFlowUrlAllowed('https://10.0.0.5/')).rejects.toThrow(/blocked/);
    await expect(flowHttp.assertFlowUrlAllowed('https://169.254.169.254/latest/meta-data')).rejects.toThrow(/blocked/);
    await expect(flowHttp.assertFlowUrlAllowed('https://[::1]/')).rejects.toThrow(/blocked/);
    await expect(flowHttp.assertFlowUrlAllowed('https://[fd00::1]/')).rejects.toThrow(/blocked/);
    // A public IPv6 literal is checked directly (no DNS) and allowed:
    const v6 = await flowHttp.assertFlowUrlAllowed('https://[2606:4700:4700::1111]/dns-query');
    expect(v6.host).toBe('2606:4700:4700::1111');
    expect(v6.addresses).toEqual([{ address: '2606:4700:4700::1111', family: 6 }]);
    // The full request path blocks before connecting, too:
    await expect(flowHttp.flowHttpRequest({ method: 'GET', url: 'https://127.0.0.1:9/x' })).rejects.toThrow(/blocked/);
  });

  it('blocks a public hostname whose DNS answer is a private address (rebinding defence)', async () => {
    const evilLookup = async () => [{ address: '10.0.0.5', family: 4 }];
    await expect(flowHttp.assertFlowUrlAllowed('https://internal.example.com/', evilLookup)).rejects.toThrow(/blocked/);
    const mixedLookup = async () => [{ address: '93.184.216.34', family: 4 }, { address: '192.168.0.1', family: 4 }];
    await expect(flowHttp.assertFlowUrlAllowed('https://mixed.example.com/', mixedLookup)).rejects.toThrow(/blocked/);
    const goodLookup = async () => [{ address: '93.184.216.34', family: 4 }];
    const ok = await flowHttp.assertFlowUrlAllowed('https://example.com/path', goodLookup);
    expect(ok.addresses).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });

  it('caps the response body at 20,000 chars and reports truncation honestly', async () => {
    const big = await flowHttp.readFlowHttpBody(Readable.from([Buffer.alloc(50_000, 'x'), Buffer.alloc(50_000, 'y')]));
    expect(big.body.length).toBe(20_000);
    expect(big.truncated).toBe(true);
    const small = await flowHttp.readFlowHttpBody(Readable.from([Buffer.from('hello world')]));
    expect(small.body).toBe('hello world');
    expect(small.truncated).toBe(false);
  });

  it('pins the connection to the validated address and times a stalled request out at 10s', async () => {
    let seenOptions: any;
    httpsState.fake = (opts: any, cb: any) => {
      seenOptions = opts;
      const req: any = new EventEmitter();
      req.write = () => true;
      req.destroy = (err: any) => { if (err) req.emit('error', err); };
      req.end = () => {
        const res: any = new Readable({ read() { /* never yields */ } });
        res.statusCode = 200; res.statusMessage = 'OK'; res.headers = {};
        cb(res);
        setImmediate(() => req.emit('timeout'));
      };
      return req;
    };
    try {
      await expect(flowHttp.flowHttpRequest(
        { method: 'GET', url: 'https://example.com/slow' },
        { lookupFn: async () => [{ address: '93.184.216.34', family: 4 }] },
      )).rejects.toThrow(/timed out after 10000 ms/);
      expect(seenOptions.timeout).toBe(10_000);
      expect(seenOptions.hostname).toBe('example.com');
      // The pinning lookup answers ONLY the validated address:
      const single = await new Promise<any>((resolve) => seenOptions.lookup('anything.example', {}, (e: any, addr: string, fam: number) => resolve({ addr, fam })));
      expect(single).toEqual({ addr: '93.184.216.34', fam: 4 });
      const all = await new Promise<any>((resolve) => seenOptions.lookup('anything.example', { all: true }, (e: any, addrs: any) => resolve(addrs)));
      expect(all).toEqual([{ address: '93.184.216.34', family: 4 }]);
    } finally {
      httpsState.fake = null;
    }
  });

  it('a full request through the real guard + reader returns status and body (socket doubled)', async () => {
    httpsState.fake = (opts: any, cb: any) => {
      const req: any = new EventEmitter();
      req.write = () => true;
      req.destroy = (err: any) => { if (err) req.emit('error', err); };
      req.end = () => {
        const res: any = Readable.from([Buffer.from('{"ok":true}')]);
        res.statusCode = 201; res.statusMessage = 'Created'; res.headers = {};
        cb(res);
      };
      return req;
    };
    try {
      const r = await flowHttp.flowHttpRequest(
        { method: 'POST', url: 'https://api.example.com/things', body: '{"a":1}' },
        { lookupFn: async () => [{ address: '93.184.216.34', family: 4 }] },
      );
      expect(r).toEqual({ status: 201, statusText: 'Created', body: '{"ok":true}', truncated: false });
    } finally {
      httpsState.fake = null;
    }
  });
});

/* ---------------- integrations directory ---------------- */

describe('Step B — GET /api/flow/integrations', () => {
  it('requires sign-in', async () => {
    const r = await request(app).get('/api/flow/integrations');
    expect(r.status).toBe(401);
  });

  it('a user with nothing connected sees honest states', async () => {
    const A = await bearerFor(972020, 'sb-int-empty@test.dev');
    const r = await request(app).get('/api/flow/integrations').set(A);
    expect(r.status).toBe(200);
    expect(r.body.vaultConfigured).toBe(true);
    const byId = Object.fromEntries(r.body.integrations.map((i: any) => [i.id, i]));
    expect(byId.email.connected).toBe(true); // mailer double reports configured
    expect(byId.email.flowUsable).toBe(true);
    expect(byId.http.connected).toBe(true);
    for (const id of ['woocommerce', 'meta', 'shopify', 'tiktok', 'whatsapp']) {
      expect(byId[id].connected, id).toBe(false);
      expect(byId[id].connections).toEqual([]);
    }
    expect(byId.whatsapp.flowUsable).toBe(false); // credential state only — no Flow step can send WhatsApp yet
    expect(byId.woocommerce.flowUsable).toBe(true); // via the existing lookup tool steps
  });

  it('reflects the mailer state honestly when email is not configured', async () => {
    const A = await bearerFor(972021, 'sb-int-nomail@test.dev');
    mailerState.configured = false;
    const r = await request(app).get('/api/flow/integrations').set(A);
    const email = r.body.integrations.find((i: any) => i.id === 'email');
    expect(email.connected).toBe(false);
    expect(email.detail).toMatch(/not configured/);
  });

  it('a vault-saved connector shows as connected with metadata only — and never leaks the secret', async () => {
    const A = await bearerFor(972022, 'sb-int-woo@test.dev');
    const uid = uidOf(972022);
    vault.storeCredential(dbRef, uid, 'woocommerce', 'My Store', {
      storeUrl: 'https://shop.example.com', consumerKey: 'ck_live_aaaa', consumerSecret: 'cs_live_9999',
    });
    const r = await request(app).get('/api/flow/integrations').set(A);
    expect(r.status).toBe(200);
    const woo = r.body.integrations.find((i: any) => i.id === 'woocommerce');
    expect(woo.connected).toBe(true);
    expect(woo.connections).toHaveLength(1);
    expect(woo.connections[0].label).toBe('My Store');
    expect(woo.connections[0].secretHint).toBe('…9999');
    const raw = JSON.stringify(r.body);
    expect(raw).not.toContain('cs_live_9999');
    expect(raw).not.toContain('ck_live_aaaa');
  });

  it('cross-user isolation: another user does not see the connection', async () => {
    const B = await bearerFor(972023, 'sb-int-other@test.dev');
    const r = await request(app).get('/api/flow/integrations').set(B);
    const woo = r.body.integrations.find((i: any) => i.id === 'woocommerce');
    expect(woo.connected).toBe(false);
    expect(woo.connections).toEqual([]);
  });
});
