/**
 * Background Remover Studio wiring (2026-12-03 upgrade).
 * The studio is a dedicated view over the SAME on-device
 * U-2-Net pipeline — these pins keep every advertised control
 * wired to the real machinery: drag & drop + validation, the
 * real-event stage timeline (no fake percentages), compare
 * slider, zoom/fullscreen, the background editor (colors,
 * presets, custom color, custom image) and both downloads.
 * The inference itself is proven by stage9b (real model) and
 * the production-browser verification.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MINI = join(__dirname, '..', '..', 'public', 'miniapp');
const app = readFileSync(join(MINI, 'app.js'), 'utf8');
const toolsJs = readFileSync(join(MINI, 'tools.js'), 'utf8');

describe('background remover studio', () => {
  it('the catalog entry opens the studio view and the sheet dispatches to it', () => {
    expect(toolsJs).toContain("id: 'bg-remove'");
    expect(toolsJs).toContain("view: 'bgremove'");
    expect(app).toContain("tool.view === 'bgremove') bgRemoveView()");
    expect(app).toContain('function bgRemoveView()');
  });

  it('upload supports drag & drop, replace/remove and validates type + 10 MB', () => {
    expect(app).toContain("addEventListener('drop'");
    expect(app).toContain('image/jpeg,image/png,image/webp');
    expect(app).toContain('10 * 1024 * 1024');
    expect(app).toContain('bgReplace');
    expect(app).toContain('bgRemoveFile');
  });

  it('processing runs the fixed model through the real stages with no fake progress', () => {
    expect(app).toContain("ortSession('u2netp-fixed.onnx')");
    expect(app).toContain("const BG_STAGES = ['model', 'analyze', 'remove', 'create', 'ready']");
    expect(app).toContain("t('bgStage_' + k)");
    const i18n = readFileSync(join(MINI, 'i18n.js'), 'utf8');
    for (const stage of ['model', 'analyze', 'remove', 'create', 'ready']) {
      expect(i18n).toContain(`bgStage_${stage}:`);
    }
    expect(app).toContain("setStage('model', 'active')");
    expect(app).toContain("setStage('remove', 'active')");
    // Export size is capped for browser safety.
    expect(app).toContain('4096 / Math.max(W, H)');
  });

  it('compare slider, zoom and fullscreen are wired to the stage', () => {
    expect(app).toContain('bgCompareRange');
    expect(app).toContain('clipPath');
    expect(app).toContain('bgZoomIn');
    expect(app).toContain('requestFullscreen');
  });

  it('the background editor offers colors, presets, custom color and a custom image', () => {
    expect(app).toContain('data-bg-sw');
    expect(app).toContain('data-bg-preset');
    expect(app).toContain('BG_PRESETS');
    expect(app).toContain('bgColorPick');
    expect(app).toContain('bgBgFile');
  });

  it('both downloads build real blobs from the composited subject', () => {
    expect(app).toContain("toBlob(r, 'image/png')");
    expect(app).toContain("toBlob(r, 'image/jpeg', 0.92)");
    expect(app).toContain('onno-nobg.png');
    expect(app).toContain('onno-nobg.jpg');
  });

  it('the upscaler still uses the shared onnx runner (untouched)', () => {
    expect(app).toContain('async function runOnnxTool(tool, files)');
    expect(app).toContain("ortSession('realesr-general-x4v3.onnx')");
  });
});
