/**
 * Background Remover Studio & Editor wiring (2026-12-03).
 * The studio is a dedicated view over the SAME on-device
 * U-2-Net pipeline. editops unit tests prove the pure math
 * (ZIP writer cross-checked with the server-side OOXML
 * reader, CRC-32 against the standard vector, alpha curve,
 * brush falloff); the wiring pins keep every advertised
 * editor control connected to the real machinery. Inference
 * itself is proven by stage9b (real model) and the
 * production-browser verifications.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readZipBounded } from '../ebook.js';

const MINI = join(__dirname, '..', '..', 'public', 'miniapp');
const app = readFileSync(join(MINI, 'app.js'), 'utf8');
const toolsJs = readFileSync(join(MINI, 'tools.js'), 'utf8');
const editopsSrc = readFileSync(join(MINI, 'editops.js'), 'utf8');

function loadEditOps(): any {
  const win: any = {};
  new Function('window', editopsSrc)(win);
  return win.ONNO_EDIT;
}

describe('editops pure helpers', () => {
  it('crc32 matches the standard check vector', () => {
    const E = loadEditOps();
    const bytes = new TextEncoder().encode('123456789');
    expect(E.crc32(bytes)).toBe(0xCBF43926);
  });

  it('zipStore produces a genuine ZIP the platform OOXML reader can open', () => {
    const E = loadEditOps();
    const zip = E.zipStore([
      { name: 'a-nobg.png', data: new Uint8Array([1, 2, 3, 4, 5]) },
      { name: 'b-nobg.png', data: new TextEncoder().encode('hello zip') },
    ]);
    expect(zip[0]).toBe(0x50); // 'P'
    expect(zip[1]).toBe(0x4B); // 'K'
    const entries = readZipBounded(Buffer.from(zip));
    expect(entries.map((e) => e.name)).toEqual(['a-nobg.png', 'b-nobg.png']);
    expect([...entries[0].data]).toEqual([1, 2, 3, 4, 5]);
    expect(entries[1].data.toString('utf8')).toBe('hello zip');
  });

  it('alphaCurve is identity at 0 and hardens edges at 100', () => {
    const E = loadEditOps();
    const input = new Uint8ClampedArray([0, 64, 128, 192, 255]);
    expect([...E.alphaCurve(input, 0)]).toEqual([0, 64, 128, 192, 255]);
    const hard = E.alphaCurve(input, 100);
    expect(hard[0]).toBe(0);
    expect(hard[4]).toBe(255);
    expect(hard[1]).toBeLessThan(64); // low mids pushed down
    expect(hard[3]).toBeGreaterThan(192); // high mids pushed up
  });

  it('brushWeight is 1 in the core, 0 at and beyond the radius', () => {
    const E = loadEditOps();
    expect(E.brushWeight(0, 10)).toBe(1);
    expect(E.brushWeight(5, 10)).toBe(1);
    expect(E.brushWeight(10, 10)).toBe(0);
    expect(E.brushWeight(12, 10)).toBe(0);
    expect(E.brushWeight(8, 10)).toBeGreaterThan(0);
    expect(E.brushWeight(8, 10)).toBeLessThan(1);
  });
});

describe('background remover studio + editor', () => {
  it('the catalog entry opens the studio view and the sheet dispatches to it', () => {
    expect(toolsJs).toContain("id: 'bg-remove'");
    expect(toolsJs).toContain("view: 'bgremove'");
    expect(app).toContain("tool.view === 'bgremove') bgRemoveView()");
    expect(app).toContain('function bgRemoveView()');
    const indexHtml = readFileSync(join(MINI, 'index.html'), 'utf8');
    expect(indexHtml).toContain('editops.js');
    expect(app).toContain('window.ONNO_EDIT');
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
    expect(app).toContain('4096 / Math.max(W, H)');
  });

  it('compare slider, zoom and fullscreen are wired to the stage', () => {
    expect(app).toContain('bgCompareRange');
    expect(app).toContain('clipPath');
    expect(app).toContain('bgZoomIn');
    expect(app).toContain('bgZoomPct');
    expect(app).toContain('requestFullscreen');
  });

  it('magic brush edits the real mask with undo/redo/reset', () => {
    expect(app).toContain('bgBrushErase');
    expect(app).toContain('bgBrushRestore');
    expect(app).toContain('brushWeight');
    expect(app).toContain('S.aiAlpha[i] - S.maskAlpha[i]'); // restore paints back the model's alpha
    expect(app).toContain('bgUndo');
    expect(app).toContain('bgRedo');
    expect(app).toContain('bgReset');
    expect(app).toContain('alphaCurve');
    expect(app).toContain('bgShowMask');
  });

  it('backgrounds: colors, presets, procedural scenes, custom color and image', () => {
    expect(app).toContain('data-bg-sw');
    expect(app).toContain('data-bg-preset');
    expect(app).toContain('BG_PRESETS');
    expect(app).toContain('BG_SCENES');
    for (const scene of ['nature', 'beach', 'mountain', 'floral', 'sunsetScene', 'christmas', 'wedding', 'sky', 'office', 'graduation']) {
      expect(app).toContain(`${scene}: { css:`);
    }
    expect(app).toContain('bgColorPick');
    expect(app).toContain('bgBgFile');
    expect(app).toContain('bgBgBlur');
  });

  it('effects: silhouette shadow with controls, filters, subject placement', () => {
    expect(app).toContain('bgShadowOn');
    expect(app).toContain("'source-in'"); // silhouette tinted from the real alpha
    expect(app).toContain('BG_FILTERS');
    expect(app).toContain('bgSubjScale');
    expect(app).toContain('bgSubjX');
    expect(app).toContain("data-bg-crop");
  });

  it('templates set real frames: passport, profile, product, youtube', () => {
    expect(app).toContain("data-bg-tpl");
    expect(app).toContain('{ w: 1050, h: 1350 }');
    expect(app).toContain('{ w: 1280, h: 720 }');
    expect(app).toContain('bgYtTitle');
  });

  it('exports build real blobs: PNG, JPG (white fallback), WebP, save-to-files', () => {
    expect(app).toContain("canvasBlob('image/png')");
    expect(app).toContain("canvasBlob('image/jpeg', 0.92)");
    expect(app).toContain("canvasBlob('image/webp', 0.92)");
    expect(app).toContain('onno-edited.png');
    expect(app).toContain('uploadUserFile');
  });

  it('batch processing queues multiple images and exports a real ZIP', () => {
    expect(app).toContain('bgBatchFile');
    expect(app).toContain('multiple');
    expect(app).toContain('bgBatchRun');
    expect(app).toContain('zipStore');
    expect(app).toContain('onno-batch.zip');
  });

  it('visual-first flow: original visible before/during processing, spinner tied to real stages', () => {
    expect(app).toContain('bgPreviewWrap');
    expect(app).toContain('bgPreviewImg');
    // setFile shows the original photo immediately — via
    // S.imgUrl (the try-scoped `loaded` binding is NOT in
    // scope there; using it threw and killed the preview —
    // production-verification regression, 2026-12-04)
    expect(app).toContain("$('bgPreviewImg').src = S.imgUrl");
    expect(app).not.toContain("$('bgPreviewImg').src = loaded.url");
    // spinner overlay + live stage text over the photo
    expect(app).toContain('bgSpinOverlay');
    expect(app).toContain("sp.textContent = t('bgStage_' + key)");
    const styles = readFileSync(join(MINI, 'styles.css'), 'utf8');
    expect(styles).toContain('.bg-spinner');
    expect(styles).toContain('@keyframes bgSpin');
    // success swaps the preview for the editor result
    expect(app).toContain("$('bgPreviewWrap').style.display = 'none';\n      $('bgEditor').style.display = '';");
    // and scrolls the result into view (it is the main event)
    expect(app).toContain('scrollIntoView');
  });

  it('result quick actions: Download PNG + Retry visible without opening a tab', () => {
    expect(app).toContain('bgQuickPng');
    expect(app).toContain('bgQuickRetry');
    expect(app).toContain("$('bgQuickPng').onclick = downloadPng");
    expect(app).toContain("$('bgQuickRetry').onclick = processImage");
  });

  it('the upscaler still uses the shared onnx runner (untouched)', () => {
    expect(app).toContain('async function runOnnxTool(tool, files)');
    expect(app).toContain("ortSession('realesr-general-x4v3.onnx')");
  });
});
