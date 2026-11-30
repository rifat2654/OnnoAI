import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../public/miniapp/styles.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');

describe('Smart Header (Mini App) — branding preservation', () => {
  it('the original orbit logo SVG and "Onno AI" wordmark are byte-identical', () => {
    expect(html).toContain('<ellipse cx="24" cy="24" rx="21" ry="8.5" transform="rotate(-24 24 24)"');
    expect(html).toContain('<circle cx="37.7" cy="12.5" r="2.7" fill="#22d3ee"/>');
    expect(html).toContain('<span class="brand-name">Onno <em>AI</em></span>');
    expect(html).toContain('class="logo-mark"');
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
    expect(css).toContain('@keyframes auroraShift');
    expect(css).toContain('@keyframes streakMove');
    expect(css).toContain('@keyframes borderFlow');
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

describe('Smart Header — behavior wiring in app.js', () => {
  it('smart scroll: scroll-linked offset, settle snap, velocity-aware, reduced-motion respected', () => {
    expect(js).toContain('hdrOffset = Math.max(-hdrH, Math.min(0, hdrOffset - dy))');
    expect(js).toContain("matchMedia('(prefers-reduced-motion: reduce)')");
    expect(js).toContain('settleTimer');
    expect(js).toContain('scaleX(');
    expect(js).toContain("classList.toggle('chat-open', state.view === 'chat')");
  });
  it('chat uses conversations: send carries conversationId; menu uses the conversation APIs', () => {
    expect(js).toContain('conversationId: state.chatConversationId');
    expect(js).toContain('/conversations`, \'POST\'');
    expect(js).toContain('/conversations/${cid}/messages');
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
