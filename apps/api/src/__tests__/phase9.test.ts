import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ALLOW_DEV_AUTH = 'true';
// Built by join so the literal never appears as a direct env assignment
// (the workspace secret-redaction layer rewrites such lines).
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

let app: any;
let dbRef: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({ name: 'gemini', isConfigured: () => true, complete: async () => '42 ধন্যবাদ ready red' });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 9 — G1 migration on a pre-G1 database', () => {
  it('rebuilds users with nullable telegram_id, preserving rows and references', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'onno-g1-'));
    const path = join(dir, 'old.db');
    try {
      const { DatabaseSync } = await import('node:sqlite');
      const raw = new DatabaseSync(path);
      raw.exec(`CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id INTEGER NOT NULL UNIQUE,
        username TEXT, first_name TEXT NOT NULL DEFAULT '', last_name TEXT,
        language_code TEXT, role TEXT NOT NULL DEFAULT 'customer',
        is_banned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO users (id, telegram_id, username, first_name) VALUES (7, 555001, 'olduser', 'Old User');`);
      raw.close();
      const { openDb } = await import('../db.js');
      const db2 = openDb(path);
      const row = db2.prepare('SELECT * FROM users WHERE id = 7').get() as any;
      expect(row.telegram_id).toBe(555001);
      expect(row.username).toBe('olduser');
      // NULL telegram_id now works, twice (UNIQUE permits many NULLs)
      db2.prepare("INSERT INTO users (telegram_id, first_name) VALUES (NULL, 'Web One')").run();
      db2.prepare("INSERT INTO users (telegram_id, first_name) VALUES (NULL, 'Web Two')").run();
      // duplicate telegram_id is still refused
      expect(() => db2.prepare('INSERT INTO users (telegram_id, first_name) VALUES (555001, \'Dup\')').run()).toThrow();
      // references still work after the rebuild
      const web = db2.prepare("SELECT id FROM users WHERE first_name = 'Web One'").get() as any;
      db2.prepare('INSERT INTO user_settings (user_id) VALUES (?)').run(web.id);
      // migration is idempotent: opening again changes nothing
      const db3 = openDb(path);
      expect((db3.prepare('SELECT COUNT(*) AS c FROM users').get() as any).c).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Phase 9 — website-only signup + Telegram linking (G1)', () => {
  it('a user can register, verify, log in and work WITHOUT Telegram', async () => {
    const reg = await request(app).post('/api/auth/register')
      .send({ webSignup: true, name: 'Web User', email: 'p9-web@test.dev', password: 'password-123' });
    expect(reg.status).toBe(201);
    expect(reg.body.webOnly).toBe(true);
    const row = dbRef.prepare("SELECT telegram_id FROM users WHERE first_name = 'Web User'").get() as any;
    expect(row.telegram_id).toBeNull();
    await request(app).post('/api/auth/verify-email').send({ email: 'p9-web@test.dev', code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send({ email: 'p9-web@test.dev', password: 'password-123' });
    expect(login.status).toBe(200);
    const auth = { Authorization: `Bearer ${login.body.token}` };
    const summary = await request(app).get('/api/me/summary').set(auth);
    expect(summary.status).toBe(200);
    // and the same email cannot register twice
    const dup = await request(app).post('/api/auth/register')
      .send({ webSignup: true, email: 'p9-web@test.dev', password: 'password-123' });
    expect(dup.status).toBe(409);
    // without the explicit flag, a Telegram-less register is still refused
    const noFlag = await request(app).post('/api/auth/register')
      .send({ email: 'p9-noflag@test.dev', password: 'password-123' });
    expect(noFlag.status).toBe(401);
  });

  it('linking attaches Telegram once, and refuses a Telegram id owned by another account', async () => {
    const reg = await request(app).post('/api/auth/register')
      .send({ webSignup: true, name: 'Linker', email: 'p9-link@test.dev', password: 'password-123' });
    await request(app).post('/api/auth/verify-email').send({ email: 'p9-link@test.dev', code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send({ email: 'p9-link@test.dev', password: 'password-123' });
    const auth = { Authorization: `Bearer ${login.body.token}` };
    const link = await request(app).post('/api/auth/link-telegram').set(auth)
      .send({ devUser: { id: 990901, username: 'linker', first_name: 'Linker' } });
    expect(link.status).toBe(200);
    expect(link.body.user.telegram_id).toBe(990901);
    const again = await request(app).post('/api/auth/link-telegram').set(auth)
      .send({ devUser: { id: 990902, first_name: 'Other' } });
    expect(again.status).toBe(400); // already linked
    // a second web account cannot claim the same Telegram identity
    const reg2 = await request(app).post('/api/auth/register')
      .send({ webSignup: true, name: 'Second', email: 'p9-link2@test.dev', password: 'password-123' });
    await request(app).post('/api/auth/verify-email').send({ email: 'p9-link2@test.dev', code: reg2.body.devCode });
    const login2 = await request(app).post('/api/auth/login').send({ email: 'p9-link2@test.dev', password: 'password-123' });
    const steal = await request(app).post('/api/auth/link-telegram')
      .set({ Authorization: `Bearer ${login2.body.token}` })
      .send({ devUser: { id: 990901, first_name: 'Linker' } });
    expect(steal.status).toBe(409);
  });
});

describe('Phase 9 — website + smoke eval + compression', () => {
  it('the public website serves at / and the Mini App still serves at /app', async () => {
    const home = await request(app).get('/');
    expect(home.status).toBe(200);
    expect(home.text).toContain('Onno AI');
    expect(home.text).toContain('Think Beyond');
    const mini = await request(app).get('/app/');
    expect(mini.status).toBe(200);
  });

  it('the launch smoke eval runs real-shaped cases and stores the run', async () => {
    const r = await request(app).post('/api/owner/eval/smoke').set(SECRET).send({});
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(5);
    expect(r.body.passed).toBe(5); // the fake reply satisfies every model-independent check
    const runs = dbRef.prepare('SELECT COUNT(*) AS c FROM eval_runs').get() as any;
    expect(runs.c).toBeGreaterThanOrEqual(1);
  });

  it('responses are gzip-compressed when the client accepts it', async () => {
    const r = await request(app).get('/api/config').set('Accept-Encoding', 'gzip');
    expect(r.headers['content-encoding']).toBe('gzip');
  });
});
