Kokoro TTS (browser engine) — vendored 2026-12-02:
- kokoro.web.js: kokoro-js 1.2.1 web bundle (includes Transformers.js
  and ONNX Runtime Web 1.21). kokoro-js is MIT; Transformers.js and
  ONNX Runtime Web are MIT (Microsoft/Hugging Face).
- Model: onnx-community/Kokoro-82M-v1.0-ONNX — Kokoro-82M is
  Apache License 2.0. Model + voice files download from Hugging Face
  on first use and are cached by the browser; synthesis then runs
  100% on the user's device.
