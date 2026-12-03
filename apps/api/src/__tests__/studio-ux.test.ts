import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runMultiStageGeneration, parseProjectPlan, planBatches, parseFileBatch, zipStore, STUDIO_MAX_PROMPT_CHARS, studioGenerationErrorMessage } from '../studioPro.js';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

const here = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');
const i18nJs = readFileSync(join(here, '../../public/miniapp/i18n.js'), 'utf8');

/* A long, realistic e-commerce brief (~9k chars) with a distinctive
 * requirement placed at the very END — if anything silently truncated
 * the prompt, the tail marker would never reach the pipeline. */
const TAIL = 'FINAL_REQUIREMENT_ZQ7: cash-on-delivery must be offered only inside Dhaka city.';
function longBrief(): string {
  const section = [
    'Build a complete online fashion store for a Dhaka clothing brand.',
    'Pages: home with hero and featured collections, shop page with category filters (men, women, kids), product detail with size selector and photo gallery, cart, checkout with address form, order success page, about page, contact page with a working form.',
    'Features: product search, wishlist saved in the browser, size guide table, discount banner, newsletter signup with validation, Bengali and English labels, dark green and gold brand colors, fully responsive design.',
    'Products: at least 12 sample products with names, prices in taka, and discount badges. Cart must calculate totals, delivery charge (60 taka inside Dhaka, 120 outside), and show a summary before ordering.',
    'Checkout: name, phone (Bangladeshi format validation), address, payment choice (cash on delivery or mobile banking note), and a clear order confirmation with an order number.',
  ].join('\n');
  let out = '';
  while (out.length < 8800) out += section + '\n';
  return out + '\n' + TAIL;
}

describe('multi-stage generation pipeline (fake AI completer)', () => {
  it('the FULL long prompt reaches the planner and every batch — nothing is truncated', async () => {
    const prompt = longBrief();
    expect(prompt.length).toBeGreaterThan(8800);
    const seen: string[] = [];
    const plan = { summary: 'Fashion store', files: [
      { path: 'index.html', purpose: 'home' }, { path: 'shop.html', purpose: 'shop' },
      { path: 'styles.css', purpose: 'css' }, { path: 'app.js', purpose: 'logic' },
    ], features: ['cart', 'checkout'] };
    const complete = async (sys: string, msg: string) => {
      seen.push(msg);
      if (sys.includes('planning stage')) return JSON.stringify(plan);
      const want = /Generate ONLY these files now, completely and functionally: (.+)$/m.exec(msg)?.[1] ?? '';
      const files = want.split(', ').map((path) => ({ path, content: path === 'index.html' ? '<html>home</html>' : '/* ' + path + ' */' }));
      return JSON.stringify({ files, summary: 'batch' });
    };
    const progress: string[] = [];
    const r = await runMultiStageGeneration(complete, prompt, { projectType: '🌐 Website', onProgress: (p) => progress.push(p.stage + ':' + p.doneFiles.length) });
    expect(r).not.toBeNull();
    expect(r!.missing).toEqual([]);
    expect(r!.files.map((f) => f.path).sort()).toEqual(['app.js', 'index.html', 'shop.html', 'styles.css']);
    expect(seen.length).toBeGreaterThanOrEqual(3); // planner + batches
    for (const m of seen) expect(m).toContain(TAIL); // the END of the prompt reached every stage
    expect(progress[0]).toBe('generating:0');
    expect(progress[progress.length - 1]).toBe('generating:4');
  });

  it('a file whose batch fails twice is reported missing — never silently skipped', async () => {
    const plan = { summary: 'S', files: [ { path: 'index.html', purpose: '' }, { path: 'app.js', purpose: '' }, { path: 'styles.css', purpose: '' } ], features: [] };
    const complete = async (sys: string, msg: string) => {
      if (sys.includes('planning stage')) return JSON.stringify(plan);
      if (msg.includes('app.js') && msg.includes('styles.css')) return 'not json at all';
      return JSON.stringify({ files: [{ path: 'index.html', content: '<html></html>' }], summary: '' });
    };
    const r = await runMultiStageGeneration(complete, 'a small site');
    expect(r).not.toBeNull();
    expect(r!.files.map((f) => f.path)).toEqual(['index.html']);
    expect(r!.missing.sort()).toEqual(['app.js', 'styles.css']);
  });

  it('plan parsing guarantees index.html and batches keep it first and alone', () => {
    const plan = parseProjectPlan(JSON.stringify({ summary: 'x', files: [{ path: 'a.html', purpose: '' }, { path: 'b.css', purpose: '' }], features: ['f'] }));
    expect(plan!.files[0].path).toBe('index.html');
    const batches = planBatches(plan!);
    expect(batches[0]).toEqual(['index.html']);
    expect(parseProjectPlan('garbage')).toBeNull();
  });

  it('batch parsing does not require index.html', () => {
    const files = parseFileBatch(JSON.stringify({ files: [{ path: 'styles.css', content: 'x' }] }));
    expect(files).toEqual([{ path: 'styles.css', content: 'x' }]);
    expect(parseFileBatch('nope')).toBeNull();
  });
});

describe('Studio HTTP limits — explicit, never silent', () => {
  let app: any;
  let uid = 0;
  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    const db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    const r = await request(app).post('/api/auth/telegram').send({ devUser: { id: 995001, first_name: 'S' } });
    uid = r.body.user.id;
  });
  it('a prompt over the limit is rejected with the exact limit — not cut', async () => {
    const res = await request(app).post('/api/studio/generate-pro').send({ devUser: { id: uid, first_name: 'S' }, prompt: 'x'.repeat(STUDIO_MAX_PROMPT_CHARS + 1) });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(String(STUDIO_MAX_PROMPT_CHARS));
    expect(res.body.error).toContain('nothing was cut');
    const res2 = await request(app).post('/api/studio/generate').send({ devUser: { id: uid, first_name: 'S' }, prompt: 'x'.repeat(STUDIO_MAX_PROMPT_CHARS + 1) });
    expect(res2.status).toBe(400);
  });

  it('a long prompt starts a tracked multi-stage job (202), visible only to its owner', async () => {
    const res = await request(app).post('/api/studio/generate-pro').send({ devUser: { id: uid, first_name: 'S' }, prompt: longBrief(), name: 'Fashion Store', kind: 'website', projectType: '🌐 Website' });
    expect(res.status).toBe(202);
    expect(res.body.mode).toBe('multi');
    expect(res.body.jobId).toBeTruthy();
    const other = await request(app).get('/api/studio/generate-pro/jobs/' + res.body.jobId).send({ devUser: { id: 995002, first_name: 'Other' } });
    expect(other.status).toBe(404);
    // No AI provider is configured in the test environment, so the job must
    // end FAILED with an honest error — never fake success.
    let status = '';
    for (let i = 0; i < 40 && status !== 'failed' && status !== 'done'; i++) {
      const jr = await request(app).get('/api/studio/generate-pro/jobs/' + res.body.jobId).send({ devUser: { id: uid, first_name: 'S' } });
      expect(jr.status).toBe(200);
      status = jr.body.job.status;
      if (status !== 'failed' && status !== 'done') await new Promise((r) => setTimeout(r, 500));
    }
    expect(status).toBe('failed');
  });

  it('ZIP import still works exactly as before', async () => {
    const zip = zipStore([{ path: 'index.html', content: '<html>imported</html>' }, { path: 'styles.css', content: 'body{}' }]);
    const res = await request(app).post('/api/studio/import').send({ devUser: { id: uid, first_name: 'S' }, name: 'Imported OK', zipBase64: zip.toString('base64') });
    expect(res.status).toBe(201);
    expect(res.body.files.sort()).toEqual(['index.html', 'styles.css']);
  });
});

describe('Studio creation UI (static contract)', () => {
  it('the name field is Project Name in English and Bengali — not Agent Name', () => {
    expect(i18nJs).toContain("projectName: 'Enter Project Name'");
    expect(i18nJs).toContain("projectName: 'প্রজেক্টের নাম দিন'");
    expect(appJs).toContain("t('projectName')");
    expect(appJs).toContain("placeholder=\"${t('projectNamePh')}\"");
  });
  it('the Idea Box is large, uncapped at 3000, auto-growing, with counter + full-screen + draft', () => {
    expect(appJs).toContain('id="studioPrompt" rows="8"');
    expect(appJs).not.toContain('maxlength="3000"');
    expect(appJs).toContain('id="studioCharCount"');
    expect(appJs).toContain('id="studioFsOverlay"');
    expect(appJs).toContain("localStorage.setItem(draftKey");
    expect(appJs).toContain("'onno-studio-draft:'");
    expect(appJs).toContain('autoGrow');
  });
  it('ZIP import is a separate, clearly-labelled option with its limits stated', () => {
    expect(appJs).toContain("t('zipImportTitle')");
    expect(appJs).toContain("t('zipImportNote')");
    expect(i18nJs).toContain('index.html');
  });
  it('project types offered: Website / Web App / Mobile App / Other', () => {
    for (const v of ['value="website"', 'value="webapp"', 'value="mobile"', 'value="other"']) expect(appJs).toContain(v);
  });
});

/* Regression: the dead Studio button (2026-12-02). studioView's template
 * used ${__flash} but the `const __flash` line had been placed inside
 * codeView() — evaluating the template threw a ReferenceError, the async
 * view rejected silently, and tapping the Studio card did NOTHING: no
 * page, no navigation, no error. These contracts pin the fix in place. */
describe('Studio navigation regression — the button must never die silently', () => {
  function fnBody(src: string, header: string): string {
    const start = src.indexOf(header);
    expect(start, header).toBeGreaterThan(-1);
    const rest = src.slice(start + header.length);
    const ends = ['\nasync function ', '\nfunction ']
      .map((m) => rest.indexOf(m)).filter((i) => i > -1);
    return header + rest.slice(0, ends.length ? Math.min(...ends) : undefined);
  }
  const studio = fnBody(appJs, 'async function studioView()');
  const code = fnBody(appJs, 'async function codeView()');
  const detail = fnBody(appJs, 'function detailView(id)');

  it('studioView declares __flash itself, before the template uses it', () => {
    const decl = studio.indexOf('const __flash = window.__studioFlash');
    const use = studio.indexOf('${__flash');
    expect(decl).toBeGreaterThan(-1);
    expect(use).toBeGreaterThan(decl);
  });
  it('codeView no longer carries (or eats) the studio flash', () => {
    expect(code).not.toContain('__flash');
    expect(code).not.toContain('__studioFlash');
  });
  it('a failed projects request shows a visible error — never a silent dead screen', () => {
    expect(studio).toContain('if (!r.ok)');
    // Via gatedFail: signed-in users get the visible error page;
    // signed-out visitors get the Login screen (Button Audit #2
    // dead-end fix) — both are visible, actionable outcomes.
    expect(studio).toContain("gatedFail(t('loadError'))");
    expect(appJs).toContain('return errorView(msg);');
    expect(studio).not.toContain('r.ok ? r.data.projects : []');
  });
  it('the generic section page shows the REAL status badge, not always Coming Soon', () => {
    expect(detail).toContain("s.status === 'live' ? t('badgeLive') : t('comingSoon')");
  });
  it('both Studio entry points route to studioView', () => {
    const routes = appJs.split("id === 'studio'").length - 1;
    // 2 routes to studioView (section cards + global search results)
    // + 1 navSections() replacement (Universal Workspace: nav surfaces
    // swap the Studio card for Onno AI Chat; studioView stays reachable
    // via the Website & App Builder tool and these routes).
    expect(routes).toBe(3);
    expect(appJs).toContain('studioView(); }');
    expect(appJs).toContain("s.id === 'studio' ? CHAT_SECTION : s");
  });
});

/* Prepared fix (branch fix/studio-generation-resilience): one failed AI
 * call must not kill a whole multi-stage generation, and a failed job
 * must say WHY and leave a diagnosable record. On 2026-12-02 a real
 * 3,599-char generation died with the generic message because the
 * planner/batch calls were unguarded and the job catch swallowed the
 * provider error entirely. */
describe('multi-stage resilience — a provider throw is a failed attempt, not a dead job', () => {
  it('a planner throw returns null (fallback engages) instead of rejecting', async () => {
    const complete = async () => { throw new Error('provider down'); };
    await expect(runMultiStageGeneration(complete, 'build me a shop')).resolves.toBeNull();
  });

  it('a batch that throws twice lands in missing; other batches still deliver', async () => {
    const plan = { summary: 'S', files: [ { path: 'index.html', purpose: '' }, { path: 'a.js', purpose: '' }, { path: 'b.css', purpose: '' } ], features: [] };
    const complete = async (sys: string, msg: string) => {
      if (sys.includes('planning stage')) return JSON.stringify(plan);
      if (msg.includes('a.js')) throw new Error('503 overloaded');
      return JSON.stringify({ files: [{ path: 'index.html', content: '<html></html>' }], summary: '' });
    };
    const r = await runMultiStageGeneration(complete, 'a small site');
    expect(r).not.toBeNull();
    expect(r!.files.map((f) => f.path)).toEqual(['index.html']);
    expect(r!.missing.sort()).toEqual(['a.js', 'b.css']);
  });

  it('error messages name the real cause; the generic string is the last resort', () => {
    expect(studioGenerationErrorMessage(new Error('You can have at most 20 Studio projects.'))).toContain('at most 20');
    expect(studioGenerationErrorMessage(Object.assign(new Error('x'), { kind: 'temporary_capacity' }))).toContain('temporarily unavailable');
    expect(studioGenerationErrorMessage(Object.assign(new Error('x'), { kind: 'quota_or_rate_limit' }))).toContain('quota');
    expect(studioGenerationErrorMessage(Object.assign(new Error('x'), { kind: 'key_problem' }))).toContain('not configured correctly');
    expect(studioGenerationErrorMessage(new Error('mystery'))).toBe('Generation failed just now. Please try again.');
  });
});

describe('failed generation jobs — honest error + a persisted record (HTTP)', () => {
  let app: any;
  let db: any;
  let uid = 0;
  beforeAll(async () => {
    const { openDb } = await import('../db.js');
    db = openDb(':memory:');
    const mod = await import('../app.js');
    app = mod.createApp(db);
    const { setChatProvider, GeminiError } = await import('../chatProvider.js');
    setChatProvider({ name: 'stub-503', isConfigured: () => true, complete: async () => { throw new GeminiError(503, 'model overloaded'); } });
    const r = await request(app).post('/api/auth/telegram').send({ devUser: { id: 995010, first_name: 'F' } });
    uid = r.body.user.id;
  });
  afterAll(async () => {
    const { setChatProvider, geminiProvider } = await import('../chatProvider.js');
    setChatProvider(geminiProvider);
  });

  it('a provider 503 ends the job FAILED with the real reason — and an ai_usage error row exists', async () => {
    const res = await request(app).post('/api/studio/generate-pro').send({ devUser: { id: uid, first_name: 'F' }, prompt: longBrief(), name: 'Resilience Probe', kind: 'website' });
    expect(res.status).toBe(202);
    let job: any = null;
    for (let i = 0; i < 40; i++) {
      const jr = await request(app).get('/api/studio/generate-pro/jobs/' + res.body.jobId).send({ devUser: { id: uid, first_name: 'F' } });
      expect(jr.status).toBe(200);
      job = jr.body.job;
      if (job.status === 'failed' || job.status === 'done') break;
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(job.status).toBe('failed');
    expect(job.error).toContain('temporarily unavailable');
    expect(job.error).not.toBe('Generation failed just now. Please try again.');
    // Fresh in-memory DB for this describe: any error row is this job's.
    const rows = db.prepare("SELECT status, routing_reason FROM ai_usage WHERE status = 'error'").all() as any[];
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows[0].routing_reason).toBe('studio_generate_pro_multi_error');
  });
});

describe('Studio job visibility in the client (owner report 2026-12-02)', () => {
  it('the view can watch a job and resumes it on entry — leaving never strands a running generation', () => {
    expect(appJs).toContain('const watchStudioJob = (jobId');
    expect(appJs).toContain('const showStudioJobFailed = (jobId');
    expect(appJs).toContain("apiGet('/api/studio/jobs')");
    expect(appJs).toContain("'/api/studio/jobs/' + jobId + '/retry'");
    expect(appJs).toContain("'/api/studio/jobs/' + jobId + '/cancel'");
    expect(appJs).toContain('id="studioJobBox"');
    expect(appJs).toContain('box.isConnected'); // the loop stops when the user leaves; the job itself keeps running server-side
    expect(i18nJs).toContain('genStillRunning');
  });
  it('the draft preserves the project type as well as prompt + name', () => {
    expect(appJs).toContain('kind: kindInput ? kindInput.value : undefined');
    expect(appJs).toContain('if (d.kind && kindInput) kindInput.value = d.kind');
  });
});
