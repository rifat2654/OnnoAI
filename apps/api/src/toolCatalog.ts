/**
 * Universal Workspace — the tool catalog's SINGLE source of truth is
 * public/miniapp/tools.js (loaded by the Mini App as a script). This
 * module loads and caches that same registry server-side so the
 * Telegram bot and the public website (GET /api/tools) present the
 * identical catalog — same tools, same statuses, same blockers.
 * No second copy of the data exists anywhere.
 */
import { readFileSync } from 'node:fs';

export interface CatalogTool {
  id: string;
  icon: string;
  cat: string;
  engine: 'chat' | 'ai' | 'view' | 'canvas' | 'ffmpeg' | 'pdf' | 'pending';
  status: 'active' | 'pending';
  preset?: string;
  needsFile?: 'image' | 'audio' | 'document' | 'any';
  view?: string;
  op?: string;
  pop?: number;
  kw?: string[];
  name: { en: string; bn?: string };
  desc: { en: string; bn?: string };
  blocker?: { en: string; bn?: string };
}
export interface CatalogCat { id: string; icon: string; name: { en: string; bn?: string } }

let cache: { cats: CatalogCat[]; tools: CatalogTool[] } | null = null;

export function loadToolCatalog(): { cats: CatalogCat[]; tools: CatalogTool[] } {
  if (cache) return cache;
  const path = new URL('../public/miniapp/tools.js', import.meta.url);
  const src = readFileSync(path, 'utf8');
  const fakeWindow: Record<string, unknown> = {};
  new Function('window', src)(fakeWindow);
  const tools = (fakeWindow.ONNO_TOOLS as CatalogTool[]) || [];
  const cats = (fakeWindow.ONNO_TOOL_CATS as CatalogCat[]) || [];
  cache = { cats, tools };
  return cache;
}

export function getCatalogTool(id: string): CatalogTool | null {
  return loadToolCatalog().tools.find((t) => t.id === id) ?? null;
}

/** First catalog tool that runs a given server preset (for usage prefs). */
export function toolIdForPreset(preset: string): string | null {
  const t = loadToolCatalog().tools.find((x) => x.preset === preset);
  return t ? t.id : null;
}

export type CatalogLang = 'en' | 'bn';
export const catName = (t: CatalogTool, lang: CatalogLang) => (lang === 'bn' && t.name.bn) || t.name.en;
export const catDesc = (t: CatalogTool, lang: CatalogLang) => (lang === 'bn' && t.desc?.bn) || t.desc?.en || '';
export const catBlocker = (t: CatalogTool, lang: CatalogLang) => (lang === 'bn' && t.blocker?.bn) || t.blocker?.en || '';
