/**
 * Social Commerce reply pipeline (Phase B) — the FIXED pipeline
 * that answers a stored customer message/comment with the
 * business's own agent. This is not a user-built automation
 * system (Flow remains the automation center): the owner picks
 * an agent + a Meta connection and toggles what it may answer.
 *
 * Grounding contract (the spec's §5): the agent answers ONLY
 * from its per-agent Knowledge Base and the live store tools
 * (store_lookup reads the owner's real WooCommerce/Shopify
 * catalog + orders). It is instructed never to invent prices,
 * stock, delivery or order facts; when the data is missing it
 * says so. Sensitive business actions (§8 — refunds, order
 * cancellation, payment problems, complaints, owner keywords)
 * are NEVER performed: the conversation hands over to a human
 * and the owner is notified (in-app + Telegram via notifyUser).
 *
 * Safety guards: per-agent config gates (messages/comments
 * separately), human-mode conversations are never auto-answered,
 * a per-conversation hourly AI-reply cap, and the business's
 * Agents plan metering (a reply is one execution; provider
 * failures refund it). Duplicate webhook deliveries never reach
 * here — ingestion dedupes first (stored=false skips).
 */
import type { Db } from './db.js';
import { getAgent, writeAudit } from './db.js';
import { getCredentialPayload } from './vault.js';
import { engineComplete } from './ai/engine.js';
import { validTools, toolInstruction, extractToolCall, runTool, logToolRun } from './tools.js';
import { listAgentKbDocIds, retrieveKbScoped, kbContextBlock } from './kb.js';
import { consumeAgentExecution, releaseAgentExecution } from './agentBilling.js';
import { notifyUser } from './flow.js';
import { metaSendMessage, metaReplyToComment, metaSetCommentHidden, MetaError, type MetaCred } from './meta.js';
import {
  getSocialConfigByCredential, setConversationMode, recordOutgoing, listMessages,
  type SocialPage, type SocialConversation,
} from './social.js';

export type SocialAction =
  | 'replied' | 'handover' | 'hidden_spam'
  | 'none_no_config' | 'none_disabled' | 'none_human_mode' | 'none_rate_capped'
  | 'none_billing_gate' | 'none_ai_error' | 'none_send_error' | 'none_empty';

/** §8 sensitive intents: never executed by AI — always a human. */
const SENSITIVE_PATTERNS: RegExp[] = [
  /refund/i, /রিফান্ড/, /টাকা ফেরত/,
  /cancel (my |the )?order/i, /অর্ডার (বাতিল|ক্যান্সেল)/, /cancel korte/i,
  /payment (problem|issue|fail)/i, /পেমেন্ট (সমস্যা|হয়নি|হচ্ছে না)/,
  /complaint/i, /অভিযোগ/,
  /talk to (a )?human/i, /মানুষের সাথে কথা/, /real person/i,
];

const HOURLY_AI_CAP = 20;
export const HOLDING_MESSAGE = 'Thanks for your message! A member of our team will reply to you shortly. 🙏';

/** Shared with the WhatsApp pipeline (same §8 policy). */
export function isSensitive(text: string, extraKeywords: string): boolean {
  if (SENSITIVE_PATTERNS.some((re) => re.test(text))) return true;
  const kws = extraKeywords.split(/[,\n]/).map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 2);
  const lower = text.toLowerCase();
  return kws.some((k) => lower.includes(k));
}

function looksLikeSpamLink(text: string): boolean {
  return /(https?:\/\/|www\.)\S+/i.test(text);
}

export interface IncomingForReply {
  channel: SocialConversation['channel'];
  text: string;
  /** For comments: the Meta comment id (the conversation's thread key). */
  commentId?: string;
}

/** Run the pipeline for ONE freshly stored incoming message.
 *  Never throws — webhook delivery must not depend on it. */
export async function processIncomingSocial(
  db: Db,
  page: SocialPage,
  conversation: SocialConversation,
  incoming: IncomingForReply,
): Promise<{ action: SocialAction }> {
  try {
    const config = getSocialConfigByCredential(db, page.credentialId);
    if (!config) return { action: 'none_no_config' };
    const agent = getAgent(db, config.agentId);
    if (!agent || agent.owner_user_id !== page.userId) return { action: 'none_no_config' };
    if (conversation.mode === 'human') return { action: 'none_human_mode' };

    const isComment = incoming.channel === 'fb_comment' || incoming.channel === 'ig_comment';
    if (isComment && !config.autoComments) return { action: 'none_disabled' };
    if (!isComment && !config.autoMessages) return { action: 'none_disabled' };

    // page.userId is the INTERNAL users.id (getUser() looks up by
    // Telegram id — not the same thing; fetch the row directly).
    const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(page.userId) as { id: number; telegram_id: number | null } | undefined;
    if (!owner) return { action: 'none_no_config' };
    const payload = (() => { try { return getCredentialPayload(db, page.userId, page.credentialId); } catch { return null; } })();
    if (!payload) return { action: 'none_send_error' };
    const cred: MetaCred = { accessToken: payload.accessToken, pageId: payload.pageId || undefined, igUserId: payload.igUserId || undefined };

    // Spam policy (comments): link comments are hidden when the
    // owner enabled it — a stated, deterministic Page rule.
    if (isComment && config.hideSpam && looksLikeSpamLink(incoming.text) && incoming.commentId) {
      await metaSetCommentHidden(cred, incoming.commentId, true);
      writeAudit(db, 'system', 'social_comment_hidden', { target: `conversation:${conversation.id}`, detail: { reason: 'link' } });
      return { action: 'hidden_spam' };
    }

    // §8 handover: sensitive requests are never AI-executed.
    if (isSensitive(incoming.text, config.handoverKeywords)) {
      setConversationMode(db, page.userId, conversation.id, 'human');
      try {
        if (isComment && incoming.commentId) {
          const r = await metaReplyToComment(cred, incoming.commentId, HOLDING_MESSAGE);
          recordOutgoing(db, conversation.id, 'ai', HOLDING_MESSAGE, r.id);
        } else {
          const r = await metaSendMessage(cred, conversation.peerId, HOLDING_MESSAGE);
          recordOutgoing(db, conversation.id, 'ai', HOLDING_MESSAGE, r.messageId);
        }
      } catch { /* the handover + owner alert below matter more than the holding message */ }
      notifyUser(db, page.userId, {
        kind: 'social_handover',
        title: '🙋 A customer needs human help',
        body: `${incoming.channel} — "${incoming.text.slice(0, 200)}"\nOpen the Unified Inbox to take over.`,
      });
      writeAudit(db, 'system', 'social_handover', { target: `conversation:${conversation.id}`, detail: { channel: incoming.channel } });
      return { action: 'handover' };
    }

    // Rate guard: cap AI replies per conversation per hour.
    const recent = db.prepare(
      `SELECT COUNT(*) AS c FROM social_messages WHERE conversation_id = ? AND origin = 'ai' AND created_at >= datetime('now', '-1 hour')`,
    ).get(conversation.id) as unknown as { c: number };
    if (recent.c >= HOURLY_AI_CAP) return { action: 'none_rate_capped' };

    // The business's Agents plan meters automation replies.
    const gate = consumeAgentExecution(db, owner);
    if (!gate.ok) return { action: 'none_billing_gate' };

    try {
      const agentTools = validTools((() => { try { return JSON.parse(agent.tools_json ?? '[]'); } catch { return []; } })());
      const kbDocIds = listAgentKbDocIds(db, agent.id);
      const toneLine = config.tone === 'formal' ? 'Use a formal, respectful tone. '
        : config.tone === 'casual' ? 'Use a casual, relaxed tone. ' : 'Use a warm, friendly tone. ';
      const langLine = config.language === 'bn' ? 'Always reply in Bengali (বাংলা).'
        : config.language === 'en' ? 'Always reply in English.'
        : 'Reply in the language the customer used.';
      let systemPrompt = agent.system_prompt
        + '\n\nYou are answering a customer of this business on Facebook/Instagram. '
        + 'Use ONLY facts from the tools and the knowledge excerpts provided. NEVER invent a price, stock level, delivery time or order status. '
        + 'If the needed fact is not available, say clearly that you do not have it and that the team can help — do not guess. '
        + 'Keep replies short. ' + toneLine + langLine;
      if (kbDocIds.length) {
        const hits = retrieveKbScoped(db, page.userId, kbDocIds, incoming.text, 4);
        systemPrompt += kbContextBlock(hits);
      }
      if (agentTools.length) systemPrompt += toolInstruction(agentTools);

      const historyRows = listMessages(db, page.userId, conversation.id, 12) ?? [];
      const history = historyRows.slice(0, -1).map((m) => ({
        role: (m.direction === 'in' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: m.body,
      }));
      let result = await engineComplete(db, { systemPrompt, history, message: incoming.text, agentModel: agent.model ?? undefined });
      const call = agentTools.length ? extractToolCall(result.text) : null;
      if (call && agentTools.includes(call.tool)) {
        const toolResult = await runTool(db, call.tool, call.args, { userId: page.userId, kbDocIds, kbUserId: page.userId, storeOwnerId: page.userId });
        logToolRun(db, agent.id, page.userId, call.tool, call.args, toolResult);
        result = await engineComplete(db, {
          systemPrompt, history,
          message: `${incoming.text}\n\n[Tool result — ${call.tool}]\n${toolResult.text}\n\nNow answer the customer using this tool result. Do not output another tool call.`,
          agentModel: agent.model ?? undefined,
        });
      }
      const reply = (result.text ?? '').trim();
      if (!reply) { releaseAgentExecution(db, page.userId); return { action: 'none_empty' }; }

      // Send with ONE retry on transient failures (network /
      // rate-limit class). Auth/permission errors are not
      // retried — retrying them cannot help. A final failure is
      // recorded as a FAILED outgoing message so the owner sees
      // it in the inbox instead of the reply silently vanishing.
      const sendOnce = async (): Promise<string | null> => {
        if (isComment && incoming.commentId) {
          const r = await metaReplyToComment(cred, incoming.commentId, reply);
          return r.id;
        }
        const r = await metaSendMessage(cred, conversation.peerId, reply);
        return r.messageId;
      };
      let sentId: string | null = null;
      let sendErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { sentId = await sendOnce(); sendErr = null; break; }
        catch (e) {
          sendErr = e;
          const transient = e instanceof MetaError && (e.code === 'UNREACHABLE' || e.code === 'BAD_RESPONSE');
          if (!transient) break;
        }
      }
      if (sendErr) {
        recordOutgoing(db, conversation.id, 'ai', reply, null, 'failed');
        writeAudit(db, 'system', 'social_send_failed', { target: `conversation:${conversation.id}`, detail: { error: sendErr instanceof Error ? sendErr.message.slice(0, 200) : 'unknown' } });
        return { action: 'none_send_error' };
      }
      recordOutgoing(db, conversation.id, 'ai', reply, sentId);
      return { action: 'replied' };
    } catch (e) {
      releaseAgentExecution(db, page.userId); // provider failure never eats the business's quota
      console.error('[social] reply pipeline AI error:', e instanceof Error ? e.message : e);
      return { action: 'none_ai_error' };
    }
  } catch (e) {
    console.error('[social] reply pipeline error:', e instanceof Error ? e.message : e);
    return { action: 'none_send_error' };
  }
}
