/**
 * Phase 1 — Chat context management (Phase 0 §A4.5, §B5).
 *
 * Token budgeting: a deterministic heuristic estimator (~4 chars/token,
 * clamped per message) — good enough for budgeting; provider-reported
 * counts on completed messages refine it where available.
 *
 * Summarization: when a conversation's context grows past the budget, the
 * older messages are summarized by the AI itself into a NEW agent_messages
 * row with kind='summary' (role stored as 'assistant' — the table's role
 * CHECK predates summaries; kind is the discriminator). Originals are
 * NEVER edited or deleted. Context assembly = system prompt (+ summary
 * appended) → originals after the summary's covers_until, budget-trimmed
 * from the front. Client-facing queries filter kind='chat', so summaries
 * are invisible in history. Summarization is its own ai_usage task_type
 * and never counts against the user's chat quota.
 */
import type { Db, AgentMessage } from './db.js';
import { recordDirect, type AttemptRecord } from './usage.js';

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text ?? '').length / 4));
}
function messageTokens(m: AgentMessage): number {
  return m.token_count ?? estimateTokens(m.content);
}

export const CONTEXT_BUDGET_TOKENS = Number(process.env.ONNO_CONTEXT_BUDGET || 12000);
export const SUMMARY_TRIGGER_TOKENS = Number(process.env.ONNO_SUMMARY_TRIGGER || 6000);
export const KEEP_RECENT_MESSAGES = 10;

export interface BuiltContext {
  /** System prompt with the latest summary (if any) appended. */
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  summaryUsed: boolean;
}

function allMessages(db: Db, userId: number, agentId: number, conversationId: number): AgentMessage[] {
  return db.prepare(`SELECT * FROM agent_messages
    WHERE user_id = ? AND agent_id = ? AND conversation_id = ? ORDER BY id ASC`)
    .all(userId, agentId, conversationId) as unknown as AgentMessage[];
}

export function buildContext(db: Db, input: {
  userId: number; agentId: number; conversationId: number;
  systemPrompt: string; budgetTokens?: number;
}): BuiltContext {
  const budget = input.budgetTokens ?? CONTEXT_BUDGET_TOKENS;
  const rows = allMessages(db, input.userId, input.agentId, input.conversationId);
  const summary = [...rows].reverse().find((m) => m.kind === 'summary');
  const coversUntil = summary?.covers_until ?? 0;
  const chat = rows.filter((m) => m.kind === 'chat' && m.id > coversUntil);
  // Budget-trim from the front: keep the most recent messages that fit.
  let used = 0;
  const kept: AgentMessage[] = [];
  for (let i = chat.length - 1; i >= 0; i--) {
    const cost = messageTokens(chat[i]);
    if (kept.length > 0 && used + cost > budget) break;
    used += cost;
    kept.unshift(chat[i]);
  }
  return {
    systemPrompt: summary
      ? `${input.systemPrompt}\n\nSummary of the earlier part of this conversation (provided by the system; continue naturally from it):\n${summary.content}`
      : input.systemPrompt,
    history: kept.map((m) => ({ role: m.role, content: withFileNote(db, m) })),
    summaryUsed: !!summary,
  };
}

/** Phase 3: a replayed turn keeps a trace of its attachment — a document
 *  contributes a short excerpt, an image an honest marker (image bytes
 *  are sent only on the live turn, never re-uploaded from history). */
function withFileNote(db: Db, m: AgentMessage): string {
  if (!m.file_id) return m.content;
  const f = db.prepare('SELECT kind, original_name, extracted_text FROM files WHERE id = ?')
    .get(m.file_id) as { kind: string; original_name: string; extracted_text: string | null } | undefined;
  if (!f) return m.content;
  if (f.kind === 'document') {
    return m.content + (f.extracted_text
      ? `\n[Document attached: "${f.original_name}". Excerpt: ${f.extracted_text.slice(0, 2_000)}]`
      : `\n[Document attached: "${f.original_name}" — text extraction was not possible.]`);
  }
  if (f.kind === 'image' || f.kind === 'generated') return `${m.content}\n[An image was attached to this message.]`;
  return m.content;
}

/** Summarize older messages when the unsummarized context exceeds the
 *  trigger. Returns true when a new summary row was written. The summary
 *  call goes through the caller's provider function so it uses the same
 *  engine + reliability path as chat; its usage is recorded as
 *  task_type 'summarization' (never quota-counted). */
export async function maybeSummarize(db: Db, input: {
  userId: number; agentId: number; conversationId: number;
  summarize: (text: string) => Promise<{ text: string; model: string; promptTokens?: number; completionTokens?: number; attempts?: AttemptRecord[] }>;
}): Promise<boolean> {
  const rows = allMessages(db, input.userId, input.agentId, input.conversationId);
  const summary = [...rows].reverse().find((m) => m.kind === 'summary');
  const coversUntil = summary?.covers_until ?? 0;
  const chat = rows.filter((m) => m.kind === 'chat' && m.id > coversUntil);
  const total = chat.reduce((s, m) => s + messageTokens(m), 0);
  if (total <= SUMMARY_TRIGGER_TOKENS || chat.length <= KEEP_RECENT_MESSAGES) return false;
  const toSummarize = chat.slice(0, chat.length - KEEP_RECENT_MESSAGES);
  if (!toSummarize.length) return false;
  const transcript = [
    ...(summary ? [`Earlier summary:\n${summary.content}`] : []),
    ...toSummarize.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`),
  ].join('\n\n');
  let result: Awaited<ReturnType<typeof input.summarize>>;
  try {
    result = await input.summarize(
      `Summarize the following conversation excerpt into a compact summary that preserves facts, decisions, names, numbers and open questions, so the conversation can continue from the summary alone. Write the summary in the same language mix as the conversation.\n\n${transcript}`,
    );
  } catch {
    return false; // summarization is best-effort; chat continues with trimming
  }
  if (!result.text.trim()) return false;
  const lastCovered = toSummarize[toSummarize.length - 1];
  db.prepare(`INSERT INTO agent_messages
    (user_id, agent_id, role, content, conversation_id, kind, token_count, covers_until)
    VALUES (?, ?, 'assistant', ?, ?, 'summary', ?, ?)`)
    .run(input.userId, input.agentId, result.text.trim(), input.conversationId,
      estimateTokens(result.text), lastCovered.id);
  recordDirect(db, {
    userId: input.userId, agentId: input.agentId, conversationId: input.conversationId,
    taskType: 'summarization', status: 'ok', model: result.model,
    promptTokens: result.promptTokens ?? null, completionTokens: result.completionTokens ?? null,
    attempts: result.attempts ?? [], routingReason: 'context_summary',
  });
  return true;
}
