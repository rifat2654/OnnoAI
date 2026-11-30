import { Bot, InlineKeyboard, Keyboard } from 'grammy';
import { config, isOwner } from './config.js';
import { SECTIONS, getSection } from './sections.js';
import { registerUser, getUser, countUsers, type Db } from './db.js';

export const BTN = {
  agents: '🤖 ONNO Agents', flow: '⚡ ONNO Flow', studio: '🎬 ONNO Studio',
  market: '🛒 ONNO Market', books: '📚 ONNO Books', academy: '🎓 ONNO Academy',
  account: '👤 My Account', about: 'ℹ️ About ONNO AI', help: '❓ Help',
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
  if (config.webAppUrl) kb.row().webApp('🌐 Open ONNO AI App', `${config.webAppUrl.replace(/\/$/, '')}/app`);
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
  const role = u.role === 'owner' ? '👑 Owner' : '👤 Customer';
  return `👤 <b>My Account</b>\n\nName: ${u.first_name}${u.last_name ? ' ' + u.last_name : ''}\nUsername: ${u.username ? '@' + u.username : '—'}\nTelegram ID: <code>${u.telegram_id}</code>\nRole: ${role}\nMember since: ${u.created_at.slice(0, 10)}\nStatus: ✅ Registered`;
}

export const ABOUT_TEXT = `ℹ️ <b>About ONNO AI</b>\n\nONNO AI is an all-in-one AI platform — agents, automation, content studio, digital market, books and academy — in one place, inside Telegram.\n\nWe are building step by step. The six sections are launching soon, one by one.`;
export const HELP_TEXT = `❓ <b>Help</b>\n\n• Tap any menu button below to explore ONNO AI\n• All six sections are <b>Coming Soon</b> right now\n• 🌐 <b>Open ONNO AI App</b> opens the Mini App\n• Use /menu anytime to see the main menu\n• Use /account to see your registration\n\nNeed human help? Stay in this chat — support will be announced soon.`;
export function welcomeText(firstName: string): string {
  return `👋 Welcome to <b>ONNO AI</b>, ${firstName}!\n\nYour all-in-one AI platform — right inside Telegram.\n\n🤖 Agents  •  ⚡ Flow  •  🎬 Studio\n🛒 Market  •  📚 Books  •  🎓 Academy\n\nAll sections are <b>Coming Soon</b> 🚧 — choose a section below to explore.`;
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
    const u = ensure(ctx);
    await ctx.reply(welcomeText(ctx.from?.first_name ?? 'friend'), { parse_mode: 'HTML', reply_markup: mainKeyboard() });
    if (u?.role === 'owner') await ctx.reply('👑 Owner access recognized. Use /owner for the owner panel.', { reply_markup: mainKeyboard() });
  });
  bot.command('menu', async (ctx) => { ensure(ctx); await ctx.reply('🏠 <b>ONNO AI — Main Menu</b>\nChoose a section:', { parse_mode: 'HTML', reply_markup: mainKeyboard() }); });
  bot.command('account', async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.command('help', async (ctx) => { ensure(ctx); await ctx.reply(HELP_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.command('about', async (ctx) => { ensure(ctx); await ctx.reply(ABOUT_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });

  // Owner-only panel — secure: silently ignored for non-owners.
  bot.command('owner', async (ctx) => {
    if (!ctx.from || !isOwner(ctx.from.id)) return;
    ensure(ctx);
    await ctx.reply(`👑 <b>Owner Panel — ONNO AI</b>\n\nRegistered users: <b>${countUsers(db)}</b>\nSections live: 0 / ${SECTIONS.length} (all Coming Soon)\nBot: @${config.botUsername}\n\nFoundation is running. Products, payments & sales are intentionally NOT enabled yet.`, { parse_mode: 'HTML' });
  });

  bot.hears(Object.keys(LABEL_TO_SECTION), async (ctx) => {
    ensure(ctx);
    const id = LABEL_TO_SECTION[ctx.message!.text!];
    await ctx.reply(sectionText(id), { parse_mode: 'HTML', reply_markup: backKeyboard() });
  });
  bot.hears(BTN.account, async (ctx) => { ensure(ctx); await ctx.reply(accountText(db, ctx.from!.id), { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.hears(BTN.about, async (ctx) => { ensure(ctx); await ctx.reply(ABOUT_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });
  bot.hears(BTN.help, async (ctx) => { ensure(ctx); await ctx.reply(HELP_TEXT, { parse_mode: 'HTML', reply_markup: backKeyboard() }); });

  bot.callbackQuery('menu', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply('🏠 <b>ONNO AI — Main Menu</b>\nChoose a section:', { parse_mode: 'HTML', reply_markup: mainKeyboard() });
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
