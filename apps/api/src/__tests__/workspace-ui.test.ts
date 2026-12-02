/**
 * Advanced Workspace UI/UX upgrade (owner spec 2026-12-02):
 * Markdown renderer safety + features, Edit & retry, conversation
 * archive, per-conversation generation settings (temperature really
 * reaches the provider request), Saved Prompts, and the Web Search
 * toggle's honest not-configured path.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.ALLOW_DEV_AUTH = 'true';

let app: Express;
let db: any;
let seq = 990000;
let lastChatReq: any = null;

async function makeUser(email: string): Promise<{ token: string; id: number }> {
  const dev = { id: ++seq, username: 'u' + seq, first_name: 'U' + seq };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'test-pass-123' });
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'test-pass-123' });
  const row = db.prepare('SELECT user_id FROM accounts WHERE email = ?').get(email) as { user_id: number };
  return { token: login.body.token as string, id: row.user_id };
}

beforeAll(async () => {
  const { openDb, setConfigValue } = await import('../db.js');
  const { createApp } = await import('../app.js');
  const { setChatProvider } = await import('../chatProvider.js');
  db = openDb(':memory:');
  app = createApp(db);
  setConfigValue(db, 'rate.chat_per_min_user', '1000');
  setConfigValue(db, 'rate.chat_per_min_ip', '5000');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => { lastChatReq = req; return 'reply: ' + req.message; },
    streamComplete: async (req: any, cb: any) => { lastChatReq = req; cb.onDelta('reply: ' + req.message); return 'reply: ' + req.message; },
  } as any);
});

/* ---------- Markdown renderer (pure, loaded like the other ops) ---------- */
function loadMd() {
  const src = readFileSync(join(process.cwd(), 'public/miniapp/md.js'), 'utf8');
  const w: any = {};
  new Function('window', src)(w);
  return w.ONNO_MD;
}

describe('Markdown renderer (§5)', () => {
  it('renders headings, lists, tables, bold and links', () => {
    const md = loadMd();
    const { html } = md.render('# Title\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n**bold** and [x](https://example.com)');
    expect(html).toContain('md-h');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<td>1</td>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('href="https://example.com"');
  });

  it('code fences become highlighted blocks with Copy/Download and raw code in the registry', () => {
    const md = loadMd();
    const { html, codeBlocks } = md.render('```js\nconst x = 1; // hi\n```');
    expect(html).toContain('md-code');
    expect(html).toContain('data-code-copy');
    expect(html).toContain('data-code-dl');
    expect(html).toContain('tk-k'); // keyword span
    expect(codeBlocks.join('\n')).toContain('const x = 1; // hi');
  });

  it('XSS: raw HTML and javascript: links never survive', () => {
    const md = loadMd();
    const { html } = md.render('<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('href="javascript');
    expect(html).not.toContain('<img src=x'); // no real tag is ever emitted
    expect(html).toContain('&lt;script&gt;'); // present only as inert text
  });
});

describe('conversation settings, archive, edit & retry, prompts (§5/§7/§8)', () => {
  it('settings validate + persist; temperature reaches the provider request', async () => {
    const u = await makeUser('ws1@test.dev');
    const conv = await request(app).post('/api/chat/conversations').set('Authorization', `Bearer ${u.token}`).send({});
    const cid = conv.body.conversation.id;
    const bad = await request(app).put(`/api/chat/conversations/${cid}/settings`).set('Authorization', `Bearer ${u.token}`).send({ temperature: 5 });
    expect(bad.status).toBe(400);
    const ok = await request(app).put(`/api/chat/conversations/${cid}/settings`).set('Authorization', `Bearer ${u.token}`)
      .send({ temperature: 0.2, maxTokens: 1024, systemInstruction: 'Be terse.' });
    expect(ok.status).toBe(200);
    expect(ok.body.conversation.temperature).toBe(0.2);
    expect(ok.body.conversation.systemInstruction).toBe('Be terse.');
    lastChatReq = null;
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set('Authorization', `Bearer ${u.token}`)
      .send({ message: 'hello settings', clientMessageId: 'ws-set-' + Date.now() });
    expect(send.status).toBe(200);
    expect(lastChatReq.temperature).toBe(0.2);
    expect(lastChatReq.maxOutputTokens).toBe(1024);
    expect(lastChatReq.systemPrompt).toContain('Be terse.');
  });

  it('archive toggles and is reflected in the conversation list', async () => {
    const u = await makeUser('ws2@test.dev');
    const conv = await request(app).post('/api/chat/conversations').set('Authorization', `Bearer ${u.token}`).send({});
    const cid = conv.body.conversation.id;
    const arc = await request(app).put(`/api/chat/conversations/${cid}/archive`).set('Authorization', `Bearer ${u.token}`).send({ archived: true });
    expect(arc.body.conversation.archived).toBe(true);
    const list = await request(app).get('/api/chat/conversations').set('Authorization', `Bearer ${u.token}`);
    expect(list.body.conversations.find((c: any) => c.id === cid).archived).toBe(true);
  });

  it('edit & retry deletes the message and everything after it — owner only', async () => {
    const u = await makeUser('ws3@test.dev');
    const other = await makeUser('ws3b@test.dev');
    const conv = await request(app).post('/api/chat/conversations').set('Authorization', `Bearer ${u.token}`).send({});
    const cid = conv.body.conversation.id;
    await request(app).post(`/api/chat/conversations/${cid}/messages`).set('Authorization', `Bearer ${u.token}`)
      .send({ message: 'first question', clientMessageId: 'ws-e1-' + Date.now() });
    await request(app).post(`/api/chat/conversations/${cid}/messages`).set('Authorization', `Bearer ${u.token}`)
      .send({ message: 'second question', clientMessageId: 'ws-e2-' + Date.now() });
    const msgs = await request(app).get(`/api/chat/conversations/${cid}/messages`).set('Authorization', `Bearer ${u.token}`);
    expect(msgs.body.messages.length).toBe(4);
    const firstUser = msgs.body.messages.find((m: any) => m.role === 'user');
    const cross = await request(app).delete(`/api/chat/conversations/${cid}/messages-from/${firstUser.id}`).set('Authorization', `Bearer ${other.token}`);
    expect(cross.status).toBe(404);
    const del = await request(app).delete(`/api/chat/conversations/${cid}/messages-from/${firstUser.id}`).set('Authorization', `Bearer ${u.token}`);
    expect(del.body.removed).toBe(4);
    const after = await request(app).get(`/api/chat/conversations/${cid}/messages`).set('Authorization', `Bearer ${u.token}`);
    expect(after.body.messages.length).toBe(0);
  });

  it('agent conversations expose the same messages-from route (not shadowed, auth + 404s)', async () => {
    const u = await makeUser('ws6@test.dev');
    const unauth = await request(app).delete('/api/agents/999999/conversations/1/messages-from/1');
    expect(unauth.status).toBe(401);
    const missing = await request(app).delete('/api/agents/999999/conversations/1/messages-from/1').set('Authorization', `Bearer ${u.token}`);
    expect(missing.status).toBe(404);
  });

  it('saved prompts: create, list, delete — isolated per user', async () => {
    const u = await makeUser('ws4@test.dev');
    const other = await makeUser('ws4b@test.dev');
    const c = await request(app).post('/api/me/prompts').set('Authorization', `Bearer ${u.token}`).send({ title: 'Email', text: 'Write a polite email about…' });
    expect(c.status).toBe(201);
    const list = await request(app).get('/api/me/prompts').set('Authorization', `Bearer ${u.token}`);
    expect(list.body.prompts.length).toBe(1);
    const listOther = await request(app).get('/api/me/prompts').set('Authorization', `Bearer ${other.token}`);
    expect(listOther.body.prompts.length).toBe(0);
    const delCross = await request(app).delete(`/api/me/prompts/${c.body.prompt.id}`).set('Authorization', `Bearer ${other.token}`);
    expect(delCross.status).toBe(404);
    const del = await request(app).delete(`/api/me/prompts/${c.body.prompt.id}`).set('Authorization', `Bearer ${u.token}`);
    expect(del.status).toBe(200);
  });

  it('web search toggle: not configured -> 503 BEFORE any quota is consumed', async () => {
    const u = await makeUser('ws5@test.dev');
    const conv = await request(app).post('/api/chat/conversations').set('Authorization', `Bearer ${u.token}`).send({});
    const cid = conv.body.conversation.id;
    const before = db.prepare('SELECT COUNT(*) AS c FROM ai_usage WHERE user_id = ?').get(u.id) as { c: number };
    const r = await request(app).post(`/api/chat/conversations/${cid}/messages`).set('Authorization', `Bearer ${u.token}`)
      .send({ message: 'search this', clientMessageId: 'ws-w1-' + Date.now(), webSearch: true });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('WEB_SEARCH_NOT_CONFIGURED');
    const after = db.prepare('SELECT COUNT(*) AS c FROM ai_usage WHERE user_id = ?').get(u.id) as { c: number };
    expect(after.c).toBe(before.c);
  });
});
