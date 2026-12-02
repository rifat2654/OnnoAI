import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { zipStore } from '../studioPro.js';

process.env.ALLOW_DEV_AUTH = 'true';

const here = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');

describe('Studio workspace backend — rename + duplicate (Phase 3)', () => {
  let app: any;
  const U1 = 998001, U2 = 998002;
  let projectId = 0;

  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    const db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U1, first_name: 'W' } });
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U2, first_name: 'X' } });
    const zip = zipStore([
      { path: 'index.html', content: '<html><body>orig</body></html>' },
      { path: 'styles.css', content: 'body{}' },
    ]);
    const res = await request(app).post('/api/studio/import').send({ devUser: { id: U1 }, name: 'Original Shop', zipBase64: zip.toString('base64') });
    expect(res.status).toBe(201);
    projectId = res.body.project.id;
  });

  it('rename: owner renames, empty name is 400, another user gets 404', async () => {
    const ok = await request(app).put(`/api/studio/projects/${projectId}/rename`).send({ devUser: { id: U1 }, name: 'Renamed Shop' });
    expect(ok.status).toBe(200);
    expect(ok.body.project.name).toBe('Renamed Shop');
    const empty = await request(app).put(`/api/studio/projects/${projectId}/rename`).send({ devUser: { id: U1 }, name: '   ' });
    expect(empty.status).toBe(400);
    const other = await request(app).put(`/api/studio/projects/${projectId}/rename`).send({ devUser: { id: U2 }, name: 'Hijack' });
    expect(other.status).toBe(404);
    const check = await request(app).get(`/api/studio/projects/${projectId}`).send({ devUser: { id: U1 } });
    expect(check.body.project.name).toBe('Renamed Shop');
  });

  it('duplicate: a full copy with all files; the original is untouched; cross-user 404', async () => {
    const dup = await request(app).post(`/api/studio/projects/${projectId}/duplicate`).send({ devUser: { id: U1 } });
    expect(dup.status).toBe(201);
    expect(dup.body.project.name).toBe('Renamed Shop (copy)');
    const copyFiles = await request(app).get(`/api/studio/projects/${dup.body.projectId}/files`).send({ devUser: { id: U1 } });
    expect(copyFiles.body.files.map((f: any) => f.path).sort()).toEqual(['index.html', 'styles.css']);
    expect(copyFiles.body.files.find((f: any) => f.path === 'index.html').content).toContain('orig');
    const other = await request(app).post(`/api/studio/projects/${projectId}/duplicate`).send({ devUser: { id: U2 } });
    expect(other.status).toBe(404);
    const orig = await request(app).get(`/api/studio/projects/${projectId}`).send({ devUser: { id: U1 } });
    expect(orig.body.project.name).toBe('Renamed Shop');
  });
});

describe('Studio workspace UI (static contract)', () => {
  it('the workspace replaces the stacked panel: 3-pane grid, mobile tabs, tree, settings', () => {
    expect(appJs).toContain('async function studioWorkspace(projectId)');
    expect(appJs).toContain('ws-grid');
    expect(appJs).toContain('grid-template-columns:260px 1fr 1.25fr');
    expect(appJs).toContain('data-ws-tab');
    expect(appJs).toContain('spFileTree');
    expect(appJs).toContain('wsRename');
    expect(appJs).toContain('wsDuplicate');
    expect(appJs).toContain('wsDelete');
    expect(appJs).toContain('studioSearch');
    expect(appJs).not.toContain('studioPreviewBox');
    expect(appJs).not.toContain('studioProjectPanel(');
  });
});
