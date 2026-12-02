/**
 * Universal Workspace — the tool catalog's SINGLE source of truth is
 * public/miniapp/tools.js (loaded by the Mini App as a script). This
 * module loads and caches that same registry server-side so the
 * Telegram bot and the public website (GET /api/tools) present the
 * identical catalog — same tools, same statuses, same blockers.
 * No second copy of the data exists anywhere.
 */
import { readFileSync } from 'node:fs';
import { searchStatus, searchVerified } from './search.js';
import { officeStatus } from './office.js';
import { extProviderEnabled, EXT_TOOL_IDS } from './extGateway.js';

export interface CatalogTool {
  id: string;
  icon: string;
  cat: string;
  engine: 'chat' | 'ai' | 'view' | 'canvas' | 'ffmpeg' | 'pdf' | 'pending' | 'data' | 'pptx' | 'url' | 'onnx' | 'tts' | 'podcast' | 'react' | 'font' | 'archive' | 'office' | 'external' | 'ebook';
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
  if (!cache) {
    const path = new URL('../public/miniapp/tools.js', import.meta.url);
    const src = readFileSync(path, 'utf8');
    const fakeWindow: Record<string, unknown> = {};
    new Function('window', src)(fakeWindow);
    const tools = (fakeWindow.ONNO_TOOLS as CatalogTool[]) || [];
    const cats = (fakeWindow.ONNO_TOOL_CATS as CatalogCat[]) || [];
    cache = { cats, tools };
  }
  // Stage 9D live override: Web Research shows Active on the bot and
  // website only when a search provider key exists AND at least one
  // real search has succeeded (search_verified) — never before.
  const tools = cache.tools.map((t) => {
    if (t.id === 'web-research' && t.status !== 'active') {
      try {
        if (searchStatus().configured && searchVerified()) {
          return { ...t, status: 'active' as const, engine: 'view' as const, view: 'research', blocker: undefined };
        }
      } catch { /* search module not initialized in this context */ }
      return t;
    }
    // External Gateway: a tool whose provider the owner disabled (or
    // whose destination fails the allowlist) shows Pending with an
    // honest blocker instead of launching nowhere.
    if (EXT_TOOL_IDS.includes(t.id) && t.status === 'active' && !extProviderEnabled(t.id)) {
      return { ...t, status: 'pending' as const, blocker: { en: 'This external provider is temporarily unavailable. Please try again later.', bn: 'এই external provider আপাতত unavailable। পরে আবার চেষ্টা করুন।' } };
    }
    // Stage 9E live override: Office -> PDF shows Active on the bot
    // and website only when the LibreOffice converter is actually
    // detected on this server — never before.
    if (t.id === 'pdf-office' && t.status !== 'active') {
      try {
        if (officeStatus().ready) {
          return { ...t, status: 'active' as const, engine: 'office' as const, blocker: undefined };
        }
      } catch { /* office module not initialized in this context */ }
      return t;
    }
    return t;
  });
  return { cats: cache.cats, tools };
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
