/**
 * WhatsApp Business Cloud API client (WhatsApp program
 * Phase A) — Meta Graph API v21.0, same platform as the
 * FB/IG connector. Credentials live ONLY in the Vault
 * (access token + phone number ID per business).
 *
 * Reads: phone-number info (connection test), message
 * templates with approval status. Writes: send text (inside
 * the 24h service window — enforced by callers), send an
 * APPROVED template (the only business-initiated message
 * allowed outside the window), mark-as-read. Sending is
 * idempotent at the conversation layer via the pipeline's
 * dedupe + one-retry rule, mirroring the FB/IG pipeline.
 */
const GRAPH = 'https://graph.facebook.com/v21.0';

export interface WhatsAppCred { accessToken: string; phoneNumberId: string }
export class WhatsAppError extends Error {
  code: 'AUTH_FAILED' | 'PERMISSION' | 'NOT_FOUND' | 'UNREACHABLE' | 'BAD_RESPONSE';
  constructor(code: WhatsAppError['code'], message: string) { super(message); this.code = code; }
}

type FetchFn = (url: string, init?: any) => Promise<any>;
let fetchImpl: FetchFn = (url, init) => fetch(url, init);
export function setWhatsAppFetch(fn: FetchFn): void { fetchImpl = fn; }

async function waCall(cred: WhatsAppCred, path: string, init: any = {}): Promise<any> {
  let res: any;
  try {
    res = await fetchImpl(`${GRAPH}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${cred.accessToken}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new WhatsAppError('UNREACHABLE', 'Could not reach WhatsApp (graph.facebook.com). Please try again.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (!res.ok || data?.error) {
    const e = data?.error ?? {};
    const code = Number(e.code ?? 0);
    if (code === 190 || code === 102 || res.status === 401) throw new WhatsAppError('AUTH_FAILED', `WhatsApp rejected the access token: ${String(e.message ?? 'unauthorized')}`);
    if ([200, 10, 283, 2200].includes(code) || res.status === 403) throw new WhatsAppError('PERMISSION', `WhatsApp refused this request (permission): ${String(e.message ?? res.status)}`);
    if (code === 100 || res.status === 404) throw new WhatsAppError('NOT_FOUND', `WhatsApp did not find that resource: ${String(e.message ?? 'not found')}`);
    throw new WhatsAppError('BAD_RESPONSE', `WhatsApp API error: ${String(e.message ?? `HTTP ${res.status}`)}`);
  }
  return data;
}

export interface WhatsAppPhoneInfo {
  phoneNumberId: string; displayPhone: string; verifiedName: string;
  qualityRating: string; platformType: string; status: string;
}
export async function waGetPhoneInfo(cred: WhatsAppCred): Promise<WhatsAppPhoneInfo> {
  const d = await waCall(cred, `/${cred.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,platform_type,status`);
  return {
    phoneNumberId: String(d?.id ?? cred.phoneNumberId),
    displayPhone: String(d?.display_phone_number ?? ''),
    verifiedName: String(d?.verified_name ?? ''),
    qualityRating: String(d?.quality_rating ?? ''),
    platformType: String(d?.platform_type ?? ''),
    status: String(d?.status ?? ''),
  };
}
/** Connection test = a real phone-info read. */
export const waTestConnection = waGetPhoneInfo;

export async function waSendText(cred: WhatsAppCred, to: string, body: string): Promise<{ messageId: string }> {
  const d = await waCall(cred, `/${cred.phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body, preview_url: false } }),
  });
  const id = d?.messages?.[0]?.id;
  if (!id) throw new WhatsAppError('BAD_RESPONSE', 'WhatsApp did not return a message id for the sent message.');
  return { messageId: String(id) };
}

export async function waSendTemplate(cred: WhatsAppCred, to: string, templateName: string, languageCode: string): Promise<{ messageId: string }> {
  const d = await waCall(cred, `/${cred.phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: templateName, language: { code: languageCode } } }),
  });
  const id = d?.messages?.[0]?.id;
  if (!id) throw new WhatsAppError('BAD_RESPONSE', 'WhatsApp did not return a message id for the template message.');
  return { messageId: String(id) };
}

export async function waMarkRead(cred: WhatsAppCred, messageId: string): Promise<void> {
  await waCall(cred, `/${cred.phoneNumberId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: messageId }),
  });
}

export interface WhatsAppTemplate { name: string; status: string; category: string; language: string }
export async function waListTemplates(cred: WhatsAppCred, wabaId: string): Promise<WhatsAppTemplate[]> {
  if (!wabaId) throw new WhatsAppError('BAD_RESPONSE', 'This connection has no WhatsApp Business Account ID (WABA ID) saved — add it to the connection to list templates.');
  const d = await waCall(cred, `/${wabaId}/message_templates?fields=name,status,category,language&limit=100`);
  const rows = Array.isArray(d?.data) ? d.data : [];
  return rows.map((r: any) => ({ name: String(r?.name ?? ''), status: String(r?.status ?? ''), category: String(r?.category ?? ''), language: String(r?.language ?? '') }));
}

/* ---------- Webhook parsing (object: whatsapp_business_account) ---------- */
export type WhatsAppEvent =
  | { kind: 'message'; phoneNumberId: string; from: string; fromName: string; mid: string; type: string; text: string; timestamp: number }
  | { kind: 'status'; phoneNumberId: string; mid: string; status: 'sent' | 'delivered' | 'read' | 'failed'; error: string | null };

const MEDIA_LABELS: Record<string, string> = {
  image: '[Photo]', video: '[Video]', audio: '[Voice message]', voice: '[Voice message]',
  document: '[Document]', sticker: '[Sticker]', location: '[Location]', contacts: '[Contact]',
};

export function parseWhatsAppWebhook(body: any): WhatsAppEvent[] {
  const events: WhatsAppEvent[] = [];
  if (!body || body.object !== 'whatsapp_business_account') return events;
  for (const entry of Array.isArray(body.entry) ? body.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      if (change?.field !== 'messages') continue;
      const value = change.value ?? {};
      const phoneNumberId = String(value.metadata?.phone_number_id ?? '');
      if (!phoneNumberId) continue;
      const names = new Map<string, string>();
      for (const c of Array.isArray(value.contacts) ? value.contacts : []) {
        if (c?.wa_id) names.set(String(c.wa_id), String(c.profile?.name ?? ''));
      }
      for (const m of Array.isArray(value.messages) ? value.messages : []) {
        const type = String(m?.type ?? '');
        let text = '';
        if (type === 'text') text = String(m?.text?.body ?? '');
        else if (type === 'button') text = String(m?.button?.text ?? '');
        else if (type === 'interactive') text = String(m?.interactive?.button_reply?.title ?? m?.interactive?.list_reply?.title ?? '[Interactive reply]');
        else text = MEDIA_LABELS[type] ?? '[Message]';
        if (type === 'image' && m?.image?.caption) text = String(m.image.caption);
        if (type === 'document' && m?.document?.caption) text = String(m.document.caption);
        events.push({
          kind: 'message', phoneNumberId,
          from: String(m?.from ?? ''), fromName: names.get(String(m?.from ?? '')) ?? '',
          mid: String(m?.id ?? ''), type, text,
          timestamp: Number(m?.timestamp ?? 0) * 1000,
        });
      }
      for (const s of Array.isArray(value.statuses) ? value.statuses : []) {
        const st = String(s?.status ?? '');
        if (!['sent', 'delivered', 'read', 'failed'].includes(st)) continue;
        const err = Array.isArray(s?.errors) && s.errors.length ? String(s.errors[0]?.title ?? s.errors[0]?.message ?? 'send failed') : null;
        events.push({ kind: 'status', phoneNumberId, mid: String(s?.id ?? ''), status: st as WhatsAppEvent extends { status: infer S } ? S : never, error: err });
      }
    }
  }
  return events;
}
