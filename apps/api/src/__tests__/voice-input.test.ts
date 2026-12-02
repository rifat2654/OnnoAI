import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/* Voice input for the Mini App chat (owner request 2026-12-02: "voice
 * button add koro nai" — the Mini App composer had no voice button;
 * voice existed only as Telegram bot voice messages). The button
 * records via MediaRecorder, uploads through the SAME /api/files path
 * as picked attachments, and auto-sends — the model transcribes and
 * answers through the Phase 3 audio pipeline. Unsupported browsers
 * get an honest notice, never a fake recording. */
const appJs = readFileSync(new URL('../../public/miniapp/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../public/miniapp/styles.css', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../../public/miniapp/index.html', import.meta.url), 'utf8');

describe('Mini App chat voice input', () => {
  it('the composer carries a voice button, cancel and a recording timer', () => {
    expect(appJs).toContain('id="voiceBtn"');
    expect(appJs).toContain('id="voiceCancel"');
    expect(appJs).toContain('id="voiceTimer"');
    expect(appJs).toContain("t('voiceBtn')");
    expect(appJs).toContain("t('voiceRecording')");
  });
  it('recording uses MediaRecorder + getUserMedia with an honest unsupported path', () => {
    expect(appJs).toContain('getUserMedia');
    expect(appJs).toContain('MediaRecorder');
    expect(appJs).toContain("t('voiceNotSupported')");
    expect(appJs).toContain("t('voiceMicDenied')");
  });
  it('the clip uploads via /api/files, then transcribes into the composer (spec §7)', () => {
    expect(appJs).toContain('uploadChatFile');
    expect(appJs).toContain("'voice.' + ext");
    // Universal Workspace Stage 2 replaced auto-send with the owner's
    // §7 workflow: transcribe → text in composer → edit → Send.
    expect(appJs).toContain('/api/chat/transcribe');
    expect(appJs).toContain('state.pendingInput = tr.data.text');
    expect(appJs).toContain("t('transcribeFailed')");
  });
  it('the composer is one rounded prompt box (AI Studio style)', () => {
    expect(css).toContain('border-radius:26px');
    expect(css).toContain('.chat-bar .cbtn');
    expect(css).toContain('.chat-bar .csend');
    expect(css).toContain('onnoRecPulse');
  });
  it('asset versions are bumped so Telegram fetches the new files', () => {
    expect(indexHtml).toContain('app.js?v=35');
    expect(indexHtml).toContain('i18n.js?v=32');
    expect(indexHtml).toContain('styles.css?v=8');
  });
});
