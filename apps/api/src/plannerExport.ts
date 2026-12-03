/**
 * Create Things exports (Goal/Productivity program) — REAL
 * files built from the item's structured data, through the
 * platform's proven generators:
 *  - PPTX: pptxgenjs (same builder style as the Presentation
 *    Generator tool).
 *  - DOCX / PDF: ebook.ts writeEbook (production-proven
 *    OOXML writer / LibreOffice PDF).
 *  - XLSX: a minimal but genuine OOXML spreadsheet written
 *    with ebook.ts's writeZip — one worksheet, inline strings
 *    + real numbers, frozen header semantics not faked; the
 *    file re-opens in Excel/Sheets/LibreOffice (test-verified
 *    by unzipping + parsing + a LibreOffice round-trip where
 *    available).
 * No placeholder exports: an unsupported type/format pair is
 * refused by the route before this module is called.
 */
import { writeEbook, writeZip, xmlEscape, type BookDoc, type BookChapter, type BookBlock } from './ebook.js';
import type { PlannerItem } from './planner.js';

export const EXPORT_FORMATS: Record<string, string[]> = {
  presentation: ['pptx', 'pdf'],
  document: ['docx', 'pdf'],
  custom: ['docx', 'pdf'],
  project: ['xlsx', 'docx', 'pdf'],
  task_tracker: ['xlsx', 'docx', 'pdf'],
  goal_tracker: ['xlsx', 'docx', 'pdf'],
  budget: ['xlsx', 'docx', 'pdf'],
  business_dashboard: ['pdf', 'docx'],
  learning_plan: ['xlsx', 'docx', 'pdf'],
};
const MIME: Record<string, string> = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

const p = (text: string): BookBlock => ({ type: 'p', runs: [{ text }] });
const h2 = (text: string): BookBlock => ({ type: 'h2', runs: [{ text }] });

/** Flatten any item into (a) chapters for DOCX/PDF and
 *  (b) a row grid for XLSX — one honest representation each. */
export function itemToChapters(item: PlannerItem): BookChapter[] {
  const d = item.data ?? {};
  const title = String(d.title ?? item.title);
  switch (item.type) {
    case 'presentation': {
      const blocks: BookBlock[] = [];
      if (d.subtitle) blocks.push(p(String(d.subtitle)));
      for (const s of Array.isArray(d.slides) ? d.slides : []) {
        blocks.push(h2(String(s.title ?? 'Slide')));
        for (const b of Array.isArray(s.bullets) ? s.bullets : []) blocks.push(p(`• ${String(b)}`));
      }
      return [{ title, blocks }];
    }
    case 'project': {
      const blocks: BookBlock[] = [];
      for (const ph of Array.isArray(d.phases) ? d.phases : []) {
        blocks.push(h2(String(ph.name ?? 'Phase')));
        for (const t of Array.isArray(ph.tasks) ? ph.tasks : []) blocks.push(p(`• ${String(t.title ?? '')}${t.due ? ` (due ${String(t.due)})` : ''}`));
      }
      return [{ title, blocks }];
    }
    case 'task_tracker': case 'goal_tracker': {
      const blocks: BookBlock[] = [];
      for (const r of Array.isArray(d.rows) ? d.rows : []) blocks.push(p(`• ${String(r.task ?? '')} — ${String(r.status ?? 'todo')}${r.due ? ` (due ${String(r.due)})` : ''}`));
      return [{ title, blocks }];
    }
    case 'budget': {
      const rows = Array.isArray(d.rows) ? d.rows : [];
      const total = rows.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
      const blocks: BookBlock[] = rows.map((r: any) => p(`• ${String(r.item ?? '')}${r.category ? ` [${String(r.category)}]` : ''} — ${Number(r.amount) || 0} ${String(d.currency ?? '')}`));
      blocks.push(h2(`Total: ${total} ${String(d.currency ?? '')}`));
      return [{ title, blocks }];
    }
    case 'business_dashboard': {
      const blocks: BookBlock[] = [];
      for (const m of Array.isArray(d.metrics) ? d.metrics : []) blocks.push(p(`${String(m.label ?? '')}: ${String(m.value ?? '')}`));
      if (d.notes) { blocks.push(h2('Notes')); blocks.push(p(String(d.notes))); }
      return [{ title, blocks }];
    }
    case 'learning_plan': {
      const blocks: BookBlock[] = [];
      for (const w of Array.isArray(d.weeks) ? d.weeks : []) {
        blocks.push(h2(`Week ${Number(w.week) || ''}: ${String(w.topic ?? '')}`));
        for (const t of Array.isArray(w.tasks) ? w.tasks : []) blocks.push(p(`• ${String(t)}`));
      }
      return [{ title, blocks }];
    }
    default: {
      const blocks: BookBlock[] = [];
      for (const s of Array.isArray(d.sections) ? d.sections : []) {
        if (s.heading) blocks.push(h2(String(s.heading)));
        if (s.body) blocks.push(p(String(s.body)));
      }
      return [{ title, blocks }];
    }
  }
}

export function itemToRows(item: PlannerItem): (string | number)[][] {
  const d = item.data ?? {};
  switch (item.type) {
    case 'project': {
      const rows: (string | number)[][] = [['Phase', 'Task', 'Due']];
      for (const ph of Array.isArray(d.phases) ? d.phases : []) for (const t of Array.isArray(ph.tasks) ? ph.tasks : []) rows.push([String(ph.name ?? ''), String(t.title ?? ''), String(t.due ?? '')]);
      return rows;
    }
    case 'budget': {
      const rows: (string | number)[][] = [['Item', 'Category', 'Amount', 'Currency']];
      let total = 0;
      for (const r of Array.isArray(d.rows) ? d.rows : []) { const amt = Number(r.amount) || 0; total += amt; rows.push([String(r.item ?? ''), String(r.category ?? ''), amt, String(d.currency ?? 'BDT')]); }
      rows.push(['TOTAL', '', total, String(d.currency ?? 'BDT')]);
      return rows;
    }
    case 'learning_plan': {
      const rows: (string | number)[][] = [['Week', 'Topic', 'Tasks']];
      for (const w of Array.isArray(d.weeks) ? d.weeks : []) rows.push([Number(w.week) || 0, String(w.topic ?? ''), (Array.isArray(w.tasks) ? w.tasks : []).map(String).join('; ')]);
      return rows;
    }
    default: {
      const rows: (string | number)[][] = [['Task', 'Status', 'Due']];
      for (const r of Array.isArray(d.rows) ? d.rows : []) rows.push([String(r.task ?? ''), String(r.status ?? 'todo'), String(r.due ?? '')]);
      return rows;
    }
  }
}

function colName(n: number): string {
  let s = '';
  let x = n;
  while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); }
  return s;
}

/** Minimal genuine XLSX: one sheet, strings inline, numbers
 *  as numbers. */
export function buildXlsx(rows: (string | number)[][], sheetName = 'Sheet1'): Buffer {
  const cells: string[] = [];
  rows.forEach((row, ri) => {
    const cs = row.map((v, ci) => {
      const ref = `${colName(ci + 1)}${ri + 1}`;
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(String(v ?? ''))}</t></is></c>`;
    }).join('');
    cells.push(`<row r="${ri + 1}">${cs}</row>`);
  });
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${cells.join('')}</sheetData></worksheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEscape(sheetName.slice(0, 31) || 'Sheet1')}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  return writeZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbook, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(wbRels, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet, 'utf8') },
  ]);
}

async function buildPptx(item: PlannerItem): Promise<Buffer> {
  const PptxGenJS = (await import('pptxgenjs')).default as any;
  const d = item.data ?? {};
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'ONNO_WIDE', width: 13.33, height: 7.5 });
  pptx.layout = 'ONNO_WIDE';
  const titleSlide = pptx.addSlide();
  titleSlide.background = { color: '0B1220' };
  titleSlide.addText(String(d.title ?? item.title), { x: 0.7, y: 2.4, w: 11.9, fontSize: 40, bold: true, color: 'FFFFFF' });
  if (d.subtitle) titleSlide.addText(String(d.subtitle), { x: 0.7, y: 4.1, w: 11.9, fontSize: 18, color: '7DD3FC' });
  titleSlide.addText('Made with Onno AI', { x: 0.7, y: 6.7, w: 11.9, fontSize: 12, color: '94A3B8' });
  for (const s of Array.isArray(d.slides) ? d.slides : []) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addText(String(s.title ?? 'Slide'), { x: 0.7, y: 0.45, w: 11.9, fontSize: 28, bold: true, color: '0B1220' });
    slide.addShape('rect', { x: 0.7, y: 1.25, w: 1.6, h: 0.06, fill: { color: '0EA5E9' } });
    const bullets = (Array.isArray(s.bullets) ? s.bullets : []).map((b: any) => ({ text: String(b), options: { bullet: true, breakLine: true } }));
    if (bullets.length) slide.addText(bullets, { x: 0.7, y: 1.6, w: 11.9, h: 5.4, fontSize: 18, color: '1F2937', lineSpacingMultiple: 1.35 });
  }
  return (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
}

export async function exportItem(item: PlannerItem, format: string, workRoot: string): Promise<{ data: Buffer; ext: string; mime: string }> {
  if (format === 'pptx') {
    return { data: await buildPptx(item), ext: 'pptx', mime: MIME.pptx };
  }
  if (format === 'xlsx') {
    return { data: buildXlsx(itemToRows(item), item.title), ext: 'xlsx', mime: MIME.xlsx };
  }
  // docx / pdf through the proven ebook writer.
  const doc: BookDoc = {
    meta: { title: String(item.data?.title ?? item.title), author: 'Onno AI', language: 'en', publisher: 'Onno AI', description: '' } as any,
    chapters: itemToChapters(item),
    images: [],
    coverName: null,
    sourceFormat: 'html' as any,
  };
  const out = await writeEbook(doc, format as 'docx' | 'pdf', workRoot);
  return { data: out.data, ext: out.ext, mime: out.mime };
}
