import { Bot, InlineKeyboard, Keyboard } from 'grammy';
import { config, isOwner } from './config.js';
import { SECTIONS, getSection } from './sections.js';
import { registerUser, getUser, countUsers, countPublished, countPublishedAgents, getSystemAgent, ensureActiveConversation, listConversationMessages, getToolPrefs, setToolFavorite, markToolUsed, type Db } from './db.js';
import { getAccountSummary, getSettings, saveSettings } from './accountInfo.js';
import { engineComplete } from './ai/engine.js';
import { admit, finalize, getStoredPair, recordDirect, getAiLimits, countQuotaUsed } from './usage.js';
import { getToolPreset } from './toolPresets.js';
import { loadToolCatalog, getCatalogTool, catName, catDesc, catBlocker, type CatalogTool } from './toolCatalog.js';
import { extractText, documentTurnText } from './files.js';
import { recordReferral } from './referrals.js';
import { mintSsoToken } from './sso.js';
import { getExtProvider, extQuotaStatus, reserveExtLaunch } from './extGateway.js';
import { getAccountByUserId } from './auth.js';
import { importTelegramPhoto } from './telegramPhoto.js';

export const BTN = {
  agents: '🤖 Onno Agents', flow: '⚡ Onno Flow', tools: '🧰 AI Tools',
  market: '🛒 Onno Market', books: '📚 Onno Books', academy: '🎓 Onno Academy',
  account: '👤 My Account', about: 'ℹ️ About Onno AI', help: '❓ Help',
  website: '🌐 Open Onno AI Website',
} as const;

/* Bot language system (owner spec 2026-12-03): ONE shared per-user
 * preference (user_settings.language — the same row the Mini App
 * uses), two bot languages. Design choice, per the owner's §5: the
 * bot offers only English/বাংলা; it READS the shared value
 * ('bn' → Bangla; 'en'/'hi'/'ar' → English bot texts) and WRITES
 * only 'en'/'bn', merged over the user's existing settings so no
 * other field (theme, notifications, response language, KB/memory
 * switches) and no other surface's behaviour is ever disturbed.
 * A 'hi'/'ar' preference is left stored untouched unless the user
 * explicitly picks a language in the bot. Default for new users:
 * English (the settings default). Section buttons are product
 * names (Onno Agents, Onno Flow, …) and stay identical in both
 * languages — like the Mini App's section titles; the generic
 * interface labels (account/about/help/website/language/back)
 * are localized per language below. */
type BotLang = 'en' | 'bn';
export const BOT_LABELS: Record<BotLang, { account: string; about: string; help: string; website: string; language: string; back: string }> = {
  en: { account: BTN.account, about: BTN.about, help: BTN.help, website: BTN.website, language: '🌐 Language', back: '⬅️ Back to Menu' },
  bn: { account: '👤 আমার অ্যাকাউন্ট', about: 'ℹ️ Onno AI সম্পর্কে', help: '❓ সাহায্য', website: '🌐 Onno AI ওয়েবসাইট খুলুন', language: '🌐 ভাষা', back: '⬅️ মেনুতে ফিরুন' },
};

const LABEL_TO_SECTION: Record<string, string> = {
  [BTN.agents]: 'agents', [BTN.flow]: 'flow',
  [BTN.market]: 'market', [BTN.books]: 'books', [BTN.academy]: 'academy',
};

export function mainKeyboard(lang: BotLang = 'en'): Keyboard {
  const L = BOT_LABELS[lang];
  const kb = new Keyboard()
    .text(BTN.agents).text(BTN.flow).row()
    .text(BTN.tools).text(BTN.market).row()
    .text(BTN.books).text(BTN.academy).row()
    .text(L.account).text(L.about).row()
    .text(L.help).text(L.language).row()
    .text(L.website);
  if (config.webAppUrl) kb.row().webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`);
  return kb.resized().persistent();
}

function backKeyboard(lang: BotLang = 'en'): InlineKeyboard {
  return new InlineKeyboard().text(BOT_LABELS[lang].back, 'menu');
}

/* The user's bot language: the shared Mini App preference, mapped
 * to the two bot languages. Pure read — never writes. */
export function langOf(db: Db, telegramId: number | null): BotLang {
  const u = telegramId != null ? getUser(db, telegramId) : undefined;
  return u && getSettings(db, u.id).language === 'bn' ? 'bn' : 'en';
}

/* A language pick inside the bot: merges ONLY the language field
 * over the user's current settings (same merge discipline as
 * PUT /api/me/settings), so every other preference survives. */
export function setBotLanguage(db: Db, userId: number, lang: BotLang): void {
  const cur = getSettings(db, userId);
  if (cur.language !== lang) saveSettings(db, userId, { ...cur, language: lang });
}

/* Market/Books reply. The empty-catalog branch previously said
 * "🚧 Coming Soon" (found live 2026-12-02: Market has 0 published
 * products, so the bot called the LIVE Market "coming soon" while
 * About/Help/the website all say it is live). An empty catalog is not
 * an unbuilt section — mirror the Agents pattern: live, just empty. */
export function catalogText(s: { emoji: string; title: string; tagline: string }, n: number, lang: BotLang = 'en'): string {
  if (lang === 'bn') {
    return n > 0
      ? `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${n}টি পণ্য পাওয়া যাচ্ছে</b> — Mini App খুলে দেখুন, খুঁজুন ও বিস্তারিত দেখুন।`
      : `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${s.title} লাইভ</b> — এখানে এখনো কোনো পণ্য প্রকাশিত হয়নি। Owner প্রকাশ করলেই Mini App-এ দেখা যাবে।`;
  }
  return n > 0
    ? `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${n} product${n === 1 ? '' : 's'} available</b> — open the Mini App to browse, search and view details.`
    : `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${s.title} is live</b> — no products have been published here yet. New products will appear in the Mini App as soon as the Owner publishes them.`;
}

export function sectionText(id: string, lang: BotLang = 'en'): string {
  const s = getSection(id)!;
  // Status-aware (button audit fix, 2026-12-02): this text previously
  // hardcoded "Coming Soon" for every section — including LIVE ones —
  // so the bot told users Studio/Flow/Academy were unbuilt while the
  // Mini App had them fully working.
  if (s.status === 'live') {
    if (lang === 'bn') return `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>লাইভ</b> — Mini App খুলে ${s.title} ব্যবহার করুন।`;
    return `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>Live</b> — open the Mini App to use ${s.title}.`;
  }
  if (lang === 'bn') return `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n🚧 <b>শীঘ্রই আসছে</b>\nএই সেকশনটি তৈরি হচ্ছে। চালু হলেই এখানে সবার আগে জানানো হবে!`;
  return `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n🚧 <b>Coming Soon</b>\nThis section is under development. Stay tuned — we will announce the launch here first!`;
}

export function accountText(db: Db, telegramId: number): string {
  const u = getUser(db, telegramId);
  if (!u) return langOf(db, telegramId) === 'bn' ? 'রেজিস্টার করতে প্রথমে /start চাপুন।' : 'Please tap /start first to register.';
  const bn = getSettings(db, u.id).language === 'bn';
  // Same summary the Mini App shows — one backend, one truth.
  const s = getAccountSummary(db, u);
  const role = s.profile.role === 'Owner' ? '👑 Owner' : '👤 Customer';
  const emailLine = s.account
    ? `Email: ${s.account.email} (${s.account.emailVerified ? '✅ verified' : 'not verified yet'})`
    : 'Email: not linked yet — create your account in the Mini App';
  const refLine = s.referral.campaignEnabled
    ? (bn ? `রেফারেল: ${s.referral.verifiedCount}টি যাচাইকৃত (${s.referral.premiumDays} দিনের Premium-এর দিকে ${s.referral.progressInCycle}/${s.referral.required})`
          : `Referrals: ${s.referral.verifiedCount} verified (${s.referral.progressInCycle}/${s.referral.required} toward ${s.referral.premiumDays} days Premium)`)
    : (bn ? `রেফারেল: ${s.referral.verifiedCount}টি যাচাইকৃত — রেফারেল পুরস্কার এখনো চালু হয়নি`
          : `Referrals: ${s.referral.verifiedCount} verified — referral rewards are not active yet`);
  // Agents trial/subscription line — from the same agentBillingStatus
  // payload the Mini App + website render (one truth, three surfaces).
  const ab = s.agentsBilling;
  const agentsLine = bn
    ? (ab.state === 'trial' ? `Agents: 🎁 Free Trial — আর ${ab.trial?.daysRemaining ?? 0} দিন (শেষ ${String(ab.trial?.expiresAt ?? '').slice(0, 10)})`
      : ab.state === 'subscribed' ? `Agents: ${ab.plan?.name ?? ''} plan (${ab.subscription?.status ?? ''})`
      : ab.state === 'trial_expired' ? 'Agents: ⏰ Free Trial শেষ — plan নিলে আবার চালু হবে; আপনার agent ও data নিরাপদ'
      : ab.state === 'owner' ? 'Agents: 👑 Owner — unlimited'
      : 'Agents: 🎁 30 দিনের Free Trial — প্রথম agent বানালেই শুরু হবে')
    : (ab.state === 'trial' ? `Agents: 🎁 Free Trial — ${ab.trial?.daysRemaining ?? 0} days left (ends ${String(ab.trial?.expiresAt ?? '').slice(0, 10)})`
      : ab.state === 'subscribed' ? `Agents: ${ab.plan?.name ?? ''} plan (${ab.subscription?.status ?? ''})`
      : ab.state === 'trial_expired' ? 'Agents: ⏰ Free Trial ended — subscribe to resume; your agents and data are safe'
      : ab.state === 'owner' ? 'Agents: 👑 Owner — unlimited'
      : 'Agents: 🎁 30-day Free Trial — starts when you create your first agent');
  if (bn) {
    const emailLineBn = s.account
      ? `ইমেইল: ${s.account.email} (${s.account.emailVerified ? '✅ যাচাইকৃত' : 'এখনো যাচাই হয়নি'})`
      : 'ইমেইল: এখনো যুক্ত হয়নি — Mini App-এ আপনার অ্যাকাউন্ট তৈরি করুন';
    return `👤 <b>আমার অ্যাকাউন্ট</b>\n\nনাম: ${s.profile.name}\nইউজারনেম: ${s.profile.username ? '@' + s.profile.username : '—'}\nTelegram ID: <code>${s.profile.telegramId}</code>\nভূমিকা: ${role}\n${emailLineBn}\nসদস্যপদ: ${s.membership.tier} (${s.membership.status})${s.membership.expiresAt ? ` — ${String(s.membership.expiresAt).slice(0, 10)} পর্যন্ত` : ''}\n${agentsLine}\nকেনাকাটা: ${s.purchases.length}\n${refLine}\nসদস্য হয়েছেন: ${s.profile.memberSince}\nঅবস্থা: ✅ নিবন্ধিত\n\nসম্পূর্ণ অ্যাকাউন্ট সেটিংস, কেনাকাটা ও নিরাপত্তা Mini App-এ — 🌐 Open Onno AI App চাপুন।`;
  }
  return `👤 <b>My Account</b>\n\nName: ${s.profile.name}\nUsername: ${s.profile.username ? '@' + s.profile.username : '—'}\nTelegram ID: <code>${s.profile.telegramId}</code>\nRole: ${role}\n${emailLine}\nMembership: ${s.membership.tier} (${s.membership.status})${s.membership.expiresAt ? ` — until ${String(s.membership.expiresAt).slice(0, 10)}` : ''}\n${agentsLine}\nPurchases: ${s.purchases.length}\n${refLine}\nMember since: ${s.profile.memberSince}\nStatus: ✅ Registered\n\nFull account settings, purchases and security live in the Mini App — tap 🌐 Open Onno AI App.`;
}

export const ABOUT_TEXT = `ℹ️ <b>About Onno AI</b>\n\nOnno AI is an all-in-one AI platform — agents, automation, 100+ AI tools with a website & app builder, digital market, books and academy — in one place, inside Telegram.\n\nEverything is live — tap 🧰 AI Tools here, or open the Mini App to explore.`;
export const HELP_TEXT = `❓ <b>Help</b>\n\n• Tap any menu button below to explore Onno AI\n• Agents, Flow, Market, Books and Academy are <b>live</b> — and 🧰 <b>AI Tools</b> runs 100+ tools (writing, OCR, translation, the Website & App Builder and more) right in this chat or in the Mini App\n• 🌐 <b>Open ONNO AI App</b> opens the Mini App\n• 🌐 <b>Open Onno AI Website</b> opens the full website — with a linked email account you are logged in automatically\n• Use /menu anytime to see the main menu\n• Use /account to see your registration\n\nNeed human help? Stay in this chat — support will be announced soon.`;
export function aboutText(lang: BotLang = 'en'): string {
  if (lang === 'bn') return `ℹ️ <b>Onno AI সম্পর্কে</b>\n\nOnno AI একটি অল-ইন-ওয়ান AI প্ল্যাটফর্ম — এজেন্ট, অটোমেশন, ১০০+ AI টুলসসহ ওয়েবসাইট ও অ্যাপ বিল্ডার, ডিজিটাল মার্কেট, বই ও একাডেমি — এক জায়গায়, টেলিগ্রামের ভেতরেই।\n\nসবই লাইভ — এখানে 🧰 AI Tools চাপুন, অথবা Mini App খুলে ঘুরে দেখুন।`;
  return ABOUT_TEXT;
}
export function helpText(lang: BotLang = 'en'): string {
  if (lang === 'bn') return `❓ <b>সাহায্য</b>\n\n• Onno AI ঘুরে দেখতে নিচের যেকোনো মেনু বোতাম চাপুন\n• Agents, Flow, Market, Books ও Academy <b>লাইভ</b> — আর 🧰 <b>AI Tools</b>-এ ১০০+ টুল (লেখা, OCR, অনুবাদ, ওয়েবসাইট ও অ্যাপ বিল্ডারসহ) এই চ্যাটেই বা Mini App-এ চলে\n• 🌐 <b>Open ONNO AI App</b> Mini App খোলে\n• 🌐 <b>Open Onno AI Website</b> পুরো ওয়েবসাইট খোলে — ইমেইল অ্যাকাউন্ট যুক্ত থাকলে নিজে থেকেই লগ ইন হয়ে যাবে\n• প্রধান মেনু দেখতে যেকোনো সময় /menu ব্যবহার করুন\n• আপনার নিবন্ধন দেখতে /account ব্যবহার করুন\n\nমানুষের সাহায্য দরকার? এই চ্যাটেই থাকুন — শীঘ্রই সাপোর্টের ঘোষণা আসবে।`;
  return HELP_TEXT;
}
export function welcomeText(firstName: string, lang: BotLang = 'en'): string {
  if (lang === 'bn') return `👋 <b>Onno AI</b>-তে স্বাগতম, ${firstName}!\n\nআপনার অল-ইন-ওয়ান AI প্ল্যাটফর্ম — টেলিগ্রামের ভেতরেই।\n\n🤖 Agents  •  ⚡ Flow  •  🧰 AI Tools\n🛒 Market  •  📚 Books  •  🎓 Academy\n\nসবই <b>লাইভ</b> ✅ — ঘুরে দেখতে নিচে একটি বেছে নিন।`;
  return `👋 Welcome to <b>Onno AI</b>, ${firstName}!\n\nYour all-in-one AI platform — right inside Telegram.\n\n🤖 Agents  •  ⚡ Flow  •  🧰 AI Tools\n🛒 Market  •  📚 Books  •  🎓 Academy\n\nEverything is <b>live</b> ✅ — choose below to explore.`;
}
const MENU_TITLE: Record<BotLang, string> = {
  en: '🏠 <b>Onno AI — Main Menu</b>\nChoose a section:',
  bn: '🏠 <b>Onno AI — প্রধান মেনু</b>\nএকটি সেকশন বেছে নিন:',
};

export function createBot(db: Db): Bot {
  const bot = new Bot(config.botToken || 'test-token');

  const ensure = (ctx: any) => {
    if (!ctx.from) return undefined;
    return registerUser(db, {
      telegramId: ctx.from.id, username: ctx.from.username,
      firstName: ctx.from.first_name ?? '', lastName: ctx.from.last_name, languageCode: ctx.from.language_code,
    });
  };

  bot.command('start', async (ctx) => {
    // Referral deep links look like /start ref_<code>: attribute NEW users only.
    const isNew = ctx.from ? !getUser(db, ctx.from.id) : false;
    const u = ensure(ctx);
    if (u) void importTelegramPhoto(db, u); // registration: cache the Telegram photo as the default avatar
    const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
    if (isNew && u && payload.startsWith('ref_')) recordReferral(db, payload.slice(4), u.id);
    const lang = u ? langOf(db, u.telegram_id) : 'en';
    await ctx.reply(welcomeText(ctx.from?.first_name ?? 'friend', lang), { parse_mode: 'HTML', reply_markup: mainKeyboard(lang) });
    if (u?.role === 'owner') await ctx.reply(lang === 'bn' ? '👑 Owner access পেয়েছেন। Owner panel-এর জন্য /owner চাপুন।' : '👑 Owner access recognized. Use /owner for the owner panel.', { reply_markup: mainKeyboard(lang) });
  });
  bot.command('menu', async (ctx) => { ensure(ctx); const lang = ctx.from ? langOf(db, ctx.from.id) : 'en'; await ctx.reply(MENU_TITLE[lang], { parse_mode: 'HTML', reply_markup: mainKeyboard(lang) }); });
  bot.command('account', async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard(ctx.from ? langOf(db, ctx.from.id) : 'en') }); });
  bot.command('help', async (ctx) => { ensure(ctx); const lang = ctx.from ? langOf(db, ctx.from.id) : 'en'; await ctx.reply(helpText(lang), { parse_mode: 'HTML', reply_markup: backKeyboard(lang) }); });
  bot.command('about', async (ctx) => { ensure(ctx); const lang = ctx.from ? langOf(db, ctx.from.id) : 'en'; await ctx.reply(aboutText(lang), { parse_mode: 'HTML', reply_markup: backKeyboard(lang) }); });

  /* 🌐 Language — the bot's own switch for the shared preference.
   * The picker shows the CURRENT language with a ✅; picking one
   * writes only the language field (setBotLanguage) and the very
   * next message — the main menu below — is already in the new
   * language. */
  const sendLanguageMenu = async (ctx: any) => {
    const u = ensure(ctx);
    if (!u) return;
    const lang = langOf(db, u.telegram_id);
    const kb = new InlineKeyboard()
      .text(lang === 'en' ? '🇬🇧 English ✅' : '🇬🇧 English', 'lang:en')
      .text(lang === 'bn' ? '🇧🇩 বাংলা ✅' : '🇧🇩 বাংলা', 'lang:bn');
    await ctx.reply(lang === 'bn' ? '🌐 <b>ভাষা</b>\n\nআপনার ভাষা বেছে নিন:' : '🌐 <b>Language</b>\n\nChoose your language:', { parse_mode: 'HTML', reply_markup: kb });
  };
  bot.hears([BOT_LABELS.en.language, BOT_LABELS.bn.language], sendLanguageMenu);
  bot.callbackQuery(/^lang:(en|bn)$/, async (ctx) => {
    const u = ensure(ctx);
    if (!u) return;
    const picked = ctx.match[1] as BotLang;
    setBotLanguage(db, u.id, picked);
    await ctx.answerCallbackQuery({ text: picked === 'bn' ? '✅ ভাষা বাংলা করা হয়েছে' : '✅ Language set to English' });
    try { await ctx.editMessageText(picked === 'bn' ? '🌐 <b>ভাষা:</b> বাংলা 🇧🇩' : '🌐 <b>Language:</b> English 🇬🇧', { parse_mode: 'HTML' }); } catch { /* message too old to edit — the menu below still confirms */ }
    await ctx.reply(MENU_TITLE[picked], { parse_mode: 'HTML', reply_markup: mainKeyboard(picked) });
  });

  // Owner-only panel — secure: silently ignored for non-owners.
  bot.command('owner', async (ctx) => {
    if (!ctx.from || !isOwner(ctx.from.id)) return;
    ensure(ctx);
    const lang = langOf(db, ctx.from.id);
    if (lang === 'bn') {
      await ctx.reply(`👑 <b>Owner Panel — Onno AI</b>\n\nনিবন্ধিত ব্যবহারকারী: <b>${countUsers(db)}</b>\nপ্রকাশিত পণ্য: <b>${countPublished(db)}</b>\nBot: @${config.botUsername}\n\n📦 <b>পণ্য ব্যবস্থাপনা:</b> Owner Dashboard খুলুন${config.webAppUrl ? ` — ${config.webAppUrl.replace(/\/$/, '')}/admin` : ''} এবং ADMIN_SECRET দিয়ে লগ ইন করে পণ্য যোগ, সম্পাদনা, প্রকাশ বা সরান।\n\nPayments ও selling এখনো চালু নয় — সেটা হবে আপনি বললেই।`, { parse_mode: 'HTML' });
      return;
    }
    await ctx.reply(`👑 <b>Owner Panel — Onno AI</b>\n\nRegistered users: <b>${countUsers(db)}</b>\nPublished products: <b>${countPublished(db)}</b>\nBot: @${config.botUsername}\n\n📦 <b>Product management:</b> open your Owner Dashboard${config.webAppUrl ? ` — ${config.webAppUrl.replace(/\/$/, '')}/admin` : ''} and log in with your ADMIN_SECRET to add, edit, publish or remove products.\n\nPayments & selling are NOT activated yet — that comes when you say so.`, { parse_mode: 'HTML' });
  });

  /* ============ Universal Workspace: 🧰 AI Tools in the bot ============
   * The bot presents the SAME catalog as the Mini App and website
   * (toolCatalog.ts loads tools.js — one source of truth). AI-preset
   * tools run right here in chat (text / photo / voice / document
   * input); workspace tools route to the Mini App; pending tools state
   * their real blocker. Favorites + recents sync via user_tool_prefs. */
  const pendingTool = new Map<number, { toolId: string; at: number }>();
  const takePendingTool = (telegramId: number): CatalogTool | null => {
    const p = pendingTool.get(telegramId);
    if (!p) return null;
    pendingTool.delete(telegramId);
    if (Date.now() - p.at > 10 * 60 * 1000) return null;
    return getCatalogTool(p.toolId);
  };
  const toolsHomeText = (lang: BotLang) => lang === 'bn'
    ? '🧰 <b>AI Tools</b>\n\nএকটি বিভাগ বেছে নিন — যেসব টুল সত্যিই চলে সেগুলো এই চ্যাটেই চলবে।'
    : '🧰 <b>AI Tools</b>\n\nChoose a category — tools that are live run right here in this chat.';
  const toolsHomeKb = (userId: number, lang: BotLang): InlineKeyboard => {
    const { cats } = loadToolCatalog();
    const kb = new InlineKeyboard();
    const prefs = getToolPrefs(db, userId);
    if (prefs.favorites.length) kb.text(`⭐ ${prefs.favorites.length}`, 'tools:favs').row();
    cats.forEach((c, i) => {
      kb.text(`${c.icon} ${lang === 'bn' && c.name.bn ? c.name.bn : c.name.en}`, `tools:cat:${c.id}`);
      if (i % 2 === 1) kb.row();
    });
    return kb;
  };
  const sendToolsHome = async (ctx: any) => {
    const u = ensure(ctx);
    if (!u) return;
    const lang = langOf(db, u.telegram_id);
    await ctx.reply(toolsHomeText(lang), { parse_mode: 'HTML', reply_markup: toolsHomeKb(u.id, lang) });
  };
  const toolListKb = (list: CatalogTool[], lang: BotLang, backData: string): InlineKeyboard => {
    const kb = new InlineKeyboard();
    for (const tool of list) kb.text(`${tool.icon} ${catName(tool, lang)}${tool.status === 'pending' ? ' ⏳' : ''}`, `tools:open:${tool.id}`).row();
    kb.text(lang === 'bn' ? '⬅️ বিভাগসমূহ' : '⬅️ Categories', backData);
    return kb;
  };
  const toolDetail = async (ctx: any, tool: CatalogTool) => {
    const u = ensure(ctx);
    if (!u) return;
    const lang = langOf(db, u.telegram_id);
    const prefs = getToolPrefs(db, u.id);
    const isFav = prefs.favorites.includes(tool.id);
    const lines = [
      `${tool.icon} <b>${catName(tool, lang)}</b>`,
      catDesc(tool, lang),
      '',
      tool.status === 'active'
        ? (lang === 'bn' ? '✅ <b>চালু</b> — এই টুলটি এখন ব্যবহার করা যায়।' : '✅ <b>Active</b> — this tool works now.')
        : `⏳ <b>${lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending'}</b> — ${catBlocker(tool, lang)}`,
    ];
    if (tool.status === 'active' && tool.engine === 'external') {
      const p = getExtProvider(db, tool.id);
      const q = extQuotaStatus(db, u.id);
      if (p) {
        lines.push('', lang === 'bn'
          ? `🌐 <b>Provider:</b> ${p.name} — processing হবে তাদের site-এ, Onno AI-এর ভেতরে নয়।`
          : `🌐 <b>Provider:</b> ${p.name} — processing happens on their site, not inside Onno AI.`);
        lines.push(lang === 'bn' ? p.noteBn : p.noteEn);
        lines.push('', lang === 'bn'
          ? `🎟️ External AI Tools — আজ ${q.limit}টির মধ্যে ${q.remaining}টি launch বাকি।`
          : `🎟️ External AI Tools — ${q.remaining}/${q.limit} launches remaining today.`);
      }
    }
    const kb = new InlineKeyboard();
    if (tool.status === 'active' && tool.engine === 'ai') kb.text(lang === 'bn' ? '▶️ এখানে ব্যবহার করুন' : '▶️ Use it here', `tools:use:${tool.id}`).row();
    if (tool.status === 'active' && tool.engine === 'external') kb.text(lang === 'bn' ? '🌐 External Tool খুলুন' : '🌐 Open External Tool', `tools:ext:${tool.id}`).row();
    if (tool.status === 'active' && tool.engine !== 'ai' && tool.engine !== 'external' && config.webAppUrl) kb.webApp(lang === 'bn' ? '🌐 অ্যাপে খুলুন' : '🌐 Open in the app', `${config.webAppUrl.replace(/\/$/, '')}/app?tool=${encodeURIComponent(tool.id)}`).row();
    if (tool.status === 'active') kb.text(isFav ? '⭐' : '☆', `tools:fav:${tool.id}`);
    kb.text(lang === 'bn' ? '⬅️ তালিকা' : '⬅️ List', `tools:cat:${tool.cat}`);
    try { await ctx.editMessageText(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb }); }
    catch { await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb }); }
  };
  const runBotTool = async (ctx: any, u: any, tool: CatalogTool, input: { text?: string; attachment?: { kind: 'image' | 'audio'; mime: string; dataBase64: string }; docText?: string }) => {
    const lang = langOf(db, u.telegram_id);
    const preset = tool.preset ? getToolPreset(tool.preset) : null;
    if (!preset) { await ctx.reply(lang === 'bn' ? 'এই টুলটি এখানে চালানো যায় না — Mini App-এ খুলুন।' : 'This tool runs in the Mini App — open it there.'); return; }
    const limits = getAiLimits(db);
    if (limits.dailyCap > 0 && countQuotaUsed(db, u.id) >= limits.dailyCap) {
      await ctx.reply(lang === 'bn' ? '⏳ আজকের AI ব্যবহারের সীমা শেষ। আগামীকাল আবার চেষ্টা করুন।' : '⏳ You have reached today\u2019s AI usage limit. Please try again tomorrow.');
      return;
    }
    await ctx.reply(`${tool.icon} ${catName(tool, lang)} — ${lang === 'bn' ? 'চলছে…' : 'working…'}`);
    const message = input.docText ?? input.text ?? preset.filePrompt;
    try {
      const r = await engineComplete(db, {
        systemPrompt: preset.system + (lang === 'bn' ? '\nRespond in Bengali (বাংলা).' : ''),
        history: [],
        message,
        attachments: input.attachment ? [input.attachment] : undefined,
      });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'bot-tool:' + tool.id, attempts: (r.attempts ?? []).map((a) => ({ model: a.model, httpStatus: typeof a.status === 'number' ? a.status : null, latencyMs: a.latencyMs })) });
      markToolUsed(db, u.id, tool.id);
      const out = r.text || (lang === 'bn' ? 'কোনো ফলাফল পাওয়া যায়নি।' : 'No result was produced.');
      for (let i = 0; i < out.length; i += 3800) await ctx.reply(out.slice(i, i + 3800));
    } catch {
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'error', routingReason: 'bot-tool-error:' + tool.id, attempts: [] });
      await ctx.reply(lang === 'bn' ? '❌ টুলটি এখন শেষ করতে পারেনি। একটু পরে আবার চেষ্টা করুন।' : '❌ The tool could not finish just now. Please try again in a moment.');
    }
  };

  bot.command('tools', sendToolsHome);
  bot.hears(BTN.tools, sendToolsHome);
  bot.callbackQuery('tools:cats', async (ctx) => {
    const u = ensure(ctx);
    if (!u) return;
    await ctx.answerCallbackQuery();
    const lang = langOf(db, u.telegram_id);
    try { await ctx.editMessageText(toolsHomeText(lang), { parse_mode: 'HTML', reply_markup: toolsHomeKb(u.id, lang) }); }
    catch { await sendToolsHome(ctx); }
  });
  bot.callbackQuery('tools:favs', async (ctx) => {
    const u = ensure(ctx);
    if (!u) return;
    await ctx.answerCallbackQuery();
    const lang = langOf(db, u.telegram_id);
    const prefs = getToolPrefs(db, u.id);
    const list = prefs.favorites.map((id) => getCatalogTool(id)).filter(Boolean) as CatalogTool[];
    if (!list.length) { await ctx.reply(lang === 'bn' ? 'এখনো কোনো পছন্দের টুল নেই।' : 'No favorite tools yet.'); return; }
    await ctx.reply(`⭐ <b>${lang === 'bn' ? 'পছন্দের টুল' : 'Favorite tools'}</b>`, { parse_mode: 'HTML', reply_markup: toolListKb(list, lang, 'tools:cats') });
  });
  bot.callbackQuery(/^tools:cat:(.+)$/, async (ctx) => {
    const u = ensure(ctx);
    if (!u) return;
    await ctx.answerCallbackQuery();
    const lang = langOf(db, u.telegram_id);
    const catId = ctx.match[1];
    const { cats, tools } = loadToolCatalog();
    const cat = cats.find((c) => c.id === catId);
    const list = tools.filter((t) => t.cat === catId);
    if (!cat || !list.length) return;
    const title = `${cat.icon} <b>${lang === 'bn' && cat.name.bn ? cat.name.bn : cat.name.en}</b>`;
    try { await ctx.editMessageText(title, { parse_mode: 'HTML', reply_markup: toolListKb(list, lang, 'tools:cats') }); }
    catch { await ctx.reply(title, { parse_mode: 'HTML', reply_markup: toolListKb(list, lang, 'tools:cats') }); }
  });
  bot.callbackQuery(/^tools:open:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const tool = getCatalogTool(ctx.match[1]);
    if (tool) await toolDetail(ctx, tool);
  });
  bot.callbackQuery(/^tools:fav:(.+)$/, async (ctx) => {
    const u = ensure(ctx);
    if (!u) return;
    const tool = getCatalogTool(ctx.match[1]);
    if (!tool) return;
    const prefs = getToolPrefs(db, u.id);
    const nowFav = !prefs.favorites.includes(tool.id);
    setToolFavorite(db, u.id, tool.id, nowFav);
    await ctx.answerCallbackQuery({ text: nowFav ? '⭐' : '☆' });
    await toolDetail(ctx, tool);
  });
  bot.callbackQuery(/^tools:use:(.+)$/, async (ctx) => {
    const u = ensure(ctx);
    if (!u || !ctx.from) return;
    const tool = getCatalogTool(ctx.match[1]);
    if (!tool || tool.engine !== 'ai') return;
    await ctx.answerCallbackQuery();
    pendingTool.set(ctx.from.id, { toolId: tool.id, at: Date.now() });
    const lang = langOf(db, u.telegram_id);
    const hint = tool.needsFile === 'image'
      ? (lang === 'bn' ? 'এবার একটি ছবি পাঠান (চাইলে ক্যাপশনে নির্দেশনা লিখুন), অথবা শুধু লেখা পাঠান।' : 'Now send a photo (add instructions as the caption if you like), or just send text.')
      : tool.needsFile === 'audio'
        ? (lang === 'bn' ? 'এবার একটি voice message বা অডিও পাঠান, অথবা লেখা পাঠান।' : 'Now send a voice message or audio, or just send text.')
        : tool.needsFile === 'document'
          ? (lang === 'bn' ? 'এবার একটি ডকুমেন্ট (PDF/TXT) পাঠান, অথবা লেখা পাঠান।' : 'Now send a document (PDF/TXT), or just send text.')
          : (lang === 'bn' ? 'এবার আপনার লেখাটি পাঠান।' : 'Now send your text.');
    await ctx.reply(`${tool.icon} <b>${catName(tool, lang)}</b>\n\n${hint}\n\n<i>${lang === 'bn' ? 'বাতিল করতে /menu চাপুন।' : 'Tap /menu to cancel.'}</i>`, { parse_mode: 'HTML' });
  });
  bot.callbackQuery(/^tools:ext:(.+)$/, async (ctx) => {
    const u = ensure(ctx);
    if (!u || !ctx.from) return;
    const tool = getCatalogTool(ctx.match[1]);
    if (!tool || tool.engine !== 'external') return;
    const lang = langOf(db, u.telegram_id);
    // Idempotent per tap target: re-delivery of the same callback
    // (same message) returns the original launch without counting.
    const msgId = ctx.callbackQuery.message?.message_id ?? 0;
    const r = reserveExtLaunch(db, u.id, tool.id, `bot:${u.id}:${msgId}:${tool.id}`);
    if (!r.ok) {
      await ctx.answerCallbackQuery({
        text: r.reason === 'quota_exhausted'
          ? (lang === 'bn' ? 'আজকের External AI Tool limit শেষ।' : 'Your daily External AI Tool limit has been reached.')
          : (lang === 'bn' ? 'Provider আপাতত unavailable।' : 'This provider is temporarily unavailable.'),
        show_alert: true,
      });
      return;
    }
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard().url(lang === 'bn' ? `🌐 ${r.provider} খুলুন` : `🌐 Open ${r.provider}`, r.url);
    await ctx.reply(
      `${tool.icon} <b>${catName(tool, lang)}</b>\n\n` +
      (lang === 'bn'
        ? `নিচের বোতামে চাপ দিলে ${r.provider} খুলবে — processing হবে সেখানেই।\n🎟️ আজ ${r.quota.limit}টির মধ্যে ${r.quota.remaining}টি launch বাকি।`
        : `Tap the button below to open ${r.provider} — processing happens there.\n🎟️ ${r.quota.remaining}/${r.quota.limit} launches remaining today.`),
      { parse_mode: 'HTML', reply_markup: kb });
  });
  bot.on('message:photo', async (ctx) => {
    const u = ensure(ctx);
    if (!u || !ctx.from) return;
    const lang = langOf(db, u.telegram_id);
    const tool = takePendingTool(ctx.from.id);
    if (!tool) {
      await ctx.reply(lang === 'bn' ? 'ছবি পেয়েছি 📷 — ছবি নিয়ে AI-এর উত্তর পেতে Mini App-এর চ্যাটে পাঠান, অথবা 🧰 AI Tools থেকে OCR / Image Understanding বেছে তারপর ছবি পাঠান।' : 'Got your photo 📷 — for AI answers about images, send it in the Mini App chat, or pick OCR / Image Understanding in 🧰 AI Tools and then send the photo.', { reply_markup: mainKeyboard(lang) });
      return;
    }
    try {
      const photo = ctx.message.photo[ctx.message.photo.length - 1];
      const gf = await ctx.api.getFile(photo.file_id);
      const resp = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${gf.file_path}`);
      const buf = Buffer.from(await resp.arrayBuffer());
      await runBotTool(ctx, u, tool, {
        text: ctx.message.caption || undefined,
        attachment: { kind: 'image', mime: 'image/jpeg', dataBase64: buf.toString('base64') },
      });
    } catch {
      await ctx.reply(lang === 'bn' ? '❌ ছবিটা ডাউনলোড করা যায়নি। আবার চেষ্টা করুন।' : '❌ I could not download that photo. Please try again.');
    }
  });
  bot.on('message:document', async (ctx) => {
    const u = ensure(ctx);
    if (!u || !ctx.from) return;
    const lang = langOf(db, u.telegram_id);
    const tool = takePendingTool(ctx.from.id);
    if (!tool) return; // no tool selected: stay silent like before
    try {
      const doc = ctx.message.document;
      if ((doc.file_size ?? 0) > 15 * 1024 * 1024) { await ctx.reply(lang === 'bn' ? '❌ ফাইলটি অনেক বড় (সর্বোচ্চ ১৫ MB)।' : '❌ That file is too large (max 15 MB).'); return; }
      const gf = await ctx.api.getFile(doc.file_id);
      const resp = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${gf.file_path}`);
      const buf = Buffer.from(await resp.arrayBuffer());
      const name = doc.file_name || 'document';
      const extracted = await extractText(buf, doc.mime_type || '', name);
      const preset = tool.preset ? getToolPreset(tool.preset) : null;
      await runBotTool(ctx, u, tool, { docText: documentTurnText(name, extracted, ctx.message.caption || (preset ? preset.filePrompt : '')) });
    } catch {
      await ctx.reply(lang === 'bn' ? '❌ ডকুমেন্টটা পড়া যায়নি। আবার চেষ্টা করুন।' : '❌ I could not read that document. Please try again.');
    }
  });

  bot.hears(Object.keys(LABEL_TO_SECTION), async (ctx) => {
    ensure(ctx);
    const lang: BotLang = ctx.from ? langOf(db, ctx.from.id) : 'en';
    const id = LABEL_TO_SECTION[ctx.message!.text!];
    if (id === 'agents') {
      const s = getSection(id)!;
      const n = countPublishedAgents(db);
      const text = lang === 'bn'
        ? (n > 0
          ? `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${n}টি এজেন্ট পাওয়া যাচ্ছে</b> — Mini App খুলে তাদের সাথে চ্যাট শুরু করুন।`
          : `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>Onno Agents লাইভ</b> — এখনো কোনো এজেন্ট প্রকাশিত হয়নি। প্রকাশিত হলেই Mini App-এ দেখা যাবে।`)
        : (n > 0
          ? `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${n} agent${n === 1 ? '' : 's'} available</b> — open the Mini App to meet them and start chatting.`
          : `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>Onno Agents is live</b> — no agents have been published yet. New agents will appear in the Mini App as soon as they are published.`);
      const kb = new InlineKeyboard();
      if (config.webAppUrl) kb.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app?section=${id}`).row();
      kb.text(BOT_LABELS[lang].back, 'menu');
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
      return;
    }
    if (id === 'market' || id === 'books') {
      const s = getSection(id)!;
      const n = countPublished(db, id);
      const text = catalogText(s, n, lang);
      const kb = new InlineKeyboard();
      if (config.webAppUrl) kb.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app?section=${id}`).row();
      kb.text(BOT_LABELS[lang].back, 'menu');
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
      return;
    }
    // Flow / Studio / Academy: same treatment as the other live
    // sections — an Open App button, not just Back (button audit fix).
    const kb2 = new InlineKeyboard();
    if (config.webAppUrl) kb2.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app?section=${id}`).row();
    kb2.text(BOT_LABELS[lang].back, 'menu');
    await ctx.reply(sectionText(id, lang), { parse_mode: 'HTML', reply_markup: kb2 });
  });
  /* hears match BOTH languages' labels for the localized buttons:
   * a keyboard rendered before a language switch (or an old chat's
   * keyboard) still works after it. Product-name buttons (sections,
   * AI Tools) are identical in both languages and need one entry. */
  bot.hears([BTN.account, BOT_LABELS.bn.account], async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard(ctx.from ? langOf(db, ctx.from.id) : 'en') }); });
  bot.hears([BTN.about, BOT_LABELS.bn.about], async (ctx) => { ensure(ctx); const lang = ctx.from ? langOf(db, ctx.from.id) : 'en'; await ctx.reply(aboutText(lang), { parse_mode: 'HTML', reply_markup: backKeyboard(lang) }); });
  bot.hears([BTN.help, BOT_LABELS.bn.help], async (ctx) => { ensure(ctx); const lang = ctx.from ? langOf(db, ctx.from.id) : 'en'; await ctx.reply(helpText(lang), { parse_mode: 'HTML', reply_markup: backKeyboard(lang) }); });
  bot.hears([BTN.website, BOT_LABELS.bn.website], async (ctx) => {
    const u = ensure(ctx);
    if (!u || !ctx.from) return;
    const bn = langOf(db, ctx.from.id) === 'bn';
    const site = (config.webAppUrl || 'https://onnoai-production.up.railway.app').replace(/\/$/, '');
    const acc = getAccountByUserId(db, u.id);
    if (acc?.email_verified_at) {
      // Fresh one-time SSO link, minted for THIS Telegram user only.
      const url = `${site}/api/auth/telegram-sso?token=${mintSsoToken(db, u.id)}`;
      await ctx.reply(
        bn ? '🌐 নিচের বোতাম চাপুন — ওয়েবসাইটে আপনার অ্যাকাউন্টে নিজে থেকেই লগ ইন হয়ে যাবে। (লিংকটি একবারই ব্যবহার করা যাবে, মেয়াদ ৫ মিনিট।)'
           : '🌐 Tap below — the website will open already logged in to your account. (One-time link, valid for 5 minutes.)',
        { reply_markup: new InlineKeyboard().url('🌐 Open Onno AI Website', url) },
      );
    } else {
      await ctx.reply(
        bn ? '🌐 নিচের বোতাম চাপলে ওয়েবসাইট খুলবে। ওয়েবসাইটে লগ ইন বা অ্যাকাউন্ট খুলতে পারবেন — Mini App-এ ইমেইল অ্যাকাউন্ট যুক্ত থাকলে পরেরবার নিজে থেকেই লগ ইন হবে।'
           : '🌐 Tap below to open the website. You can log in or create an account there — once your email account is linked in the Mini App, this button will log you in automatically.',
        { reply_markup: new InlineKeyboard().url('🌐 Open Onno AI Website', site + '/') },
      );
    }
  });

  bot.callbackQuery('menu', async (ctx) => {
    await ctx.answerCallbackQuery();
    const lang = ctx.from ? langOf(db, ctx.from.id) : 'en';
    await ctx.reply(MENU_TITLE[lang], { parse_mode: 'HTML', reply_markup: mainKeyboard(lang) });
  });
  /* Button audit fix (2026-12-02): the old `section:<id>` callbackQuery
   * handlers were removed — no keyboard in any version ever emitted
   * `section:` callback data (verified by grep across src/), so they
   * were unreachable dead code that made the surface look wired when
   * it was not. Section navigation happens through the reply keyboard
   * (bot.hears) instead. */
  /* Phase 3 — Telegram voice messages: download → Gemini transcription
   * (audio attachment through the unified engine) → a normal Onno Chat
   * turn in the user's system-agent conversation. The send runs through
   * the same admission/finalizer as the Mini App (idempotent per
   * file_unique_id — a redelivered update replays the stored answer;
   * the daily quota applies). Failures are reported honestly. */
  bot.on('message:voice', async (ctx) => {
    const u = ensure(ctx);
    const voice = ctx.message?.voice;
    if (!u || !voice) return;
    const lang = langOf(db, u.telegram_id);
    /* A 🧰 AI Tool waiting for input takes this voice message: audio
     * tools receive the clip itself; other tools receive its
     * transcript as their text input. */
    if (ctx.from) {
      const tool = takePendingTool(ctx.from.id);
      if (tool) {
        try {
          const file = await ctx.api.getFile(voice.file_id);
          if (!file.file_path) throw new Error('Telegram returned no file path');
          const resp = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${file.file_path}`);
          if (!resp.ok) throw new Error('download failed');
          const buf = Buffer.from(await resp.arrayBuffer());
          const att = { kind: 'audio' as const, mime: voice.mime_type || 'audio/ogg', dataBase64: buf.toString('base64') };
          if (tool.needsFile === 'audio' || tool.preset === 'transcribe') {
            await runBotTool(ctx, u, tool, { attachment: att });
          } else {
            const tp = getToolPreset('transcribe')!;
            const tr = await engineComplete(db, { systemPrompt: tp.system, history: [], message: tp.filePrompt, attachments: [att] });
            await runBotTool(ctx, u, tool, { text: tr.text || tp.filePrompt });
          }
        } catch {
          await ctx.reply(lang === 'bn' ? '❌ ভয়েসটা প্রসেস করা যায়নি। আবার চেষ্টা করুন।' : '❌ I could not process that voice message. Please try again.');
        }
        return;
      }
    }
    const agent = getSystemAgent(db);
    const conversationId = ensureActiveConversation(db, u.id, agent.id);
    const clientMessageId = `tgvoice-${voice.file_unique_id}`.slice(0, 80);
    const admission = admit(db, {
      userId: u.id, agentId: agent.id, conversationId, clientMessageId,
      taskType: 'chat', enforceQuota: true, routeMode: 'auto', routingReason: 'auto:telegram_voice',
    });
    if (admission.kind === 'stored') {
      const pair = getStoredPair(db, conversationId, clientMessageId);
      if (pair) await ctx.reply(pair.reply, { reply_markup: mainKeyboard(lang) });
      return;
    }
    if (admission.kind === 'in_progress') {
      await ctx.reply(lang === 'bn' ? '⏳ আগের মেসেজের উত্তর এখনো তৈরি হচ্ছে, একটু অপেক্ষা করুন…' : '⏳ Still answering your previous message — one moment…');
      return;
    }
    if (admission.kind === 'quota') {
      await ctx.reply(lang === 'bn' ? 'আজকের মেসেজ সীমা শেষ। আগামীকাল আবার চেষ্টা করুন।' : "You've reached today's message limit. It resets at midnight (Dhaka time).");
      return;
    }
    const requestId = admission.requestId;
    try {
      await ctx.reply(lang === 'bn' ? '🎙️ শুনছি…' : '🎙️ Listening…');
      const file = await ctx.api.getFile(voice.file_id);
      if (!file.file_path) throw new Error('Telegram returned no file path');
      const resp = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${file.file_path}`);
      if (!resp.ok) throw new Error('Voice download failed');
      const buf = Buffer.from(await resp.arrayBuffer());
      const tr = await engineComplete(db, {
        systemPrompt: 'Transcribe the attached audio exactly, in its original language. Output ONLY the transcript text.',
        history: [], message: 'Transcribe this voice message.',
        attachments: [{ kind: 'audio', mime: voice.mime_type ?? 'audio/ogg', dataBase64: buf.toString('base64') }],
      });
      const transcript = tr.text.trim();
      if (!transcript) throw new Error('Empty transcript');
      const history = listConversationMessages(db, u.id, agent.id, conversationId, 20).reverse()
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
      const answer = await engineComplete(db, { systemPrompt: agent.system_prompt, history, message: transcript });
      finalize(db, requestId, 'ok', {
        provider: answer.provider, model: answer.model,
        promptTokens: answer.usage?.promptTokens ?? null, completionTokens: answer.usage?.completionTokens ?? null,
        attempts: (answer.attempts ?? []).map((a) => ({ model: a.model, httpStatus: typeof a.status === 'number' ? a.status : null, latencyMs: a.latencyMs })),
        pair: {
          userId: u.id, agentId: agent.id, conversationId,
          userContent: transcript, assistantContent: answer.text, clientMessageId,
        },
      });
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      await ctx.reply(`🎙️ <i>${esc(transcript.slice(0, 500))}</i>\n\n${esc(answer.text)}`, { parse_mode: 'HTML', reply_markup: mainKeyboard(lang) });
    } catch (e) {
      finalize(db, requestId, 'error', {});
      console.error('[bot] voice handling failed:', e instanceof Error ? e.message : e);
      await ctx.reply(lang === 'bn' ? '❌ ভয়েস মেসেজটা প্রসেস করতে পারিনি। আবার চেষ্টা করুন।' : '❌ I could not process that voice message. Please try again.');
    }
  });

  bot.on('message:text', async (ctx) => {
    const u = ensure(ctx);
    const lang: BotLang = ctx.from ? langOf(db, ctx.from.id) : 'en';
    /* A tool chosen from 🧰 AI Tools is waiting for this text. */
    if (u && ctx.from && ctx.message.text && !ctx.message.text.startsWith('/')) {
      const tool = takePendingTool(ctx.from.id);
      if (tool) { await runBotTool(ctx, u, tool, { text: ctx.message.text }); return; }
    }
    await ctx.reply(lang === 'bn' ? 'নিচের মেনু ব্যবহার করুন 👇 অথবা /menu চাপুন' : 'Use the menu below 👇 or tap /menu', { reply_markup: mainKeyboard(lang) });
  });
  return bot;
}
