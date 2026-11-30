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
- Products/sales: add `products` + `orders` tables as a new migration; Market section flips to `live` in sections.ts
- Payments: add a payment provider module behind /api/payments/*; bot checkout via Telegram Payments / provider link
- AI Agents: add `agents` service module; Agents section calls it via the existing authenticated /api layer
- Website: public website can reuse /api/config and the same auth/config contracts
