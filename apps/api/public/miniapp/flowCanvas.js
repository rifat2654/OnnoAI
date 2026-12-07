/* Onno Flow — Step E visual builder: pure canvas model.
 *
 * ONE source of truth for the node canvas, shared by the Mini App
 * (loaded as a plain <script> before app.js) and the vitest suite
 * (imported as a CommonJS module). No DOM, no network, no storage
 * access here — the app.js layer owns rendering, pointer input and
 * localStorage; this file only turns the step model into nodes and
 * back, plus history, draft and import/export helpers.
 *
 * The step model is a LIST (workflows.steps_json), not a general
 * graph — see flow.ts validateSteps. The canvas is an auto-laid-out
 * projection of that list: the main chain runs down column 0 and a
 * condition's elseSteps run down a column to its right, rejoining
 * the main chain after the condition. Dragging a node therefore
 * changes ORDER and BRANCH membership, never free coordinates —
 * positions are derived from order, which is what makes the
 * steps -> nodes -> steps round-trip exact.
 *
 * A node stores its step WITHOUT elseSteps (the branch nodes carry
 * them); nodesToSteps re-attaches them. Node ids encode the path:
 * main step i -> 'n'+(i+1); else child j of node P -> P+'e'+(j+1).
 * Ids are stable across moves inside one canvas session (moveNode
 * preserves them); rebuilding from steps regenerates them by
 * position, which is fine because a rebuild also resets selection.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FlowCanvas = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ROW_H = 132;
  const COL_W = 264;
  const NODE_H = 96;
  const ELSE_X = 296;
  const STEP_TYPES = ['ai', 'tool', 'condition', 'notify', 'approval', 'delay', 'email', 'http'];
  const MAX_HISTORY = 50;
  const DRAFT_VERSION = 1;

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function stepWithoutElse(st) {
    const c = clone(st);
    delete c.elseSteps;
    return c;
  }

  /* ---------------- steps <-> nodes ---------------- */

  /** Lay a step list out as nodes. `branch` is 'main' or
   *  'else:<condition node id>'; `depth` is the column (0 = main). */
  function stepsToNodes(steps) {
    const nodes = [];
    const walk = (list, branch, depth, baseY) => {
      list.forEach((st, i) => {
        if (!st || typeof st !== 'object') return;
        const id = branch === 'main' ? 'n' + (i + 1) : branch.slice(5) + 'e' + (i + 1);
        const y = branch === 'main' ? i * ROW_H : baseY + (i + 1) * ROW_H;
        const node = { id, step: stepWithoutElse(st), x: depth * ELSE_X, y, branch };
        nodes.push(node);
        if (st.type === 'condition' && Array.isArray(st.elseSteps) && st.elseSteps.length) {
          walk(st.elseSteps, 'else:' + id, depth + 1, y);
        }
      });
    };
    if (Array.isArray(steps)) walk(steps, 'main', 0, 0);
    return nodes;
  }

  /** Group nodes by branch, each list sorted by y (the visual order). */
  function branchLists(nodes) {
    const lists = {};
    for (const n of nodes) {
      if (!lists[n.branch]) lists[n.branch] = [];
      lists[n.branch].push(n);
    }
    for (const k of Object.keys(lists)) lists[k].sort((a, b) => a.y - b.y || a.id.localeCompare(b.id));
    return lists;
  }

  /** Re-derive x/y from branch order: main chain down column 0, each
   *  condition's else chain down the next column, starting one row
   *  below its condition. Nested else chains recurse one more column.
   *  The per-branch arrays ARE the order (relayout never re-sorts),
   *  so a move that splices a node into a list stays where it was put. */
  function relayoutFromLists(lists) {
    const out = [];
    const placeBranch = (condNode, depth) => {
      const kids = lists['else:' + condNode.id] || [];
      kids.forEach((k, j) => {
        k.x = depth * ELSE_X;
        k.y = condNode.y + (j + 1) * ROW_H;
        out.push(k);
        if (k.step && k.step.type === 'condition') placeBranch(k, depth + 1);
      });
    };
    (lists.main || []).forEach((n, i) => {
      n.x = 0;
      n.y = i * ROW_H;
      out.push(n);
      if (n.step && n.step.type === 'condition') placeBranch(n, 1);
    });
    return out;
  }
  function relayout(nodes) {
    return relayoutFromLists(branchLists(nodes));
  }

  /** Rebuild the step list from nodes. Main nodes in y order; each
   *  condition re-attaches its else branch (recursively). */
  function nodesToSteps(nodes) {
    const lists = branchLists(nodes);
    const buildList = (branch) => {
      return (lists[branch] || []).map((n) => {
        const st = clone(n.step);
        if (st.type === 'condition') {
          const kids = buildList('else:' + n.id);
          if (kids.length) st.elseSteps = kids;
        }
        return st;
      });
    };
    return buildList('main');
  }

  /** Edges for the SVG layer. 'next' = sequence, 'else' = condition
   *  to its first else step, 'rejoin' = last else step back to the
   *  main step after the condition. */
  function edgesFor(nodes) {
    const lists = branchLists(nodes);
    const edges = [];
    const main = lists.main || [];
    for (let i = 0; i + 1 < main.length; i++) edges.push({ from: main[i].id, to: main[i + 1].id, kind: 'next' });
    const afterMain = (condNode) => {
      const idx = main.indexOf(condNode);
      return idx >= 0 && idx + 1 < main.length ? main[idx + 1] : null;
    };
    for (const n of nodes) {
      if (!n.step || n.step.type !== 'condition') continue;
      const kids = lists['else:' + n.id] || [];
      if (!kids.length) continue;
      edges.push({ from: n.id, to: kids[0].id, kind: 'else' });
      for (let i = 0; i + 1 < kids.length; i++) edges.push({ from: kids[i].id, to: kids[i + 1].id, kind: 'next' });
      const nxt = afterMain(n);
      if (nxt) edges.push({ from: kids[kids.length - 1].id, to: nxt.id, kind: 'rejoin' });
    }
    return edges;
  }

  function canvasSize(nodes) {
    let w = COL_W + 32;
    let h = NODE_H + 32;
    for (const n of nodes) {
      w = Math.max(w, n.x + COL_W + 16);
      h = Math.max(h, n.y + NODE_H + 16);
    }
    return { width: w, height: h };
  }

  function findNode(nodes, id) {
    return nodes.find((n) => n.id === id) || null;
  }

  /** The list-form address of a node, for the shared composer
   *  (flowListOf in app.js): main steps are list 'main'; an else
   *  step of main condition N is list 'else-N'; deeper nesting
   *  appends segments ('else-N-M'). */
  function nodePath(nodes, id) {
    const node = findNode(nodes, id);
    if (!node) return null;
    if (node.branch === 'main') {
      const idx = branchLists(nodes).main.findIndex((n) => n.id === id);
      return { list: 'main', idx };
    }
    // branch 'else:<parentId>' — resolve the parent's path first.
    const parentId = node.branch.slice(5);
    const parent = nodePath(nodes, parentId);
    if (!parent) return null;
    const kids = (branchLists(nodes)[node.branch] || []);
    const idx = kids.findIndex((n) => n.id === id);
    return { list: parent.list === 'main' ? 'else-' + parent.idx : parent.list + '-' + parent.idx, idx };
  }

  /* ---------------- node mutations (all return NEW arrays) ---------------- */

  /** Move a node to `target` = { branch, index } where index is the
   *  position in that branch AFTER the node has been removed from
   *  its old branch. Moving a condition carries its whole else
   *  subtree. Moving into its own subtree is refused (no change).
   *  Returns the new node array (unchanged content when refused). */
  function moveNode(nodes, id, target) {
    const node = findNode(nodes, id);
    if (!node || !target || typeof target.branch !== 'string') return clone(nodes);
    if (target.branch === node.branch && target.index === undefined) return clone(nodes);
    // Never move a node into a branch rooted at itself ('else:<id>'
    // or any deeper branch under it, e.g. 'else:<id>e1'). The
    // trailing-'e' guard keeps 'n1' distinct from 'n12'.
    if (target.branch === 'else:' + id || target.branch.startsWith('else:' + id + 'e')) return clone(nodes);
    if (target.branch !== 'main' && !target.branch.startsWith('else:')) return clone(nodes);
    // The target branch must exist (a real condition) unless it is main.
    if (target.branch !== 'main' && !findNode(nodes, target.branch.slice(5))) return clone(nodes);
    const next = clone(nodes);
    // Collect the subtree: the node + every node in branches rooted at it.
    const subtreeIds = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of next) {
        if (n.branch.startsWith('else:') && subtreeIds.has(n.branch.slice(5)) && !subtreeIds.has(n.id)) {
          subtreeIds.add(n.id);
          grew = true;
        }
      }
    }
    const moving = next.filter((n) => subtreeIds.has(n.id));
    const rest = next.filter((n) => !subtreeIds.has(n.id));
    const lists = branchLists(rest);
    const dest = lists[target.branch] || [];
    const idx = Math.max(0, Math.min(dest.length, Number.isInteger(target.index) ? target.index : dest.length));
    const movedHead = moving.find((n) => n.id === id);
    movedHead.branch = target.branch;
    dest.splice(idx, 0, movedHead);
    // The rest of the subtree keeps its own branches (they are rooted
    // at the moved node's id, which does not change).
    lists[target.branch] = dest;
    for (const n of moving) {
      if (n.id === id) continue;
      if (!lists[n.branch]) lists[n.branch] = [];
      lists[n.branch].push(n);
    }
    return relayoutFromLists(lists);
  }

  /** Append a step as a new node: end of the main chain, or after
   *  `afterId` in that node's branch. Returns { nodes, id }. */
  function addNode(nodes, step, afterId) {
    const next = clone(nodes);
    const lists = branchLists(next);
    let branch = 'main';
    let idx = (lists.main || []).length;
    if (afterId) {
      const after = findNode(next, afterId);
      if (after) {
        branch = after.branch;
        idx = (lists[branch] || []).findIndex((n) => n.id === afterId) + 1;
      }
    }
    const list = lists[branch] || [];
    const prefix = branch === 'main' ? 'n' : branch.slice(5) + 'e';
    let k = list.length + 1;
    const used = new Set(next.map((n) => n.id));
    while (used.has(prefix + k)) k++;
    const id = prefix + k;
    const node = { id, step: stepWithoutElse(step), x: 0, y: 0, branch };
    list.splice(idx, 0, node);
    lists[branch] = list;
    return { nodes: relayoutFromLists(lists), id };
  }

  /** Remove a node; a condition takes its whole else subtree with
   *  it (the same as deleting the step in the list form). */
  function removeNode(nodes, id) {
    const node = findNode(nodes, id);
    if (!node) return clone(nodes);
    const gone = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of nodes) {
        if (n.branch.startsWith('else:') && gone.has(n.branch.slice(5)) && !gone.has(n.id)) {
          gone.add(n.id);
          grew = true;
        }
      }
    }
    return relayout(nodes.filter((n) => !gone.has(n.id)).map((n) => clone(n)));
  }

  /** Replace a node's step (same id/branch/position). Changing a
   *  condition into another type drops its else subtree; changing
   *  into a condition keeps an empty branch. */
  function updateNode(nodes, id, step) {
    const node = findNode(nodes, id);
    if (!node || !step || typeof step !== 'object') return clone(nodes);
    const next = clone(nodes);
    const target = findNode(next, id);
    const wasCondition = target.step && target.step.type === 'condition';
    target.step = stepWithoutElse(step);
    if (wasCondition && step.type !== 'condition') {
      const gone = new Set();
      let grew = true;
      const seed = new Set([id]);
      while (grew) {
        grew = false;
        for (const n of next) {
          if (n.branch.startsWith('else:') && seed.has(n.branch.slice(5)) && !gone.has(n.id)) {
            gone.add(n.id);
            seed.add(n.id);
            grew = true;
          }
        }
      }
      return relayout(next.filter((n) => !gone.has(n.id)));
    }
    return relayout(next);
  }

  /* ---------------- undo / redo (snapshots of the step list) ---------------- */

  function createHistory(steps) {
    return { past: [], present: JSON.stringify(steps || []), future: [] };
  }
  function historyPush(h, steps) {
    const s = JSON.stringify(steps || []);
    if (s === h.present) return h;
    const past = [...h.past, h.present];
    while (past.length > MAX_HISTORY) past.shift();
    return { past, present: s, future: [] };
  }
  function historyUndo(h) {
    if (!h.past.length) return { history: h, steps: null };
    const present = h.past[h.past.length - 1];
    return {
      history: { past: h.past.slice(0, -1), present, future: [h.present, ...h.future] },
      steps: JSON.parse(present),
    };
  }
  function historyRedo(h) {
    if (!h.future.length) return { history: h, steps: null };
    const present = h.future[0];
    return {
      history: { past: [...h.past, h.present], present, future: h.future.slice(1) },
      steps: JSON.parse(present),
    };
  }
  const canUndo = (h) => h.past.length > 0;
  const canRedo = (h) => h.future.length > 0;

  /* ---------------- autosave draft (localStorage payload) ---------------- */

  function draftKey(workflowId) {
    return 'onno-flow-canvas:' + (workflowId === null || workflowId === undefined ? 'new' : String(workflowId));
  }
  function serializeDraft(form) {
    return JSON.stringify({
      v: DRAFT_VERSION,
      savedAt: new Date().toISOString(),
      form: {
        mode: form.mode || 'create',
        id: form.id ?? null,
        name: form.name || '',
        triggerType: form.triggerType || 'manual',
        intervalMinutes: form.intervalMinutes ?? '60',
        scheduleKind: form.scheduleKind || 'interval',
        time: form.time || '09:00',
        timezone: form.timezone || 'Asia/Dhaka',
        weekday: form.weekday ?? '1',
        dayOfMonth: form.dayOfMonth ?? '1',
        steps: Array.isArray(form.steps) ? form.steps : [],
      },
    });
  }
  /** Parse a stored draft; returns the stored form or null when the
   *  payload is corrupt, the wrong version, or not a workflow shape. */
  function parseDraft(text) {
    let o;
    try { o = JSON.parse(String(text)); } catch { return null; }
    if (!o || typeof o !== 'object' || o.v !== DRAFT_VERSION) return null;
    const f = o.form;
    if (!f || typeof f !== 'object' || typeof f.name !== 'string' || !Array.isArray(f.steps)) return null;
    return f;
  }

  /* ---------------- import / export ---------------- */

  /** The JSON the Export button copies: the exact create/update
   *  body shape (minus webhook secrets — those are minted at save). */
  function exportWorkflow(form) {
    const out = { name: form.name || '', triggerType: form.triggerType || 'manual', steps: form.steps || [] };
    if (form.triggerType === 'schedule') {
      out.scheduleKind = form.scheduleKind || 'interval';
      if (out.scheduleKind === 'interval') out.intervalMinutes = Number(form.intervalMinutes || 60);
      else {
        out.time = form.time || '09:00';
        out.timezone = form.timezone || 'Asia/Dhaka';
        if (out.scheduleKind === 'weekly') out.weekday = Number(form.weekday ?? 1);
        if (out.scheduleKind === 'monthly') out.dayOfMonth = Number(form.dayOfMonth ?? 1);
      }
    }
    return JSON.stringify(out, null, 2);
  }

  function importStepError(st, i, depth) {
    if (!st || typeof st !== 'object' || Array.isArray(st)) return 'step ' + (i + 1) + ' is not an object';
    if (!STEP_TYPES.includes(st.type)) return 'step ' + (i + 1) + ' has an unknown type "' + String(st.type) + '"';
    if (st.type === 'ai' && !(typeof st.prompt === 'string' && st.prompt.trim())) return 'step ' + (i + 1) + ' (AI) needs a prompt';
    if (st.type === 'tool' && typeof st.tool !== 'string') return 'step ' + (i + 1) + ' (tool) needs a tool name';
    if ((st.type === 'condition' || st.type === 'notify') && !(typeof st.text === 'string' && st.text.trim())) return 'step ' + (i + 1) + ' (' + st.type + ') needs text';
    if (st.type === 'delay' && !(Number.isInteger(st.minutes) && st.minutes >= 1 && st.minutes <= 10080)) return 'step ' + (i + 1) + ' (delay) needs minutes between 1 and 10080';
    if (st.type === 'email' && !(typeof st.subject === 'string' && st.subject.trim())) return 'step ' + (i + 1) + ' (email) needs a subject';
    if (st.type === 'email' && typeof st.body !== 'string') return 'step ' + (i + 1) + ' (email) needs a body';
    if (st.type === 'http' && !(typeof st.url === 'string' && st.url.trim())) return 'step ' + (i + 1) + ' (HTTP) needs a URL';
    if (st.type === 'condition' && st.elseSteps !== undefined) {
      if (!Array.isArray(st.elseSteps)) return 'step ' + (i + 1) + ' has elseSteps that are not a list';
      if (depth >= 2) return 'step ' + (i + 1) + ' nests else branches too deeply';
      for (let j = 0; j < st.elseSteps.length; j++) {
        const e = importStepError(st.elseSteps[j], j, depth + 1);
        if (e) return e;
      }
    }
    return null;
  }

  /** Structural import check. The server re-validates everything at
   *  save time (validateSteps) — this only stops obviously broken
   *  JSON from wiping the canvas. Returns { ok, data } or
   *  { ok: false, error } with a human-readable reason. */
  function parseImport(text) {
    let o;
    try { o = JSON.parse(String(text)); } catch { return { ok: false, error: 'not valid JSON' }; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, error: 'the top level must be a workflow object' };
    if (typeof o.name !== 'string' || !o.name.trim()) return { ok: false, error: 'a workflow name is required' };
    const triggerType = ['manual', 'schedule', 'webhook'].includes(o.triggerType) ? o.triggerType : null;
    if (!triggerType) return { ok: false, error: 'triggerType must be manual, schedule or webhook' };
    if (!Array.isArray(o.steps) || !o.steps.length) return { ok: false, error: 'at least one step is required' };
    if (o.steps.length > 10) return { ok: false, error: 'at most 10 steps per workflow' };
    for (let i = 0; i < o.steps.length; i++) {
      const e = importStepError(o.steps[i], i, 0);
      if (e) return { ok: false, error: e };
    }
    const data = { name: o.name.trim().slice(0, 80), triggerType, steps: o.steps };
    if (triggerType === 'schedule') {
      data.scheduleKind = typeof o.scheduleKind === 'string' ? o.scheduleKind : 'interval';
      if (data.scheduleKind === 'interval') data.intervalMinutes = Number(o.intervalMinutes || 60);
      else {
        data.time = typeof o.time === 'string' ? o.time : '09:00';
        data.timezone = typeof o.timezone === 'string' ? o.timezone : 'Asia/Dhaka';
        if (data.scheduleKind === 'weekly') data.weekday = Number(o.weekday ?? 1);
        if (data.scheduleKind === 'monthly') data.dayOfMonth = Number(o.dayOfMonth ?? 1);
      }
    }
    return { ok: true, data };
  }

  return {
    ROW_H, COL_W, NODE_H, ELSE_X, STEP_TYPES,
    stepsToNodes, nodesToSteps, edgesFor, canvasSize, findNode, nodePath,
    moveNode, addNode, removeNode, updateNode,
    createHistory, historyPush, historyUndo, historyRedo, canUndo, canRedo,
    draftKey, serializeDraft, parseDraft,
    exportWorkflow, parseImport,
  };
});
