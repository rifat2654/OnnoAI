import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';

const MINI = new URL('../../public/miniapp/', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, MINI), 'utf8');

function loadOps() {
  const win: any = {};
  new Function('window', read('onnxops.js'))(win);
  return win.ONNO_ONNX;
}

/* Synthetic test photo at 320x320: blue background, red filled circle
 * in the middle — the same scene the engine validation used. */
function syntheticPhoto(size: number) {
  const rgba = new Uint8ClampedArray(4 * size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const dx = x - size / 2, dy = y - size / 2;
    const inCircle = dx * dx + dy * dy < (size * 0.28) ** 2;
    rgba[i] = inCircle ? 230 : 30;
    rgba[i + 1] = inCircle ? 60 : 90;
    rgba[i + 2] = inCircle ? 60 : 160;
    rgba[i + 3] = 255;
  }
  return rgba;
}

describe('Stage 9B: onnx ops math', () => {
  it('u2netInput normalizes with the ImageNet recipe; maskAlpha normalizes by min/max', () => {
    const O = loadOps();
    const px = new Uint8ClampedArray([255, 0, 0, 255]);
    const t = O.u2netInput(px, 1);
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(t[1]).toBeCloseTo((0 - 0.456) / 0.224, 4);
    const a = O.maskAlpha(new Float32Array([0.2, 0.6, 1.0]));
    expect(Array.from(a)).toEqual([0, 128, 255]);
  });

  it('esrganInput/esrganOutput round-trip planar floats', () => {
    const O = loadOps();
    const px = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]);
    const t = O.esrganInput(px, 2, 1);
    expect(t[0]).toBeCloseTo(10 / 255, 5); // pixel 0, red plane
    expect(t[1]).toBeCloseTo(40 / 255, 5); // pixel 1, red plane
    expect(t[2]).toBeCloseTo(20 / 255, 5); // pixel 0, green plane (starts at w*h)
    expect(t[4]).toBeCloseTo(30 / 255, 5); // pixel 0, blue plane (starts at 2*w*h)
    const back = O.esrganOutput(t, 2, 1);
    expect(Array.from(back.slice(0, 4))).toEqual([10, 20, 30, 255]);
  });
});

describe('Stage 9B: real inference with the VENDORED runtime + models', () => {
  it('vendored files are the real engines', () => {
    expect(statSync(new URL('vendor/models/u2netp-fixed.onnx', MINI)).size).toBeGreaterThan(4_000_000);
    expect(statSync(new URL('vendor/models/realesr-general-x4v3.onnx', MINI)).size).toBeGreaterThan(4_000_000);
    expect(statSync(new URL('vendor/ort/ort-wasm-simd-threaded.wasm', MINI)).size).toBeGreaterThan(5_000_000);
  });

  it('U-2-Net separates subject from background; Real-ESRGAN upscales ×4', async () => {
    const ort: any = await import(new URL('vendor/ort/ort.webgpu.min.mjs', MINI).href);
    ort.env.wasm.wasmPaths = new URL('vendor/ort/', MINI).pathname;
    ort.env.wasm.numThreads = 1;
    const O = loadOps();
    const S = 320;
    const rgba = syntheticPhoto(S);
    const sess = await ort.InferenceSession.create(readFileSync(new URL('vendor/models/u2netp-fixed.onnx', MINI)), { executionProviders: ['wasm'] });
    const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', O.u2netInput(rgba, S), [1, 3, S, S]) });
    const alpha = O.maskAlpha(out[sess.outputNames[0]].data);
    const center = alpha[(S / 2) * S + S / 2];
    const corner = alpha[4 * S + 4];
    expect(center).toBeGreaterThan(190);
    expect(corner).toBeLessThan(80);

    const sw = 60, sh = 45;
    const small = new Uint8ClampedArray(4 * sw * sh);
    for (let i = 0; i < sw * sh; i++) { small[i * 4] = 120; small[i * 4 + 1] = 80; small[i * 4 + 2] = 200; small[i * 4 + 3] = 255; }
    const sess2 = await ort.InferenceSession.create(readFileSync(new URL('vendor/models/realesr-general-x4v3.onnx', MINI)), { executionProviders: ['wasm'] });
    const out2 = await sess2.run({ [sess2.inputNames[0]]: new ort.Tensor('float32', O.esrganInput(small, sw, sh), [1, 3, sh, sw]) });
    const o = out2[sess2.outputNames[0]];
    expect(o.dims).toEqual([1, 3, sh * 4, sw * 4]);
  }, 120000);

  it('registry + wiring: both tools active on the onnx engine', () => {
    const win: any = {};
    new Function('window', read('tools.js'))(win);
    const tools: any[] = win.ONNO_TOOLS;
    // bg-remove graduated to a dedicated studio view (2026-12-03
    // upgrade) — same on-device U-2-Net pipeline underneath.
    expect(tools.find((x) => x.id === 'bg-remove')).toMatchObject({ status: 'active', engine: 'view', view: 'bgremove' });
    expect(tools.find((x) => x.id === 'img-upscale')).toMatchObject({ status: 'active', engine: 'onnx', op: 'upscale' });
    const appJs = read('app.js');
    expect(appJs).toContain('runOnnxTool');
    expect(appJs).toContain('ort.webgpu.min.mjs');
    expect(appJs).toContain('u2netp-fixed.onnx');
    expect(appJs).toContain('realesr-general-x4v3.onnx');
  });
});
