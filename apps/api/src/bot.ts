import { Bot, InlineKeyboard, Keyboard } from 'grammy';
import { config, isOwner } from './config.js';
import { SECTIONS, getSection } from './sections.js';
import { registerUser, getUser, countUsers, countPublished, countPublishedAgents, getSystemAgent, ensureActiveConversation, listConversationMessages, type Db } from './db.js';
import { getAccountSummary, getSettings } from './accountInfo.js';
import { engineComplete } from './ai/engine.js';
import { admit, finalize, getStoredPair } from './usage.js';
import { recordReferral } from './referrals.js';
import { mintSsoToken } from './sso.js';
import { getAccountByUserId } from './auth.js';
import { importTelegramPhoto } from './telegramPhoto.js';

export const BTN = {
  agents: '🤖 Onno Agents', flow: '⚡ Onno Flow', studio: '🛠️ Onno Studio',
  market: '🛒 Onno Market', books: '📚 Onno Books', academy: '🎓 Onno Academy',
  account: '👤 My Account', about: 'ℹ️ About Onno AI', help: '❓ Help',
  website: '🌐 Open Onno AI Website',
} as const;

const LABEL_TO_SECTION: Record<string, string> = {
  [BTN.agents]: 'agents', [BTN.flow]: 'flow', [BTN.studio]: 'studio',
  [BTN.market]: 'market', [BTN.books]: 'books', [BTN.academy]: 'academy',
};

export function mainKeyboard(): Keyboard {
  const kb = new Keyboard()
    .text(BTN.agents).text(BTN.flow).row()
    .text(BTN.studio).text(BTN.market).row()
    .text(BTN.books).text(BTN.academy).row()
    .text(BTN.account).text(BTN.about).row()
    .text(BTN.help).text(BTN.website);
  if (config.webAppUrl) kb.row().webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`);
  return kb.resized().persistent();
}

function backKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text('⬅️ Back to Menu', 'menu');
}

/* Bot texts ship in English + Bengali (Phase 1 §C1): the user's saved
 * Mini App language drives the bot too — one preference, both surfaces.
 * (hi/ar users get English bot texts for now; the Mini App itself is
 * fully translated in all four languages.) Keyboard button labels stay
 * as product names, exactly like the Mini App's section titles. */
type BotLang = 'en' | 'bn';
function langOf(db: Db, telegramId: number | null): BotLang {
  const u = telegramId != null ? getUser(db, telegramId) : undefined;
  return u && getSettings(db, u.id).language === 'bn' ? 'bn' : 'en';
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

function accountText(db: Db, telegramId: number): string {
  const u = getUser(db, telegramId);
  if (!u) return 'Please tap /start first to register.';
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
  if (bn) {
    const emailLineBn = s.account
      ? `ইমেইল: ${s.account.email} (${s.account.emailVerified ? '✅ যাচাইকৃত' : 'এখনো যাচাই হয়নি'})`
      : 'ইমেইল: এখনো যুক্ত হয়নি — Mini App-এ আপনার অ্যাকাউন্ট তৈরি করুন';
    return `👤 <b>আমার অ্যাকাউন্ট</b>\n\nনাম: ${s.profile.name}\nইউজারনেম: ${s.profile.username ? '@' + s.profile.username : '—'}\nTelegram ID: <code>${s.profile.telegramId}</code>\nভূমিকা: ${role}\n${emailLineBn}\nসদস্যপদ: ${s.membership.tier} (${s.membership.status})${s.membership.expiresAt ? ` — ${String(s.membership.expiresAt).slice(0, 10)} পর্যন্ত` : ''}\nকেনাকাটা: ${s.purchases.length}\n${refLine}\nসদস্য হয়েছেন: ${s.profile.memberSince}\nঅবস্থা: ✅ নিবন্ধিত\n\nসম্পূর্ণ অ্যাকাউন্ট সেটিংস, কেনাকাটা ও নিরাপত্তা Mini App-এ — 🌐 Open Onno AI App চাপুন।`;
  }
  return `👤 <b>My Account</b>\n\nName: ${s.profile.name}\nUsername: ${s.profile.username ? '@' + s.profile.username : '—'}\nTelegram ID: <code>${s.profile.telegramId}</code>\nRole: ${role}\n${emailLine}\nMembership: ${s.membership.tier} (${s.membership.status})${s.membership.expiresAt ? ` — until ${String(s.membership.expiresAt).slice(0, 10)}` : ''}\nPurchases: ${s.purchases.length}\n${refLine}\nMember since: ${s.profile.memberSince}\nStatus: ✅ Registered\n\nFull account settings, purchases and security live in the Mini App — tap 🌐 Open Onno AI App.`;
}

export const ABOUT_TEXT = `ℹ️ <b>About Onno AI</b>\n\nOnno AI is an all-in-one AI platform — agents, automation, content studio, digital market, books and academy — in one place, inside Telegram.\n\nAll six sections are live — open the Mini App to explore them.`;
export const HELP_TEXT = `❓ <b>Help</b>\n\n• Tap any menu button below to explore Onno AI\n• All six sections — Agents, Flow, Studio, Market, Books and Academy — are <b>live</b>\n• 🌐 <b>Open ONNO AI App</b> opens the Mini App\n• 🌐 <b>Open Onno AI Website</b> opens the full website — with a linked email account you are logged in automatically\n• Use /menu anytime to see the main menu\n• Use /account to see your registration\n\nNeed human help? Stay in this chat — support will be announced soon.`;
export function aboutText(lang: BotLang = 'en'): string {
  if (lang === 'bn') return `ℹ️ <b>Onno AI সম্পর্কে</b>\n\nOnno AI একটি অল-ইন-ওয়ান AI প্ল্যাটফর্ম — এজেন্ট, অটোমেশন, কনটেন্ট স্টুডিও, ডিজিটাল মার্কেট, বই ও একাডেমি — এক জায়গায়, টেলিগ্রামের ভেতরেই।\n\nছয়টি সেকশনই লাইভ — Mini App খুলে ঘুরে দেখুন।`;
  return ABOUT_TEXT;
}
export function helpText(lang: BotLang = 'en'): string {
  if (lang === 'bn') return `❓ <b>সাহায্য</b>\n\n• Onno AI ঘুরে দেখতে নিচের যেকোনো মেনু বোতাম চাপুন\n• ছয়টি সেকশনই — Agents, Flow, Studio, Market, Books ও Academy — <b>লাইভ</b>\n• 🌐 <b>Open ONNO AI App</b> Mini App খোলে\n• 🌐 <b>Open Onno AI Website</b> পুরো ওয়েবসাইট খোলে — ইমেইল অ্যাকাউন্ট যুক্ত থাকলে নিজে থেকেই লগ ইন হয়ে যাবে\n• প্রধান মেনু দেখতে যেকোনো সময় /menu ব্যবহার করুন\n• আপনার নিবন্ধন দেখতে /account ব্যবহার করুন\n\nমানুষের সাহায্য দরকার? এই চ্যাটেই থাকুন — শীঘ্রই সাপোর্টের ঘোষণা আসবে।`;
  return HELP_TEXT;
}
export function welcomeText(firstName: string, lang: BotLang = 'en'): string {
  if (lang === 'bn') return `👋 <b>Onno AI</b>-তে স্বাগতম, ${firstName}!\n\nআপনার অল-ইন-ওয়ান AI প্ল্যাটফর্ম — টেলিগ্রামের ভেতরেই।\n\n🤖 Agents  •  ⚡ Flow  •  🛠️ Studio\n🛒 Market  •  📚 Books  •  🎓 Academy\n\nছয়টি সেকশনই <b>লাইভ</b> ✅ — ঘুরে দেখতে নিচে একটি সেকশন বেছে নিন।`;
  return `👋 Welcome to <b>Onno AI</b>, ${firstName}!\n\nYour all-in-one AI platform — right inside Telegram.\n\n🤖 Agents  •  ⚡ Flow  •  🛠️ Studio\n🛒 Market  •  📚 Books  •  🎓 Academy\n\nAll six sections are <b>live</b> ✅ — choose a section below to explore.`;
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
    await ctx.reply(welcomeText(ctx.from?.first_name ?? 'friend', u ? langOf(db, u.telegram_id) : 'en'), { parse_mode: 'HTML', reply_markup: mainKeyboard() });
    if (u?.role === 'owner') await ctx.reply('👑 Owner access recognized. Use /owner for the owner panel.', { reply_markup: mainKeyboard() });
  });
  bot.command('menu', async (ctx) => { ensure(ctx); await ctx.reply(MENU_TITLE[ctx.from ? langOf(db, ctx.from.id) : 'en'], { parse_mode: 'HTML', reply_markup: mainKeyboard() }); });
  bot.command('account', async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.command('help', async (ctx) => { ensure(ctx); await ctx.reply(helpText(ctx.from ? langOf(db, ctx.from.id) : 'en'), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.command('about', async (ctx) => { ensure(ctx); await ctx.reply(aboutText(ctx.from ? langOf(db, ctx.from.id) : 'en'), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });

  // Owner-only panel — secure: silently ignored for non-owners.
  bot.command('owner', async (ctx) => {
    if (!ctx.from || !isOwner(ctx.from.id)) return;
    ensure(ctx);
    await ctx.reply(`👑 <b>Owner Panel — Onno AI</b>\n\nRegistered users: <b>${countUsers(db)}</b>\nPublished products: <b>${countPublished(db)}</b>\nBot: @${config.botUsername}\n\n📦 <b>Product management:</b> open your Owner Dashboard${config.webAppUrl ? ` — ${config.webAppUrl.replace(/\/$/, '')}/admin` : ''} and log in with your ADMIN_SECRET to add, edit, publish or remove products.\n\nPayments & selling are NOT activated yet — that comes when you say so.`, { parse_mode: 'HTML' });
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
      if (config.webAppUrl) kb.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`).row();
      kb.text('⬅️ Back to Menu', 'menu');
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
      return;
    }
    if (id === 'market' || id === 'books') {
      const s = getSection(id)!;
      const n = countPublished(db, id);
      const text = catalogText(s, n, lang);
      const kb = new InlineKeyboard();
      if (config.webAppUrl) kb.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`).row();
      kb.text('⬅️ Back to Menu', 'menu');
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
      return;
    }
    // Flow / Studio / Academy: same treatment as the other live
    // sections — an Open App button, not just Back (button audit fix).
    const kb2 = new InlineKeyboard();
    if (config.webAppUrl) kb2.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`).row();
    kb2.text('⬅️ Back to Menu', 'menu');
    await ctx.reply(sectionText(id, lang), { parse_mode: 'HTML', reply_markup: kb2 });
  });
  bot.hears(BTN.account, async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.hears(BTN.about, async (ctx) => { ensure(ctx); await ctx.reply(aboutText(ctx.from ? langOf(db, ctx.from.id) : 'en'), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.hears(BTN.help, async (ctx) => { ensure(ctx); await ctx.reply(helpText(ctx.from ? langOf(db, ctx.from.id) : 'en'), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.hears(BTN.website, async (ctx) => {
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
    await ctx.reply(MENU_TITLE[ctx.from ? langOf(db, ctx.from.id) : 'en'], { parse_mode: 'HTML', reply_markup: mainKeyboard() });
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
    const agent = getSystemAgent(db);
    const conversationId = ensureActiveConversation(db, u.id, agent.id);
    const clientMessageId = `tgvoice-${voice.file_unique_id}`.slice(0, 80);
    const admission = admit(db, {
      userId: u.id, agentId: agent.id, conversationId, clientMessageId,
      taskType: 'chat', enforceQuota: true, routeMode: 'auto', routingReason: 'auto:telegram_voice',
    });
    if (admission.kind === 'stored') {
      const pair = getStoredPair(db, conversationId, clientMessageId);
      if (pair) await ctx.reply(pair.reply, { reply_markup: mainKeyboard() });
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
      await ctx.reply(`🎙️ <i>${esc(transcript.slice(0, 500))}</i>\n\n${esc(answer.text)}`, { parse_mode: 'HTML', reply_markup: mainKeyboard() });
    } catch (e) {
      finalize(db, requestId, 'error', {});
      console.error('[bot] voice handling failed:', e instanceof Error ? e.message : e);
      await ctx.reply(lang === 'bn' ? '❌ ভয়েস মেসেজটা প্রসেস করতে পারিনি। আবার চেষ্টা করুন।' : '❌ I could not process that voice message. Please try again.');
    }
  });

  bot.on('message:text', async (ctx) => {
    ensure(ctx);
    const lang: BotLang = ctx.from ? langOf(db, ctx.from.id) : 'en';
    await ctx.reply(lang === 'bn' ? 'নিচের মেনু ব্যবহার করুন 👇 অথবা /menu চাপুন' : 'Use the menu below 👇 or tap /menu', { reply_markup: mainKeyboard() });
  });
  return bot;
}
