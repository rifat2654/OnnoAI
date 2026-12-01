/**
 * Phase 4 — Personal Knowledge Base.
 *
 * Ingestion: a user's extracted document (Phase 3 files) is split into
 * overlapping chunks stored in kb_chunks. Retrieval is transparent
 * keyword scoring (term overlap weighted by term rarity across the
 * user's own chunks) — deterministic, explainable, and honest: no
 * embeddings are claimed, because no embedding provider is verified
 * yet. Every hit carries its document + chunk index so answers can cite
 * real sources.
 */
import type { Db, UserFile } from './db.js';

export const CHUNK_SIZE = 1200;
export const CHUNK_OVERLAP = 150;

export function chunkText(text: string): string[] {
  const clean = text.replace(/\s+\n/g, '\n').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let i = 0;
  while (i < clean.length) {
    const end = Math.min(clean.length, i + CHUNK_SIZE);
    chunks.push(clean.slice(i, end));
    if (end >= clean.length) break;
    i = end - CHUNK_OVERLAP;
  }
  return chunks;
}

export interface KbDocument {
  id: number; user_id: number; file_id: number; title: string; chunk_count: number; created_at: string;
}

/** Ingest (or re-ingest) a document file into the user's KB. The file
 *  must belong to the user and have extracted text — otherwise this
 *  throws with an honest reason. */
export function ingestDocument(db: Db, userId: number, file: UserFile): KbDocument {
  if (file.kind !== 'document' || !file.extracted_text) {
    throw new Error('This file has no extracted text to add to the Knowledge Base.');
  }
  const chunks = chunkText(file.extracted_text);
  if (!chunks.length) throw new Error('This document appears to be empty.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare('SELECT id FROM kb_documents WHERE user_id = ? AND file_id = ?')
      .get(userId, file.id) as { id: number } | undefined;
    let docId: number;
    if (existing) {
      docId = existing.id;
      db.prepare('DELETE FROM kb_chunks WHERE kb_document_id = ?').run(docId);
      db.prepare('UPDATE kb_documents SET title = ?, chunk_count = ? WHERE id = ?')
        .run(file.original_name, chunks.length, docId);
    } else {
      const r = db.prepare('INSERT INTO kb_documents (user_id, file_id, title, chunk_count) VALUES (?, ?, ?, ?)')
        .run(userId, file.id, file.original_name, chunks.length);
      docId = Number(r.lastInsertRowid);
    }
    const ins = db.prepare('INSERT INTO kb_chunks (kb_document_id, user_id, chunk_index, text) VALUES (?, ?, ?, ?)');
    chunks.forEach((text, idx) => ins.run(docId, userId, idx, text));
    db.exec('COMMIT');
    return db.prepare('SELECT * FROM kb_documents WHERE id = ?').get(docId) as unknown as KbDocument;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
    throw e;
  }
}

export function listKbDocuments(db: Db, userId: number): KbDocument[] {
  return db.prepare('SELECT * FROM kb_documents WHERE user_id = ? ORDER BY id DESC')
    .all(userId) as unknown as KbDocument[];
}

export function removeKbDocument(db: Db, userId: number, id: number): boolean {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM kb_chunks WHERE kb_document_id = ? AND user_id = ?').run(id, userId);
    const r = db.prepare('DELETE FROM kb_documents WHERE id = ? AND user_id = ?').run(id, userId);
    db.exec('COMMIT');
    return Number(r.changes) > 0;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
    throw e;
  }
}

export interface KbHit {
  documentId: number; title: string; fileId: number;
  chunkIndex: number; text: string; score: number;
}

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'was', 'were', 'what', 'how', 'why', 'when', 'where', 'who', 'this', 'that', 'it', 'for', 'on', 'with', 'as', 'by', 'at', 'from', 'do', 'does', 'can', 'i', 'you', 'we', 'they', 'my', 'your', 'me', 'কি', 'কী', 'এবং', 'এর', 'একটি', 'হয়', 'করে']);
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w));
}

/** Keyword retrieval over the user's own chunks. Score = sum over query
 *  terms of (occurrences in chunk) × log(1 + totalChunks / chunks
 *  containing the term) — a TF-IDF-flavoured ranking, fully local. */
export function retrieveKb(db: Db, userId: number, query: string, limit = 4): KbHit[] {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return [];
  const chunks = db.prepare(`SELECT c.id, c.kb_document_id, c.chunk_index, c.text, d.title, d.file_id
    FROM kb_chunks c JOIN kb_documents d ON d.id = c.kb_document_id WHERE c.user_id = ?`)
    .all(userId) as unknown as Array<{ id: number; kb_document_id: number; chunk_index: number; text: string; title: string; file_id: number }>;
  if (!chunks.length) return [];
  const total = chunks.length;
  const docFreq = new Map<string, number>();
  const perChunk = chunks.map((c) => {
    const words = tokenize(c.text);
    const counts = new Map<string, number>();
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    return { c, counts };
  });
  for (const t of terms) {
    docFreq.set(t, perChunk.filter(({ counts }) => counts.has(t)).length);
  }
  const scored: KbHit[] = [];
  for (const { c, counts } of perChunk) {
    let score = 0;
    for (const t of terms) {
      const n = counts.get(t);
      if (n) score += n * Math.log(1 + total / Math.max(1, docFreq.get(t) ?? 1));
    }
    if (score > 0) {
      scored.push({
        documentId: c.kb_document_id, title: c.title, fileId: c.file_id,
        chunkIndex: c.chunk_index, text: c.text, score: Math.round(score * 100) / 100,
      });
    }
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** The context block injected into a chat system prompt when KB is on. */
export function kbContextBlock(hits: KbHit[]): string {
  if (!hits.length) return '';
  const parts = hits.map((h, i) => `[${i + 1}] (from "${h.title}", part ${h.chunkIndex + 1})\n${h.text}`);
  return `\n\nKnowledge Base excerpts from the user's own documents — use them when relevant and cite them like [1], [2]:\n${parts.join('\n\n')}`;
}
