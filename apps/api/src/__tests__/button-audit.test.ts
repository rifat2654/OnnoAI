import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { welcomeText, helpText, aboutText, sectionText, catalogText } from '../bot.js';

/* Global button audit (2026-12-02) regression guards.
 * Finding: the bot's section replies + welcome/help texts hardcoded
 * "Coming Soon" for Flow, Studio and Academy long after all six
 * sections went live — the bot's Studio button answered "under
 * development" while the Mini App Studio was fully working (seen live
 * in the owner's own Telegram at 08:00 on 2026-12-02). */
describe('bot texts tell the truth about live sections', () => {
  it('section replies for live sections say Live, never Coming Soon', () => {
    for (const id of ['agents', 'flow', 'studio', 'market', 'books', 'academy']) {
      expect(sectionText(id)).toContain('Live');
      expect(sectionText(id)).not.toContain('Coming Soon');
      expect(sectionText(id, 'bn')).toContain('লাইভ');
      expect(sectionText(id, 'bn')).not.toContain('শীঘ্রই আসছে');
    }
  });
  it('welcome / help / about no longer claim live sections are coming soon', () => {
    for (const txt of [welcomeText('Rifat'), helpText(), aboutText()]) {
      expect(txt).not.toContain('Coming Soon');
      expect(txt).not.toContain('launching soon');
    }
    for (const txt of [welcomeText('Rifat', 'bn'), helpText('bn'), aboutText('bn')]) {
      expect(txt).not.toContain('শীঘ্রই আসছে');
    }
  });
  it('the bot section fallthrough offers the Open App button', () => {
    const bot = readFileSync(new URL('../bot.ts', import.meta.url), 'utf8');
    expect(bot).toContain('kb2.webApp');
  });
  it('an empty Market/Books catalog says Live-but-empty, never Coming Soon', () => {
    // Caught in the owner's live button test 2026-12-02 11:11: Market
    // has 0 published products, so its bot reply called the LIVE
    // Market "🚧 Coming Soon" — contradicting About/Help/the website.
    const s = { emoji: '🛒', title: 'Onno Market', tagline: 'Digital products & services' };
    expect(catalogText(s, 0)).toContain('is live');
    expect(catalogText(s, 0)).not.toContain('Coming Soon');
    expect(catalogText(s, 0, 'bn')).toContain('লাইভ');
    expect(catalogText(s, 0, 'bn')).not.toContain('শীঘ্রই আসছে');
    expect(catalogText(s, 2)).toContain('2 products available');
    expect(catalogText(s, 1, 'bn')).toContain('1টি পণ্য');
  });
  it('no orphaned section: callback handlers remain (no keyboard ever emitted them)', () => {
    const bot = readFileSync(new URL('../bot.ts', import.meta.url), 'utf8');
    expect(bot).not.toContain('callbackQuery(`section:');
  });
});

describe('bot tool deep link (owner report 2026-12-03)', () => {
  it('the per-tool "Open in the app" button carries the tool id — a bare /app landed on Home', () => {
    const bot = readFileSync(new URL('../bot.ts', import.meta.url), 'utf8');
    expect(bot).toContain("/app?tool=${encodeURIComponent(tool.id)}");
  });
});

describe('Bot section deep links (owner report 2026-12-03)', () => {
  const botTs = readFileSync(new URL('../bot.ts', import.meta.url), 'utf8');
  it('every section-handler Open-App button carries ?section=<id> — never a bare /app', () => {
    expect(botTs.match(/\/app\?section=\$\{id\}/g)?.length).toBe(3);
  });
  it('the Mini App routes ?section= through the shared section router, surviving the gate', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(appJs).toContain('function routeToSection(id)');
    expect(appJs).toContain("get('section')");
    expect(appJs).toContain("'onno-deep-section'");
    expect(appJs).toContain("sp.startsWith('section_')");
    expect(appJs.match(/openDeepSectionIfAny\(\);/g)?.length).toBe(2);
    // Search results use the same router (one routing table).
    expect(appJs).toContain('routeToSection(id);');
  });
});
