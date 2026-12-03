import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/* Chat composer UX cleanup (owner review 2026-12-02, with phone
 * screenshots): the in-app microphone button was REMOVED by the
 * owner's own verdict — recording inside the WebView was slower and
 * clunkier than the phone keyboard's built-in voice typing, which
 * works directly in the text field. Voice survives where it is
 * native: Telegram bot voice messages. The composer is now slim:
 * attach + text + send, with the Onno-only tools in a labeled row
 * above it. These tests pin that decision so the mic does not
 * quietly come back. */
const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../public/miniapp/styles.css', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');
const appTs = readFileSync(new URL('../app.ts', import.meta.url), 'utf8');

describe('Mini App chat composer (post-cleanup)', () => {
  it('the in-app mic and recorder are gone', () => {
    expect(appJs).not.toContain('id="voiceBtn"');
    expect(appJs).not.toContain('MediaRecorder');
    expect(appJs).not.toContain('getUserMedia');
  });
  it('the composer bar is slim: attach + input + send only', () => {
    expect(appJs).toContain('id="attachBtn"');
    expect(appJs).toContain('id="chatInput"');
    expect(appJs).toContain('id="chatSend"');
  });
  it('Onno-only tools live in the + hub sheet (redesign v2)', () => {
    expect(appJs).toContain('openPlusSheet');
    expect(appJs).toContain('id="plusBtn"');
    expect(appJs).toContain('ctx-chips');
    expect(appJs).toContain('class="model-line"');
  });
  it('the keyboard hides the bottom nav (visualViewport)', () => {
    expect(appJs).toContain('visualViewport');
    expect(css).toContain('body.kb-open .bottom-nav');
  });
  it('the transcribe endpoint still exists for bot voice messages', () => {
    expect(appTs).toContain('/api/chat/transcribe');
  });
  it('every composer-hub handler the wiring calls is actually defined', () => {
    // Regression guard for the dead-+ bug (browser check 2026-12-02):
    // redesign v2 wired openPlusSheet / toggleWebSearch / toggleKb
    // but never defined them — every tap threw and Web Search was
    // unreachable. A string-presence check cannot catch that (the
    // CALL sites contain the names), so assert the DEFINITIONS.
    expect(appJs).toContain('function openPlusSheet(');
    expect(appJs).toContain('async function toggleWebSearch(');
    expect(appJs).toContain('async function toggleKb(');
    expect(appJs).toContain("apiGet('/api/search/status')");
    expect(appJs).toContain('webSignup: true');
  });
  it('asset versions are bumped so Telegram fetches the new files', () => {
    expect(indexHtml).toContain('app.js?v=71');
    expect(indexHtml).toContain('i18n.js?v=60');
    expect(indexHtml).toContain('styles.css?v=14');
  });
});
