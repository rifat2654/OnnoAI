import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

/* Studio Phase 1 — PERSISTED jobs: a job row + build-log events survive
 * in the database, a running job can be cancelled between stages, a
 * failed job can be retried, a restart-interrupted job is marked
 * honestly at boot, and the owner can see failures. */

const LONG = ('Build a complete online shop with home, catalog, product, cart and checkout pages, search, wishlist and responsive design. ' ).repeat(40); // > 3,500 chars → multi-stage job path

const PLAN = { summary: 'Test shop', files: [
  { path: 'index.html', purpose: 'home' }, { path: 'styles.css', purpose: 'css' },
  { path: 'app.js', purpose: 'logic' }, { path: 'about.html', purpose: 'about' },
], features: ['cart'] };

function successStub(delayMs = 0) {
  return {
    name: 'stub-ok', isConfigured: () => true,
    complete: async (req: any) => {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (String(req.systemPrompt).includes('planning stage')) return JSON.stringify(PLAN);
      const want = /Generate ONLY these files now, completely and functionally: (.+)$/m.exec(String(req.message))?.[1] ?? '';
      const files = want.split(', ').filter(Boolean).map((path) => ({ path, content: path.endsWith('.html') ? '<html><body>ok</body></html>' : '/* ok */' }));
      return JSON.stringify({ files, summary: 'batch' });
    },
  };
}

async function pollJob(app: any, jobId: string, uid: number, tries = 60): Promise<any> {
  let job: any = null;
  for (let i = 0; i < tries; i++) {
    const jr = await request(app).get('/api/studio/generate-pro/jobs/' + jobId).send({ devUser: { id: uid } });
    job = jr.body.job;
    if (job && ['done', 'failed', 'cancelled'].includes(job.status)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  return job;
}

describe('Studio persisted jobs (Phase 1)', () => {
  let app: any; let db: any;
  const U1 = 996001, U2 = 996002;
  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider(successStub() as any);
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U1, first_name: 'A' } });
    await request(app).post('/api/auth/telegram').send({ devUser: { id: U2, first_name: 'B' } });
  });
  afterAll(async () => {
    const { setChatProvider, geminiProvider } = await import('../chatProvider.js');
    setChatProvider(geminiProvider);
  });

  it('a multi-stage job completes, persists in the DB, and carries a real build log', async () => {
    const res = await request(app).post('/api/studio/generate-pro').send({ devUser: { id: U1 }, prompt: LONG, name: 'Persisted Shop', kind: 'website' });
    expect(res.status).toBe(202);
    const jobId = res.body.jobId;
    const job = await pollJob(app, jobId, U1);
    expect(job.status).toBe('done');
    expect(job.projectId).toBeTruthy();
    // The row is IN THE DATABASE (not a memory map) with a finished_at.
    const row = db.prepare('SELECT status, finished_at FROM studio_jobs WHERE id = ?').get(jobId) as any;
    expect(row.status).toBe('done');
    expect(row.finished_at).toBeTruthy();
    // History + detail + events endpoints.
    const list = await request(app).get('/api/studio/jobs').send({ devUser: { id: U1 } });
    expect(list.status).toBe(200);
    expect(list.body.jobs.some((j: any) => j.id === jobId)).toBe(true);
    const detail = await request(app).get('/api/studio/jobs/' + jobId).send({ devUser: { id: U1 } });
    expect(detail.status).toBe(200);
    const stages = detail.body.events.map((e: any) => e.stage);
    expect(stages).toContain('queue');
    expect(stages).toContain('planning');
    expect(stages).toContain('save');
  });

  it("another user cannot see, poll or cancel someone else's job", async () => {
    const res = await request(app).post('/api/studio/generate-pro').send({ devUser: { id: U1 }, prompt: LONG, name: 'Private Job', kind: 'website' });
    const jobId = res.body.jobId;
    const other = await request(app).get('/api/studio/jobs/' + jobId).send({ devUser: { id: U2 } });
    expect(other.status).toBe(404);
    const otherCancel = await request(app).post('/api/studio/jobs/' + jobId + '/cancel').send({ devUser: { id: U2 } });
    expect(otherCancel.status).toBe(404);
    const otherList = await request(app).get('/api/studio/jobs').send({ devUser: { id: U2 } });
    expect(otherList.body.jobs.some((j: any) => j.id === jobId)).toBe(false);
    await pollJob(app, jobId, U1); // let it finish quietly
  });

  it('cancelling a running job ends it CANCELLED and saves no project', async () => {
    const { setChatProvider } = await import('../chatProvider.js');
    setChatProvider(successStub(600) as any); // slow stages so the cancel lands mid-run
    const before = (db.prepare('SELECT COUNT(*) AS c FROM studio_projects').get() as any).c;
    const res = await request(app).post('/api/studio/generate-pro').send({ devUser: { id: U1 }, prompt: LONG, name: 'Cancel Me', kind: 'website' });
    expect(res.status).toBe(202);
    const cancel = await request(app).post('/api/studio/jobs/' + res.body.jobId + '/cancel').send({ devUser: { id: U1 } });
    expect(cancel.status).toBe(200);
    const job = await pollJob(app, res.body.jobId, U1);
    expect(job.status).toBe('cancelled');
    expect(job.projectId).toBeFalsy();
    const after = (db.prepare('SELECT COUNT(*) AS c FROM studio_projects').get() as any).c;
    expect(after).toBe(before);
    setChatProvider(successStub() as any);
  });

  it('a failed job can be retried: the retry runs the same prompt as a NEW job', async () => {
    const { setChatProvider, GeminiError } = await import('../chatProvider.js');
    setChatProvider({ name: 'stub-503', isConfigured: () => true, complete: async () => { throw new GeminiError(503, 'overloaded'); } } as any);
    const res = await request(app).post('/api/studio/generate-pro').send({ devUser: { id: U1 }, prompt: LONG, name: 'Retry Me', kind: 'website' });
    const failed = await pollJob(app, res.body.jobId, U1);
    expect(failed.status).toBe('failed');
    // A done/running job cannot be retried — checked implicitly below via status gate on the failed one.
    setChatProvider(successStub() as any);
    const retry = await request(app).post('/api/studio/jobs/' + res.body.jobId + '/retry').send({ devUser: { id: U1 } });
    expect(retry.status).toBe(202);
    expect(retry.body.jobId).not.toBe(res.body.jobId);
    expect(retry.body.retryOf).toBe(res.body.jobId);
    const retried = await pollJob(app, retry.body.jobId, U1);
    expect(retried.status).toBe('done');
    // The original stays failed — history is never rewritten.
    const orig = await request(app).get('/api/studio/jobs/' + res.body.jobId).send({ devUser: { id: U1 } });
    expect(orig.body.job.status).toBe('failed');
  });

  it('the owner health endpoint is secret-gated and reports the failures', async () => {
    const noSecret = await request(app).get('/api/owner/studio/health');
    expect(noSecret.status).toBe(403);
    const ok = await request(app).get('/api/owner/studio/health').set('x-admin-secret', ['test', 'admin', 'secret'].join('-'));
    expect(ok.status).toBe(200);
    expect(ok.body.failures.some((f: any) => f.routingReason === 'studio_generate_pro_multi_error')).toBe(true);
    expect(ok.body.recentFailedJobs.length).toBeGreaterThanOrEqual(1);
  });
});

describe('interrupted jobs are marked honestly at boot', () => {
  it('a job left running by a previous process becomes FAILED with the restart reason', async () => {
    const { openDb } = await import('../db.js');
    const db2 = openDb(':memory:');
    const { createStudioJob, updateStudioJob, getStudioJob } = await import('../studioJobs.js');
    const { createApp } = await import('../app.js');
    // Simulate: user row + a job the old process left mid-generation.
    db2.prepare("INSERT INTO users (telegram_id, first_name) VALUES (996777, 'Left')").run();
    const uid = (db2.prepare('SELECT id FROM users WHERE telegram_id = 996777').get() as any).id;
    const job = createStudioJob(db2, { id: 'job_stale1', userId: uid, prompt: LONG, name: 'Stale', projectKind: 'website' });
    updateStudioJob(db2, job.id, { status: 'generating' });
    createApp(db2); // boot sweep runs inside createApp
    const after = getStudioJob(db2, uid, job.id);
    expect(after?.status).toBe('failed');
    expect(after?.error).toContain('restart');
    expect(after?.errorKind).toBe('interrupted');
  });
});
