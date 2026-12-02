/* Onno ONNX Ops — pure pre/post-processing for the on-device AI models
 * (U-2-Net background removal, Real-ESRGAN upscaling). Pixel math only,
 * no DOM: unit-testable in Node. app.js handles canvas + the runtime. */
(function () {
  var MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

  /* RGBA pixels (already resized to size×size by the caller) ->
   * planar float32 tensor data with ImageNet normalization (the
   * recipe U-2-Net/rembg inference uses). */
  function u2netInput(rgba, size) {
    var out = new Float32Array(3 * size * size);
    for (var i = 0; i < size * size; i++) {
      for (var c = 0; c < 3; c++) out[c * size * size + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
    }
    return out;
  }

  /* Raw model mask -> 0..255 alpha values, normalized by its own
   * min/max exactly like the reference implementation. */
  function maskAlpha(mask) {
    var mn = Infinity, mx = -Infinity, i, v;
    for (i = 0; i < mask.length; i++) { v = mask[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    var range = (mx - mn) || 1;
    var out = new Uint8ClampedArray(mask.length);
    for (i = 0; i < mask.length; i++) out[i] = Math.round(((mask[i] - mn) / range) * 255);
    return out;
  }

  /* RGBA pixels -> planar float32 in 0..1 (Real-ESRGAN input). */
  function esrganInput(rgba, w, h) {
    var out = new Float32Array(3 * w * h);
    for (var i = 0; i < w * h; i++) {
      out[i] = rgba[i * 4] / 255;
      out[w * h + i] = rgba[i * 4 + 1] / 255;
      out[2 * w * h + i] = rgba[i * 4 + 2] / 255;
    }
    return out;
  }

  /* Planar float tensor -> RGBA bytes (clamped). */
  function esrganOutput(data, w, h) {
    var out = new Uint8ClampedArray(4 * w * h);
    for (var i = 0; i < w * h; i++) {
      for (var c = 0; c < 3; c++) {
        var v = data[c * w * h + i];
        out[i * 4 + c] = Math.round(Math.max(0, Math.min(1, v)) * 255);
      }
      out[i * 4 + 3] = 255;
    }
    return out;
  }

  window.ONNO_ONNX = { u2netInput: u2netInput, maskAlpha: maskAlpha, esrganInput: esrganInput, esrganOutput: esrganOutput };
})();
