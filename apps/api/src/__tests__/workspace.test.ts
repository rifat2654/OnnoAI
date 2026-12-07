import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';

/* Stage 7 URL Analyzer: DNS is stubbed so SSRF decisions are tested
 * deterministically — "internal" hosts resolve to a private address,
 * everything else to a public one. */
vi.mock('node:dns/promises', () => ({
  lookup: async (host: string) => (host.includes('internal')
    ? [{ address: '192.168.1.5', family: 4 }]
    : [{ address: '93.184.216.34', family: 4 }]),
}));

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');

/* Universal Workspace Stage 2: conversation rename/pin, the composer
 * transcription endpoint (spec §7), the AI tool-run endpoint, and the
 * client tool registry's honesty invariants (an "active" tool must
 * have a real engine + preset; a pending tool must name its blocker). */
let app: any;
let authA: Record<string, string>;
let authB: Record<string, string>;

async function bearerFor(id: number, email: string) {
  const dev = { id, username: 'u' + id, first_name: 'U' + id };
  const reg = await request(app).post('/api/auth/register').send({ devUser: dev, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

beforeAll(async () => {
  const { openDb } = await import('../db.js');
  const db = openDb(':memory:');
  /* The Stage 4 wiring loop fires ~40 tool calls in seconds; the
   * production per-minute chat limits (30/user) would 429 it. Raise
   * them in the TEST database only — production config is untouched. */
  const { setConfigValue } = await import('../db.js');
  setConfigValue(db, 'rate.chat_per_min_user', '1000');
  setConfigValue(db, 'rate.chat_per_min_ip', '5000');
  const mod = await import('../app.js');
  app = mod.createApp(db);
  const { setChatProvider } = await import('../chatProvider.js');
  setChatProvider({
    name: 'gemini', isConfigured: () => true,
    complete: async (req: any) => {
      const sp = String(req.systemPrompt || '');
      if (sp.includes('Transcribe the attached audio exactly')) return 'আসসালামু আলাইকুম, এটি একটি পরীক্ষা।';
      if (sp.includes('presentation designer')) return JSON.stringify({ title: 'Test Deck', subtitle: 'A subtitle', slides: [{ title: 'Intro', bullets: ['One', 'Two', 'Three'] }, { title: 'Deep Dive', bullets: ['A', 'B'] }] });
      return 'TOOL RESULT';
    },
  } as any);
  authA = await bearerFor(995101, 'ws-a@example.com');
  authB = await bearerFor(995102, 'ws-b@example.com');
});
afterAll(async () => {
  const { geminiProvider, setChatProvider } = await import('../chatProvider.js');
  setChatProvider(geminiProvider);
});

describe('conversation rename + pin', () => {
  it('renames, lists the title, and clears on empty', async () => {
    const c = await request(app).post('/api/chat/conversations').set(authA).send({});
    expect(c.status).toBe(201);
    const cid = c.body.conversation.id;
    const r = await request(app).put(`/api/chat/conversations/${cid}/rename`).set(authA).send({ title: '  My Plan  ' });
    expect(r.status).toBe(200);
    expect(r.body.conversation.title).toBe('My Plan');
    const list = await request(app).get('/api/chat/conversations').set(authA);
    expect(list.body.conversations.find((x: any) => x.id === cid).title).toBe('My Plan');
    const cleared = await request(app).put(`/api/chat/conversations/${cid}/rename`).set(authA).send({ title: '' });
    expect(cleared.body.conversation.title).toBeNull();
  });
  it('another user cannot rename or pin my conversation (404)', async () => {
    const c = await request(app).post('/api/chat/conversations').set(authA).send({});
    const cid = c.body.conversation.id;
    const r1 = await request(app).put(`/api/chat/conversations/${cid}/rename`).set(authB).send({ title: 'Hacked' });
    expect(r1.status).toBe(404);
    const r2 = await request(app).put(`/api/chat/conversations/${cid}/pin`).set(authB).send({ pinned: true });
    expect(r2.status).toBe(404);
  });
  it('pinned conversations sort first', async () => {
    const c1 = await request(app).post('/api/chat/conversations').set(authA).send({});
    const c2 = await request(app).post('/api/chat/conversations').set(authA).send({});
    const pin = await request(app).put(`/api/chat/conversations/${c1.body.conversation.id}/pin`).set(authA).send({ pinned: true });
    expect(pin.status).toBe(200);
    expect(pin.body.conversation.pinned).toBe(true);
    const list = await request(app).get('/api/chat/conversations').set(authA);
    expect(list.body.conversations[0].id).toBe(c1.body.conversation.id);
    expect(list.body.conversations[0].pinned).toBe(true);
    void c2;
  });
  it('unauthenticated rename is 401', async () => {
    const r = await request(app).put('/api/chat/conversations/1/rename').send({ title: 'x' });
    expect(r.status).toBe(401);
  });
});

describe('POST /api/chat/transcribe (spec §7 voice flow)', () => {
  it('transcribes my uploaded audio and rejects non-audio + foreign files', async () => {
    const up = await request(app).post('/api/files').set(authA)
      .attach('file', Buffer.from('fake-voice-bytes'), 'voice.webm');
    expect(up.status).toBe(201);
    expect(up.body.file.kind).toBe('audio');
    const ok = await request(app).post('/api/chat/transcribe').set(authA).send({ fileId: up.body.file.id });
    expect(ok.status).toBe(200);
    expect(ok.body.text).toContain('আসসালামু আলাইকুম');
    const foreign = await request(app).post('/api/chat/transcribe').set(authB).send({ fileId: up.body.file.id });
    expect(foreign.status).toBe(400);
    const img = await request(app).post('/api/files').set(authA)
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'x.png');
    const notAudio = await request(app).post('/api/chat/transcribe').set(authA).send({ fileId: img.body.file.id });
    expect(notAudio.status).toBe(400);
    const anon = await request(app).post('/api/chat/transcribe').send({ fileId: up.body.file.id });
    expect(anon.status).toBe(401);
  });
});

describe('POST /api/chat/tools/run', () => {
  it('runs a preset tool and 404s unknown tools', async () => {
    const ok = await request(app).post('/api/chat/tools/run').set(authA).send({ toolId: 'email', input: 'Ask my boss for a day off' });
    expect(ok.status).toBe(200);
    expect(ok.body.text).toBe('TOOL RESULT');
    const bad = await request(app).post('/api/chat/tools/run').set(authA).send({ toolId: 'nope', input: 'x' });
    expect(bad.status).toBe(404);
    const empty = await request(app).post('/api/chat/tools/run').set(authA).send({ toolId: 'email', input: '' });
    expect(empty.status).toBe(400);
    const anon = await request(app).post('/api/chat/tools/run').send({ toolId: 'email', input: 'x' });
    expect(anon.status).toBe(401);
  });
  it('runs a file-only tool via the preset filePrompt', async () => {
    const up = await request(app).post('/api/files').set(authA)
      .attach('file', Buffer.from('Hello document world. This is a test document.'), 'doc.txt');
    expect(up.status).toBe(201);
    const ok = await request(app).post('/api/chat/tools/run').set(authA).send({ toolId: 'summarizer', fileId: up.body.file.id });
    expect(ok.status).toBe(200);
    expect(ok.body.text).toBe('TOOL RESULT');
  });
});

describe('Stage 4: every AI preset runs end-to-end', () => {
  it('all server presets answer through POST /api/chat/tools/run', async () => {
    const { TOOL_PRESETS } = await import('../toolPresets.js');
    const ids = Object.keys(TOOL_PRESETS);
    expect(ids.length).toBeGreaterThanOrEqual(37);
    for (const id of ids) {
      const r = await request(app).post('/api/chat/tools/run').set(authA).send({ toolId: id, input: 'Stage 4 wiring check input.' });
      expect(r.status, id).toBe(200);
      // The fake provider answers 'TOOL RESULT', except the transcribe
      // preset whose system prompt makes it return the transcript line.
      expect(['TOOL RESULT', 'আসসালামু আলাইকুম, এটি একটি পরীক্ষা।'], id).toContain(r.body.text);
    }
  });
  it('file-first tools run from an uploaded file alone (OCR image + document)', async () => {
    const img = await request(app).post('/api/files').set(authA)
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'sign.png');
    expect(img.status).toBe(201);
    const ocr = await request(app).post('/api/chat/tools/run').set(authA).send({ toolId: 'ocr', fileId: img.body.file.id });
    expect(ocr.status).toBe(200);
    const doc = await request(app).post('/api/files').set(authA)
      .attach('file', Buffer.from('Quarterly revenue grew steadily across all regions.'), 'report.txt');
    const da = await request(app).post('/api/chat/tools/run').set(authA).send({ toolId: 'docai', input: 'What grew?', fileId: doc.body.file.id });
    expect(da.status).toBe(200);
    // a file that belongs to another user must never be usable
    const foreign = await request(app).post('/api/chat/tools/run').set(authB).send({ toolId: 'docai', input: 'What grew?', fileId: doc.body.file.id });
    expect(foreign.status).toBe(400);
  });
});

describe('Stage 5: media engines (Canvas + ffmpeg.wasm)', () => {
  const mediaSrc = readFileSync(new URL('../../public/miniapp/mediaops.js', import.meta.url), 'utf8');
  const mwin: any = {};
  new Function('window', mediaSrc)(mwin);
  const build = mwin.ONNO_MEDIA.buildFfmpeg;

  it('every ffmpeg command builder produces a sane spec (validated against real ffmpeg 7 in the build pipeline)', () => {
    const cases: Array<[string, string[], any, string]> = [
      ['trim', ['in0.mp4'], { start: 1, dur: 2 }, 'out.mp4'],
      ['merge', ['in0.mp4', 'in1.mp4'], {}, 'out.mp4'],
      ['convert', ['in0.mp4'], {}, 'out.mp4'],
      ['extractAudio', ['in0.mp4'], {}, 'out.mp3'],
      ['mute', ['in0.mp4'], {}, 'out.mp4'],
      ['speed', ['in0.mp4'], { speed: 2 }, 'out.mp4'],
      ['resize', ['in0.mp4'], { width: 640 }, 'out.mp4'],
      ['gif', ['in0.mp4'], {}, 'out.gif'],
      ['thumb', ['in0.mp4'], { at: 1 }, 'out.jpg'],
      ['aTrim', ['in0.mp3'], { start: 0, dur: 1, ext: '.mp3' }, 'out.mp3'],
      ['aMerge', ['in0.mp3', 'in1.mp3'], { ext: '.mp3' }, 'out.mp3'],
      ['aConvert', ['in0.mp3'], { format: 'wav' }, 'out.wav'],
      ['aVolume', ['in0.mp3'], { factor: 2 }, 'out.mp3'],
      ['aFx', ['in0.mp3'], { effect: 'denoise' }, 'out.mp3'],
    ];
    for (const [op, inputs, opts, out] of cases) {
      const spec = build(op, inputs, opts);
      expect(spec, op).toBeTruthy();
      expect(spec.out, op).toBe(out);
      expect(spec.args[spec.args.length - 1], op).toBe(out);
      expect(spec.args.join(' '), op).not.toContain('undefined');
      expect(spec.args.join(' '), op).not.toContain('NaN');
    }
    // speed chaining: 4x needs two atempo stages (core range is 0.5..2)
    const fast = build('speed', ['in0.mp4'], { speed: 4 });
    expect(fast.args.join(' ')).toContain('atempo=2,atempo=2');
    // merge writes a concat list
    const mg = build('merge', ['in0.mp4', 'in1.mp4'], {});
    expect(mg.preFiles['list.txt']).toContain("file 'in1.mp4'");
    expect(build('nope', ['x'], {})).toBeNull();
  });

  it('the 23 Stage 5 tools are active and every active ffmpeg op has a builder', () => {
    const src = readFileSync(new URL('../../public/miniapp/tools.js', import.meta.url), 'utf8');
    const fakeWindow: any = {};
    new Function('window', src)(fakeWindow);
    const tools: any[] = fakeWindow.ONNO_TOOLS;
    const stage5 = ['img-crop', 'img-resize', 'img-rotate', 'img-flip', 'img-compress', 'img-convert', 'img-watermark', 'img-collage', 'img-passport', 'video-trim', 'video-merge', 'video-convert', 'video-extract-audio', 'video-mute', 'video-speed', 'video-resize', 'video-gif', 'video-thumb', 'audio-trim', 'audio-merge', 'audio-convert', 'audio-volume', 'audio-fx'];
    for (const id of stage5) {
      const tool = tools.find((x) => x.id === id);
      expect(tool, id).toBeTruthy();
      expect(tool.status, id).toBe('active');
      expect(tool.blocker, id).toBeUndefined();
    }
    for (const tool of tools) {
      if (tool.engine === 'ffmpeg' && tool.status === 'active') {
        expect(build(tool.op, ['in0.mp4'], { ext: '.mp4' }), tool.id).toBeTruthy();
      }
      if (tool.engine === 'canvas' && tool.status === 'active') {
        const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
        expect(appJs, tool.id).toContain(`tool.id === '${tool.id}'`);
      }
    }
  });

  it('the ffmpeg core is vendored locally and loaded lazily', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(appJs).toContain('loadFFmpegEngine');
    expect(appJs).toContain("import('./vendor/ffmpeg/esm/index.js')");
    expect(appJs).toContain('wireMediaTool');
    const html = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
    expect(html).toContain('mediaops.js?v=1');
    const fs = require('node:fs');
    const core = new URL('../../public/miniapp/vendor/ffmpeg/core/ffmpeg-core.wasm', import.meta.url);
    expect(fs.statSync(core).size).toBeGreaterThan(30 * 1024 * 1024);
    const esm = new URL('../../public/miniapp/vendor/ffmpeg/esm/index.js', import.meta.url);
    expect(fs.existsSync(esm)).toBe(true);
  });
});

describe('Stage 6: PDF & file tools (real pdf-lib + ZIP, vendored builds)', () => {
  const pdfSrc = readFileSync(new URL('../../public/miniapp/pdfops.js', import.meta.url), 'utf8');
  const pwin: any = {};
  new Function('window', pdfSrc)(pwin);
  const P = pwin.ONNO_PDF;
  const { createRequire } = require('node:module');
  const req = createRequire(import.meta.url);
  (globalThis as any).self = (globalThis as any).self || globalThis; // the UMD build expects a browser-ish global
  req('../../public/miniapp/vendor/pdf-lib/pdf-lib.min.js'); // UMD: assigns the global, exports nothing via CJS
  const PDFLib = (globalThis as any).PDFLib;

  async function makePdf(n: number): Promise<Uint8Array> {
    const d = await PDFLib.PDFDocument.create();
    for (let i = 0; i < n; i++) d.addPage([300, 400]);
    return d.save();
  }

  it('PDF ops work against the real vendored pdf-lib', async () => {
    const a = await makePdf(3);
    const b = await makePdf(2);
    expect(await P.pdfPageCount(PDFLib, a)).toBe(3);
    expect(await P.pdfPageCount(PDFLib, await P.pdfMerge(PDFLib, [a, b]))).toBe(5);
    const rot = await PDFLib.PDFDocument.load(await P.pdfRotate(PDFLib, a, 90));
    expect(rot.getPages().every((p: any) => p.getRotation().angle === 90)).toBe(true);
    expect(await P.pdfPageCount(PDFLib, await P.pdfExtract(PDFLib, a, '1-2'))).toBe(2);
    expect(await P.pdfPageCount(PDFLib, await P.pdfExtract(PDFLib, a, ''))).toBe(3);
    const parts = await P.pdfSplitParts(PDFLib, a);
    expect(parts.length).toBe(3);
    expect(await P.pdfPageCount(PDFLib, parts[2].data)).toBe(1);
    expect(await P.pdfPageCount(PDFLib, await P.pdfPageNumbers(PDFLib, a))).toBe(3);
    expect(P.parsePages('2,4-5', 6)).toEqual([1, 3, 4]);
    expect(P.parsePages('99', 3)).toEqual([]);
  });

  it('ZIP writer output is a valid archive and the reader round-trips', async () => {
    const zip = P.zipStore([
      { name: 'a.txt', data: new TextEncoder().encode('hello zip') },
      { name: 'dir/b.bin', data: new Uint8Array([9, 8, 7, 0, 255]) },
    ]);
    expect(zip[0]).toBe(0x50); // 'P'
    expect(zip[1]).toBe(0x4b); // 'K'
    const entries = P.readZipEntries(zip);
    expect(entries.map((e: any) => e.name)).toEqual(['a.txt', 'dir/b.bin']);
    const first = entries[0];
    expect(new TextDecoder().decode(zip.subarray(first.dataStart, first.dataStart + first.compSize))).toBe('hello zip');
    // split-PDF parts bundle into a readable zip too
    const parts = await P.pdfSplitParts(PDFLib, await makePdf(2));
    const bundle = P.zipStore(parts);
    expect(P.readZipEntries(bundle).map((e: any) => e.name)).toEqual(['page-1.pdf', 'page-2.pdf']);
  });

  it('the 11 Stage 6 tools are active and wired to real ops', () => {
    const src = readFileSync(new URL('../../public/miniapp/tools.js', import.meta.url), 'utf8');
    const fakeWindow: any = {};
    new Function('window', src)(fakeWindow);
    const tools: any[] = fakeWindow.ONNO_TOOLS;
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    for (const id of ['pdf-merge', 'pdf-split', 'pdf-rotate', 'pdf-extract', 'pdf-pagenumbers', 'pdf2img', 'ocr-pdf', 'zip-create', 'zip-extract', 'file-metadata', 'img2pdf']) {
      const tool = tools.find((x) => x.id === id);
      expect(tool, id).toBeTruthy();
      expect(tool.status, id).toBe('active');
      expect(tool.engine, id).toBe('pdf');
      expect(appJs, id).toContain(`tool.op === '${tool.op}'`);
    }
    expect(appJs).toContain('loadPdfLib');
    expect(appJs).toContain('loadPdfJs');
    const html = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
    expect(html).toContain('pdfops.js?v=1');
  });
});

describe('Stage 7: productivity tools (data, charts, pptx, URL)', () => {
  it('dataops: CSV parsing, column stats and chart data parsing are exact', () => {
    const src = readFileSync(new URL('../../public/miniapp/dataops.js', import.meta.url), 'utf8');
    const dwin: any = {};
    new Function('window', src)(dwin);
    const D = dwin.ONNO_DATA;
    const rows = D.parseCsv('name,score\n"Rahim, Jr.",90\nKarim,70\nSelina,80\n');
    expect(rows.length).toBe(4);
    expect(rows[1][0]).toBe('Rahim, Jr.');
    const stats = D.columnStats(rows);
    expect(stats.rowCount).toBe(3);
    const score = stats.columns.find((c: any) => c.name === 'score');
    expect(score.type).toBe('number');
    expect(score.min).toBe(70);
    expect(score.max).toBe(90);
    expect(score.mean).toBe(80);
    expect(D.statsToText(stats, rows.slice(0, 2))).toContain('mean 80');
    expect(D.parseChartData('Dhaka, 120\nKhulna: 80\nBad line\nSylhet 60')).toEqual([
      { label: 'Dhaka', value: 120 }, { label: 'Khulna', value: 80 }, { label: 'Sylhet', value: 60 },
    ]);
  });

  it('URL analyzer refuses private/local targets (SSRF guard)', async () => {
    const anon = await request(app).post('/api/tools/url-analyze').send({ url: 'https://example.com/' });
    expect(anon.status).toBe(401);
    for (const bad of ['http://127.0.0.1/admin', 'http://192.168.0.5/', 'https://internal.example.com/', 'http://localhost:3000/', 'ftp://example.com/file', 'not a url']) {
      const r = await request(app).post('/api/tools/url-analyze').set(authA).send({ url: bad });
      expect(r.status, bad).toBe(400);
    }
  });

  it('URL analyzer fetches a public page (stubbed network) and summarizes it', async () => {
    const html = '<html><head><title>Onno Test Page</title><meta name="description" content="A page about testing."></head><body><h1>Hello</h1><p>Some body text for the analyzer to read and count carefully.</p><script>var x = "ignored";</script></body></html>';
    vi.stubGlobal('fetch', async () => ({
      status: 200, ok: true,
      headers: { get: (h: string) => (h.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null) },
      arrayBuffer: async () => new TextEncoder().encode(html).buffer,
    }));
    try {
      const r = await request(app).post('/api/tools/url-analyze').set(authA).send({ url: 'https://example.com/article' });
      expect(r.status).toBe(200);
      expect(r.body.title).toBe('Onno Test Page');
      expect(r.body.description).toBe('A page about testing.');
      expect(r.body.headings).toContain('Hello');
      expect(r.body.summary).toBe('TOOL RESULT');
      expect(r.body.wordCount).toBeGreaterThan(5);
    } finally { vi.unstubAllGlobals(); }
  });

  it('extractPage strips scripts and reads metadata', async () => {
    const { extractPage, isPrivateIp } = await import('../urlAnalyze.js');
    const ex = extractPage('<title>T &amp; Co</title><h2>Head</h2><p>one two three</p><style>.x{}</style>');
    expect(ex.title).toBe('T & Co');
    expect(ex.headings).toEqual(['Head']);
    expect(ex.text).not.toContain('.x{}');
    expect(isPrivateIp('10.0.0.8')).toBe(true);
    expect(isPrivateIp('172.16.5.4')).toBe(true);
    expect(isPrivateIp('172.32.5.4')).toBe(false);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('::1')).toBe(true);
  });

  it('presentation generator returns a real .pptx saved to My Files', async () => {
    const r = await request(app).post('/api/presentations/generate').set(authA).send({ topic: 'Solar energy basics', slides: 2 });
    expect(r.status).toBe(201);
    expect(r.body.file.name).toMatch(/\.pptx$/);
    expect(r.body.slideCount).toBe(3); // title + 2 content slides from the fake outline
    const dl = await request(app).get('/api/files/' + r.body.file.id).set(authA).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    const bytes = new Uint8Array(dl.body as Buffer);
    expect(bytes[0]).toBe(0x50); // PK zip signature — a real Office file
    const pdfSrc = readFileSync(new URL('../../public/miniapp/pdfops.js', import.meta.url), 'utf8');
    const pwin: any = {};
    new Function('window', pdfSrc)(pwin);
    const names = pwin.ONNO_PDF.readZipEntries(bytes).map((e: any) => e.name);
    expect(names.some((n: string) => n.includes('ppt/slides/slide'))).toBe(true);
    const foreign = await request(app).get('/api/files/' + r.body.file.id).set(authB);
    expect(foreign.status).toBe(404);
    const noTopic = await request(app).post('/api/presentations/generate').set(authA).send({ topic: '' });
    expect(noTopic.status).toBe(400);
  });

  it('the four Stage 7 tools are active with their engines wired', () => {
    const src = readFileSync(new URL('../../public/miniapp/tools.js', import.meta.url), 'utf8');
    const fakeWindow: any = {};
    new Function('window', src)(fakeWindow);
    const tools: any[] = fakeWindow.ONNO_TOOLS;
    const want: Record<string, string> = { 'csv-analyzer': 'data', 'chart-gen': 'data', presentation: 'pptx', 'url-analyzer': 'url' };
    for (const [id, engine] of Object.entries(want)) {
      const tool = tools.find((x) => x.id === id);
      expect(tool, id).toBeTruthy();
      expect(tool.status, id).toBe('active');
      expect(tool.engine, id).toBe(engine);
    }
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(appJs).toContain('runDataTool');
    expect(appJs).toContain('/api/presentations/generate');
    expect(appJs).toContain('/api/tools/url-analyze');
    const presets = readFileSync(new URL('../toolPresets.ts', import.meta.url), 'utf8');
    expect(presets).toContain('data: P(');
  });
});

describe('Stage 3 ecosystem unification', () => {
  it('GET /api/tool-catalog serves the same registry the Mini App ships', async () => {
    const r = await request(app).get('/api/tool-catalog');
    expect(r.status).toBe(200);
    expect(r.body.categories.length).toBe(9);
    expect(r.body.tools.length).toBeGreaterThan(80);
    const t2i = r.body.tools.find((x: any) => x.id === 'text2img');
    // Since 2026-12-02 the trio is functional via the External
    // Gateway (Google Flow) — active as an EXTERNAL tool, with the
    // description stating plainly that generation happens there.
    expect(t2i.status).toBe('active');
    expect(t2i.engine).toBe('external');
    const builder = r.body.tools.find((x: any) => x.id === 'builder');
    expect(builder.status).toBe('active');
  });
  it('tool prefs sync per account: favorite + recent round-trip, isolated per user', async () => {
    const anon = await request(app).get('/api/me/tool-prefs');
    expect(anon.status).toBe(401);
    const fav = await request(app).post('/api/me/tool-prefs/favorite').set(authA).send({ toolId: 'ocr', favorite: true });
    expect(fav.status).toBe(200);
    expect(fav.body.favorites).toContain('ocr');
    const rec = await request(app).post('/api/me/tool-prefs/recent').set(authA).send({ toolId: 'email' });
    expect(rec.body.recents[0]).toBe('email');
    const mine = await request(app).get('/api/me/tool-prefs').set(authA);
    expect(mine.body.favorites).toContain('ocr');
    const other = await request(app).get('/api/me/tool-prefs').set(authB);
    expect(other.body.favorites).not.toContain('ocr');
    const badTool = await request(app).post('/api/me/tool-prefs/favorite').set(authA).send({ toolId: 'nope', favorite: true });
    expect(badTool.status).toBe(404);
    const unfav = await request(app).post('/api/me/tool-prefs/favorite').set(authA).send({ toolId: 'ocr', favorite: false });
    expect(unfav.body.favorites).not.toContain('ocr');
  });
  it('the server catalog loader reads the same tools.js file (no drift possible)', async () => {
    const { loadToolCatalog } = await import('../toolCatalog.js');
    const { tools } = loadToolCatalog();
    expect(tools.length).toBeGreaterThan(80);
    expect(tools.find((t) => t.id === 'builder')?.view).toBe('studio');
  });
  it('bot + website present the unified navigation', () => {
    const botSrc = readFileSync(new URL('../bot.ts', import.meta.url), 'utf8');
    expect(botSrc).toContain("tools: '🧰 AI Tools'");
    expect(botSrc).toContain("bot.callbackQuery(/^tools:cat:");
    expect(botSrc).toContain('loadToolCatalog');
    const site = readFileSync(new URL('../../public/site/index.html', import.meta.url), 'utf8');
    expect(site).toContain('id="toolsGrid"');
    expect(site).toContain("fetch('/api/tool-catalog')");
    expect(site).toContain('Onno AI Chat');
    expect(site).not.toContain('>Onno Studio</a>');
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(appJs).toContain('function navSections()');
    expect(appJs).toContain("syncToolPrefs");
  });
});

describe('client tool registry honesty invariants', () => {
  const src = readFileSync(new URL('../../public/miniapp/tools.js', import.meta.url), 'utf8');
  const fakeWindow: any = {};
  new Function('window', src)(fakeWindow);
  const tools: any[] = fakeWindow.ONNO_TOOLS;
  const cats: any[] = fakeWindow.ONNO_TOOL_CATS;

  it('has unique ids, valid categories and bilingual names/descriptions', () => {
    expect(tools.length).toBeGreaterThan(80);
    const ids = new Set(tools.map((x) => x.id));
    expect(ids.size).toBe(tools.length);
    const catIds = new Set(cats.map((c) => c.id));
    for (const tool of tools) {
      expect(catIds.has(tool.cat), tool.id).toBe(true);
      expect(tool.name.en.length, tool.id).toBeGreaterThan(0);
      expect(tool.name.bn.length, tool.id).toBeGreaterThan(0);
      expect(tool.desc.en.length, tool.id).toBeGreaterThan(0);
    }
  });
  it('every active AI tool has a real server preset; every pending tool names its blocker', async () => {
    const { TOOL_PRESETS } = await import('../toolPresets.js');
    for (const tool of tools) {
      if (tool.engine === 'ai') {
        expect(TOOL_PRESETS[tool.preset], tool.id).toBeTruthy();
        expect(tool.status, tool.id).toBe('active');
      }
      if (tool.status === 'pending') {
        expect(tool.blocker && tool.blocker.en.length > 10, tool.id).toBe(true);
      }
      if (tool.engine === 'pending') expect(tool.status, tool.id).toBe('pending');
    }
  });
  it('the workspace UI is wired in app.js + index.html', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
    // '/api/chat/transcribe' left this list on 2026-12-02: the owner
    // removed the in-app mic (keyboard voice typing wins); the
    // endpoint itself remains server-side for bot voice messages.
    for (const needle of ['openToolSheet', 'drawerHtml', 'openToolsCatalog', 'openPlusSheet', 'pendingInput', 'matchToolForText', '/api/chat/tools/run']) {
      expect(appJs, needle).toContain(needle);
    }
    expect(html).toContain('tools.js?v=1');
    expect(html).toContain('app.js?v=91');
  });
});

describe('Mini App tool deep link (owner report 2026-12-03)', () => {
  it('boot parses ?tool= / start_param tool_ and opens that tool after the auth gates', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(appJs).toContain("new URLSearchParams(location.search).get('tool')");
    expect(appJs).toContain("sp.startsWith('tool_')");
    expect(appJs).toContain('function openDeepToolIfAny()');
    expect(appJs).toContain('if (findTool(id)) openToolSheet(id);');
    // Consumed at both entry points: normal boot and post-verification.
    expect(appJs.match(/openDeepToolIfAny\(\);/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Button audit #2 fixes (live-verified failures, 2026-12-03)', () => {
  it('global search indexes agent TEMPLATES — "writer" must find Writing Assistant', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    expect(appJs).toContain("fetch('/api/agent-templates')");
    expect(appJs).toContain('data-sr-template=');
    expect(appJs).toContain("closest('[data-sr-template]')");
    expect(appJs).toContain('searchData.templates');
  });
  it('Flow Add step / Add reminder explain themselves instead of silently doing nothing', () => {
    const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
    const i18nJs = readFileSync(new URL('../../public/miniapp/i18n.js', import.meta.url), 'utf8');
    expect(appJs).toContain("msg(t('flowStepTextRequired'), false)");
    expect(appJs).toContain("msg(t('reminderNeedTextTime'), false)");
    expect(i18nJs).toContain('flowStepTextRequired');
    expect(i18nJs).toContain('reminderNeedTextTime');
  });
});

describe('Button audit #2 fixes, round 2 (live pass 2 failures, 2026-12-03)', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  it('search matching is word-aware — "writer" finds Writing (prefix-overlap rule)', () => {
    expect(appJs).toContain('function searchHit(hay, q)');
    expect(appJs).toContain('searchHit((tp.name');
    expect(appJs).toContain('i >= 4');
  });
  it('the hub Generate-an-image item opens the WORKING text2img tool, not the native dead end', () => {
    expect(appJs).toContain("else if (id === 'image') { closeSheet(); openToolSheet('text2img'); }");
  });
  it('tool statuses sync from the server catalog — no stale Pending in the Mini App', () => {
    expect(appJs).toContain('function syncToolStatuses()');
    expect(appJs).toContain("apiGet('/api/tool-catalog')");
    expect(appJs).toContain('state.toolStatusSynced = true');
  });
  it('the chat drawer button toggles, not only opens', () => {
    expect(appJs).toContain('if (state.chatDrawer) closeChatDrawer(); else openChatDrawer();');
  });
  it('the server catalog serializes the view route (research/studio/kb/code sheets need it)', () => {
    const appTs = readFileSync(new URL('../app.ts', import.meta.url), 'utf8');
    expect(appTs).toContain('view: t.view ?? null');
  });
});

describe('Credential Vault Mini App card (Stage 2 step 1)', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  it('My Account renders the vault card and wires list/connect/disconnect to the API', () => {
    expect(appJs).toContain('id="vaultBox"');
    expect(appJs).toContain("apiGet('/api/vault/status')");
    expect(appJs).toContain("apiGet('/api/vault/credentials')");
    expect(appJs).toContain("apiSend('/api/vault/credentials', 'POST'");
    expect(appJs).toContain("'/api/vault/credentials/' + id, 'DELETE'");
    expect(appJs).toContain('data-vault-del');
    // Secret fields render as password inputs.
    expect(appJs).toContain('VAULT_SECRET_FIELDS');
  });
});

describe('View-stack navigation (owner report 2026-12-03: back dumped users on Home)', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  it('a central stack exists and back pops exactly one level', () => {
    expect(appJs).toContain('function navRegister(key, render)');
    expect(appJs).toContain('function navBack()');
    expect(appJs).toContain('function popView()');
    expect(appJs).toContain("window.addEventListener('popstate'");
    // Pop-to-existing, not duplicate stacking.
    expect(appJs).toContain('viewStack.findIndex((e) => e.key === key)');
  });
  it('no view registers its own BackButton target anymore — one central handler', () => {
    expect(appJs).not.toContain('tg.BackButton.show(); tg.BackButton.onClick(');
    expect(appJs).toContain("tg.BackButton.onClick(() => { haptic('select'); navBack(); })");
  });
  it('sheets and menus close before any view pops', () => {
    expect(appJs).toContain('function closeTopOverlay()');
    expect(appJs).toContain('if (closeTopOverlay()) return true;');
  });
  it('the deep views register on the stack', () => {
    for (const key of ["navRegister('agents'", "navRegister('templates'", "navRegister('builder'", "navRegister('agent:' + id", "navRegister('shop:' + section", "navRegister('product:' + id", "navRegister('flow'", "navRegister('academy'", "navRegister('course:' + id", "navRegister('studio'", "navRegister('studioWs:' + projectId", "navRegister('tools'", "navRegister('section:' + id", "navRegister('kb'", "navRegister('research'"]) {
      expect(appJs).toContain(key);
    }
  });
  it('tab roots reset the stack; composer + builder drafts survive navigation', () => {
    expect(appJs).toContain('const TAB_VIEWS =');
    expect(appJs).toContain('state.chatDraftKey === draftKey');
    expect(appJs).toContain('state.builderDraft');
  });
});

describe('Session-expiry safety net (Button Audit #2 follow-up)', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  const i18nJs = readFileSync(new URL('../../public/miniapp/i18n.js', import.meta.url), 'utf8');
  it('a 401 with a stored token routes to Login instead of dead-ending on error pages', () => {
    expect(appJs).toContain('function handleSessionExpired()');
    expect(appJs).toContain('if (r.status === 401 && state.sessionToken) handleSessionExpired();');
    expect(appJs).toContain("if (state.sessionExpired) { loginView(t('sessionExpired')); return; }");
    expect(appJs).toContain("localStorage.removeItem('onno-session')");
  });
  it('a fresh login re-arms the net; the note exists in all four languages', () => {
    expect(appJs.split('sessionExpiredHandled = false; state.sessionExpired = false;').length - 1).toBe(2);
    expect(i18nJs.split('sessionExpired:').length - 1).toBe(4);
  });
});

describe('Guest dead-end fix (Button Audit #2: signed-out visitors hit error pages)', () => {
  const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
  const i18nJs = readFileSync(new URL('../../public/miniapp/i18n.js', import.meta.url), 'utf8');
  it('gated views route signed-out visitors to Login instead of an error page', () => {
    expect(appJs).toContain('function gatedFail(msg)');
    expect(appJs).toContain("if (!state.user && !state.sessionExpired) return loginView(t('loginRequired'));");
    // chat (list + messages + agent chat), studio, course detail, code editor
    expect(appJs.split('return gatedFail(').length - 1).toBe(6);
    expect(i18nJs.split('loginRequired:').length - 1).toBe(4);
  });
});
