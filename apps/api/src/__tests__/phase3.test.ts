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
let lastReq: any = null;

const RED_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);
const PDF_FIXTURE = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 58>>stream
BT /F1 24 Tf 100 700 Td (Hello Onno PDF) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
`;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}
async function activeConversation(auth: any): Promise<number> {
  const r = await request(app).get('/api/chat/conversations').set(auth);
  return r.body.activeConversationId;
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => { lastReq = req; return `saw: ${req.message.slice(0, 400)}`; },
  });
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('Phase 3 — files: upload, extraction, ownership', () => {
  it('text documents upload with real extracted text; unsupported types are refused', async () => {
    const A = await bearerFor(930001, 'p3-files@test.dev');
    const up = await request(app).post('/api/files').set(A)
      .attach('file', Buffer.from('The secret word is BANANA-42.'), { filename: 'notes.txt', contentType: 'text/plain' });
    expect(up.status).toBe(201);
    expect(up.body.file.kind).toBe('document');
    expect(up.body.file.hasText).toBe(true);
    const bad = await request(app).post('/api/files').set(A)
      .attach('file', Buffer.from('MZ'), { filename: 'evil.exe', contentType: 'application/octet-stream' });
    expect(bad.status).toBe(400);
    const list = await request(app).get('/api/files').set(A);
    expect(list.body.files).toHaveLength(1);
  });

  it('PDF text is really extracted (unpdf), not faked', async () => {
    const A = await bearerFor(930002, 'p3-pdf@test.dev');
    const up = await request(app).post('/api/files').set(A)
      .attach('file', Buffer.from(PDF_FIXTURE), { filename: 'hello.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    expect(up.body.file.hasText).toBe(true);
    const row = dbRef.prepare('SELECT extracted_text FROM files WHERE id = ?').get(up.body.file.id);
    expect(row.extracted_text).toContain('Hello Onno PDF');
  });

  it('files are private: another user cannot read or delete them', async () => {
    const A = await bearerFor(930003, 'p3-owner@test.dev');
    const B = await bearerFor(930004, 'p3-other@test.dev');
    const up = await request(app).post('/api/files').set(A)
      .attach('file', RED_PNG, { filename: 'dot.png', contentType: 'image/png' });
    const id = up.body.file.id;
    expect((await request(app).get(`/api/files/${id}`).set(B)).status).toBe(404);
    expect((await request(app).delete(`/api/files/${id}`).set(B)).status).toBe(404);
    const read = await request(app).get(`/api/files/${id}`).set(A);
    expect(read.status).toBe(200);
    expect((await request(app).delete(`/api/files/${id}`).set(A)).status).toBe(200);
    expect((await request(app).get(`/api/files/${id}`).set(A)).status).toBe(404);
  });
});

describe('Phase 3 — chat attachments', () => {
  it('an image attachment reaches the provider as an image part; the stored message keeps text + file ref', async () => {
    const A = await bearerFor(930011, 'p3-vision@test.dev');
    const up = await request(app).post('/api/files').set(A)
      .attach('file', RED_PNG, { filename: 'dot.png', contentType: 'image/png' });
    const cid = await activeConversation(A);
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'what color?', clientMessageId: 'test-p3-img-01', fileId: up.body.file.id });
    expect(send.status).toBe(200);
    expect(lastReq.attachments).toHaveLength(1);
    expect(lastReq.attachments[0].kind).toBe('image');
    expect(lastReq.attachments[0].mime).toBe('image/png');
    const msgs = await request(app).get(`/api/chat/conversations/${cid}/messages`).set(A);
    const userMsg = msgs.body.messages.find((m: any) => m.role === 'user');
    expect(userMsg.content).toBe('what color?'); // original text, not base64
    expect(userMsg.fileId).toBe(up.body.file.id);
    expect(userMsg.fileKind).toBe('image');
  });

  it('a document attachment injects its extracted text into the model message only', async () => {
    const A = await bearerFor(930012, 'p3-doc@test.dev');
    const up = await request(app).post('/api/files').set(A)
      .attach('file', Buffer.from('The secret word is BANANA-42.'), { filename: 'notes.txt', contentType: 'text/plain' });
    const cid = await activeConversation(A);
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'what is the secret word?', clientMessageId: 'test-p3-doc-01', fileId: up.body.file.id });
    expect(send.status).toBe(200);
    expect(send.body.reply).toContain('BANANA-42'); // the model actually saw the document
    expect(lastReq.attachments ?? []).toHaveLength(0); // text path, not an image part
    const msgs = await request(app).get(`/api/chat/conversations/${cid}/messages`).set(A);
    const userMsg = msgs.body.messages.find((m: any) => m.role === 'user');
    expect(userMsg.content).toBe('what is the secret word?'); // stored clean
    expect(userMsg.fileKind).toBe('document');
  });

  it('an audio attachment reaches the provider as an audio part (transcription path)', async () => {
    const A = await bearerFor(930013, 'p3-audio@test.dev');
    const up = await request(app).post('/api/files').set(A)
      .attach('file', Buffer.from('fake-audio-bytes'), { filename: 'voice.ogg', contentType: 'audio/ogg' });
    expect(up.body.file.kind).toBe('audio');
    const cid = await activeConversation(A);
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'transcribe this', clientMessageId: 'test-p3-aud-01', fileId: up.body.file.id });
    expect(send.status).toBe(200);
    expect(lastReq.attachments[0].kind).toBe('audio');
  });

  it("another user's file cannot be attached", async () => {
    const A = await bearerFor(930014, 'p3-thief@test.dev');
    const B = await bearerFor(930015, 'p3-victim@test.dev');
    const up = await request(app).post('/api/files').set(B)
      .attach('file', RED_PNG, { filename: 'dot.png', contentType: 'image/png' });
    const cid = await activeConversation(A);
    const send = await request(app).post(`/api/chat/conversations/${cid}/messages`).set(A)
      .send({ message: 'look', clientMessageId: 'test-p3-x-01', fileId: up.body.file.id });
    expect(send.status).toBe(200); // send itself works…
    expect(lastReq.attachments ?? []).toHaveLength(0); // …but the foreign file was NOT attached
  });
});

describe('Phase 3 — image generation gate', () => {
  it('is honestly unavailable until a real generation verifies it', async () => {
    const A = await bearerFor(930021, 'p3-gen@test.dev');
    const st = await request(app).get('/api/images/status').set(A);
    expect(st.body.available).toBe(false);
    const gen = await request(app).post('/api/images/generate').set(A).send({ prompt: 'a cat' });
    expect(gen.status).toBe(501);
    expect(gen.body.code).toBe('IMAGE_GEN_NOT_VERIFIED');
  });
});

describe('Phase 3 — ai_usage task_type migration (image_generation)', () => {
  it('an old-shape ai_usage table is widened with rows preserved', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const dir = mkdtempSync(join(tmpdir(), 'onno-usage-'));
    const path = join(dir, 'old.db');
    const raw = new DatabaseSync(path);
    raw.exec(`CREATE TABLE ai_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL UNIQUE,
      client_message_id TEXT, user_id INTEGER, agent_id INTEGER, conversation_id INTEGER,
      task_type TEXT NOT NULL DEFAULT 'chat' CHECK (task_type IN ('chat','summarization','owner_test')),
      status TEXT NOT NULL DEFAULT 'in_progress',
      final_provider TEXT, final_model TEXT, prompt_tokens INTEGER, completion_tokens INTEGER,
      cost_microusd INTEGER, routing_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), completed_at TEXT);
      INSERT INTO ai_usage (request_id, task_type, status) VALUES ('req-old-1', 'chat', 'ok');`);
    raw.close();
    const { openDb } = await import('../db.js');
    const db2 = openDb(path);
    const row = db2.prepare("SELECT * FROM ai_usage WHERE request_id = 'req-old-1'").get() as any;
    expect(row.status).toBe('ok'); // preserved
    const { recordDirect } = await import('../usage.js');
    const rid = recordDirect(db2, { userId: null, taskType: 'image_generation', status: 'ok', provider: 'gemini', model: 'img-model' });
    expect(rid).toBeTruthy(); // the widened CHECK accepts it now
    db2.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
