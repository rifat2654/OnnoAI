import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

const { openDb } = await import('../db.js');
const { createApp } = await import('../app.js');
const { setConfigValue } = await import('../db.js');
const { floatToWav, extractTarGz, ttsBnStatus } = await import('../ttsBn.js');

const MINI = new URL('../../public/miniapp/', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, MINI), 'utf8');

describe('Stage 9C: server WAV writer + tar extractor', () => {
  it('floatToWav writes a valid 16-bit PCM header and clamps samples', () => {
    const wav = floatToWav(new Float32Array([0, 0.5, -0.5, 2]), 22050);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(22050);
    expect(wav.readUInt32LE(40)).toBe(8);
    expect(wav.readInt16LE(44)).toBe(0);
    expect(wav.readInt16LE(46)).toBe(Math.round(0.5 * 32767));
    expect(wav.readInt16LE(50)).toBe(32767); // clamped from 2.0
  });

  it('extractTarGz extracts real entries and blocks path traversal', () => {
    const block = (name: string, body: string, type = '0') => {
      const h = Buffer.alloc(512);
      h.write(name, 0);
      h.write('0000644\0', 100);
      h.write('0000000\0', 108);
      h.write('0000000\0', 116);
      h.write(body.length.toString(8).padStart(11, '0') + '\0', 124);
      h.write('0', 156);
      h.write('        ', 148);
      let sum = 0;
      for (const b of h) sum += b;
      h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
      const padded = Buffer.alloc(Math.ceil(body.length / 512) * 512);
      padded.write(body);
      return Buffer.concat([h, padded]);
    };
    const tar = Buffer.concat([
      block('espeak-ng-data/phontab', 'PHONEME DATA'),
      block('espeak-ng-data/lang/bn', 'bn'),
      block('../evil.txt', 'NOPE'),
      Buffer.alloc(1024),
    ]);
    const dest = mkdtempSync(join(tmpdir(), 'onno-tar-'));
    const n = extractTarGz(gzipSync(tar), dest);
    expect(n).toBe(2);
    expect(readFileSync(join(dest, 'espeak-ng-data/phontab'), 'utf8')).toBe('PHONEME DATA');
    let evil = true;
    try { readFileSync(join(dest, '..', 'evil.txt')); } catch { evil = false; }
    expect(evil).toBe(false);
  });
});

describe('Stage 9C: Bengali TTS endpoint honesty', () => {
  let app: any;
  let token = '';
  beforeAll(async () => {
    const db = openDb(':memory:');
    setConfigValue(db, 'rate.chat_per_min_user', '1000');
    setConfigValue(db, 'rate.chat_per_min_ip', '5000');
    app = createApp(db);
    const reg = await request(app).post('/api/auth/register').send({ devUser: { id: 777001, first_name: 'TTS' }, email: 'tts@example.com', password: 'password123' });
    await request(app).post('/api/auth/verify-email').send({ email: 'tts@example.com', code: reg.body.devCode });
    const login = await request(app).post('/api/auth/login').send({ email: 'tts@example.com', password: 'password123' });
    token = login.body.token;
  });

  it('status is public and never claims ready without the engine', () => {
    expect(ttsBnStatus().ready).toBe(false);
  });

  it('GET status -> 200; POST unauth -> 401; authed but engine not ready -> 503 TTS_BN_NOT_READY', async () => {
    const st = await request(app).get('/api/tools/tts-bn/status');
    expect(st.status).toBe(200);
    expect(st.body.ready).toBe(false);
    const unauth = await request(app).post('/api/tools/tts-bn').send({ text: 'বাংলা' });
    expect(unauth.status).toBe(401);
    const r = await request(app).post('/api/tools/tts-bn').set('Authorization', 'Bearer ' + token).send({ text: 'আসসালামু আলাইকুম' });
    expect(r.status).toBe(503);
    expect(r.body.error).toBe('TTS_BN_NOT_READY');
    const empty = await request(app).post('/api/tools/tts-bn').set('Authorization', 'Bearer ' + token).send({ text: '  ' });
    expect(empty.status).toBe(400);
  });
});

describe('Stage 9C: client tts ops', () => {
  it('parseScript handles A:/B: prefixes and merges same-voice lines', () => {
    const win: any = {};
    new Function('window', read('ttsops.js'))(win);
    const T = win.ONNO_TTS;
    expect(T.parseScript('Hello there\nB: Hi!\nMore from B\nA: Back to me')).toEqual([
      { voice: 'A', text: 'Hello there' },
      { voice: 'B', text: 'Hi! More from B' },
      { voice: 'A', text: 'Back to me' },
    ]);
    expect(T.parseScript('')).toEqual([]);
    expect(T.VOICES.length).toBeGreaterThanOrEqual(10);
  });

  it('concatSegments inserts silence; floatToWavBytes makes a real WAV', () => {
    const win: any = {};
    new Function('window', read('ttsops.js'))(win);
    const T = win.ONNO_TTS;
    const joined = T.concatSegments([new Float32Array(2400), new Float32Array(2400)], 24000, 0.5);
    expect(joined.length).toBe(2400 + 12000 + 2400);
    const bytes = T.floatToWavBytes(new Float32Array([0, 1, -1]), 24000);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(bytes.length).toBe(44 + 6);
  });

  it('registry + wiring: tts and podcast active; kokoro vendored', () => {
    const win: any = {};
    new Function('window', read('tools.js'))(win);
    const tools: any[] = win.ONNO_TOOLS;
    expect(tools.find((x) => x.id === 'tts')).toMatchObject({ status: 'active', engine: 'tts' });
    expect(tools.find((x) => x.id === 'podcast')).toMatchObject({ status: 'active', engine: 'podcast' });
    const appJs = read('app.js');
    expect(appJs).toContain('loadKokoro');
    expect(appJs).toContain('kokoro.web.js');
    expect(appJs).toContain('/api/tools/tts-bn');
    expect(read('vendor/kokoro/kokoro.web.js').length).toBeGreaterThan(1_000_000);
  });
});
