/**
 * Bot English/Bangla language system (owner spec 2026-12-03).
 * One shared per-user preference (user_settings.language — the
 * Mini App's row); the bot offers en/bn only, reads 'bn' as Bangla
 * and everything else as English, and writes ONLY the language
 * field merged over existing settings. These tests pin: EN/BN
 * interface rendering, switching, restart persistence, two-user
 * isolation, preservation of existing preferences (incl. a stored
 * 'hi' the bot must not clobber), the English default, and the
 * wiring guards (both labels heard, lang callbacks present, all
 * pre-existing callbacks intact).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { openDb, registerUser, type Db } from '../db.js';
import { getSettings, saveSettings } from '../accountInfo.js';
import { BOT_LABELS, BTN, accountText, catalogText, helpText, langOf, mainKeyboard, sectionText, setBotLanguage, welcomeText } from '../bot.js';
import { SECTIONS } from '../sections.js';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });
afterEach(() => { db.close(); });

const kbTexts = (lang: 'en' | 'bn'): string[] => (mainKeyboard(lang) as any).keyboard.flat().map((b: any) => b.text).filter(Boolean);

describe('interface rendering per language', () => {
  it('EN keyboard: English interface labels + the 🌐 Language button; product names unchanged', () => {
    const texts = kbTexts('en');
    expect(texts).toContain('🌐 Language');
    expect(texts).toContain('👤 My Account');
    expect(texts).toContain('❓ Help');
    expect(texts).toContain('🌐 Open Onno AI Website');
    for (const s of SECTIONS) { if (s.id === 'studio') continue; expect(texts).toContain(`${s.emoji} ${s.title}`); }
    expect(texts).toContain(BTN.tools);
  });

  it('BN keyboard: Bangla interface labels + the 🌐 ভাষা button; product names unchanged', () => {
    const texts = kbTexts('bn');
    expect(texts).toContain('🌐 ভাষা');
    expect(texts).toContain('👤 আমার অ্যাকাউন্ট');
    expect(texts).toContain('❓ সাহায্য');
    expect(texts).toContain('ℹ️ Onno AI সম্পর্কে');
    expect(texts).toContain('🌐 Onno AI ওয়েবসাইট খুলুন');
    for (const s of SECTIONS) { if (s.id === 'studio') continue; expect(texts).toContain(`${s.emoji} ${s.title}`); }
    expect(texts).not.toContain('👤 My Account');
    expect(texts).not.toContain('🌐 Language');
  });

  it('default (no-arg) keyboard is English — the new-user default', () => {
    expect(kbTexts('en')).toEqual((mainKeyboard() as any).keyboard.flat().map((b: any) => b.text).filter(Boolean));
  });

  it('every section + catalog text exists in both languages and they differ', () => {
    for (const s of SECTIONS) {
      const en = sectionText(s.id, 'en'); const bn = sectionText(s.id, 'bn');
      expect(en).toContain(s.title); expect(bn).toContain(s.title);
      expect(en).not.toBe(bn);
      const cEn = catalogText({ emoji: s.emoji, title: s.title, tagline: s.tagline }, 2, 'en');
      const cBn = catalogText({ emoji: s.emoji, title: s.title, tagline: s.tagline }, 2, 'bn');
      expect(cEn).toContain('2 products available');
      expect(cBn).toContain('2টি পণ্য');
    }
    expect(welcomeText('A', 'en')).toContain('Welcome');
    expect(welcomeText('A', 'bn')).toContain('স্বাগতম');
    expect(helpText('en')).toContain('Help');
    expect(helpText('bn')).toContain('সাহায্য');
    expect(BOT_LABELS.en.back).toBe('⬅️ Back to Menu');
    expect(BOT_LABELS.bn.back).toBe('⬅️ মেনুতে ফিরুন');
  });
});

describe('preference storage — shared row, bot writes only its field', () => {
  it('new user defaults to English', () => {
    const u = registerUser(db, { telegramId: 7001, firstName: 'New' });
    expect(langOf(db, 7001)).toBe('en');
    expect(getSettings(db, u.id).language).toBe('en');
  });

  it('switching to Bangla flips every bot surface for that user (account text incl.)', () => {
    const u = registerUser(db, { telegramId: 7002, firstName: 'Switch' });
    setBotLanguage(db, u.id, 'bn');
    expect(langOf(db, 7002)).toBe('bn');
    expect(accountText(db, 7002)).toContain('আমার অ্যাকাউন্ট');
    expect(accountText(db, 7002)).toContain('নাম:');
    setBotLanguage(db, u.id, 'en');
    expect(langOf(db, 7002)).toBe('en');
    expect(accountText(db, 7002)).toContain('My Account');
  });

  it("a stored 'hi' preference is preserved untouched by bot reads; the bot renders English", () => {
    const u = registerUser(db, { telegramId: 7003, firstName: 'Hindi' });
    saveSettings(db, u.id, { theme: 'dark', notifications: false, language: 'hi', responseLanguage: 'auto', kbChatEnabled: true, memoryEnabled: false });
    expect(langOf(db, 7003)).toBe('en'); // bot has no Hindi texts — English, honestly
    const after = getSettings(db, u.id);
    expect(after.language).toBe('hi'); // NOT overwritten by reading
    expect(after.theme).toBe('dark');
    expect(after.notifications).toBe(false);
    expect(after.kbChatEnabled).toBe(true);
    expect(after.memoryEnabled).toBe(false);
  });

  it('an explicit bot pick changes ONLY the language field', () => {
    const u = registerUser(db, { telegramId: 7004, firstName: 'Merge' });
    saveSettings(db, u.id, { theme: 'light', notifications: false, language: 'hi', responseLanguage: 'bn', kbChatEnabled: true, memoryEnabled: true });
    setBotLanguage(db, u.id, 'bn');
    const after = getSettings(db, u.id);
    expect(after.language).toBe('bn');
    expect(after.theme).toBe('light');
    expect(after.notifications).toBe(false);
    expect(after.responseLanguage).toBe('bn');
    expect(after.kbChatEnabled).toBe(true);
    expect(after.memoryEnabled).toBe(true);
  });

  it('two users in different languages are fully isolated — changing one never moves the other', () => {
    const a = registerUser(db, { telegramId: 7011, firstName: 'A' });
    const b = registerUser(db, { telegramId: 7012, firstName: 'B' });
    setBotLanguage(db, a.id, 'bn');
    expect(langOf(db, 7011)).toBe('bn');
    expect(langOf(db, 7012)).toBe('en');
    expect(accountText(db, 7011)).toContain('আমার অ্যাকাউন্ট');
    expect(accountText(db, 7012)).toContain('My Account');
    setBotLanguage(db, b.id, 'bn');
    setBotLanguage(db, a.id, 'en');
    expect(langOf(db, 7011)).toBe('en');
    expect(langOf(db, 7012)).toBe('bn');
    expect(accountText(db, 7012)).toContain('আমার অ্যাকাউন্ট');
  });

  it('preference survives a restart (file-backed DB, close + reopen)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'onno-botlang-'));
    const path = join(dir, 'test.db');
    try {
      const db1 = openDb(path);
      const u = registerUser(db1, { telegramId: 7021, firstName: 'Persist' });
      setBotLanguage(db1, u.id, 'bn');
      db1.close();
      const db2 = openDb(path);
      expect(langOf(db2, 7021)).toBe('bn');
      expect(getSettings(db2, u.id).language).toBe('bn');
      db2.close();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('wiring guards — nothing existing broke', () => {
  const src = readFileSync(new URL('../bot.ts', import.meta.url), 'utf8');
  it('language picker: both reply labels heard, lang:(en|bn) callback registered', () => {
    expect(src).toContain('BOT_LABELS.bn.language');
    expect(src).toMatch(/bot\.hears\(\[BOT_LABELS\.en\.language, BOT_LABELS\.bn\.language\]/);
    expect(src).toMatch(/bot\.callbackQuery\(\/\^lang:\(en\|bn\)\$\//);
    expect(src).toContain('setBotLanguage(db, u.id, picked)');
  });
  it('localized buttons are heard in BOTH languages (old keyboards keep working)', () => {
    expect(src).toContain('bot.hears([BTN.account, BOT_LABELS.bn.account]');
    expect(src).toContain('bot.hears([BTN.about, BOT_LABELS.bn.about]');
    expect(src).toContain('bot.hears([BTN.help, BOT_LABELS.bn.help]');
    expect(src).toContain('bot.hears([BTN.website, BOT_LABELS.bn.website]');
  });
  it('all pre-existing callbacks and commands are still registered', () => {
    for (const pat of ['tools:cats', 'tools:favs', 'tools:cat:', 'tools:open:', 'tools:fav:', 'tools:use:', 'tools:ext:', "'menu'"]) {
      expect(src).toContain(pat);
    }
    for (const cmd of ["bot.command('start'", "bot.command('menu'", "bot.command('account'", "bot.command('help'", "bot.command('about'", "bot.command('owner'", "bot.command('tools'"]) {
      expect(src).toContain(cmd);
    }
  });
});
