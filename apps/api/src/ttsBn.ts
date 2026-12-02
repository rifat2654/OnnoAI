/**
 * Bengali text-to-speech — server-side, zero cost.
 *
 * Engine: sherpa-onnx (Apache 2.0) running the Piper voice
 * bn_BD-google-medium. The voice's data licenses were verified from its
 * official MODEL_CARD before adoption: OpenSLR SLR37 (CC BY-SA 4.0) +
 * CMU Indic (CMU permissive license) — both allow commercial use with
 * attribution. See assets/NOTICE.md.
 *
 * The model (76 MB) and espeak-ng-data are NOT in git: they are
 * downloaded once from this repo's GitHub release `tts-assets-v1` into
 * the data volume (uploadsDir/tts-bn) and the engine is constructed
 * lazily in the background. If anything is unavailable the module
 * reports state 'unavailable' — it never crashes the server and never
 * fakes readiness. Synthesis is single-flight (a promise queue) to
 * protect the 1 GB RAM budget of the trial hosting.
 */
import { existsSync, mkdirSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { gunzipSync } from 'node:zlib';

const MODEL_URL = 'https://github.com/rifat2654/OnnoAI/releases/download/tts-assets-v1/bn-voice-sherpa.onnx';
const ESPEAK_URL = 'https://github.com/rifat2654/OnnoAI/releases/download/tts-assets-v1/espeak-ng-data.tar.gz';

export const TTS_BN_SAMPLE_RATE = 22050;
export const TTS_BN_MAX_CHARS = 600;
export const TTS_BN_SPEAKERS = 16;

export type TtsBnState = 'idle' | 'downloading' | 'ready' | 'unavailable';
let state: TtsBnState = 'idle';
let lastError = '';
let engine: any = null;
let queue: Promise<unknown> = Promise.resolve();

export function ttsBnStatus() {
  return {
    state,
    ready: state === 'ready',
    speakers: TTS_BN_SPEAKERS,
    sampleRate: TTS_BN_SAMPLE_RATE,
    ...(state === 'unavailable' ? { error: lastError } : {}),
  };
}

/** Float samples (-1..1) -> 16-bit PCM WAV buffer. */
export function floatToWav(samples: Float32Array, sampleRate: number): Buffer {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

/**
 * Minimal ustar extractor (handles GNU longname 'L' and pax 'x'
 * entries) for the espeak-ng-data tarball. Paths that would escape
 * destDir are skipped. Returns the number of files written.
 */
export function extractTarGz(buf: Buffer, destDir: string): number {
  const data = gunzipSync(buf);
  let off = 0;
  let count = 0;
  let longName = '';
  const readStr = (start: number, len: number) => data.toString('utf8', start, start + len).replace(/\0.*$/s, '');
  while (off + 512 <= data.length) {
    const name = readStr(off, 100);
    if (!name && !longName) break;
    const size = parseInt(readStr(off + 124, 12).trim() || '0', 8) || 0;
    const type = String.fromCharCode(data[off + 156]);
    const prefix = readStr(off + 345, 155);
    const bodyOff = off + 512;
    if (type === 'L') {
      longName = data.toString('utf8', bodyOff, bodyOff + size).replace(/\0.*$/s, '');
    } else if (type === 'x' || type === 'g') {
      // pax/global headers: metadata only, skip the body
    } else {
      const full = longName || (prefix ? prefix + '/' + name : name);
      longName = '';
      const rel = normalize(full);
      // Entries that would escape destDir are skipped entirely.
      if (rel && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\') && !rel.startsWith('/')) {
        const dest = join(destDir, rel);
        if (type === '5') {
          mkdirSync(dest, { recursive: true });
        } else if (type === '0' || type === '\0' || type === '') {
          mkdirSync(join(dest, '..'), { recursive: true });
          writeFileSync(dest, data.subarray(bodyOff, bodyOff + size));
          count++;
        }
      }
    }
    off = bodyOff + Math.ceil(size / 512) * 512;
  }
  return count;
}

async function download(url: string, dest: string): Promise<void> {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`download ${url} -> HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) throw new Error(`download ${url} -> suspiciously small (${buf.length} bytes)`);
  writeFileSync(dest + '.tmp', buf);
  renameSync(dest + '.tmp', dest);
}

/** Download assets (once) and construct the engine. Safe to call at
 * boot; failures leave the module 'unavailable', never throw. */
export async function ensureTtsBn(uploadsDir: string): Promise<void> {
  if (state === 'downloading' || state === 'ready') return;
  state = 'downloading';
  try {
    const dir = join(uploadsDir, 'tts-bn');
    mkdirSync(dir, { recursive: true });
    const model = join(dir, 'bn-voice.onnx');
    if (!existsSync(model)) await download(MODEL_URL, model);
    const espeakDir = join(dir, 'espeak-ng-data');
    if (!existsSync(join(espeakDir, 'phontab'))) {
      const tgz = join(dir, 'espeak-ng-data.tar.gz');
      if (!existsSync(tgz)) await download(ESPEAK_URL, tgz);
      const n = extractTarGz(readFileSync(tgz), dir);
      if (n < 10) throw new Error(`espeak-ng-data extraction wrote only ${n} files`);
    }
    const tokensPath = join(dir, 'tokens.txt');
    writeFileSync(tokensPath, readFileSync(new URL('../assets/bn-tokens.txt', import.meta.url), 'utf8'));
    const sherpa = (await import('sherpa-onnx-node')).default as any;
    engine = new sherpa.OfflineTts({
      model: {
        vits: { model, tokens: tokensPath, dataDir: espeakDir, lexicon: '', dictDir: '' },
        numThreads: 1,
        provider: 'cpu',
        debug: false,
      },
      maxNumSenetences: 1,
    });
    state = 'ready';
    console.log('[tts-bn] Bengali voice ready');
  } catch (e: any) {
    state = 'unavailable';
    lastError = String(e?.message || e).slice(0, 200);
    console.error('[tts-bn] unavailable:', lastError);
  }
}

/** Single-flight synthesis. Rejects with TTS_BN_NOT_READY unless the
 * engine is constructed. */
export function generateBnSpeech(text: string, sid: number): Promise<Buffer> {
  if (state !== 'ready' || !engine) return Promise.reject(new Error('TTS_BN_NOT_READY'));
  const run = (): Buffer => {
    const audio = engine.generate({ text, sid, speed: 1.0 });
    return floatToWav(audio.samples as Float32Array, audio.sampleRate as number);
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p as Promise<Buffer>;
}
