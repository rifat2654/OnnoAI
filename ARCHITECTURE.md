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

## User accounts & authentication (BUILT 2026-11-30)
- Telegram identity is PRIMARY: Mini App auth verifies Telegram initData; returning verified users enter automatically
- Email/password layer LINKED to the Telegram user: `accounts` (unique email, unique user_id — duplicates impossible at DB level), passwords hashed with scrypt + per-password salt, never stored/logged/returned in plaintext
- Registration on first Mini App entry → 6-digit email verification code (15-min expiry, only its hash stored, new code invalidates old) → verified account
- Login (email+password, requires verified email) issues a 30-day session; only the token hash is stored. Sessions power the future website login
- Password recovery: generic-response forgot flow (no email enumeration) + hashed reset code; password change from Profile settings invalidates all sessions
- Profile settings in My Account: display name edit, password change, email + verification status
- Email SENDING is provider-ready (`src/mailer.ts`, SMTP env vars) but intentionally NOT configured yet, per the owner's explicit instruction — do not ask him for email credentials until sending setup becomes necessary. Until then the UI honestly says email delivery is being set up

## Product management (BUILT 2026-11-30, per owner's updated priority)
- `products` table + `orders` table (orders prepared only — no rows until payments activate)
- Owner Dashboard at `/admin` (login = ADMIN_SECRET, same pattern as ClickGrow): full CRUD, cover image upload (JPG/PNG/WebP), digital file upload (PDF/ZIP/EPUB/DOCX/TXT/MP3/MP4, 50MB), section (Market/Books) + category, regular + optional discount price (Taka, validated server-side), draft/published status, publish/hide anytime, customer-style preview, delete (removes files too)
- Owner API under `/api/owner/products*` — every route requires the admin secret or a verified Owner Telegram ID; customers get 403
- Customer side: `/api/products` returns published only; Mini App Market/Books views have search + category filters, product cards, detail page and Buy Now. Free products with a file download immediately; paid downloads return 402 until payments activate (PAYMENTS_ENABLED env, default false)
- Uploads live in `uploads/` beside the database (Railway: /data/uploads) so they survive redeploys
- Catalog starts EMPTY — no sample/demo products, ever (owner's rule)

## Future-ready (NOT built yet, by design)
- Products/sales — OWNER'S STANDING RULES (Rifat, 2026-11-30): Rifat alone decides what ONNO AI sells; he will provide the complete product categories and details separately, later, and will create/prepare all products himself. Do NOT create sample products or fake listings. Do NOT activate selling or payment features until he provides the real list. When built, product management must be Owner-controlled: initially only the Owner can add, edit, publish or remove products. Keep Onno Market and Onno Books ready for this integration. Technical path when approved: add `products` + `orders` tables as a new migration; Market/Books sections flip to `live` in sections.ts; an Owner-only product management module (bot /owner flow + authenticated API) writes products — customers only ever see published items.
- Payments: add a payment provider module behind /api/payments/*; bot checkout via Telegram Payments / provider link
- AI Agents: add `agents` service module; Agents section calls it via the existing authenticated /api layer
- Website: public website can reuse /api/config and the same auth/config contracts
