import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { openDb, registerUser, countUsers, type Db } from '../db.js';
import { SECTIONS } from '../sections.js';
import { createApp } from '../app.js';
import { BTN, mainKeyboard } from '../bot.js';
import { verifyInitData } from '../telegramVerify.js';
import { createHmac } from 'node:crypto';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });

describe('ONNO AI foundation', () => {
  it('has exactly six sections; all six live (Studio + Academy joined in Phase 8)', () => {
    expect(SECTIONS).toHaveLength(6);
    expect(SECTIONS.map(s => s.title)).toEqual(['Onno Agents','Onno Flow','Onno Studio','Onno Market','Onno Books','Onno Academy']);
    const live = Object.fromEntries(SECTIONS.map((s) => [s.id, s.status]));
    // Flow went live in Phase 7 (workflow engine); Studio + Academy follow in Phase 8.
    expect(live).toEqual({ agents: 'live', flow: 'live', studio: 'live', market: 'live', books: 'live', academy: 'live' });
  });

  it('bot keyboard labels match the section config exactly (button routing stays intact)', () => {
    // The bot routes presses by matching BTN text, and LABEL_TO_SECTION derives
    // from BTN — so BTN must equal "<emoji> <title>" from the shared config.
    // Universal Workspace exception (owner's ecosystem instruction,
    // 2026-12-02): the bot keyboard's Studio entry is replaced by
    // 🧰 AI Tools — Studio lives on inside Chat as the Website & App
    // Builder; sections.ts itself is unchanged.
    for (const s of SECTIONS) {
      if (s.id === 'studio') continue;
      expect((BTN as any)[s.id]).toBe(`${s.emoji} ${s.title}`);
    }
    expect((BTN as any).tools).toBe('🧰 AI Tools');
    expect(BTN.about).toBe('ℹ️ About Onno AI');
    const texts = (mainKeyboard() as any).keyboard.flat().map((b: any) => b.text);
    for (const s of SECTIONS) {
      if (s.id === 'studio') continue;
      expect(texts).toContain(`${s.emoji} ${s.title}`);
    }
    expect(texts).toContain('🧰 AI Tools');
    expect(texts).not.toContain('🛠️ Onno Studio');
    expect(texts).toContain('ℹ️ About Onno AI');
    expect(texts).not.toContain('🎬 ONNO Studio');
  });

  it('never wipes a stored last name when a later registration omits it', () => {
    // The bot sends first+last; the Mini App auth path once omitted last_name
    // and silently erased it on every open (the "F" vs "F H" bug).
    registerUser(db, { telegramId: 222, firstName: 'F', lastName: 'H' });
    const after = registerUser(db, { telegramId: 222, firstName: 'F' });
    expect(after.first_name).toBe('F');
    expect(after.last_name).toBe('H');
    const renamed = registerUser(db, { telegramId: 222, firstName: 'F', lastName: 'Hasan' });
    expect(renamed.last_name).toBe('Hasan');
  });

  it('registers a customer and is idempotent', () => {
    const u1 = registerUser(db, { telegramId: 111, username: 'rifat', firstName: 'Rifat' });
    expect(u1.role).toBe('customer');
    registerUser(db, { telegramId: 111, username: 'rifat', firstName: 'Rifat' });
    expect(countUsers(db)).toBe(1);
  });

  it('health + config API work', async () => {
    const app = createApp(db);
    const h = await request(app).get('/health'); expect(h.body.ok).toBe(true); expect(h.body.brand).toBe('ONNO AI');
    const c = await request(app).get('/api/config'); expect(c.body.sections).toHaveLength(6);
  });

  it('owner stats are forbidden for non-owners', async () => {
    const app = createApp(db);
    const r = await request(app).get('/api/owner/stats').set('x-telegram-id', '999999');
    expect(r.status).toBe(403);
  });

  it('verifies real Telegram initData and rejects tampered data', () => {
    const token = '123456:test-token';
    const user = JSON.stringify({ id: 42, first_name: 'Test' });
    const params = new URLSearchParams({ user, auth_date: '1700000000' });
    const dataCheck = [...params.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');
    const secret = createHmac('sha256','WebAppData').update(token).digest();
    const hash = createHmac('sha256',secret).update(dataCheck).digest('hex');
    params.set('hash', hash);
    expect(verifyInitData(params.toString(), token)?.id).toBe(42);
    expect(verifyInitData(params.toString() + 'x', token)).toBeNull();
  });
});
