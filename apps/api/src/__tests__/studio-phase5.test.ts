import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { diffLines, computeEditChanges, zipStore } from '../studioPro.js';
import { CONSOLE_BRIDGE } from '../preview.js';

process.env.ALLOW_DEV_AUTH = 'true';

/* Studio Phase 5 — diff helpers, editor drafts, AI Edit v2 proposals,
 * and the Visual Select bridge contract. */

describe('diff + change computation (unit)', () => {
  it('diffLines counts added/removed lines', () => {
    expect(diffLines('a\nb\nc', 'a\nb\nc')).toEqual({ added: 0, removed: 0 });
    expect(diffLines('a\nb\nc', 'a\nB\nc')).toEqual({ added: 1, removed: 1 });
    expect(diffLines('a\nb', 'a\nb\nc')).toEqual({ added: 1, removed: 0 });
    expect(diffLines('a\nb\nc', 'a')).toEqual({ added: 0, removed: 2 });
  });
  it('computeEditChanges classifies added / modified / deleted / unchanged', () => {
    const cur = [{ path: 'a.txt', content: 'one' }, { path: 'b.txt', content: 'two' }, { path: 'c.txt', content: 'three' }];
    const prop = [{ path: 'a.txt', content: 'one' }, { path: 'b.txt', content: 'TWO' }, { path: 'd.txt', content: 'four' }];
    const changes = computeEditChanges(cur, prop);
    const byPath = Object.fromEntries(changes.map((c) => [c.path, c.kind]));
    expect(byPath).toEqual({ 'a.txt': 'unchanged', 'b.txt': 'modified', 'c.txt': 'deleted', 'd.txt': 'added' });
  });
  it('the preview bridge carries the Visual Select protocol', () => {
    expect(CONSOLE_BRIDGE).toContain('__onnoSelect');
    expect(CONSOLE_BRIDGE).toContain('__onnoSelectMode');
  });
  it('client contract: vendored editor, drafts, propose/apply, visual select', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    const indexHtml = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
    expect(indexHtml).toContain('vendor/codemirror.js');
    expect(indexHtml).toContain('app.js?v=75');
    expect(appJs).toContain('CodeMirror.fromTextArea');
    expect(appJs).toContain("'/draft'");
    expect(appJs).toContain('data-draft-restore');
    expect(appJs).toContain('/ai-edit/propose');
    expect(appJs).toContain('/ai-edit/apply');
    expect(appJs).toContain('spDelConfirm');
    expect(appJs).toContain('__onnoSelectMode');
    expect(appJs).toContain('spSelPropose');
  });
});

describe('drafts + proposals (HTTP)', () => {
  let app: any;
  const U1 = 999101, U2 = 999102;
  let projectId = 0;
  const FILES = [
    { path: 'index.html', content: '<html><body>v1</body></html>' },
    { path: 'styles.css', content: 'body { color: black; }' },
    { path: 'app.js', content: 'console.log(1);' },
  ];

  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    const db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    const { setChatProvider } = await import('../chatProvider.js');
    // The "AI" proposes: index.html modified, styles.css DELETED (omitted), app.js unchanged.
    setChatProvider({ name: 'stub-edit', isConfigured: () => true, complete: async () => JSON.stringify({ summary: 'Dark theme', files: [
      { path: 'index.html', content: '<html><body>v2 dark</body></html>' },
      { path: 'app.js', content: 'console.log(1);' },
    ] }) } as any);
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U1, first_name: 'E' } });
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U2, first_name: 'F' } });
    const res = await request(app).post('/api/studio/import').send({ devUser: { id: U1 }, name: 'Edit Fixture', zipBase64: zipStore(FILES).toString('base64') });
    projectId = res.body.project.id;
  });
  afterAll(async () => {
    const { setChatProvider, geminiProvider } = await import('../chatProvider.js');
    setChatProvider(geminiProvider);
  });

  it('drafts autosave, clear when matching the save, and clear on a real save', async () => {
    const put = await request(app).put(`/api/studio/projects/${projectId}/draft`).send({ devUser: { id: U1 }, path: 'index.html', content: '<html>draft</html>' });
    expect(put.status).toBe(200);
    let drafts = await request(app).get(`/api/studio/projects/${projectId}/drafts`).send({ devUser: { id: U1 } });
    expect(drafts.body.drafts.map((d: any) => d.path)).toEqual(['index.html']);
    // A draft equal to the saved content is pointless — it clears itself.
    await request(app).put(`/api/studio/projects/${projectId}/draft`).send({ devUser: { id: U1 }, path: 'index.html', content: FILES[0].content });
    drafts = await request(app).get(`/api/studio/projects/${projectId}/drafts`).send({ devUser: { id: U1 } });
    expect(drafts.body.drafts).toEqual([]);
    // A real save clears covered drafts.
    await request(app).put(`/api/studio/projects/${projectId}/draft`).send({ devUser: { id: U1 }, path: 'app.js', content: 'console.log(2);' });
    const save = await request(app).put(`/api/studio/projects/${projectId}/files`).send({ devUser: { id: U1 }, label: 'edit', files: FILES });
    expect(save.status).toBe(200);
    drafts = await request(app).get(`/api/studio/projects/${projectId}/drafts`).send({ devUser: { id: U1 } });
    expect(drafts.body.drafts).toEqual([]);
    // Drafts only exist for real files, and only for the owner.
    const badPath = await request(app).put(`/api/studio/projects/${projectId}/draft`).send({ devUser: { id: U1 }, path: 'nope.txt', content: 'x' });
    expect(badPath.status).toBe(400);
    const other = await request(app).get(`/api/studio/projects/${projectId}/drafts`).send({ devUser: { id: U2 } });
    expect(other.status).toBe(404);
  });

  it('AI Edit v2: propose shows the deletion, apply refuses without confirm, then applies once', async () => {
    const prop = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/propose`).send({ devUser: { id: U1 }, instruction: 'Make it dark' });
    expect(prop.status).toBe(201);
    expect(prop.body.deletions).toEqual(['styles.css']);
    const kinds = Object.fromEntries(prop.body.changes.map((c: any) => [c.path, c.kind]));
    expect(kinds).toEqual({ 'app.js': 'unchanged', 'index.html': 'modified', 'styles.css': 'deleted' });
    // Nothing has changed yet — a proposal is not an edit.
    let files = await request(app).get(`/api/studio/projects/${projectId}/files`).send({ devUser: { id: U1 } });
    expect(files.body.files.map((f: any) => f.path)).toContain('styles.css');
    // Apply without deletion confirmation → refused, with the names.
    const noConfirm = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/apply`).send({ devUser: { id: U1 }, proposalId: prop.body.proposalId });
    expect(noConfirm.status).toBe(400);
    expect(noConfirm.body.error).toBe('DELETIONS_NOT_CONFIRMED');
    expect(noConfirm.body.deletions).toEqual(['styles.css']);
    // With confirmation → applied as a new version.
    const applied = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/apply`).send({ devUser: { id: U1 }, proposalId: prop.body.proposalId, confirmDeletions: true });
    expect(applied.status).toBe(200);
    files = await request(app).get(`/api/studio/projects/${projectId}/files`).send({ devUser: { id: U1 } });
    expect(files.body.files.map((f: any) => f.path)).not.toContain('styles.css');
    expect(files.body.files.find((f: any) => f.path === 'index.html').content).toContain('v2 dark');
    // A resolved proposal cannot be applied again.
    const again = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/apply`).send({ devUser: { id: U1 }, proposalId: prop.body.proposalId, confirmDeletions: true });
    expect(again.status).toBe(409);
  });

  it('reject leaves files untouched; other users cannot propose', async () => {
    const prop = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/propose`).send({ devUser: { id: U1 }, instruction: 'Make it dark again' });
    expect(prop.status).toBe(201);
    const rej = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/reject`).send({ devUser: { id: U1 }, proposalId: prop.body.proposalId });
    expect(rej.status).toBe(200);
    const files = await request(app).get(`/api/studio/projects/${projectId}/files`).send({ devUser: { id: U1 } });
    expect(files.body.files.find((f: any) => f.path === 'index.html').content).toContain('v2 dark');
    const other = await request(app).post(`/api/studio/projects/${projectId}/ai-edit/propose`).send({ devUser: { id: U2 }, instruction: 'hack' });
    expect(other.status).toBe(404);
  });
});
