import { Bot, InlineKeyboard, Keyboard } from 'grammy';
import { config, isOwner } from './config.js';
import { SECTIONS, getSection } from './sections.js';
import { registerUser, getUser, countUsers, countPublished, countPublishedAgents, type Db } from './db.js';
import { getAccountSummary } from './accountInfo.js';
import { recordReferral } from './referrals.js';
import { importTelegramPhoto } from './telegramPhoto.js';

export const BTN = {
  agents: '🤖 Onno Agents', flow: '⚡ Onno Flow', studio: '🛠️ Onno Studio',
  market: '🛒 Onno Market', books: '📚 Onno Books', academy: '🎓 Onno Academy',
  account: '👤 My Account', about: 'ℹ️ About Onno AI', help: '❓ Help',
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
    .text(BTN.help);
  if (config.webAppUrl) kb.row().webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`);
  return kb.resized().persistent();
}

function backKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text('⬅️ Back to Menu', 'menu');
}

function sectionText(id: string): string {
  const s = getSection(id)!;
  return `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n🚧 <b>Coming Soon</b>\nThis section is under development. Stay tuned — we will announce the launch here first!`;
}

function accountText(db: Db, telegramId: number): string {
  const u = getUser(db, telegramId);
  if (!u) return 'Please tap /start first to register.';
  // Same summary the Mini App shows — one backend, one truth.
  const s = getAccountSummary(db, u);
  const role = s.profile.role === 'Owner' ? '👑 Owner' : '👤 Customer';
  const emailLine = s.account
    ? `Email: ${s.account.email} (${s.account.emailVerified ? '✅ verified' : 'not verified yet'})`
    : 'Email: not linked yet — create your account in the Mini App';
  const refLine = s.referral.campaignEnabled
    ? `Referrals: ${s.referral.verifiedCount} verified (${s.referral.progressInCycle}/${s.referral.required} toward ${s.referral.premiumDays} days Premium)`
    : `Referrals: ${s.referral.verifiedCount} verified — referral rewards are not active yet`;
  return `👤 <b>My Account</b>\n\nName: ${s.profile.name}\nUsername: ${s.profile.username ? '@' + s.profile.username : '—'}\nTelegram ID: <code>${s.profile.telegramId}</code>\nRole: ${role}\n${emailLine}\nMembership: ${s.membership.tier} (${s.membership.status})${s.membership.expiresAt ? ` — until ${String(s.membership.expiresAt).slice(0, 10)}` : ''}\nPurchases: ${s.purchases.length}\n${refLine}\nMember since: ${s.profile.memberSince}\nStatus: ✅ Registered\n\nFull account settings, purchases and security live in the Mini App — tap 🌐 Open Onno AI App.`;
}

export const ABOUT_TEXT = `ℹ️ <b>About Onno AI</b>\n\nOnno AI is an all-in-one AI platform — agents, automation, content studio, digital market, books and academy — in one place, inside Telegram.\n\nWe are building step by step. The six sections are launching soon, one by one.`;
export const HELP_TEXT = `❓ <b>Help</b>\n\n• Tap any menu button below to explore Onno AI\n• Agents, Market and Books are <b>live</b>; the other sections are Coming Soon\n• 🌐 <b>Open ONNO AI App</b> opens the Mini App\n• Use /menu anytime to see the main menu\n• Use /account to see your registration\n\nNeed human help? Stay in this chat — support will be announced soon.`;
export function welcomeText(firstName: string): string {
  return `👋 Welcome to <b>Onno AI</b>, ${firstName}!\n\nYour all-in-one AI platform — right inside Telegram.\n\n🤖 Agents  •  ⚡ Flow  •  🛠️ Studio\n🛒 Market  •  📚 Books  •  🎓 Academy\n\n🤖 Agents, 🛒 Market and 📚 Books are <b>live</b> ✅ — the rest are Coming Soon 🚧. Choose a section below to explore.`;
}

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
    await ctx.reply(welcomeText(ctx.from?.first_name ?? 'friend'), { parse_mode: 'HTML', reply_markup: mainKeyboard() });
    if (u?.role === 'owner') await ctx.reply('👑 Owner access recognized. Use /owner for the owner panel.', { reply_markup: mainKeyboard() });
  });
  bot.command('menu', async (ctx) => { ensure(ctx); await ctx.reply('🏠 <b>Onno AI — Main Menu</b>\nChoose a section:', { parse_mode: 'HTML', reply_markup: mainKeyboard() }); });
  bot.command('account', async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.command('help', async (ctx) => { ensure(ctx); await ctx.reply(HELP_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.command('about', async (ctx) => { ensure(ctx); await ctx.reply(ABOUT_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });

  // Owner-only panel — secure: silently ignored for non-owners.
  bot.command('owner', async (ctx) => {
    if (!ctx.from || !isOwner(ctx.from.id)) return;
    ensure(ctx);
    await ctx.reply(`👑 <b>Owner Panel — Onno AI</b>\n\nRegistered users: <b>${countUsers(db)}</b>\nPublished products: <b>${countPublished(db)}</b>\nBot: @${config.botUsername}\n\n📦 <b>Product management:</b> open your Owner Dashboard${config.webAppUrl ? ` — ${config.webAppUrl.replace(/\/$/, '')}/admin` : ''} and log in with your ADMIN_SECRET to add, edit, publish or remove products.\n\nPayments & selling are NOT activated yet — that comes when you say so.`, { parse_mode: 'HTML' });
  });

  bot.hears(Object.keys(LABEL_TO_SECTION), async (ctx) => {
    ensure(ctx);
    const id = LABEL_TO_SECTION[ctx.message!.text!];
    if (id === 'agents') {
      const s = getSection(id)!;
      const n = countPublishedAgents(db);
      const text = n > 0
        ? `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${n} agent${n === 1 ? '' : 's'} available</b> — open the Mini App to meet them and start chatting.`
        : `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>Onno Agents is live</b> — no agents have been published yet. New agents will appear in the Mini App as soon as they are published.`;
      const kb = new InlineKeyboard();
      if (config.webAppUrl) kb.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`).row();
      kb.text('⬅️ Back to Menu', 'menu');
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
      return;
    }
    if (id === 'market' || id === 'books') {
      const s = getSection(id)!;
      const n = countPublished(db, id);
      const text = n > 0
        ? `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n✅ <b>${n} product${n === 1 ? '' : 's'} available</b> — open the Mini App to browse, search and view details.`
        : `${s.emoji} <b>${s.title}</b>\n${s.tagline}\n\n🚧 <b>Coming Soon</b>\nNo products have been published here yet. New products will appear in the Mini App as soon as the Owner publishes them.`;
      const kb = new InlineKeyboard();
      if (config.webAppUrl) kb.webApp('🌐 Open Onno AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`).row();
      kb.text('⬅️ Back to Menu', 'menu');
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
      return;
    }
    await ctx.reply(sectionText(id), { parse_mode: 'HTML', reply_markup: backKeyboard() });
  });
  bot.hears(BTN.account, async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.hears(BTN.about, async (ctx) => { ensure(ctx); await ctx.reply(ABOUT_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.hears(BTN.help, async (ctx) => { ensure(ctx); await ctx.reply(HELP_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });

  bot.callbackQuery('menu', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply('🏠 <b>Onno AI — Main Menu</b>\nChoose a section:', { parse_mode: 'HTML', reply_markup: mainKeyboard() });
  });
  for (const s of SECTIONS) {
    bot.callbackQuery(`section:${s.id}`, async (ctx) => {
      await ctx.answerCallbackQuery();
      await ctx.reply(sectionText(s.id), { parse_mode: 'HTML', reply_markup: backKeyboard() });
    });
  }
  bot.on('message:text', async (ctx) => {
    ensure(ctx);
    await ctx.reply('Use the menu below 👇 or tap /menu', { reply_markup: mainKeyboard() });
  });
  return bot;
}
