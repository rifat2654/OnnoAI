import { inflateRawSync, deflateRawSync } from 'node:zlib';
import { convertHtmlToPdf } from './office.js';

/* Onno AI eBook Converter (owner-authorized 2026-12-02) — NATIVE
 * conversion, no Calibre, no external services. A book is parsed into
 * one internal model (metadata + chapters of block/run content +
 * images) and written out to the target format.
 *
 * SUPPORTED (each proven by real-file tests before the tool was
 * marked Active):
 *   Inputs : EPUB, TXT, HTML/HTM, DOCX, MOBI
 *   Outputs: EPUB, PDF, TXT, HTML, DOCX
 * AZW3/KF8 is NOT supported: two MIT libraries were tested against a
 * genuine Calibre-produced AZW3 (2026-12-02) — @mdgate/mobi extracts
 * metadata only (its KF8 skeleton/fragment reconstruction is not
 * implemented upstream) and foliate-js + linkedom assembled empty
 * section documents on real markup in a Node DOM. Per the owner's
 * rule, a format is supported only after a real conversion test
 * passes, so AZW3 never appears in the compatibility matrix.
 *
 * MOBI goes through @mdgate/mobi (MIT, pure TypeScript): text and
 * chapter structure are extracted via Markdown; images inside MOBI
 * files are NOT extracted (upstream limitation, stated in the UI).
 * DRM-protected files are REFUSED (the parser throws on encrypted
 * MOBI; EPUBs carrying META-INF/encryption.xml are rejected) —
 * protection is never bypassed or stripped.
 *
 * Security: format is detected from file SIGNATURES, not extensions;
 * ZIP containers (EPUB/DOCX) are read through a bounded reader —
 * entry-count cap, per-entry and total uncompressed-size caps via
 * maxOutputLength (ZIP-bomb protection); uploaded content is never
 * executed and script/style content is stripped on parse; output
 * filenames are generated, never taken from the upload. */

export type EbookInputFormat = 'epub' | 'txt' | 'html' | 'docx' | 'mobi' | 'azw3';
export type EbookOutputFormat = 'epub' | 'pdf' | 'txt' | 'html' | 'docx';

export interface BookMeta {
  title: string; author: string; language: string;
  publisher: string; description: string; date: string;
}
export interface BookRun { text: string; bold?: boolean; italic?: boolean }
export type BookBlock =
  | { type: 'p' | 'h2' | 'h3'; runs: BookRun[] }
  | { type: 'image'; name: string };
export interface BookChapter { title: string; blocks: BookBlock[] }
export interface BookImage { name: string; mediaType: string; data: Buffer }
export interface BookDoc {
  meta: BookMeta;
  chapters: BookChapter[];
  images: BookImage[];
  coverName: string | null;
  sourceFormat: EbookInputFormat;
}

export const EBOOK_MAX_BYTES = 10 * 1024 * 1024; // matches server capacity (office cap)
const ZIP_MAX_ENTRIES = 2000;
const ZIP_MAX_ENTRY_BYTES = 32 * 1024 * 1024;
const ZIP_MAX_TOTAL_BYTES = 64 * 1024 * 1024;

/** The honest compatibility matrix — only pairs listed here are
 * offered anywhere in the product. */
export const EBOOK_MATRIX: Record<EbookInputFormat, EbookOutputFormat[]> = {
  epub: ['epub', 'pdf', 'txt', 'html', 'docx'],
  txt: ['epub', 'pdf', 'html', 'docx'],
  html: ['epub', 'pdf', 'txt', 'docx'],
  docx: ['epub', 'pdf', 'txt', 'html'],
  mobi: ['epub', 'pdf', 'txt', 'html', 'docx'],
  azw3: [],
};

export class EbookError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

/* ---------------- CRC32 + bounded ZIP ---------------- */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry { name: string; data: Buffer }

/** Binary-safe ZIP reader with ZIP-bomb guards. Throws EbookError. */
export function readZipBounded(buf: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let total = 0;
  let i = 0;
  while (i + 30 <= buf.length && buf.readUInt32LE(i) === 0x04034b50) {
    const method = buf.readUInt16LE(i + 8);
    const compSize = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extraLen = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + nameLen).toString('utf8');
    const dataStart = i + 30 + nameLen + extraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    if (entries.length >= ZIP_MAX_ENTRIES) throw new EbookError('ZIP_TOO_MANY_ENTRIES', 'The archive contains too many files.');
    let data: Buffer;
    try {
      if (method === 0) data = Buffer.from(comp);
      else if (method === 8) data = inflateRawSync(comp, { maxOutputLength: ZIP_MAX_ENTRY_BYTES });
      else throw new EbookError('ZIP_UNSUPPORTED', `Unsupported compression in the archive (method ${method}).`);
    } catch (e) {
      if (e instanceof EbookError) throw e;
      throw new EbookError('ZIP_BOMB', 'A file inside the archive expands beyond the safe size limit.');
    }
    if (data.length > ZIP_MAX_ENTRY_BYTES) throw new EbookError('ZIP_BOMB', 'A file inside the archive is larger than the safe limit.');
    total += data.length;
    if (total > ZIP_MAX_TOTAL_BYTES) throw new EbookError('ZIP_BOMB', 'The archive expands beyond the safe total size limit.');
    if (!name.endsWith('/')) entries.push({ name, data });
    i = dataStart + compSize;
  }
  if (!entries.length) throw new EbookError('ZIP_INVALID', 'The file is not a readable ZIP-based book.');
  return entries;
}

/** Binary-safe ZIP writer: mimetype-style stored first entry optional. */
export function writeZip(entries: { name: string; data: Buffer; store?: boolean }[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const method = e.store ? 0 : 8;
    const comp = e.store ? e.data : deflateRawSync(e.data);
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(method, 10); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(e.data.length, 24);
    cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += 30 + name.length + comp.length;
  }
  const centralSize = central.reduce((a, b) => a + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}

/* ---------------- small XML/HTML helpers ---------------- */

export function xmlUnescape(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
export function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function tagText(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<(?:[a-zA-Z0-9]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9]+:)?${tag}>`));
  return m ? xmlUnescape(m[1].replace(/<[^>]+>/g, '')).trim() : '';
}
function attrOf(tag: string, name: string): string {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`)) || tag.match(new RegExp(`${name}\\s*=\\s*'([^']*)'`));
  return m ? xmlUnescape(m[1]) : '';
}

/** Resolve a relative href against a base path inside the archive. */
function resolvePath(base: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0]);
  const parts = (base ? base.split('/') : []).concat(clean.split('/'));
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

/* ---------------- HTML -> blocks ---------------- */

interface ImgRef { src: string }

/** Convert an HTML/XHTML fragment into blocks. Scripts and styles are
 * REMOVED (never executed, never carried into outputs). When
 * splitOnH1 is true, each <h1> starts a new chapter. Images are
 * resolved through `imageFor(src)` → archive image name or null. */
export function htmlToChapters(
  html: string,
  opts: { splitOnH1: boolean; fallbackTitle: string; imageFor?: (src: string) => string | null },
): BookChapter[] {
  const noScript = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const bodyM = noScript.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyM ? bodyM[1] : noScript;
  const chapters: BookChapter[] = [];
  let current: BookChapter = { title: opts.fallbackTitle, blocks: [] };
  const pushChapter = (title: string) => {
    if (current.blocks.length || chapters.length === 0) chapters.push(current);
    current = { title: title || opts.fallbackTitle, blocks: [] };
  };
  const tokenRe = /<(h1|h2|h3|p|li|blockquote|img)\b[^>]*>|<\/(h1|h2|h3|p|li|blockquote)>/gi;
  // Walk block-level elements in document order with a manual scan.
  const blockRe = /<(h1|h2|h3|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  let lastIndex = 0;
  void tokenRe; void lastIndex;
  const runsOf = (frag: string): BookRun[] => {
    const runs: BookRun[] = [];
    const parts = frag.split(/(<\/?(?:b|strong|i|em)\b[^>]*>)/gi);
    let bold = false; let italic = false;
    for (const part of parts) {
      if (/^<b\b|^<strong\b/i.test(part)) { bold = true; continue; }
      if (/^<\/b>|^<\/strong>/i.test(part)) { bold = false; continue; }
      if (/^<i\b|^<em\b/i.test(part)) { italic = true; continue; }
      if (/^<\/i>|^<\/em>/i.test(part)) { italic = false; continue; }
      const text = xmlUnescape(part.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ');
      if (text) runs.push({ text, ...(bold ? { bold: true } : {}), ...(italic ? { italic: true } : {}) });
    }
    // trim outer whitespace of the paragraph
    if (runs.length) {
      runs[0].text = runs[0].text.replace(/^\s+/, '');
      runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '');
      return runs.filter((r) => r.text.length);
    }
    return runs;
  };
  while ((m = blockRe.exec(body)) !== null) {
    if (/^<img/i.test(m[0])) {
      const src = attrOf(m[0], 'src');
      const name = src && opts.imageFor ? opts.imageFor(src) : null;
      if (name) current.blocks.push({ type: 'image', name });
      continue;
    }
    const tag = m[1].toLowerCase();
    const inner = m[2];
    if (tag === 'h1') {
      const title = xmlUnescape(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (opts.splitOnH1) pushChapter(title);
      else if (title) current.blocks.push({ type: 'h2', runs: [{ text: title, bold: true }] });
      continue;
    }
    const runs = runsOf(inner);
    if (!runs.length) continue;
    if (tag === 'h2') current.blocks.push({ type: 'h2', runs: runs.map((r) => ({ ...r, bold: true })) });
    else if (tag === 'h3') current.blocks.push({ type: 'h3', runs: runs.map((r) => ({ ...r, bold: true })) });
    else current.blocks.push({ type: 'p', runs });
  }
  if (current.blocks.length || chapters.length === 0) chapters.push(current);
  return chapters.filter((c) => c.blocks.length);
}

export function blocksToText(chapters: BookChapter[]): string {
  const out: string[] = [];
  for (const ch of chapters) {
    out.push(ch.title, '');
    for (const b of ch.blocks) {
      if (b.type === 'image') out.push(`[Image: ${b.name}]`);
      else out.push(b.runs.map((r) => r.text).join(''));
    }
    out.push('');
  }
  return out.join('\n');
}

export function blocksToHtml(chapters: BookChapter[], images: BookImage[], embed: boolean): string {
  const byName = new Map(images.map((i) => [i.name, i]));
  const runHtml = (r: BookRun) => {
    let t = xmlEscape(r.text);
    if (r.bold) t = `<strong>${t}</strong>`;
    if (r.italic) t = `<em>${t}</em>`;
    return t;
  };
  const parts: string[] = [];
  for (const ch of chapters) {
    parts.push(`<h1>${xmlEscape(ch.title)}</h1>`);
    for (const b of ch.blocks) {
      if (b.type === 'image') {
        const img = byName.get(b.name);
        if (!img) continue;
        if (embed) parts.push(`<p><img alt="" src="data:${img.mediaType};base64,${img.data.toString('base64')}"/></p>`);
        else parts.push(`<p><img alt="" src="images/${xmlEscape(b.name)}"/></p>`);
      } else if (b.type === 'h2') parts.push(`<h2>${b.runs.map(runHtml).join('')}</h2>`);
      else if (b.type === 'h3') parts.push(`<h3>${b.runs.map(runHtml).join('')}</h3>`);
      else parts.push(`<p>${b.runs.map(runHtml).join('')}</p>`);
    }
  }
  return parts.join('\n');
}

function htmlDocument(doc: BookDoc, forPdf: boolean): string {
  const body = blocksToHtml(doc.chapters, doc.images, true);
  const css = forPdf
    ? "body{font-family:'Hind Siliguri','Noto Sans Bengali',serif;line-height:1.6;margin:2.2cm 2cm;color:#111}h1{font-size:1.5em;margin:1.2em 0 .6em}h2{font-size:1.25em}img{max-width:100%}.cover{text-align:center}.cover img{max-width:80%}@page{margin:0}"
    : 'body{font-family:Georgia,serif;line-height:1.65;max-width:42em;margin:2em auto;padding:0 1em;color:#1a1a1a}img{max-width:100%}';
  const cover = doc.coverName
    ? (() => { const c = doc.images.find((i) => i.name === doc.coverName); return c ? `<p class="cover"><img alt="cover" src="data:${c.mediaType};base64,${c.data.toString('base64')}"/></p>` : ''; })()
    : '';
  return `<!DOCTYPE html>\n<html lang="${xmlEscape(doc.meta.language || 'en')}"><head><meta charset="utf-8"><title>${xmlEscape(doc.meta.title)}</title><meta name="author" content="${xmlEscape(doc.meta.author)}"><style>${css}</style></head>\n<body>${cover}${body}</body></html>`;
}

/* ---------------- format detection (signatures) ---------------- */

export function detectEbookFormat(buf: Buffer): EbookInputFormat | null {
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    // ZIP container: EPUB or DOCX (or a plain zip — rejected by peeking)
    let entries: ZipEntry[];
    try { entries = readZipBounded(buf); } catch (e) { if (e instanceof EbookError) throw e; return null; }
    const names = new Set(entries.map((e) => e.name));
    const mime = entries.find((e) => e.name === 'mimetype');
    if (mime && mime.data.toString('utf8').trim() === 'application/epub+zip') return 'epub';
    if (names.has('word/document.xml')) return 'docx';
    if (names.has('META-INF/container.xml')) return 'epub';
    return null;
  }
  if (buf.length >= 68 && buf.subarray(60, 68).toString('latin1') === 'BOOKMOBI') {
    // MOBI vs KF8/AZW3: MOBI header version at record 0. PalmDOC
    // header is 16 bytes, then "MOBI" magic, length, then version.
    // We read the first record offset from the PDB header.
    try {
      const rec0 = buf.readUInt32BE(78);
      const mobiAt = rec0 + 16;
      if (buf.subarray(mobiAt, mobiAt + 4).toString('latin1') === 'MOBI') {
        // MOBI header: magic(4) length(4) type(4) encoding(4) id(4)
        // then the file VERSION at +20 (8 = KF8/AZW3, <8 = MOBI6).
        const version = buf.readUInt32BE(mobiAt + 20);
        return version >= 8 ? 'azw3' : 'mobi';
      }
    } catch { /* fall through */ }
    return 'mobi';
  }
  const head = buf.subarray(0, 4096).toString('utf8').replace(/^﻿/, '').trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<?xml') && head.includes('<html')) return 'html';
  // plain text: valid UTF-8 with no NUL bytes in the head
  if (!buf.subarray(0, 4096).includes(0)) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, 65536)); return 'txt'; } catch { return null; }
  }
  return null;
}

/* ---------------- parsers ---------------- */

const emptyMeta = (): BookMeta => ({ title: '', author: '', language: '', publisher: '', description: '', date: '' });

function parseEpub(buf: Buffer): BookDoc {
  const entries = readZipBounded(buf);
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  if (byName.has('META-INF/encryption.xml')) {
    throw new EbookError('DRM_PROTECTED', 'This EPUB is DRM-protected. Protected books cannot be converted.');
  }
  const container = byName.get('META-INF/container.xml')?.toString('utf8') ?? '';
  const opfPath = attrOf(container.match(/<rootfile[\s/>][^>]*>/)?.[0] ?? '', 'full-path') || 'content.opf';
  const opfBuf = byName.get(opfPath);
  if (!opfBuf) throw new EbookError('EPUB_INVALID', 'The EPUB package document (OPF) is missing.');
  const opf = opfBuf.toString('utf8');
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
  const meta = emptyMeta();
  meta.title = tagText(opf, 'title');
  meta.author = tagText(opf, 'creator');
  meta.language = tagText(opf, 'language');
  meta.publisher = tagText(opf, 'publisher');
  meta.description = tagText(opf, 'description');
  meta.date = tagText(opf, 'date');
  // manifest
  const manifest = new Map<string, { href: string; type: string; props: string }>();
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = attrOf(m[0], 'id');
    if (id) manifest.set(id, { href: attrOf(m[0], 'href'), type: attrOf(m[0], 'media-type'), props: attrOf(m[0], 'properties') });
  }
  const spineIds: string[] = [];
  for (const m of opf.matchAll(/<itemref\b[^>]*>/g)) {
    const idref = attrOf(m[0], 'idref');
    if (idref) spineIds.push(idref);
  }
  // images + cover
  const images: BookImage[] = [];
  const imageNameByPath = new Map<string, string>();
  let coverName: string | null = null;
  let imgN = 0;
  for (const item of manifest.values()) {
    if (!item.type.startsWith('image/')) continue;
    const path = resolvePath(opfDir, item.href);
    const data = byName.get(path);
    if (!data) continue;
    const ext = (path.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
    const name = `image-${++imgN}.${ext}`;
    images.push({ name, mediaType: item.type, data });
    imageNameByPath.set(path, name);
    if (item.props.includes('cover-image')) coverName = name;
  }
  // EPUB2 cover via <meta name="cover" content="id">
  if (!coverName) {
    const coverId = opf.match(/<meta[^>]+name="cover"[^>]+content="([^"]+)"/)?.[1];
    const item = coverId ? manifest.get(coverId) : undefined;
    if (item) coverName = imageNameByPath.get(resolvePath(opfDir, item.href)) ?? null;
  }
  // chapters from the spine
  const chapters: BookChapter[] = [];
  spineIds.forEach((id, idx) => {
    const item = manifest.get(id);
    if (!item || !(item.type.includes('xhtml') || item.type.includes('html'))) return;
    const path = resolvePath(opfDir, item.href);
    const data = byName.get(path);
    if (!data) return;
    const docDir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const parsed = htmlToChapters(data.toString('utf8'), {
      splitOnH1: true,
      fallbackTitle: `Chapter ${idx + 1}`,
      imageFor: (src) => imageNameByPath.get(resolvePath(docDir, src)) ?? null,
    });
    chapters.push(...parsed);
  });
  if (!chapters.length) throw new EbookError('EPUB_EMPTY', 'No readable chapters were found in this EPUB.');
  if (!meta.title) meta.title = chapters[0].title;
  return { meta, chapters, images, coverName, sourceFormat: 'epub' };
}

function parseTxt(buf: Buffer): BookDoc {
  const text = new TextDecoder('utf-8').decode(buf).replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const meta = emptyMeta();
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i < lines.length) { meta.title = lines[i].trim(); i++; }
  if (i < lines.length && /^by\s+/i.test(lines[i].trim())) { meta.author = lines[i].trim().replace(/^by\s+/i, ''); i++; }
  else if (i < lines.length && lines[i].trim() && lines[i].trim().length <= 80 && i + 1 < lines.length && !lines[i + 1].trim()) { meta.author = lines[i].trim(); i++; }
  const chapters: BookChapter[] = [];
  let current: BookChapter = { title: meta.title || 'Book', blocks: [] };
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      current.blocks.push({ type: 'p', runs: [{ text: para.join(' ').replace(/\s+/g, ' ').trim() }] });
      para = [];
    }
  };
  const headingRe = /^(chapter|part|book|section)\b/i;
  const bnHeadingRe = /(^|\s)(অধ্যায়|পর্ব|খণ্ড)(\s|$|\s*[:：]|\s*\d)/;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) { flushPara(); continue; }
    if ((headingRe.test(line) || bnHeadingRe.test(line)) && line.length <= 90) {
      flushPara();
      if (current.blocks.length) chapters.push(current);
      current = { title: line, blocks: [] };
      continue;
    }
    para.push(line);
  }
  flushPara();
  if (current.blocks.length) chapters.push(current);
  if (!chapters.length) throw new EbookError('TXT_EMPTY', 'No readable text was found in this file.');
  return { meta, chapters, images: [], coverName: null, sourceFormat: 'txt' };
}

function parseHtml(buf: Buffer): BookDoc {
  const html = buf.toString('utf8');
  const meta = emptyMeta();
  meta.title = tagText(html, 'title');
  const authorM = html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']author["']/i);
  if (authorM) meta.author = xmlUnescape(authorM[1]).trim();
  const langM = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
  if (langM) meta.language = langM[1];
  const chapters = htmlToChapters(html, { splitOnH1: true, fallbackTitle: meta.title || 'Book' });
  if (!chapters.length) throw new EbookError('HTML_EMPTY', 'No readable content was found in this HTML file.');
  if (!meta.title) meta.title = chapters[0].title;
  return { meta, chapters, images: [], coverName: null, sourceFormat: 'html' };
}

function parseDocx(buf: Buffer): BookDoc {
  const entries = readZipBounded(buf);
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  const docXml = byName.get('word/document.xml')?.toString('utf8');
  if (!docXml) throw new EbookError('DOCX_INVALID', 'The DOCX document body is missing.');
  const meta = emptyMeta();
  const core = byName.get('docProps/core.xml')?.toString('utf8') ?? '';
  meta.title = tagText(core, 'title');
  meta.author = tagText(core, 'creator');
  meta.language = tagText(core, 'language');
  // rels: rId -> media target
  const rels = byName.get('word/_rels/document.xml.rels')?.toString('utf8') ?? '';
  const relTarget = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attrOf(m[0], 'Id'); const target = attrOf(m[0], 'Target');
    if (id && target) relTarget.set(id, target.replace(/^\/?word\//, ''));
  }
  const images: BookImage[] = [];
  const imageNameByRid = new Map<string, string>();
  let imgN = 0;
  for (const [rid, target] of relTarget) {
    if (!target.startsWith('media/')) continue;
    const data = byName.get(`word/${target}`);
    if (!data) continue;
    const ext = (target.split('.').pop() || 'bin').toLowerCase();
    const mediaType = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const name = `image-${++imgN}.${ext}`;
    images.push({ name, mediaType, data });
    imageNameByRid.set(rid, name);
  }
  const chapters: BookChapter[] = [];
  let current: BookChapter = { title: meta.title || 'Book', blocks: [] };
  for (const pm of docXml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const pXml = pm[1];
    const style = pXml.match(/<w:pStyle[^>]+w:val="([^"]+)"/)?.[1] ?? '';
    const texts: BookRun[] = [];
    for (const rm of pXml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
      const rXml = rm[1];
      const t = [...rXml.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((x) => xmlUnescape(x[1])).join('');
      if (t) texts.push({ text: t, ...(/(<w:b\/>|<w:b\s)/.test(rXml) ? { bold: true } : {}), ...(/(<w:i\/>|<w:i\s)/.test(rXml) ? { italic: true } : {}) });
    }
    const blip = pXml.match(/<a:blip[^>]+r:embed="([^"]+)"/)?.[1];
    const plain = texts.map((r) => r.text).join('').trim();
    if (/^(Title)$/i.test(style) && plain && !meta.title) { meta.title = plain; current.title = plain; continue; }
    if (/^Heading1$/i.test(style) && plain) {
      if (current.blocks.length) chapters.push(current);
      current = { title: plain, blocks: [] };
      continue;
    }
    if (blip && imageNameByRid.has(blip)) { current.blocks.push({ type: 'image', name: imageNameByRid.get(blip)! }); continue; }
    if (!plain) continue;
    if (/^Heading2$/i.test(style)) current.blocks.push({ type: 'h2', runs: texts.map((r) => ({ ...r, bold: true })) });
    else if (/^Heading3$/i.test(style)) current.blocks.push({ type: 'h3', runs: texts.map((r) => ({ ...r, bold: true })) });
    else current.blocks.push({ type: 'p', runs: texts });
  }
  if (current.blocks.length) chapters.push(current);
  if (!chapters.length) throw new EbookError('DOCX_EMPTY', 'No readable content was found in this DOCX.');
  if (!meta.title) meta.title = chapters[0].title;
  return { meta, chapters, images, coverName: null, sourceFormat: 'docx' };
}

async function parseMobi(buf: Buffer): Promise<BookDoc> {
  let md: string;
  try {
    const mod = await import('@mdgate/mobi');
    md = await mod.toMarkdown(new Uint8Array(buf));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/encrypt|drm/i.test(msg)) throw new EbookError('DRM_PROTECTED', 'This Kindle book is DRM-protected. Protected books cannot be converted.');
    throw new EbookError('MOBI_INVALID', 'This MOBI file could not be read.');
  }
  const meta = emptyMeta();
  const chapters: BookChapter[] = [];
  let current: BookChapter | null = null;
  const inlineRuns = (s: string): BookRun[] => {
    const runs: BookRun[] = [];
    const parts = s.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('**') && part.endsWith('**')) runs.push({ text: part.slice(2, -2), bold: true });
      else if (part.startsWith('*') && part.endsWith('*') && part.length > 2) runs.push({ text: part.slice(1, -1), italic: true });
      else runs.push({ text: part });
    }
    return runs.length ? runs : [{ text: s }];
  };
  for (const rawLine of md.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const title = h[2].replace(/\*\*/g, '').trim();
      if (h[1].length <= 2) {
        if (!meta.title) { meta.title = title; continue; }
        if (current && current.blocks.length) chapters.push(current);
        current = { title, blocks: [] };
        continue;
      }
      if (!current) current = { title: meta.title || 'Book', blocks: [] };
      current.blocks.push({ type: 'h3', runs: [{ text: title, bold: true }] });
      continue;
    }
    if (!current) current = { title: meta.title || 'Book', blocks: [] };
    if (!meta.author && current.blocks.length === 0 && chapters.length === 0 && line.length <= 60 && !/[.!?।]/.test(line) && line.replace(/\*\*/g, '') !== meta.title) {
      meta.author = line.replace(/\*\*/g, '').trim();
      continue;
    }
    current.blocks.push({ type: 'p', runs: inlineRuns(line) });
  }
  if (current && current.blocks.length) chapters.push(current);
  if (!chapters.length) throw new EbookError('MOBI_EMPTY', 'No readable text was extracted from this MOBI file.');
  return { meta, chapters, images: [], coverName: null, sourceFormat: 'mobi' };
}

export async function parseEbook(buf: Buffer, format: EbookInputFormat): Promise<BookDoc> {
  switch (format) {
    case 'epub': return parseEpub(buf);
    case 'txt': return parseTxt(buf);
    case 'html': return parseHtml(buf);
    case 'docx': return parseDocx(buf);
    case 'mobi': return parseMobi(buf);
    case 'azw3': throw new EbookError('AZW3_UNSUPPORTED', 'AZW3/KF8 conversion is not supported yet — no verified conversion engine is available. EPUB, TXT, HTML, DOCX and MOBI are supported.');
  }
}

/* ---------------- writers ---------------- */

function writeEpub(doc: BookDoc): Buffer {
  const meta = doc.meta;
  const uid = `onno-${Date.now().toString(36)}`;
  const files: { name: string; data: Buffer; store?: boolean }[] = [];
  files.push({ name: 'mimetype', data: Buffer.from('application/epub+zip'), store: true });
  files.push({
    name: 'META-INF/container.xml',
    data: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
  });
  const manifest: string[] = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'];
  const spine: string[] = [];
  doc.chapters.forEach((_, i) => {
    manifest.push(`<item id="ch${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="ch${i + 1}"/>`);
  });
  for (const img of doc.images) {
    const isCover = doc.coverName === img.name;
    manifest.push(`<item id="img-${xmlEscape(img.name)}" href="images/${xmlEscape(img.name)}" media-type="${img.mediaType}"${isCover ? ' properties="cover-image"' : ''}/>`);
  }
  const opf = `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0">\n<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n<dc:identifier id="bookid">urn:onno:${uid}</dc:identifier>\n<dc:title>${xmlEscape(meta.title || 'Untitled')}</dc:title>\n${meta.author ? `<dc:creator>${xmlEscape(meta.author)}</dc:creator>\n` : ''}<dc:language>${xmlEscape(meta.language || 'en')}</dc:language>\n${meta.publisher ? `<dc:publisher>${xmlEscape(meta.publisher)}</dc:publisher>\n` : ''}${meta.description ? `<dc:description>${xmlEscape(meta.description)}</dc:description>\n` : ''}${meta.date ? `<dc:date>${xmlEscape(meta.date)}</dc:date>\n` : ''}<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>\n</metadata>\n<manifest>${manifest.join('')}</manifest>\n<spine>${spine.join('')}</spine>\n</package>`;
  files.push({ name: 'OEBPS/content.opf', data: Buffer.from(opf) });
  const toc = doc.chapters.map((c, i) => `<li><a href="ch${i + 1}.xhtml">${xmlEscape(c.title)}</a></li>`).join('');
  files.push({
    name: 'OEBPS/nav.xhtml',
    data: Buffer.from(`<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><h1>Contents</h1><ol>${toc}</ol></nav></body></html>`),
  });
  const byName = new Map(doc.images.map((i) => [i.name, i]));
  const runHtml = (r: BookRun) => {
    let t = xmlEscape(r.text);
    if (r.bold) t = `<strong>${t}</strong>`;
    if (r.italic) t = `<em>${t}</em>`;
    return t;
  };
  doc.chapters.forEach((ch, i) => {
    const parts = [`<h1>${xmlEscape(ch.title)}</h1>`];
    for (const b of ch.blocks) {
      if (b.type === 'image') { if (byName.has(b.name)) parts.push(`<p><img alt="" src="images/${xmlEscape(b.name)}"/></p>`); }
      else if (b.type === 'h2') parts.push(`<h2>${b.runs.map(runHtml).join('')}</h2>`);
      else if (b.type === 'h3') parts.push(`<h3>${b.runs.map(runHtml).join('')}</h3>`);
      else parts.push(`<p>${b.runs.map(runHtml).join('')}</p>`);
    }
    files.push({
      name: `OEBPS/ch${i + 1}.xhtml`,
      data: Buffer.from(`<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${xmlEscape(ch.title)}</title></head><body>${parts.join('\n')}</body></html>`),
    });
  });
  for (const img of doc.images) files.push({ name: `OEBPS/images/${img.name}`, data: img.data });
  return writeZip(files);
}

function imageDims(data: Buffer, mediaType: string): { w: number; h: number } | null {
  try {
    if (mediaType === 'image/png' && data.length > 24) return { w: data.readUInt32BE(16), h: data.readUInt32BE(20) };
    if (mediaType === 'image/jpeg') {
      let i = 2;
      while (i + 9 < data.length) {
        if (data[i] !== 0xff) { i++; continue; }
        const marker = data[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { h: data.readUInt16BE(i + 5), w: data.readUInt16BE(i + 7) };
        }
        i += 2 + data.readUInt16BE(i + 2);
      }
    }
  } catch { /* dimensions unknown */ }
  return null;
}

function writeDocx(doc: BookDoc): Buffer {
  const meta = doc.meta;
  const byName = new Map(doc.images.map((i) => [i.name, i]));
  const rels: string[] = [
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
  ];
  const mediaFiles: { name: string; data: Buffer }[] = [];
  const ridByImage = new Map<string, string>();
  let rid = 1;
  for (const img of doc.images) {
    const id = `rIdImg${rid++}`;
    ridByImage.set(img.name, id);
    rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${xmlEscape(img.name)}"/>`);
    mediaFiles.push({ name: `word/media/${img.name}`, data: img.data });
  }
  const esc = xmlEscape;
  const runXml = (r: BookRun) => `<w:r>${(r.bold || r.italic) ? `<w:rPr>${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`;
  const body: string[] = [];
  body.push(`<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>${esc(meta.title || 'Untitled')}</w:t></w:r></w:p>`);
  if (meta.author) body.push(`<w:p><w:r><w:t>${esc(meta.author)}</w:t></w:r></w:p>`);
  for (const ch of doc.chapters) {
    body.push(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${esc(ch.title)}</w:t></w:r></w:p>`);
    for (const b of ch.blocks) {
      if (b.type === 'image') {
        const img = byName.get(b.name);
        const id = ridByImage.get(b.name);
        if (!img || !id) continue;
        const dims = imageDims(img.data, img.mediaType) ?? { w: 800, h: 600 };
        const maxW = 5486400; // 6 inch in EMU
        const scale = Math.min(1, maxW / (dims.w * 9525));
        const cx = Math.round(dims.w * 9525 * scale);
        const cy = Math.round(dims.h * 9525 * scale);
        body.push(`<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="${id}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
      } else if (b.type === 'h2') body.push(`<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${b.runs.map(runXml).join('')}</w:p>`);
      else if (b.type === 'h3') body.push(`<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr>${b.runs.map(runXml).join('')}</w:p>`);
      else body.push(`<w:p>${b.runs.map(runXml).join('')}</w:p>`);
    }
  }
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="52"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style></w:styles>`;
  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(meta.title)}</dc:title><dc:creator>${esc(meta.author)}</dc:creator><dc:language>${esc(meta.language || 'en')}</dc:language><dc:publisher>${esc(meta.publisher)}</dc:publisher><dc:description>${esc(meta.description)}</dc:description></cp:coreProperties>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="webp" ContentType="image/webp"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`;
  return writeZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes) },
    { name: '_rels/.rels', data: Buffer.from(rootRels) },
    { name: 'word/document.xml', data: Buffer.from(documentXml) },
    { name: 'word/styles.xml', data: Buffer.from(stylesXml) },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(docRels) },
    { name: 'docProps/core.xml', data: Buffer.from(coreXml) },
    ...mediaFiles.map((f) => ({ name: f.name, data: f.data })),
  ]);
}

export async function writeEbook(doc: BookDoc, to: EbookOutputFormat, workRoot: string): Promise<{ data: Buffer; ext: string; mime: string }> {
  switch (to) {
    case 'epub': return { data: writeEpub(doc), ext: 'epub', mime: 'application/epub+zip' };
    case 'txt': {
      const head = [doc.meta.title, doc.meta.author ? `by ${doc.meta.author}` : '', ''].filter((x) => x !== '').join('\n');
      return { data: Buffer.from(head + blocksToText(doc.chapters), 'utf8'), ext: 'txt', mime: 'text/plain; charset=utf-8' };
    }
    case 'html': return { data: Buffer.from(htmlDocument(doc, false), 'utf8'), ext: 'html', mime: 'text/html; charset=utf-8' };
    case 'docx': return { data: writeDocx(doc), ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    case 'pdf': {
      const html = htmlDocument(doc, true);
      const pdf = await convertHtmlToPdf(Buffer.from(html, 'utf8'), workRoot);
      return { data: pdf, ext: 'pdf', mime: 'application/pdf' };
    }
  }
}

/** Full conversion: detect (signature) → matrix check → parse → apply
 * metadata overrides + optional new cover → write. */
export async function convertEbook(
  buf: Buffer,
  to: EbookOutputFormat,
  workRoot: string,
  overrides?: Partial<BookMeta>,
  newCover?: { data: Buffer; mediaType: string } | null,
): Promise<{ doc: BookDoc; out: { data: Buffer; ext: string; mime: string }; from: EbookInputFormat }> {
  if (buf.length > EBOOK_MAX_BYTES) throw new EbookError('FILE_TOO_LARGE', `The book is larger than the ${Math.round(EBOOK_MAX_BYTES / 1048576)} MB limit.`);
  const from = detectEbookFormat(buf);
  if (!from) throw new EbookError('FORMAT_UNKNOWN', 'The file format could not be recognized from its contents.');
  if (from === 'azw3') throw new EbookError('AZW3_UNSUPPORTED', 'AZW3/KF8 conversion is not supported yet — no verified conversion engine is available. EPUB, TXT, HTML, DOCX and MOBI are supported.');
  if (!EBOOK_MATRIX[from].includes(to)) throw new EbookError('PAIR_UNSUPPORTED', `Converting ${from.toUpperCase()} to ${to.toUpperCase()} is not supported.`);
  const doc = await parseEbook(buf, from);
  if (overrides) {
    for (const k of ['title', 'author', 'language', 'publisher', 'description', 'date'] as const) {
      const v = overrides[k];
      if (typeof v === 'string') doc.meta[k] = v.slice(0, 500);
    }
  }
  if (newCover) {
    const ext = newCover.mediaType === 'image/png' ? 'png' : newCover.mediaType === 'image/webp' ? 'webp' : 'jpg';
    const name = `cover.${ext}`;
    doc.images = doc.images.filter((i) => i.name !== name);
    doc.images.push({ name, mediaType: newCover.mediaType, data: newCover.data });
    doc.coverName = name;
  }
  const out = await writeEbook(doc, to, workRoot);
  return { doc, out, from };
}

/** Inspect without converting: detected format + metadata + counts +
 * the outputs the matrix allows. */
export async function inspectEbook(buf: Buffer): Promise<{
  format: EbookInputFormat; meta: BookMeta; chapters: number; images: number; hasCover: boolean; outputs: EbookOutputFormat[];
}> {
  if (buf.length > EBOOK_MAX_BYTES) throw new EbookError('FILE_TOO_LARGE', `The book is larger than the ${Math.round(EBOOK_MAX_BYTES / 1048576)} MB limit.`);
  const format = detectEbookFormat(buf);
  if (!format) throw new EbookError('FORMAT_UNKNOWN', 'The file format could not be recognized from its contents.');
  if (format === 'azw3') {
    return { format, meta: emptyMeta(), chapters: 0, images: 0, hasCover: false, outputs: [] };
  }
  const doc = await parseEbook(buf, format);
  return {
    format,
    meta: doc.meta,
    chapters: doc.chapters.length,
    images: doc.images.length,
    hasCover: !!doc.coverName,
    outputs: EBOOK_MATRIX[format],
  };
}
