import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ADMIN_SECRET = 'test-admin-secret';

const tmp = mkdtempSync(join(tmpdir(), 'onno-backup-test-'));
const uploadsDir = join(tmp, 'uploads');
mkdirSync(join(uploadsDir, 'avatars'), { recursive: true });
writeFileSync(join(uploadsDir, 'avatars', 'proof.txt'), 'avatar-proof');
process.env.UPLOADS_DIR = uploadsDir;

let app: any;
let db: any;
const SECRET = { 'x-admin-secret': 'test-admin-secret' };

beforeAll(async () => {
  const { openDb, registerUser } = await import('../db.js');
  db = openDb(':memory:');
  registerUser(db, { telegramId: 424242, username: 'backupuser', firstName: 'Backup' });
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

describe('Owner backup download (manual only)', () => {
  it('rejects unauthenticated requests', async () => {
    expect((await request(app).get('/api/owner/backup')).status).toBe(403);
    expect((await request(app).get('/api/owner/backup').set({ 'x-admin-secret': 'wrong' })).status).toBe(403);
  });

  it('filename carries a date-time stamp', async () => {
    const { backupFilename } = await import('../backup.js');
    expect(backupFilename(new Date(2026, 11, 1, 9, 5))).toBe('onno-ai-backup-20261201-0905.tar.gz');
  });

  it('snapshotDatabase produces a valid, readable copy of the live DB', async () => {
    const { snapshotDatabase } = await import('../backup.js');
    const { DatabaseSync } = await import('node:sqlite');
    const dest = join(tmp, 'snap.db');
    snapshotDatabase(db, dest);
    const snap = new DatabaseSync(dest, { readOnly: true });
    const row = snap.prepare('SELECT username FROM users WHERE telegram_id = 424242').get() as any;
    expect(row?.username).toBe('backupuser');
    snap.close();
  });

  it('the endpoint returns ONE .tar.gz containing the DB snapshot + uploads', async () => {
    const r = await request(app).get('/api/owner/backup').set(SECRET)
      .buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/attachment; filename="onno-ai-backup-\d{8}-\d{4}\.tar\.gz"/);
    const buf = r.body as Buffer;
    expect(buf[0]).toBe(0x1f); // gzip magic
    expect(buf[1]).toBe(0x8b);
    const archive = join(tmp, 'dl.tar.gz');
    writeFileSync(archive, buf);
    const listing = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' });
    expect(listing).toContain('onno.db');
    expect(listing).toContain('uploads/avatars/proof.txt');
    // The archived DB is a real, consistent SQLite snapshot of the live data.
    execFileSync('tar', ['-xzf', archive, '-C', tmp, 'onno.db']);
    const { DatabaseSync } = await import('node:sqlite');
    const snap = new DatabaseSync(join(tmp, 'onno.db'), { readOnly: true });
    const row = snap.prepare('SELECT username FROM users WHERE telegram_id = 424242').get() as any;
    expect(row?.username).toBe('backupuser');
    snap.close();
    // The ADMIN_SECRET never leaks into the archive listing or headers.
    expect(listing).not.toContain('test-admin-secret');
    expect(JSON.stringify(r.headers)).not.toContain('test-admin-secret');
  });
});
