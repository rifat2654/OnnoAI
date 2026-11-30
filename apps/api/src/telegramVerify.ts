import { createHmac, timingSafeEqual } from 'node:crypto';

/** Verify Telegram Mini App initData (official HMAC scheme). Returns user id or null. */
export function verifyInitData(initData: string, botToken: string): { id: number; username?: string; first_name: string; last_name?: string } | null {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');
    const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const computed = createHmac('sha256', secret).update(dataCheck).digest('hex');
    const a = Buffer.from(computed); const b = Buffer.from(hash);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const userRaw = params.get('user');
    if (!userRaw) return null;
    return JSON.parse(userRaw);
  } catch { return null; }
}
