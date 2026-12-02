import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { welcomeText, helpText, aboutText, sectionText } from '../bot.js';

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
  it('no orphaned section: callback handlers remain (no keyboard ever emitted them)', () => {
    const bot = readFileSync(new URL('../bot.ts', import.meta.url), 'utf8');
    expect(bot).not.toContain('callbackQuery(`section:');
  });
});
