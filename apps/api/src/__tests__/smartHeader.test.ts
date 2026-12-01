import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../public/miniapp/styles.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');

describe('Smart Header (Mini App) — branding preservation', () => {
  it('the OFFICIAL logo (owner-supplied app icon, P3 2026-12-01) and the "Onno AI" wordmark are in the header', () => {
    // Supersedes the earlier orbit-SVG preservation guard: the owner
    // supplied the official app icon and ordered it used everywhere.
    expect(html).toContain('<img src="logo-128.png" alt="Onno AI"');
    expect(html).not.toContain('<ellipse cx="24" cy="24" rx="21" ry="8.5"');
    expect(html).toContain('<span class="brand-name">Onno <em>AI</em></span>');
    expect(html).toContain('class="logo-mark"');
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('apple-touch-icon');
  });
  it('bottom navigation is untouched (4 tabs)', () => {
    expect(html).toContain('class="bottom-nav"');
    for (const nav of ['home', 'explore', 'account', 'settings']) {
      expect(html).toContain(`data-nav="${nav}"`);
    }
  });
});

describe('Smart Header — structure & design system', () => {
  it('has the fixed aurora header, progress line, actions and chat-only ⋮ button', () => {
    expect(html).toContain('id="topbar"');
    expect(html).toContain('id="scrollProgress"');
    expect(html).toContain('id="searchQuick"');
    expect(html).toContain('id="chatMenuBtn"');
    expect(html).toContain('id="chatMenu"');
    for (const act of ['new', 'history', 'delete']) expect(html).toContain(`data-menu="${act}"`);
    expect(css).toContain('.topbar{position:fixed');
    expect(css).toContain('@keyframes auroraPulse');
    expect(css).toContain('@keyframes streakSlide');
    expect(css).toContain('.topbar .particles i');
    expect(css).toContain('#scrollProgress');
    expect(css).toContain('linear-gradient(90deg,var(--purple),var(--blue) 55%,var(--cyan))');
  });
  it('⋮ button is hidden outside the chat view; theme button morphs moon/sun by theme', () => {
    expect(css).toContain('body:not(.chat-open) #chatMenuBtn{display:none}');
    expect(html).toContain('ico-moon');
    expect(html).toContain('ico-sun');
    expect(css).toContain('html[data-theme="dark"] .ico-moon{opacity:1');
    expect(css).toContain('html[data-theme="light"] .ico-sun{opacity:1');
  });
  it('NO fake quick actions: no notification button, no voice button in the header', () => {
    expect(html).not.toContain('notifQuick');
    expect(html).not.toContain('voiceQuick');
    expect(html).not.toContain('notifBadge');
  });
});

describe('Smart Header — bug-fix regressions (2026-12-01)', () => {
  it('HEIGHT: rendered height is hard-bounded — flat 72px + Telegram inset capped at 8px; env() no longer inflates the bar', () => {
    expect(css).toContain('--header-h:calc(72px + var(--sat))');
    expect(css).not.toContain('env(safe-area-inset-top');
    expect(css).toContain('padding:calc(16px + var(--sat)) 16px 16px');
    expect(js).toContain("Math.min(8, Math.max(0, top))");
    expect(js).toContain('contentSafeAreaInset');
  });
  it('SCROLL JANK: no background-position animation on the blurred fixed header (opacity/transform only)', () => {
    expect(css).not.toContain('@keyframes auroraShift');
    expect(css).not.toContain('@keyframes streakMove');
    expect(css).not.toContain('@keyframes borderFlow');
    expect(css).toContain('@keyframes auroraPulse{from{opacity:.25}to{opacity:.95}}');
    expect(css).toContain('@keyframes streakSlide');
  });
  it('SCROLL: class-driven hide/show with hysteresis and ONE CSS transition — no per-frame transform writes, no settle timer', () => {
    expect(css).toContain('body.header-hidden .topbar{transform:translateY(calc(-1 * var(--header-h)))}');
    expect(css).toContain('transition:transform .32s cubic-bezier(.22,.9,.28,1)');
    expect(js).toContain('if (downAcc >= 70) setHeaderHidden(true)');
    expect(js).toContain('if (upAcc >= 6) setHeaderHidden(false)');
    expect(js).not.toContain('hdrOffset');
    expect(js).not.toContain('settleTimer');
    expect(js).toContain("matchMedia('(prefers-reduced-motion: reduce)')");
    expect(js).toContain('scaleX(');
  });
  it('MENU: header never auto-hides in chat view, and context sync is explicit (not observer-only)', () => {
    expect(js).toContain("state.view === 'chat' || y <= hdrH");
    expect(js).toContain("classList.toggle('chat-open', state.view === 'chat')");
    expect((js.match(/syncHeaderContext\(\)/g) || []).length).toBeGreaterThanOrEqual(5);
    expect(js).toContain('if (state.view !== lastCtxView)');
  });
  it('progress line lives inside the header (rides its transform, always in sync)', () => {
    const headerOpen = html.indexOf('id="topbar"');
    const progress = html.indexOf('id="scrollProgress"');
    const headerClose = html.indexOf('</header>');
    expect(headerOpen).toBeGreaterThan(-1);
    expect(progress).toBeGreaterThan(headerOpen);
    expect(progress).toBeLessThan(headerClose);
    expect(css).toContain('#scrollProgress{position:absolute');
  });
  it('static assets are cache-busted so Telegram WebView cannot pair new HTML with stale JS/CSS', () => {
    expect(html).toContain('styles.css?v=');
    expect(html).toContain('app.js?v=');
    expect(html).toContain('i18n.js?v=');
  });
});

describe('Smart Header — behavior wiring in app.js', () => {
  it('chat uses conversations: send carries conversationId; menu uses the conversation APIs', () => {
    expect(js).toContain('conversationId: state.chatConversationId');
    // Phase 1: the menu/history calls go through chatBase() so the same
    // wiring serves agent chats (/api/agents/:id) and Onno Chat (/api/chat).
    expect(js).toContain("chatBase() + '/conversations', 'POST'");
    expect(js).toContain("'/conversations/' + cid + '/messages'");
    expect(js).toContain('data.conversationId');
  });
  it('delete is confirmation-gated and never auto-claims success', () => {
    expect(js).toContain('openConfirm({');
    expect(js).toContain("if (!ok) return false; // modal stays open with the error — never claim success");
    expect(js).toContain("state.chatNotice = { text: t('chatDeleted'), kind: 'ok' }");
  });
  it('theme toggle still uses the existing settings/applyTheme system (no duplicate state)', () => {
    expect(js).toContain("settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark'; saveSettings(); applyTheme();");
    expect(js).not.toContain("getElementById('themeQuick').innerHTML");
  });
});
