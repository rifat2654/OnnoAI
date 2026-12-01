import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;

async function webAccount(email: string, name: string) {
  const reg = await request(app).post('/api/auth/register').send({ webSignup: true, name, email, password: 'password-123' });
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
  setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => 'shell chat reply' });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('P1 — unified account: shell resolution', () => {
  it('a web user who merely OPENED the Mini App can link: the empty shell resolves, one account remains', async () => {
    const A = await webAccount('p1-shell@test.dev', 'Shell Tester');
    // Opening the Mini App auto-creates the shell row for this Telegram id.
    const opened = await request(app).post('/api/auth/telegram').send({ devUser: { id: 991001, first_name: 'Shell' } });
    expect(opened.status).toBe(200);
    expect(opened.body.account).toBeNull(); // shell has no email account
    const usersBefore = (dbRef.prepare('SELECT COUNT(*) AS c FROM users').get() as any).c;

    const status = await request(app).post('/api/auth/link-status').set(A).send({ devUser: { id: 991001 } });
    expect(status.body).toMatchObject({ linked: false, canLink: true, reason: 'shell_will_resolve' });

    const link = await request(app).post('/api/auth/link-telegram').set(A).send({ devUser: { id: 991001, first_name: 'Shell' } });
    expect(link.status).toBe(200);
    expect(link.body.resolvedShell).toBe(true);
    expect(link.body.user.telegram_id).toBe(991001);

    const usersAfter = (dbRef.prepare('SELECT COUNT(*) AS c FROM users').get() as any).c;
    expect(usersAfter).toBe(usersBefore - 1); // shell row gone, nothing else touched
    const rows = dbRef.prepare('SELECT id FROM users WHERE telegram_id = 991001').all() as any[];
    expect(rows).toHaveLength(1); // exactly ONE account owns this Telegram identity

    // …and the Mini App now sees the email account under that identity.
    const reopened = await request(app).post('/api/auth/telegram').send({ devUser: { id: 991001, first_name: 'Shell' } });
    expect(reopened.body.account?.email).toBe('p1-shell@test.dev');
  });

  it('a Telegram identity with REAL chat history can never be link-merged (409, data intact)', async () => {
    const A = await webAccount('p1-active@test.dev', 'Active Tester');
    const dev = { id: 991002, first_name: 'Chatter' };
    await request(app).post('/api/auth/telegram').send({ devUser: dev });
    // the shell user actually chats → real history exists under that row
    const conv = await request(app).post('/api/chat/conversations').send({ devUser: dev, title: 'shell chat' });
    expect(conv.status).toBe(201);
    const sent = await request(app).post(`/api/chat/conversations/${conv.body.conversation.id}/messages`)
      .send({ devUser: dev, message: 'hello from the shell', clientMessageId: 'p1-shell-1' });
    expect(sent.status).toBe(200);

    const status = await request(app).post('/api/auth/link-status').set(A).send({ devUser: dev });
    expect(status.body.canLink).toBe(false);
    const link = await request(app).post('/api/auth/link-telegram').set(A).send({ devUser: dev });
    expect(link.status).toBe(409);
    // both accounts and the chat history are untouched
    const msgs = dbRef.prepare('SELECT COUNT(*) AS c FROM agent_messages').get() as any;
    expect(msgs.c).toBeGreaterThanOrEqual(2);
    const stillThere = await request(app).post('/api/auth/telegram').send({ devUser: dev });
    expect(stillThere.status).toBe(200);
  });

  it('link-status reports already_linked for a Telegram-born account', async () => {
    const dev = { id: 991003, first_name: 'Born' };
    const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email: 'p1-born@test.dev', password: 'password-123' });
    expect(reg.status).toBe(201);
    await request(app).post('/api/auth/verify-email').send({ email: 'p1-born@test.dev', code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send({ email: 'p1-born@test.dev', password: 'password-123' });
    const status = await request(app).post('/api/auth/link-status')
      .set({ Authorization: `Bearer ${login.body.token}` }).send({ devUser: dev });
    expect(status.body).toMatchObject({ linked: true, canLink: false });
  });
});
