import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['stepe', 'test', 'secret'].join('-');

// The canvas model is a plain browser script (public/miniapp/
// flowCanvas.js) — evaluate it in a sandbox the way i18n.test.ts
// loads i18n.js, so the suite tests the exact file the Mini App
// ships, not a copy.
const canvasSrc = readFileSync(new URL('../../public/miniapp/flowCanvas.js', import.meta.url), 'utf8');
const canvasSandbox: { module: { exports: unknown } } = { module: { exports: {} } };
vm.runInNewContext(canvasSrc, canvasSandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const FC = canvasSandbox.module.exports as any;

const SIMPLE = [
  { type: 'tool', tool: 'calculator', args: { expression: '2+3' } },
  { type: 'notify', text: 'done {{step1}}' },
];
const WITH_ELSE = [
  { type: 'tool', tool: 'calculator', args: { expression: '2+3' } },
  { type: 'condition', text: 'yes', onFalse: 'stop', elseSteps: [{ type: 'notify', text: 'nope' }, { type: 'ai', prompt: 'why not' }] },
  { type: 'notify', text: 'done' },
];
const NESTED = [
  { type: 'condition', text: 'a', elseSteps: [{ type: 'condition', text: 'b', elseSteps: [{ type: 'notify', text: 'deep' }] }] },
  { type: 'notify', text: 'end' },
];

let app: any;
let dbRef: any;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  dbRef = openDb(':memory:');
  const mod = await import('../app.js');
  app = mod.createApp(dbRef);
});

describe('Step E — canvas model round-trip (steps <-> nodes)', () => {
  it('a plain chain round-trips exactly', () => {
    const nodes = FC.stepsToNodes(SIMPLE);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toMatchObject({ id: 'n1', branch: 'main', x: 0, y: 0 });
    expect(nodes[1]).toMatchObject({ id: 'n2', branch: 'main', y: FC.ROW_H });
    expect(FC.nodesToSteps(nodes)).toEqual(SIMPLE);
  });

  it('a condition with else steps round-trips, else nodes in the right column', () => {
    const nodes = FC.stepsToNodes(WITH_ELSE);
    expect(nodes.map((n: any) => n.id)).toEqual(['n1', 'n2', 'n2e1', 'n2e2', 'n3']);
    const else1 = nodes.find((n: any) => n.id === 'n2e1');
    expect(else1.branch).toBe('else:n2');
    expect(else1.x).toBe(FC.ELSE_X);
    expect(else1.y).toBe(FC.ROW_H * 2); // one row below its condition
    expect(FC.nodesToSteps(nodes)).toEqual(WITH_ELSE);
  });

  it('nested else branches round-trip (depth 2)', () => {
    const nodes = FC.stepsToNodes(NESTED);
    expect(nodes.map((n: any) => n.id)).toEqual(['n1', 'n1e1', 'n1e1e1', 'n2']);
    expect(nodes.find((n: any) => n.id === 'n1e1e1').x).toBe(FC.ELSE_X * 2);
    expect(FC.nodesToSteps(nodes)).toEqual(NESTED);
  });

  it('edges cover sequence, else and rejoin', () => {
    const edges = FC.edgesFor(FC.stepsToNodes(WITH_ELSE));
    expect(edges).toContainEqual({ from: 'n1', to: 'n2', kind: 'next' });
    expect(edges).toContainEqual({ from: 'n2', to: 'n3', kind: 'next' });
    expect(edges).toContainEqual({ from: 'n2', to: 'n2e1', kind: 'else' });
    expect(edges).toContainEqual({ from: 'n2e1', to: 'n2e2', kind: 'next' });
    expect(edges).toContainEqual({ from: 'n2e2', to: 'n3', kind: 'rejoin' });
    // A condition with no else steps and no following step has no else/rejoin edges.
    expect(FC.edgesFor(FC.stepsToNodes([{ type: 'condition', text: 'x' }]))).toEqual([]);
  });

  it('nodePath addresses main, else and nested else steps for the shared composer', () => {
    const nodes = FC.stepsToNodes(WITH_ELSE);
    expect(FC.nodePath(nodes, 'n1')).toEqual({ list: 'main', idx: 0 });
    expect(FC.nodePath(nodes, 'n2e1')).toEqual({ list: 'else-1', idx: 0 });
    expect(FC.nodePath(FC.stepsToNodes(NESTED), 'n1e1e1')).toEqual({ list: 'else-0-0', idx: 0 });
    expect(FC.nodePath(nodes, 'nope')).toBeNull();
  });
});

describe('Step E — canvas moves (drag / connect)', () => {
  it('dragging a node reorders the main chain', () => {
    const moved = FC.moveNode(FC.stepsToNodes(SIMPLE), 'n1', { branch: 'main', index: 1 });
    expect(FC.nodesToSteps(moved).map((s: any) => s.type)).toEqual(['notify', 'tool']);
    // Positions follow the new order (auto-layout, not free coordinates).
    expect(moved.find((n: any) => n.id === 'n1').y).toBe(FC.ROW_H);
  });

  it('connecting a node to an Else port moves it into that branch', () => {
    const nodes = FC.stepsToNodes(WITH_ELSE);
    const moved = FC.moveNode(nodes, 'n3', { branch: 'else:n2', index: 0 });
    const steps = FC.nodesToSteps(moved);
    expect(steps).toHaveLength(2);
    expect((steps[1] as any).elseSteps.map((s: any) => s.type)).toEqual(['notify', 'notify', 'ai']);
    expect((steps[1] as any).elseSteps[0].text).toBe('done');
  });

  it('a node can be dragged out of an else branch back to the main chain', () => {
    const nodes = FC.stepsToNodes(WITH_ELSE);
    const moved = FC.moveNode(nodes, 'n2e2', { branch: 'main', index: 0 });
    const steps = FC.nodesToSteps(moved);
    expect(steps[0].type).toBe('ai');
    expect((steps[2] as any).elseSteps).toHaveLength(1);
  });

  it('moving a condition carries its whole else subtree', () => {
    const nodes = FC.stepsToNodes(WITH_ELSE);
    const moved = FC.moveNode(nodes, 'n2', { branch: 'main', index: 0 });
    const steps = FC.nodesToSteps(moved);
    expect(steps[0].type).toBe('condition');
    expect((steps[0] as any).elseSteps).toHaveLength(2);
    expect(steps[1].type).toBe('tool');
  });

  it('moving a node into its own subtree is refused (no change)', () => {
    const nodes = FC.stepsToNodes(WITH_ELSE);
    const same = FC.moveNode(nodes, 'n2', { branch: 'else:n2', index: 0 });
    expect(FC.nodesToSteps(same)).toEqual(WITH_ELSE);
    const deep = FC.moveNode(FC.stepsToNodes(NESTED), 'n1', { branch: 'else:n1e1', index: 0 });
    expect(FC.nodesToSteps(deep)).toEqual(NESTED);
  });

  it('add / remove / update keep the model consistent', () => {
    const nodes = FC.stepsToNodes(SIMPLE);
    const added = FC.addNode(nodes, { type: 'delay', minutes: 30 });
    expect(added.nodes).toHaveLength(3);
    expect(FC.nodesToSteps(added.nodes)[2]).toEqual({ type: 'delay', minutes: 30 });
    const removed = FC.removeNode(added.nodes, 'n2');
    expect(FC.nodesToSteps(removed).map((s: any) => s.type)).toEqual(['tool', 'delay']);
    // Removing a condition drops its else subtree with it.
    const cut = FC.removeNode(FC.stepsToNodes(WITH_ELSE), 'n2');
    expect(FC.nodesToSteps(cut)).toEqual([WITH_ELSE[0], WITH_ELSE[2]]);
    // Updating a condition into another type drops its else branch.
    const upd = FC.updateNode(FC.stepsToNodes(WITH_ELSE), 'n2', { type: 'notify', text: 'was condition' });
    expect(FC.nodesToSteps(upd)).toEqual([WITH_ELSE[0], { type: 'notify', text: 'was condition' }, WITH_ELSE[2]]);
  });
});

describe('Step E — undo / redo', () => {
  it('undo restores the previous steps, redo re-applies, no-ops do nothing', () => {
    const h0 = FC.createHistory(SIMPLE);
    expect(FC.canUndo(h0)).toBe(false);
    expect(FC.historyUndo(h0).steps).toBeNull();
    const h1 = FC.historyPush(h0, WITH_ELSE);
    expect(FC.canUndo(h1)).toBe(true);
    expect(FC.canRedo(h1)).toBe(false);
    const u = FC.historyUndo(h1);
    expect(u.steps).toEqual(SIMPLE);
    expect(FC.canRedo(u.history)).toBe(true);
    const r = FC.historyRedo(u.history);
    expect(r.steps).toEqual(WITH_ELSE);
    // Pushing identical steps is a no-op (no duplicate history entry).
    const h2 = FC.historyPush(h1, WITH_ELSE);
    expect(h2.past).toHaveLength(h1.past.length);
  });

  it('history is capped so a long session cannot grow without bound', () => {
    let h = FC.createHistory([]);
    for (let i = 0; i < 60; i++) h = FC.historyPush(h, [{ type: 'notify', text: 'n' + i }]);
    expect(h.past.length).toBeLessThanOrEqual(50);
  });
});

describe('Step E — autosave draft + import / export', () => {
  it('draft serialize/parse round-trips and rejects corrupt payloads', () => {
    const form = { mode: 'edit', id: 7, name: 'Drafted', triggerType: 'manual', steps: WITH_ELSE };
    const parsed = FC.parseDraft(FC.serializeDraft(form));
    expect(parsed.name).toBe('Drafted');
    expect(parsed.steps).toEqual(WITH_ELSE);
    expect(FC.draftKey(7)).toBe('onno-flow-canvas:7');
    expect(FC.draftKey(null)).toBe('onno-flow-canvas:new');
    expect(FC.parseDraft('not json')).toBeNull();
    expect(FC.parseDraft('{"v":99,"form":{}}')).toBeNull();
    expect(FC.parseDraft('{"v":1,"form":{"name":1,"steps":[]}}')).toBeNull();
  });

  it('export/import round-trips a workflow including its schedule', () => {
    const form = { name: 'Daily news', triggerType: 'schedule', scheduleKind: 'daily', time: '09:00', timezone: 'Asia/Dhaka', steps: WITH_ELSE };
    const parsed = FC.parseImport(FC.exportWorkflow(form));
    expect(parsed.ok).toBe(true);
    expect(parsed.data.name).toBe('Daily news');
    expect(parsed.data.scheduleKind).toBe('daily');
    expect(parsed.data.time).toBe('09:00');
    expect(parsed.data.steps).toEqual(WITH_ELSE);
  });

  it('import rejects broken JSON with a human-readable reason', () => {
    expect(FC.parseImport('nope')).toEqual({ ok: false, error: 'not valid JSON' });
    expect(FC.parseImport('[]')).toEqual({ ok: false, error: 'the top level must be a workflow object' });
    expect(FC.parseImport('{"triggerType":"manual","steps":[]}')).toEqual({ ok: false, error: 'a workflow name is required' });
    expect(FC.parseImport('{"name":"x","triggerType":"manual","steps":[{"type":"ai"}]}')).toEqual({ ok: false, error: 'step 1 (AI) needs a prompt' });
    expect(FC.parseImport('{"name":"x","triggerType":"manual","steps":[{"type":"teleport"}]}')).toEqual({ ok: false, error: 'step 1 has an unknown type "teleport"' });
    expect(FC.parseImport('{"name":"x","triggerType":"manual","steps":[{"type":"delay","minutes":0}]}')).toEqual({ ok: false, error: 'step 1 (delay) needs minutes between 1 and 10080' });
    expect(FC.parseImport('{"name":"x","triggerType":"manual","steps":[]}')).toEqual({ ok: false, error: 'at least one step is required' });
  });
});

describe('Step E — import saves through the normal routes (per-user, server-validated)', () => {
  it('an exported workflow imported by another user becomes THEIR workflow, not a copy of the first', async () => {
    const authA = await bearerFor(8901, 'stepe-a@test.dev');
    const created = await request(app).post('/api/workflows').set(authA).send({ name: 'Shared flow', triggerType: 'manual', steps: WITH_ELSE });
    expect(created.status).toBe(201);
    const exported = FC.exportWorkflow({ name: created.body.workflow.name, triggerType: 'manual', steps: WITH_ELSE });
    const parsed = FC.parseImport(exported);
    expect(parsed.ok).toBe(true);

    const authB = await bearerFor(8902, 'stepe-b@test.dev');
    const imported = await request(app).post('/api/workflows').set(authB).send({ ...parsed.data });
    expect(imported.status).toBe(201);
    expect(imported.body.workflow.id).not.toBe(created.body.workflow.id);
    const listB = await request(app).get('/api/workflows').set(authB);
    expect(listB.body.workflows).toHaveLength(1);
    expect(listB.body.workflows[0].name).toBe('Shared flow');
    // A cannot touch B's imported copy (per-user isolation on the update route).
    const put = await request(app).put('/api/workflows/' + imported.body.workflow.id).set(authA).send({ name: 'hijack' });
    expect(put.status).toBe(404);
  });

  it('the server is the backstop: an import the client check missed is still rejected at save', async () => {
    const auth = await bearerFor(8903, 'stepe-c@test.dev');
    const bad = await request(app).post('/api/workflows').set(auth).send({ name: 'Bad', triggerType: 'manual', steps: [{ type: 'ai' }] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain('prompt');
    const unknownTool = await request(app).post('/api/workflows').set(auth).send({ name: 'Bad', triggerType: 'manual', steps: [{ type: 'tool', tool: 'no_such_tool' }] });
    expect(unknownTool.status).toBe(400);
  });
});

describe('Step E — Mini App canvas wiring (served assets)', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  const stylesCss = readFileSync(new URL('../../public/miniapp/styles.css', import.meta.url), 'utf8');
  const indexHtml = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');

  it('the canvas opens from My Flows and from the Create tab, on the same form state', () => {
    expect(appJs).toContain('data-canvas-wf');
    expect(appJs).toContain('data-cview');
    expect(appJs).toContain("t('flowCanvasTab')");
    expect(appJs).toContain("t('flowListTab')");
    expect(appJs).toContain('function flowCanvasOpen(F)');
    expect(appJs).toContain('function flowComposerHtml(F, d, condIdx)');
    // The canvas never invents its own save path: it writes
    // F.form.steps and the existing create/update routes save it.
    expect(appJs).toContain('FlowCanvas.nodesToSteps');
    expect(appJs).toContain('FlowCanvas.stepsToNodes');
  });

  it('drag/connect, undo/redo, zoom/pan and autosave are wired in the client', () => {
    expect(appJs).toContain('function flowCanvasBind(F)');
    expect(appJs).toContain('function flowCanvasDropTarget(F, cx, cy)');
    expect(appJs).toContain('flowCanvasSync(F)');
    expect(appJs).toContain('C.historyUndo(F.canvas.hist)');
    expect(appJs).toContain('C.historyRedo(F.canvas.hist)');
    expect(appJs).toContain('data-cv-zin');
    expect(appJs).toContain('data-cv-zout');
    expect(appJs).toContain('data-cv-zreset');
    expect(appJs).toContain('localStorage.getItem');
    expect(appJs).toContain('localStorage.setItem');
    expect(appJs).toContain('C.draftKey(');
    expect(appJs).toContain("t('flowCanvasDraftRestored')");
    expect(appJs).toContain('data-discard-draft');
  });

  it('import/export go through the clipboard + the shared composer, and drafts clear on save', () => {
    expect(appJs).toContain('data-cv-export');
    expect(appJs).toContain('data-cv-import');
    expect(appJs).toContain('C.exportWorkflow(F.form)');
    expect(appJs).toContain('C.parseImport(F.canvas.importText');
    expect(appJs).toContain('flowCanvasClearDraft');
    expect(appJs).toContain("t('flowCanvasImportBad'");
  });

  it('canvas styles live in styles.css and the asset versions are bumped', () => {
    for (const cls of ['.flow-subtabs', '.flow-canvas-view', '.flow-canvas-inner', '.flow-node', '.flow-port', '.flow-canvas-edge', '.flow-canvas-banner']) {
      expect(stylesCss).toContain(cls);
    }
    expect(indexHtml).toContain('flowCanvas.js?v=1');
    expect(indexHtml).toContain('app.js?v=90');
    expect(indexHtml).toContain('i18n.js?v=70');
    expect(indexHtml).toContain('styles.css?v=17');
  });
});
