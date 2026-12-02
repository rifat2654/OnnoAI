import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';

const MINI = new URL('../../public/miniapp/', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, MINI), 'utf8');

describe('Stage 9A: design ops (poster / thumbnail)', () => {
  it('wrapLines wraps on word boundaries and hard-breaks long words', () => {
    const win: any = {};
    new Function('window', read('designops.js'))(win);
    const D = win.ONNO_DESIGN;
    expect(D.wrapLines('one two three four', 7)).toEqual(['one two', 'three', 'four']);
    expect(D.wrapLines('abcdefghijklm', 5)).toEqual(['abcde', 'fghij', 'klm']);
    expect(D.wrapLines('', 10)).toEqual(['']);
    expect(D.posterSize('portrait')).toEqual({ w: 1240, h: 1754 });
    expect(D.posterSize('story')).toEqual({ w: 1080, h: 1920 });
    expect(D.posterSize('square')).toEqual({ w: 1200, h: 1200 });
    expect(D.titleAnchor('bottom')).toBeGreaterThan(D.titleAnchor('top'));
    expect(Object.keys(D.ACCENTS)).toContain('sky');
  });
});

describe('Stage 9A: vendored engines are real', () => {
  it('qpdf wasm + esbuild wasm + react tree exist with real sizes', () => {
    const qpdfWasm = statSync(new URL('vendor/qpdf/qpdf.wasm', MINI));
    expect(qpdfWasm.size).toBeGreaterThan(1_000_000);
    const esbWasm = statSync(new URL('vendor/esbuild/esbuild.wasm', MINI));
    expect(esbWasm.size).toBeGreaterThan(10_000_000);
    for (const f of ['react/index.js', 'react-dom/client.js', 'react-dom/cjs/react-dom.production.min.js', 'scheduler/cjs/scheduler.production.min.js']) {
      expect(existsSync(new URL('vendor/react-tree/' + f, MINI)), f).toBe(true);
    }
    expect(read('vendor/react-tree/react-dom/cjs/react-dom.production.min.js')).toContain('createRoot');
    expect(read('vendor/esbuild/browser.js')).toContain('initialize');
  });

  it('the VENDORED qpdf encrypts and decrypts a real PDF', async () => {
    (globalThis as any).self = globalThis;
    const req = createRequire(import.meta.url);
    req('../../public/miniapp/vendor/pdf-lib/pdf-lib.min.js');
    const PDFLib = (globalThis as any).PDFLib;
    const doc = await PDFLib.PDFDocument.create();
    doc.addPage([300, 200]).drawText('stage9a');
    const plain = await doc.save();

    const qpdfMod = await import(new URL('vendor/qpdf/qpdf.js', MINI).href);
    const qpdf = await qpdfMod.default({
      locateFile: () => new URL('vendor/qpdf/qpdf.wasm', MINI).pathname,
      noInitialRun: true,
    });
    qpdf.FS.writeFile('/in.pdf', plain);
    expect(qpdf.callMain(['--encrypt', 'pw123', 'pw123', '256', '--', '/in.pdf', '/enc.pdf'])).toBe(0);
    const enc = qpdf.FS.readFile('/enc.pdf');
    let blocked = false;
    try { await PDFLib.PDFDocument.load(enc); } catch { blocked = true; }
    expect(blocked).toBe(true);
    expect(qpdf.callMain(['--password=pw123', '--decrypt', '/enc.pdf', '/dec.pdf'])).toBe(0);
    const dec = await PDFLib.PDFDocument.load(qpdf.FS.readFile('/dec.pdf'));
    expect(dec.getPageCount()).toBe(1);
    // wrong password must fail
    expect(qpdf.callMain(['--password=wrong', '--decrypt', '/enc.pdf', '/no.pdf'])).not.toBe(0);
  });
});

describe('Stage 9A: registry + wiring', () => {
  it('the four tools are active with honest descriptions', () => {
    const win: any = {};
    new Function('window', read('tools.js'))(win);
    const tools: any[] = win.ONNO_TOOLS;
    const get = (id: string) => tools.find((x) => x.id === id);
    expect(get('poster')).toMatchObject({ status: 'active', engine: 'canvas', op: 'poster' });
    expect(get('thumbnail-creator')).toMatchObject({ status: 'active', engine: 'canvas', op: 'thumb' });
    expect(get('pdf-protect')).toMatchObject({ status: 'active', engine: 'pdf', op: 'protect' });
    expect(get('react-gen')).toMatchObject({ status: 'active', engine: 'react' });
    // Poster/Thumbnail must be presented as template designers, never AI generation
    expect(get('poster').desc.en).toContain('not AI generation');
    expect(get('thumbnail-creator').desc.en).toContain('not AI generation');
    const appJs = read('app.js');
    expect(appJs).toContain('runDesignTool');
    expect(appJs).toContain("tool.op === 'protect'");
    expect(appJs).toContain('loadQpdf');
    expect(appJs).toContain("tool.engine === 'react'");
    expect(appJs).toContain('reactTreePlugin');
    expect(appJs).toContain('sandbox="allow-scripts"');
  });
});
