/**
 * Goal Planning & Productivity (2026-12-03 program) — the
 * user's own goals, tasks, milestones, and Create Things
 * items. Strictly per-user: every query is user-scoped and
 * cross-user ids behave as nonexistent.
 *
 * Reminders are NOT a second scheduler: a task's remind_at
 * creates/updates a row in Flow's `reminders` table, which
 * the existing per-minute scheduler (runDueReminders) fires
 * through notifyUser (in-app + Telegram). Completing or
 * deleting a task closes/removes its reminder.
 *
 * Progress is computed from real rows only: goal % = done
 * tasks / total tasks; dashboard period counts come from
 * tasks' completed_at timestamps.
 */
import type { Db } from './db.js';
import { createReminder } from './flow.js';

export interface PlannerGoal {
  id: number; userId: number; title: string; description: string; category: string;
  targetDate: string | null; status: 'active' | 'archived'; createdAt: string; updatedAt: string;
  taskTotal: number; taskDone: number; progress: number; milestoneTotal: number; milestoneDone: number;
}
export interface PlannerTask {
  id: number; goalId: number; userId: number; title: string; notes: string;
  dueDate: string | null; priority: 'low' | 'medium' | 'high';
  status: 'todo' | 'doing' | 'done'; completedAt: string | null;
  remindAt: string | null; reminderId: number | null; position: number; createdAt: string;
}
export interface PlannerMilestone {
  id: number; goalId: number; userId: number; title: string;
  targetDate: string | null; done: boolean; doneAt: string | null; createdAt: string;
}
export const ITEM_TYPES = ['presentation', 'document', 'project', 'task_tracker', 'budget', 'goal_tracker', 'business_dashboard', 'learning_plan', 'custom'] as const;
export type PlannerItemType = (typeof ITEM_TYPES)[number];
export interface PlannerItem { id: number; userId: number; type: PlannerItemType; title: string; data: any; createdAt: string; updatedAt: string }

const PRIORITIES = ['low', 'medium', 'high'];
const TASK_STATUSES = ['todo', 'doing', 'done'];
export const isPriority = (v: any): v is PlannerTask['priority'] => PRIORITIES.includes(v);
export const isTaskStatus = (v: any): v is PlannerTask['status'] => TASK_STATUSES.includes(v);
export const isItemType = (v: any): v is PlannerItemType => (ITEM_TYPES as readonly string[]).includes(v);
export const isDateStr = (v: any): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isDateTimeStr = (v: any): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

function goalRow(db: Db, r: any): PlannerGoal {
  const t = db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(status = \'done\'), 0) AS done FROM planner_tasks WHERE goal_id = ?').get(r.id) as any;
  const ms = db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(done), 0) AS done FROM planner_milestones WHERE goal_id = ?').get(r.id) as any;
  const total = Number(t.total) || 0;
  const done = Number(t.done) || 0;
  return {
    id: r.id, userId: r.user_id, title: r.title, description: r.description ?? '', category: r.category ?? 'general',
    targetDate: r.target_date ?? null, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
    taskTotal: total, taskDone: done, progress: total ? Math.round((done / total) * 100) : 0,
    milestoneTotal: Number(ms.total) || 0, milestoneDone: Number(ms.done) || 0,
  };
}
export function getGoal(db: Db, userId: number, goalId: number): PlannerGoal | null {
  const r = db.prepare('SELECT * FROM planner_goals WHERE id = ? AND user_id = ?').get(goalId, userId) as any;
  return r ? goalRow(db, r) : null;
}
export function listGoals(db: Db, userId: number, includeArchived = false): PlannerGoal[] {
  const rows = db.prepare(`SELECT * FROM planner_goals WHERE user_id = ? ${includeArchived ? '' : "AND status = 'active'"} ORDER BY id DESC`).all(userId) as any[];
  return rows.map((r) => goalRow(db, r));
}
export function createGoal(db: Db, userId: number, input: { title: string; description?: string; category?: string; targetDate?: string | null }): PlannerGoal {
  const r = db.prepare('INSERT INTO planner_goals (user_id, title, description, category, target_date) VALUES (?, ?, ?, ?, ?)')
    .run(userId, input.title.trim().slice(0, 200), (input.description ?? '').slice(0, 2000), (input.category ?? 'general').slice(0, 40), input.targetDate ?? null);
  return getGoal(db, userId, Number(r.lastInsertRowid))!;
}
export function updateGoal(db: Db, userId: number, goalId: number, patch: Partial<{ title: string; description: string; category: string; targetDate: string | null; status: 'active' | 'archived' }>): PlannerGoal | null {
  const cur = getGoal(db, userId, goalId);
  if (!cur) return null;
  db.prepare(`UPDATE planner_goals SET title = ?, description = ?, category = ?, target_date = ?, status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .run(
      patch.title !== undefined ? patch.title.trim().slice(0, 200) : cur.title,
      patch.description !== undefined ? patch.description.slice(0, 2000) : cur.description,
      patch.category !== undefined ? patch.category.slice(0, 40) : cur.category,
      patch.targetDate !== undefined ? patch.targetDate : cur.targetDate,
      patch.status !== undefined ? patch.status : cur.status,
      goalId, userId,
    );
  return getGoal(db, userId, goalId);
}
export function deleteGoal(db: Db, userId: number, goalId: number): boolean {
  const cur = getGoal(db, userId, goalId);
  if (!cur) return false;
  // Close any live reminders of the goal's tasks first.
  const tasks = db.prepare('SELECT reminder_id FROM planner_tasks WHERE goal_id = ? AND reminder_id IS NOT NULL').all(goalId) as any[];
  for (const t of tasks) db.prepare("UPDATE reminders SET done_at = datetime('now') WHERE id = ? AND user_id = ?").run(t.reminder_id, userId);
  db.prepare('DELETE FROM planner_tasks WHERE goal_id = ?').run(goalId);
  db.prepare('DELETE FROM planner_milestones WHERE goal_id = ?').run(goalId);
  const r = db.prepare('DELETE FROM planner_goals WHERE id = ? AND user_id = ?').run(goalId, userId);
  return r.changes > 0;
}

function taskRow(r: any): PlannerTask {
  return {
    id: r.id, goalId: r.goal_id, userId: r.user_id, title: r.title, notes: r.notes ?? '',
    dueDate: r.due_date ?? null, priority: r.priority, status: r.status, completedAt: r.completed_at ?? null,
    remindAt: r.remind_at ?? null, reminderId: r.reminder_id ?? null, position: r.position, createdAt: r.created_at,
  };
}
export function getTask(db: Db, userId: number, taskId: number): PlannerTask | null {
  const r = db.prepare('SELECT * FROM planner_tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as any;
  return r ? taskRow(r) : null;
}
export function listTasks(db: Db, userId: number, goalId: number): PlannerTask[] {
  const rows = db.prepare('SELECT * FROM planner_tasks WHERE goal_id = ? AND user_id = ? ORDER BY position, id').all(goalId, userId) as any[];
  return rows.map(taskRow);
}

/** Keep the Flow reminder row in step with the task. */
function syncTaskReminder(db: Db, userId: number, task: PlannerTask, goalTitle: string): number | null {
  if (task.reminderId) {
    db.prepare("UPDATE reminders SET done_at = datetime('now') WHERE id = ? AND user_id = ?").run(task.reminderId, userId);
  }
  if (!task.remindAt || task.status === 'done') return null;
  const rem = createReminder(db, userId, `🎯 ${goalTitle}: ${task.title}`, task.remindAt);
  return rem.id;
}

export function createTask(db: Db, userId: number, goalId: number, input: { title: string; notes?: string; dueDate?: string | null; priority?: PlannerTask['priority']; remindAt?: string | null }): PlannerTask | null {
  const goal = getGoal(db, userId, goalId);
  if (!goal) return null;
  const pos = (db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM planner_tasks WHERE goal_id = ?').get(goalId) as any).p + 1;
  const r = db.prepare('INSERT INTO planner_tasks (goal_id, user_id, title, notes, due_date, priority, remind_at, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(goalId, userId, input.title.trim().slice(0, 300), (input.notes ?? '').slice(0, 2000), input.dueDate ?? null, input.priority ?? 'medium', input.remindAt ?? null, pos);
  const task = getTask(db, userId, Number(r.lastInsertRowid))!;
  const reminderId = syncTaskReminder(db, userId, task, goal.title);
  if (reminderId !== task.reminderId) db.prepare('UPDATE planner_tasks SET reminder_id = ? WHERE id = ?').run(reminderId, task.id);
  return getTask(db, userId, task.id);
}
export function updateTask(db: Db, userId: number, taskId: number, patch: Partial<{ title: string; notes: string; dueDate: string | null; priority: PlannerTask['priority']; status: PlannerTask['status']; remindAt: string | null }>): PlannerTask | null {
  const cur = getTask(db, userId, taskId);
  if (!cur) return null;
  const goal = getGoal(db, userId, cur.goalId);
  const nextStatus = patch.status ?? cur.status;
  const completedAt = nextStatus === 'done' ? (cur.completedAt ?? new Date().toISOString()) : null;
  db.prepare(`UPDATE planner_tasks SET title = ?, notes = ?, due_date = ?, priority = ?, status = ?, completed_at = ?, remind_at = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .run(
      patch.title !== undefined ? patch.title.trim().slice(0, 300) : cur.title,
      patch.notes !== undefined ? patch.notes.slice(0, 2000) : cur.notes,
      patch.dueDate !== undefined ? patch.dueDate : cur.dueDate,
      patch.priority ?? cur.priority,
      nextStatus, completedAt,
      patch.remindAt !== undefined ? patch.remindAt : cur.remindAt,
      taskId, userId,
    );
  const task = getTask(db, userId, taskId)!;
  const reminderId = syncTaskReminder(db, userId, task, goal?.title ?? 'Goal');
  if (reminderId !== task.reminderId) db.prepare('UPDATE planner_tasks SET reminder_id = ? WHERE id = ?').run(reminderId, task.id);
  return getTask(db, userId, taskId);
}
export function deleteTask(db: Db, userId: number, taskId: number): boolean {
  const cur = getTask(db, userId, taskId);
  if (!cur) return false;
  if (cur.reminderId) db.prepare("UPDATE reminders SET done_at = datetime('now') WHERE id = ? AND user_id = ?").run(cur.reminderId, userId);
  const r = db.prepare('DELETE FROM planner_tasks WHERE id = ? AND user_id = ?').run(taskId, userId);
  return r.changes > 0;
}

function msRow(r: any): PlannerMilestone {
  return { id: r.id, goalId: r.goal_id, userId: r.user_id, title: r.title, targetDate: r.target_date ?? null, done: Boolean(r.done), doneAt: r.done_at ?? null, createdAt: r.created_at };
}
export function listMilestones(db: Db, userId: number, goalId: number): PlannerMilestone[] {
  const rows = db.prepare('SELECT * FROM planner_milestones WHERE goal_id = ? AND user_id = ? ORDER BY id').all(goalId, userId) as any[];
  return rows.map(msRow);
}
export function createMilestone(db: Db, userId: number, goalId: number, input: { title: string; targetDate?: string | null }): PlannerMilestone | null {
  if (!getGoal(db, userId, goalId)) return null;
  const r = db.prepare('INSERT INTO planner_milestones (goal_id, user_id, title, target_date) VALUES (?, ?, ?, ?)')
    .run(goalId, userId, input.title.trim().slice(0, 200), input.targetDate ?? null);
  const row = db.prepare('SELECT * FROM planner_milestones WHERE id = ?').get(Number(r.lastInsertRowid)) as any;
  return msRow(row);
}
export function updateMilestone(db: Db, userId: number, milestoneId: number, patch: Partial<{ title: string; targetDate: string | null; done: boolean }>): PlannerMilestone | null {
  const cur = db.prepare('SELECT * FROM planner_milestones WHERE id = ? AND user_id = ?').get(milestoneId, userId) as any;
  if (!cur) return null;
  const done = patch.done !== undefined ? patch.done : Boolean(cur.done);
  db.prepare('UPDATE planner_milestones SET title = ?, target_date = ?, done = ?, done_at = ? WHERE id = ? AND user_id = ?')
    .run(
      patch.title !== undefined ? patch.title.trim().slice(0, 200) : cur.title,
      patch.targetDate !== undefined ? patch.targetDate : cur.target_date,
      done ? 1 : 0, done ? (cur.done_at ?? new Date().toISOString()) : null,
      milestoneId, userId,
    );
  const row = db.prepare('SELECT * FROM planner_milestones WHERE id = ?').get(milestoneId) as any;
  return msRow(row);
}
export function deleteMilestone(db: Db, userId: number, milestoneId: number): boolean {
  const r = db.prepare('DELETE FROM planner_milestones WHERE id = ? AND user_id = ?').run(milestoneId, userId);
  return r.changes > 0;
}

/** Dashboard: totals + REAL completion counts by period
 *  (from completed_at) + what's due next. */
export function plannerDashboard(db: Db, userId: number) {
  const goals = listGoals(db, userId);
  const counts = db.prepare(`SELECT
    COUNT(*) AS total,
    COALESCE(SUM(status = 'done'), 0) AS done,
    COALESCE(SUM(status = 'done' AND completed_at >= datetime('now', '-1 day')), 0) AS doneDay,
    COALESCE(SUM(status = 'done' AND completed_at >= datetime('now', '-7 days')), 0) AS doneWeek,
    COALESCE(SUM(status = 'done' AND completed_at >= datetime('now', '-30 days')), 0) AS doneMonth,
    COALESCE(SUM(status != 'done' AND due_date IS NOT NULL AND due_date < date('now')), 0) AS overdue
    FROM planner_tasks WHERE user_id = ?`).get(userId) as any;
  const upcoming = db.prepare(`SELECT t.*, g.title AS goal_title FROM planner_tasks t JOIN planner_goals g ON g.id = t.goal_id
    WHERE t.user_id = ? AND t.status != 'done' AND t.due_date IS NOT NULL ORDER BY t.due_date LIMIT 8`).all(userId) as any[];
  const avgProgress = goals.length ? Math.round(goals.reduce((s, g) => s + g.progress, 0) / goals.length) : 0;
  return {
    goals: { active: goals.length, avgProgress },
    tasks: {
      total: Number(counts.total) || 0, done: Number(counts.done) || 0,
      doneDay: Number(counts.doneDay) || 0, doneWeek: Number(counts.doneWeek) || 0, doneMonth: Number(counts.doneMonth) || 0,
      overdue: Number(counts.overdue) || 0,
    },
    upcoming: upcoming.map((r) => ({ ...taskRow(r), goalTitle: r.goal_title })),
  };
}

/** Calendar: tasks + milestones with dates inside a month
 *  (YYYY-MM), for the calendar view. */
export function plannerCalendar(db: Db, userId: number, month: string) {
  const like = `${month}-%`;
  const tasks = db.prepare(`SELECT t.*, g.title AS goal_title FROM planner_tasks t JOIN planner_goals g ON g.id = t.goal_id
    WHERE t.user_id = ? AND t.due_date LIKE ? ORDER BY t.due_date`).all(userId, like) as any[];
  const milestones = db.prepare(`SELECT m.*, g.title AS goal_title FROM planner_milestones m JOIN planner_goals g ON g.id = m.goal_id
    WHERE m.user_id = ? AND m.target_date LIKE ? ORDER BY m.target_date`).all(userId, like) as any[];
  return {
    month,
    tasks: tasks.map((r) => ({ ...taskRow(r), goalTitle: r.goal_title })),
    milestones: milestones.map((r) => ({ ...msRow(r), goalTitle: r.goal_title })),
  };
}

/* ---------- Create Things items ---------- */
function itemRow(r: any): PlannerItem {
  let data: any = {};
  try { data = JSON.parse(r.data_json ?? '{}'); } catch { data = {}; }
  return { id: r.id, userId: r.user_id, type: r.type, title: r.title, data, createdAt: r.created_at, updatedAt: r.updated_at };
}
export function getItem(db: Db, userId: number, itemId: number): PlannerItem | null {
  const r = db.prepare('SELECT * FROM planner_items WHERE id = ? AND user_id = ?').get(itemId, userId) as any;
  return r ? itemRow(r) : null;
}
export function listItems(db: Db, userId: number): PlannerItem[] {
  const rows = db.prepare('SELECT * FROM planner_items WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(userId) as any[];
  return rows.map(itemRow);
}
export function createItem(db: Db, userId: number, type: PlannerItemType, title: string, data: any): PlannerItem {
  const r = db.prepare('INSERT INTO planner_items (user_id, type, title, data_json) VALUES (?, ?, ?, ?)')
    .run(userId, type, title.trim().slice(0, 200), JSON.stringify(data ?? {}).slice(0, 100_000));
  return getItem(db, userId, Number(r.lastInsertRowid))!;
}
export function updateItem(db: Db, userId: number, itemId: number, patch: Partial<{ title: string; data: any }>): PlannerItem | null {
  const cur = getItem(db, userId, itemId);
  if (!cur) return null;
  db.prepare("UPDATE planner_items SET title = ?, data_json = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(patch.title !== undefined ? patch.title.trim().slice(0, 200) : cur.title,
      patch.data !== undefined ? JSON.stringify(patch.data).slice(0, 100_000) : JSON.stringify(cur.data),
      itemId, userId);
  return getItem(db, userId, itemId);
}
export function deleteItem(db: Db, userId: number, itemId: number): boolean {
  const r = db.prepare('DELETE FROM planner_items WHERE id = ? AND user_id = ?').run(itemId, userId);
  return r.changes > 0;
}

/** Starter structured data per item type — real editable
 *  templates (not demo content): empty-but-shaped documents
 *  the user fills in, or the AI fills from their prompt. */
export function itemTemplate(type: PlannerItemType, title: string): any {
  switch (type) {
    case 'presentation': return { title, subtitle: '', slides: [{ title: 'First slide', bullets: ['Point one'] }] };
    case 'document': case 'custom': return { title, sections: [{ heading: 'Introduction', body: '' }] };
    case 'project': return { title, phases: [{ name: 'Phase 1', tasks: [{ title: '', due: '' }] }] };
    case 'task_tracker': case 'goal_tracker': return { title, rows: [{ task: '', status: 'todo', due: '' }] };
    case 'budget': return { title, currency: 'BDT', rows: [{ item: '', category: '', amount: 0 }] };
    case 'business_dashboard': return { title, metrics: [{ label: '', value: '' }], notes: '' };
    case 'learning_plan': return { title, weeks: [{ week: 1, topic: '', tasks: [''] }] };
  }
}
