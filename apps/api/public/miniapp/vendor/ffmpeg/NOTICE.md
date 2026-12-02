# Vendored ffmpeg.wasm (Stage 5)

Official published builds, vendored for offline/self-hosted use —
no runtime CDN dependency:

- @ffmpeg/ffmpeg 0.12.15 (dist/esm) — MIT
- @ffmpeg/core 0.12.6 (dist/esm, single-thread) — GPL-3.0 (ffmpeg core)

The core runs entirely in the user's browser (WebAssembly); no media
ever leaves the device for these tools. Loaded lazily on first use.
