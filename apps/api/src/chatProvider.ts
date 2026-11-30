/**
 * Pluggable AI chat provider layer.
 *
 * ONE interface (ChatProvider) — the rest of the app never talks to a
 * provider directly. The default implementation targets Google Gemini
 * (free tier, HTTPS API — same pattern as Brevo). If no API key is
 * configured, isConfigured() is false and the chat API answers honestly
 * ("AI is not connected yet") — never fake or echo replies.
 *
 * To switch providers later, implement ChatProvider and call
 * setChatProvider() at boot (tests do exactly that with a fake).
 */
export interface ChatHistoryItem { role: 'user' | 'assistant'; content: string }

export interface ChatProvider {
  readonly name: string;
  isConfigured(): boolean;
  complete(opts: {
    systemPrompt: string;
    history: ChatHistoryItem[];
    message: string;
    model?: string | null;
  }): Promise<string>;
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';

export const geminiProvider: ChatProvider = {
  name: 'gemini',
  isConfigured() {
    return !!process.env.GEMINI_API_KEY;
  },
  async complete({ systemPrompt, history, message, model }) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not configured');
    const useModel = (model && model.trim()) || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    const contents = [
      ...history.map((h) => ({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: h.content }] })),
      { role: 'user', parts: [{ text: message }] },
    ];
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(useModel)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
          contents,
          generationConfig: { maxOutputTokens: 1024, temperature: 0.7 },
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Gemini HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    if (!text) throw new Error('Gemini returned an empty reply');
    return text;
  },
};

let active: ChatProvider = geminiProvider;
export function getChatProvider(): ChatProvider { return active; }
export function setChatProvider(p: ChatProvider): void { active = p; }
export function aiConfigured(): boolean { return active.isConfigured(); }
