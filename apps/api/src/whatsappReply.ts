/**
 * WhatsApp AI reply pipeline (WhatsApp program Phases C+D+H) —
 * the sibling of the FB/IG pipeline (socialReply.ts): the same
 * FIXED, per-agent-configured pipeline, the same grounding
 * contract (§5: KB + real store tools only, never invent), the
 * same §8 handover, metering, hourly cap and one-retry send.
 * Flow remains the automation center; this is not a builder.
 *
 * WhatsApp-specific policy (Phase H):
 *  - Consent: a customer's first inbound message is their
 *    opt-in (they messaged the business). STOP / unsubscribe
 *    keywords opt the conversation out instantly — no AI
 *    reply, no template sends — until the customer opts back
 *    in with START. An opt-out is never argued with.
 *  - The 24-hour service window governs OWNER-initiated
 *    messages (enforced in the inbox routes); a reply to a
 *    just-received message is always inside the window by
 *    definition, so the pipeline simply replies.
 *  - Media messages (photo/voice/document without a caption
 *    question) are stored for the owner in the inbox but not
 *    auto-answered — the AI answers text.
 *  - Duplicate webhook deliveries never reach here: ingestion
 *    dedupes by wamid first.
 */
import type { Db } from './db.js';
import { getAgent, writeAudit } from './db.js';
import { getCredentialPayload } from './vault.js';
import { engineComplete } from './ai/engine.js';
import { validTools, toolInstruction, extractToolCall, runTool, logToolRun } from './tools.js';
import { listAgentKbDocIds, retrieveKbScoped, kbContextBlock } from './kb.js';
import { consumeAgentExecution, releaseAgentExecution } from './agentBilling.js';
import { notifyUser } from './flow.js';
import { isSensitive, HOLDING_MESSAGE } from './socialReply.js';
import { waSendText, waMarkRead, WhatsAppError, type WhatsAppCred } from './whatsapp.js';
import {
  getSocialConfigByCredential, setConversationMode, setConversationOptedOut, recordOutgoing, listMessages,
  type WhatsAppNumber, type SocialConversation,
} from './social.js';

export type WhatsAppAction =
  | 'replied' | 'handover' | 'opted_out' | 'opted_in'
  | 'none_no_config' | 'none_disabled' | 'none_human_mode' | 'none_opted_out'
  | 'none_media' | 'none_rate_capped' | 'none_billing_gate'
  | 'none_ai_error' | 'none_send_error' | 'none_empty';

const HOURLY_AI_CAP = 20;
const OPT_OUT_RE = /^(stop|unsubscribe|cancel|end|quit|বন্ধ|বন্ধ করুন|স্টপ)\b/i;
const OPT_IN_RE = /^(start|subscribe|yes|চালু|শুরু)\b/i;
const TEXT_TYPES = new Set(['text', 'button', 'interactive']);

export async function processIncomingWhatsApp(
  db: Db,
  num: WhatsAppNumber,
  conversation: SocialConversation,
  incoming: { text: string; type: string; mid: string },
): Promise<{ action: WhatsAppAction }> {
  try {
    const text = (incoming.text ?? '').trim();

    // Consent first — before config, before everything.
    if (OPT_OUT_RE.test(text)) {
      setConversationOptedOut(db, num.userId, conversation.id, true);
      writeAudit(db, 'system', 'whatsapp_opt_out', { target: `conversation:${conversation.id}` });
      return { action: 'opted_out' };
    }
    if (conversation.optedOut) {
      if (OPT_IN_RE.test(text)) {
        setConversationOptedOut(db, num.userId, conversation.id, false);
        writeAudit(db, 'system', 'whatsapp_opt_in', { target: `conversation:${conversation.id}` });
        return { action: 'opted_in' };
      }
      return { action: 'none_opted_out' };
    }

    const config = getSocialConfigByCredential(db, num.credentialId);
    if (!config) return { action: 'none_no_config' };
    const agent = getAgent(db, config.agentId);
    if (!agent || agent.owner_user_id !== num.userId) return { action: 'none_no_config' };
    if (conversation.mode === 'human') return { action: 'none_human_mode' };
    if (!config.autoMessages) return { action: 'none_disabled' };
    if (!TEXT_TYPES.has(incoming.type)) return { action: 'none_media' };

    const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(num.userId) as { id: number; telegram_id: number | null } | undefined;
    if (!owner) return { action: 'none_no_config' };
    const payload = (() => { try { return getCredentialPayload(db, num.userId, num.credentialId); } catch { return null; } })();
    if (!payload?.accessToken || !payload?.phoneNumberId) return { action: 'none_send_error' };
    const cred: WhatsAppCred = { accessToken: payload.accessToken, phoneNumberId: payload.phoneNumberId };

    // §8 handover.
    if (isSensitive(text, config.handoverKeywords)) {
      setConversationMode(db, num.userId, conversation.id, 'human');
      try {
        const r = await waSendText(cred, conversation.peerId, HOLDING_MESSAGE);
        recordOutgoing(db, conversation.id, 'ai', HOLDING_MESSAGE, r.messageId);
      } catch { /* handover + alert matter more */ }
      notifyUser(db, num.userId, {
        kind: 'social_handover',
        title: '🙋 A customer needs human help',
        body: `whatsapp — "${text.slice(0, 200)}"\nOpen the Unified Inbox to take over.`,
      });
      writeAudit(db, 'system', 'social_handover', { target: `conversation:${conversation.id}`, detail: { channel: 'whatsapp' } });
      return { action: 'handover' };
    }

    const recent = db.prepare(
      `SELECT COUNT(*) AS c FROM social_messages WHERE conversation_id = ? AND origin = 'ai' AND created_at >= datetime('now', '-1 hour')`,
    ).get(conversation.id) as unknown as { c: number };
    if (recent.c >= HOURLY_AI_CAP) return { action: 'none_rate_capped' };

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
        + '\n\nYou are answering a customer of this business on WhatsApp. '
        + 'Use ONLY facts from the tools and the knowledge excerpts provided. NEVER invent a price, stock level, delivery time or order status. '
        + 'If the needed fact is not available, say clearly that you do not have it and that the team can help — do not guess. '
        + 'Keep replies short. ' + toneLine + langLine;
      if (kbDocIds.length) {
        const hits = retrieveKbScoped(db, num.userId, kbDocIds, text, 4);
        systemPrompt += kbContextBlock(hits);
      }
      if (agentTools.length) systemPrompt += toolInstruction(agentTools);

      const historyRows = listMessages(db, num.userId, conversation.id, 12) ?? [];
      const history = historyRows.slice(0, -1).map((m) => ({
        role: (m.direction === 'in' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: m.body,
      }));
      let result = await engineComplete(db, { systemPrompt, history, message: text, agentModel: agent.model ?? undefined });
      const call = agentTools.length ? extractToolCall(result.text) : null;
      if (call && agentTools.includes(call.tool)) {
        const toolResult = await runTool(db, call.tool, call.args, { userId: num.userId, kbDocIds, kbUserId: num.userId, storeOwnerId: num.userId });
        logToolRun(db, agent.id, num.userId, call.tool, call.args, toolResult);
        result = await engineComplete(db, {
          systemPrompt, history,
          message: `${text}\n\n[Tool result — ${call.tool}]\n${toolResult.text}\n\nNow answer the customer using this tool result. Do not output another tool call.`,
          agentModel: agent.model ?? undefined,
        });
      }
      const reply = (result.text ?? '').trim();
      if (!reply) { releaseAgentExecution(db, num.userId); return { action: 'none_empty' }; }

      // One retry on transient failure only; a final failure is
      // stored as FAILED so the owner sees it in the inbox.
      let sentId: string | null = null;
      let sendErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { sentId = (await waSendText(cred, conversation.peerId, reply)).messageId; sendErr = null; break; }
        catch (e) {
          sendErr = e;
          const transient = e instanceof WhatsAppError && (e.code === 'UNREACHABLE' || e.code === 'BAD_RESPONSE');
          if (!transient) break;
        }
      }
      if (sendErr) {
        recordOutgoing(db, conversation.id, 'ai', reply, null, 'failed');
        writeAudit(db, 'system', 'whatsapp_send_failed', { target: `conversation:${conversation.id}`, detail: { error: sendErr instanceof Error ? sendErr.message.slice(0, 200) : 'unknown' } });
        return { action: 'none_send_error' };
      }
      recordOutgoing(db, conversation.id, 'ai', reply, sentId);
      // Blue ticks for the answered message — best-effort.
      try { await waMarkRead(cred, incoming.mid); } catch { /* cosmetic */ }
      return { action: 'replied' };
    } catch {
      releaseAgentExecution(db, num.userId);
      return { action: 'none_ai_error' };
    }
  } catch {
    return { action: 'none_ai_error' };
  }
}
