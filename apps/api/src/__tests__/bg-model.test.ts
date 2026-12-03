/**
 * Background Remover runtime-compatibility regression pin
 * (2026-12-03 fix).
 *
 * Root cause of "using ceil() in shape computation is not yet
 * supported for MaxPool": the vendored u2netp.onnx carried
 * ceil_mode=1 on all 33 MaxPool nodes, which ONNX Runtime
 * Web's shape computation refuses (the WebGPU path on the
 * owner's phone failed at session creation). At the model's
 * FIXED 320×320 input every pooled dimension is even all the
 * way down (320→160→80→40→20→10), so ceil_mode is numerically
 * irrelevant — verified by running both models on a real
 * photo: masks bit-identical (max diff 0.0), and the patched
 * model produced a correct transparent PNG (corners alpha 0,
 * subject opaque). The vendored model is now
 * u2netp-fixed.onnx with ceil_mode=0 everywhere.
 *
 * These tests pin the shipped bytes + wiring so the broken
 * export can never silently come back. The protobuf scan is
 * exact for this file: the string 'ceil_mode' followed within
 * 4 bytes by the int64 field tag+value (0x18 0x01 = 1).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MODELS = join(__dirname, '..', '..', 'public', 'miniapp', 'vendor', 'models');
const APP_JS = join(__dirname, '..', '..', 'public', 'miniapp', 'app.js');

function ceilModeValues(buf: Buffer): number[] {
  const needle = Buffer.from('ceil_mode');
  const values: number[] = [];
  let i = 0;
  while ((i = buf.indexOf(needle, i)) !== -1) {
    const window = buf.subarray(i + needle.length, i + needle.length + 4);
    const at = window.indexOf(0x18);
    if (at !== -1 && at + 1 < window.length) values.push(window[at + 1]);
    i += needle.length;
  }
  return values;
}

describe('background remover model compatibility', () => {
  it('the fixed model ships and carries ceil_mode=0 on every MaxPool', () => {
    const path = join(MODELS, 'u2netp-fixed.onnx');
    expect(existsSync(path)).toBe(true);
    const buf = readFileSync(path);
    expect(buf.length).toBeGreaterThan(4_000_000);
    const values = ceilModeValues(buf);
    expect(values.length).toBe(33);
    expect(values.every((v) => v === 0)).toBe(true);
  });

  it('the broken export is gone and the tool loads the fixed model', () => {
    expect(existsSync(join(MODELS, 'u2netp.onnx'))).toBe(false);
    const app = readFileSync(APP_JS, 'utf8');
    expect(app).toContain("ortSession('u2netp-fixed.onnx')");
    expect(app).not.toContain("ortSession('u2netp.onnx')");
  });

  it('session creation falls back to WASM when WebGPU refuses the session', () => {
    const app = readFileSync(APP_JS, 'utf8');
    expect(app).toContain("executionProviders: ['wasm']");
    expect(app).toMatch(/catch \(e\) \{[\s\S]{0,400}WebGPU session creation fails/);
  });
});
