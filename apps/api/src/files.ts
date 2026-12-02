/**
 * Phase 3 — File intake helpers: kind detection + text extraction.
 *
 * Extraction is REAL or it is nothing: PDFs go through unpdf (pdf.js);
 * plain-text formats are decoded as UTF-8; anything else yields null
 * and the UI says so honestly (no fake "document understood" claims).
 * Extracted text is capped — it feeds chat context, not an archive.
 */
export const MAX_EXTRACTED_CHARS = 200_000;

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const AUDIO_MIMES = new Set(['audio/ogg', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/mp4']);
const TEXT_MIMES = new Set(['text/plain', 'text/markdown', 'text/csv', 'application/json', 'text/html']);

/* Stage 9E: office documents are storable (kind 'document') so the
 * Office -> PDF tool can work on them. Their text is NOT extracted
 * (binary formats) — extractText returns null for them, honestly. */
export const OFFICE_EXTS = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'doc', 'xls', 'ppt']);
const OFFICE_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
  'application/rtf',
]);

/* eBook Converter: ebook containers are storable as documents so the
 * converter can work on them. Their text is NOT extracted here (they
 * are binary containers; the converter parses them properly). */
export const EBOOK_EXTS = new Set(['epub', 'mobi', 'azw3']);
const EBOOK_MIMES = new Set(['application/epub+zip', 'application/x-mobipocket-ebook', 'application/vnd.amazon.ebook', 'application/vnd.amazon.mobi8-ebook']);

export type IntakeKind = 'image' | 'document' | 'audio';

export function detectKind(mime: string, name: string): IntakeKind | null {
  const m = (mime || '').toLowerCase();
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (IMAGE_MIMES.has(m) || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'image';
  if (AUDIO_MIMES.has(m) || ['ogg', 'mp3', 'wav', 'webm', 'm4a'].includes(ext)) return 'audio';
  if (m === 'application/pdf' || ext === 'pdf') return 'document';
  if (TEXT_MIMES.has(m) || ['txt', 'md', 'csv', 'json'].includes(ext)) return 'document';
  if (OFFICE_MIMES.has(m) || OFFICE_EXTS.has(ext)) return 'document';
  if (EBOOK_MIMES.has(m) || EBOOK_EXTS.has(ext)) return 'document';
  return null;
}

export async function extractText(buffer: Buffer, mime: string, name: string): Promise<string | null> {
  const m = (mime || '').toLowerCase();
  const isPdf = m === 'application/pdf' || name.toLowerCase().endsWith('.pdf');
  const ext = name.toLowerCase().split('.').pop() ?? '';
  // Office binaries: decoding them as UTF-8 would fabricate garbage
  // "text". Honest null — the file is stored for tools (Office->PDF),
  // not presented as readable text.
  if (OFFICE_EXTS.has(ext) || OFFICE_MIMES.has(m)) return null;
  // eBook containers: same rule — stored for the eBook Converter,
  // never decoded as if they were plain text.
  if (EBOOK_EXTS.has(ext) || EBOOK_MIMES.has(m)) return null;
  try {
    if (isPdf) {
      const { extractText: extractPdfText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { text } = await extractPdfText(pdf, { mergePages: true });
      const out = (Array.isArray(text) ? text.join('\n') : String(text ?? '')).trim();
      return out ? out.slice(0, MAX_EXTRACTED_CHARS) : null;
    }
    const out = buffer.toString('utf8').trim();
    return out ? out.slice(0, MAX_EXTRACTED_CHARS) : null;
  } catch {
    return null; // unreadable/corrupt — honest null, never invented text
  }
}

/** The excerpt of a document that rides along with ONE chat turn. */
export function documentTurnText(fileName: string, extracted: string | null, userMessage: string): string {
  if (!extracted) {
    return `${userMessage}\n\n[The user attached a document named "${fileName}", but its text could not be extracted. Say so honestly if asked about its contents.]`;
  }
  const excerpt = extracted.slice(0, 12_000);
  return `${userMessage}\n\n[Attached document: "${fileName}"]\n${excerpt}${extracted.length > 12_000 ? '\n[…document continues beyond this excerpt…]' : ''}`;
}

/** Short excerpt re-attached when a document turn replays as history. */
export function documentHistoryNote(fileName: string, extracted: string | null): string {
  if (!extracted) return `\n[Document attached: "${fileName}" — text extraction was not possible.]`;
  return `\n[Document attached: "${fileName}". Excerpt: ${extracted.slice(0, 2_000)}]`;
}
