/**
 * Vault provider guides (2026-12-07): the Connected accounts form must
 * tell users WHERE to get each provider's credentials. paintFields
 * renders a quiet guide block (vaultGuide_<providerId>) under the
 * fields, following the selected provider; the copy lives in i18n in
 * all four locales as short \n-separated steps.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
const i18nSrc = readFileSync(new URL('../../public/miniapp/i18n.js', import.meta.url), 'utf8');

const PROVIDERS = ['woocommerce', 'meta', 'shopify', 'tiktok', 'steadfast', 'whatsapp'];

function loadI18N(): any {
  const sandbox: { module: { exports: unknown } } = { module: { exports: {} } };
  vm.runInNewContext(i18nSrc, sandbox);
  return sandbox.module.exports as any;
}

describe('vault provider guides', () => {
  it('the vault form has a guide container and paintFields renders the selected provider guide', () => {
    expect(appJs).toContain('<div id="vaultGuide"></div>');
    expect(appJs).toContain("document.getElementById('vaultGuide')");
    expect(appJs).toContain("t('vaultGuide_' + p.id)");
    expect(appJs).toContain("t('vaultGuideTitle')");
    // Steps are stored \n-separated and rendered line by line.
    expect(appJs).toContain(".split('\\n')");
  });

  it('guide keys exist, non-empty, 3–4 steps each, in all four locales', () => {
    const I18N = loadI18N();
    for (const lang of ['en', 'bn', 'hi', 'ar']) {
      expect(typeof I18N[lang].vaultGuideTitle, `${lang}.vaultGuideTitle`).toBe('string');
      expect(I18N[lang].vaultGuideTitle.trim().length, `${lang}.vaultGuideTitle empty`).toBeGreaterThan(0);
      for (const p of PROVIDERS) {
        const v = I18N[lang]['vaultGuide_' + p];
        expect(typeof v, `${lang}.vaultGuide_${p}`).toBe('string');
        const steps = String(v).split('\n').map((s: string) => s.trim()).filter(Boolean);
        expect(steps.length, `${lang}.vaultGuide_${p} step count`).toBeGreaterThanOrEqual(3);
        expect(steps.length, `${lang}.vaultGuide_${p} step count`).toBeLessThanOrEqual(4);
      }
    }
  });

  it('the guides name the real places a user gets each credential', () => {
    const I18N = loadI18N();
    expect(I18N.en.vaultGuide_woocommerce).toContain('REST API');
    expect(I18N.en.vaultGuide_woocommerce).toContain('Consumer secret');
    expect(I18N.en.vaultGuide_meta).toContain('Graph API Explorer');
    expect(I18N.en.vaultGuide_meta).toContain('Page Access Token');
    expect(I18N.en.vaultGuide_shopify).toContain('Develop apps');
    expect(I18N.en.vaultGuide_shopify).toContain('Admin API access token');
    expect(I18N.en.vaultGuide_tiktok).toContain('Seller Center');
    expect(I18N.en.vaultGuide_tiktok).toContain('Open ID');
    expect(I18N.en.vaultGuide_steadfast).toContain('merchant panel');
    expect(I18N.en.vaultGuide_whatsapp).toContain('Phone number ID');
    expect(I18N.en.vaultGuide_whatsapp).toContain('System User');
  });

  it('asset versions are bumped for the changed files', () => {
    expect(indexHtml).toContain('app.js?v=93');
    expect(indexHtml).toContain('i18n.js?v=72');
  });
});
