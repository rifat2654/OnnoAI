/**
 * Phase 4 — Memory Engine (user-visible, user-approved).
 *
 * Memories are explicit facts the user saves about themselves ("My shop
 * is in Dhaka", "I prefer short answers"). They are fully visible and
 * deletable in My Account, and — only while the Memory switch is on —
 * the most recent ones are offered to Onno Chat as context. Nothing is
 * ever saved silently: v1 memories are created by the user (source
 * 'user'); there is no hidden auto-extraction.
 */
import type { Db } from './db.js';

export interface UserMemory { id: number; content: string; source: string; created_at: string }

export const MAX_MEMORIES = 100;
export const MEMORY_CONTEXT_LIMIT = 20;

export function listMemories(db: Db, userId: number): UserMemory[] {
  return db.prepare('SELECT id, content, source, created_at FROM user_memories WHERE user_id = ? ORDER BY id DESC')
    .all(userId) as unknown as UserMemory[];
}

export function addMemory(db: Db, userId: number, content: string): UserMemory {
  const clean = content.trim().slice(0, 500);
  if (!clean) throw new Error('Memory cannot be empty.');
  const count = db.prepare('SELECT COUNT(*) AS c FROM user_memories WHERE user_id = ?')
    .get(userId) as unknown as { c: number };
  if (count.c >= MAX_MEMORIES) throw new Error(`You can save at most ${MAX_MEMORIES} memories. Delete one first.`);
  const r = db.prepare("INSERT INTO user_memories (user_id, content, source) VALUES (?, ?, 'user')").run(userId, clean);
  return db.prepare('SELECT id, content, source, created_at FROM user_memories WHERE id = ?')
    .get(Number(r.lastInsertRowid)) as unknown as UserMemory;
}

export function deleteMemory(db: Db, userId: number, id: number): boolean {
  const r = db.prepare('DELETE FROM user_memories WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(r.changes) > 0;
}

/** Context block for chat (empty when the user has no memories). */
export function memoryContextBlock(db: Db, userId: number): string {
  const rows = db.prepare('SELECT content FROM user_memories WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, MEMORY_CONTEXT_LIMIT) as unknown as Array<{ content: string }>;
  if (!rows.length) return '';
  return `\n\nSaved memories about this user (they saved these themselves; respect them):\n${rows.map((r) => `- ${r.content}`).join('\n')}`;
}
