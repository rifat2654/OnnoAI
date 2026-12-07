import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Owner decision 2026-12-07: BOTH unlock paths for the tracked Academy
// course must be presented together — pay ৳299 manually OR refer 10 in
// 10 days free — on the detail page (options block above the referral
// card) and on the list card (promo line + short pay line).
const here = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');

describe('academy two unlock options presented together', () => {
  it("the owner's promo line is present verbatim (final wording)", () => {
    expect(appJs).toContain('🎁 ১০ দিনের মধ্যে ১০ জনকে রেফার করলেই পুরো কোর্স সম্পূর্ণ ফ্রি!');
  });

  it('detail page pairs both options in one block above the referral card', () => {
    expect(appJs).toContain("t('unlockWaysTitle')");
    expect(appJs).toContain("t('unlockPayLine', { price: c.price_taka })");
    const block = appJs.indexOf('const promoHtml');
    const referralCard = appJs.indexOf('${unlockHtml}', block);
    expect(block).toBeGreaterThan(-1);
    expect(referralCard).toBeGreaterThan(block);
  });

  it('list card shows the short pay line next to the promo line (tracked + priced only)', () => {
    expect(appJs).toContain("t('unlockPayLineShort', { price: c.price_taka })");
    expect(appJs).toContain('c.referralTracked && c.price_taka > 0');
  });
});
