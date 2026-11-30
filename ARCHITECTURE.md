# ONNO AI — Architecture (Foundation)

## Stack (same proven stack as ClickGrow)
TypeScript • grammY (Telegram Bot) • Express API • SQLite (node:sqlite, WAL) • Static Mini App served by the API — one Railway service, one domain.

## Layout
- `apps/api/src/config.ts` — env config; Owner IDs come ONLY from `OWNER_TELEGRAM_IDS`
- `apps/api/src/sections.ts` — the six sections, single source of truth (bot + Mini App + API)
- `apps/api/src/db.ts` — users (registration, owner/customer role) + app_config (future-ready)
- `apps/api/src/bot.ts` — welcome, reply-keyboard navigation, Coming Soon, Account/Help/About, /owner panel
- `apps/api/src/app.ts` — /health, /api/config, /api/auth/telegram (verified initData), /api/me, /api/owner/stats, /app (Mini App)
- `apps/api/src/telegramVerify.ts` — official Telegram initData HMAC verification
- `apps/api/public/miniapp/` — mobile-friendly Mini App placeholder (Telegram theme-aware)

## Security
- BOT_TOKEN only in env (Railway Variables / local .env), never in code, chat or frontend.
- Owner = numeric Telegram ID in env; role is re-derived on every /start, never self-claimed.
- Mini App auth verifies Telegram's HMAC signature server-side.
- Production startup refuses to run without BOT_TOKEN, OWNER_TELEGRAM_IDS and a 16+ char ADMIN_SECRET, or with dev auth on.

## Future-ready (NOT built yet, by design)
- Products/sales — OWNER'S STANDING RULES (Rifat, 2026-11-30): Rifat alone decides what ONNO AI sells; he will provide the complete product categories and details separately, later, and will create/prepare all products himself. Do NOT create sample products or fake listings. Do NOT activate selling or payment features until he provides the real list. When built, product management must be Owner-controlled: initially only the Owner can add, edit, publish or remove products. Keep ONNO Market and ONNO Books ready for this integration. Technical path when approved: add `products` + `orders` tables as a new migration; Market/Books sections flip to `live` in sections.ts; an Owner-only product management module (bot /owner flow + authenticated API) writes products — customers only ever see published items.
- Payments: add a payment provider module behind /api/payments/*; bot checkout via Telegram Payments / provider link
- AI Agents: add `agents` service module; Agents section calls it via the existing authenticated /api layer
- Website: public website can reuse /api/config and the same auth/config contracts
