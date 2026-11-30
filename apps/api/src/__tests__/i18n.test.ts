import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The Mini App i18n tables are a plain browser script — evaluate it in a
// sandbox with a fake module object and verify completeness: every key
// in the English table must exist (non-empty) in every other language,
// so a missing translation can never silently ship.
const src = readFileSync(new URL('../../public/miniapp/i18n.js', import.meta.url), 'utf8');
const sandbox: { module: { exports: unknown } } = { module: { exports: {} } };
vm.runInNewContext(src, sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const I18N = sandbox.module.exports as any;

const LANGS = Object.keys(I18N.meta);

describe('miniapp i18n', () => {
  it('registry matches the tables', () => {
    expect(LANGS.sort()).toEqual(['ar', 'bn', 'en', 'hi']);
    for (const l of LANGS) expect(I18N[l], l).toBeTruthy();
    expect(I18N.meta.ar.dir).toBe('rtl');
    expect(I18N.meta.en.dir).toBe('ltr');
  });

  it('every English key exists, non-empty, in every language', () => {
    const keys = Object.keys(I18N.en);
    expect(keys.length).toBeGreaterThan(100);
    for (const l of LANGS) {
      for (const k of keys) {
        const v = (I18N[l] as Record<string, unknown>)[k];
        if (Array.isArray(I18N.en[k])) {
          expect(Array.isArray(v), `${l}.${k} should be an array`).toBe(true);
          expect((v as unknown[]).length, `${l}.${k} length`).toBe((I18N.en[k] as unknown[]).length);
        } else {
          expect(typeof v, `${l}.${k} missing`).toBe('string');
          expect((v as string).trim().length, `${l}.${k} empty`).toBeGreaterThan(0);
        }
      }
      // and no stray keys the English table does not have
      for (const k of Object.keys(I18N[l])) expect(keys, `${l}.${k} not in en`).toContain(k);
    }
  });

  it('section texts cover all six sections in every non-English language', () => {
    const ids = ['agents', 'flow', 'studio', 'market', 'books', 'academy'];
    for (const l of LANGS.filter((x) => x !== 'en')) {
      for (const id of ids) {
        const sec = I18N.sections[l][id];
        expect(sec, `${l}.${id}`).toBeTruthy();
        expect(sec.tagline.length).toBeGreaterThan(0);
        expect(sec.description.length).toBeGreaterThan(0);
        expect(sec.features.length).toBe(3);
      }
    }
  });

  it('server-error maps have identical key sets across languages', () => {
    const base = Object.keys(I18N.errors.bn).sort();
    expect(base.length).toBeGreaterThan(10);
    for (const l of ['hi', 'ar']) expect(Object.keys(I18N.errors[l]).sort()).toEqual(base);
  });
});
