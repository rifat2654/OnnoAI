import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = join(dirname(fileURLToPath(import.meta.url)), '../../public/miniapp');
const html = readFileSync(join(pub, 'index.html'), 'utf8');
const css = readFileSync(join(pub, 'styles.css'), 'utf8');
const js = readFileSync(join(pub, 'app.js'), 'utf8');

describe('Chat composer docking (2026-12-01)', () => {
  it('chat is a full-viewport column sized by the REAL visible viewport height (--vvh), never a hardcoded height', () => {
    expect(css).toContain('body.chat-open #app{height:calc(var(--vvh, 100dvh)');
    expect(css).toContain('body.chat-open{overflow:hidden}');
    expect(js).toContain("document.documentElement.style.setProperty('--vvh'");
    expect(js).toContain("window.visualViewport.addEventListener('resize', queueViewportSync)");
    expect(js).toContain("window.visualViewport.addEventListener('scroll', queueViewportSync)");
    expect(js).toContain("tg.onEvent('viewportChanged', queueViewportSync)");
    expect(html).toContain('interactive-widget=resizes-content');
  });
  it('messages live in their own scroll area; the composer is docked in a fixed flex slot above the bottom nav', () => {
    expect(css).toContain('.chat-scroll{flex:1;min-height:0;overflow-y:auto');
    expect(css).toContain('.chat-dock{flex:none}');
    expect(css).toContain('.chat-wrap{display:flex;flex-direction:column');
    expect(js).toContain('class="chat-wrap"');
    expect(js).toContain('class="chat-scroll" id="chatScroll"');
    expect(js).toContain('class="chat-dock"');
    // The old floating behaviour: composer in document flow + window scroll
    expect(js).not.toContain('window.scrollTo({ top: document.body.scrollHeight })');
  });
  it('latest message stays visible: render, send and keyboard changes scroll the message area, not the window', () => {
    expect(js).toContain('function scrollChatBottom()');
    expect(js).toContain('sc.scrollTop = sc.scrollHeight');
    expect(js).toContain('state.chatNearBottom');
    expect(js).toContain("if (state.view === 'chat' && state.chatNearBottom !== false) scrollChatBottom()");
  });
});

describe('Premium bottom navigation (2026-12-01)', () => {
  it('aurora glass chrome: layered gradient, blur, gradient top border line and ambient glow', () => {
    expect(css).toContain('.bottom-nav::before');
    expect(css).toContain('background:linear-gradient(115deg,rgba(124,108,255,.14)');
    expect(css).toContain('box-shadow:0 -14px 38px rgba(30,64,175,.20)');
    expect(css).toContain('env(safe-area-inset-bottom)'); // safe-area respected
  });
  it('active tab: animated glowing pill indicator + lifted tinted icon; generous touch targets', () => {
    expect(css).toContain('.nav-btn.is-active::after{opacity:1;transform:scale(1)}');
    expect(css).toContain('.nav-btn::after{content:"";position:absolute;inset:3px 5px');
    expect(css).toContain('.nav-btn.is-active svg{color:#a78bfa;transform:translateY(-1.5px)}');
    expect(css).toContain('min-height:56px');
  });
  it('still exactly the same four tabs with the same routes', () => {
    const navs = [...html.matchAll(/data-nav="(\w+)"/g)].map((m) => m[1]);
    expect(navs).toEqual(['home', 'explore', 'account', 'settings']);
  });
});

describe('Scroll performance (2026-12-01)', () => {
  it('backdrop blur survives ONLY on fixed chrome — repeated content cards no longer re-blur every scroll frame', () => {
    expect(css).toContain('.card,.row-card,.list,.search,.seg,.state,.feat li,.chip,.quick button,details.faq,.form-card,.hero{backdrop-filter:none;-webkit-backdrop-filter:none}');
    expect(css).toContain('--surface:rgba(255,255,255,.075)'); // tint compensation keeps the glass look
    // fixed chrome keeps its blur:
    expect(css).toContain('.topbar{position:fixed');
    expect(css).toMatch(/\.bottom-nav\{[^}]*backdrop-filter:blur\(22px\)/);
  });
  it('decorative animations pause during active scrolling and resume after', () => {
    expect(css).toContain('body.scrolling .topbar::before');
    expect(css).toContain('animation-play-state:paused');
    expect(js).toContain("document.body.classList.add('scrolling')");
    expect(js).toContain('scrollIdleTimer = setTimeout');
  });
  it('scroll handler avoids redundant style writes; images decode off the scroll path', () => {
    expect(js).toContain('if (Math.abs(p - lastP) > 0.0008)');
    expect(js).toContain('if (on !== scrolledOn)');
    expect(js).toContain('loading="lazy" decoding="async"');
    expect(js).toContain("{ passive: true }");
  });
});
