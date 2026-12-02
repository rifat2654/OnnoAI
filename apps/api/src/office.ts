import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/* Stage 9E (Zero Paid API): Office -> PDF conversion with the
 * LibreOffice headless converter (MPL-2.0), installed in the
 * production image by the Dockerfile. Proven locally before wiring
 * (2026-12-02): DOCX/XLSX/PPTX -> PDF all succeed (~0.7-1.2 s,
 * ~165 MB peak RSS for the converter process).
 *
 * PDF -> Office is deliberately NOT offered: LibreOffice imports
 * PDF into Draw, which has no DOCX/XLSX/PPTX export filter — proven
 * by direct experiment ("Error: no export filter"). Claiming it
 * would be a fake feature.
 *
 * Safety on the 1 GB trial plan: conversions run through a strict
 * single-flight queue, inputs are capped by the endpoint, each job
 * gets a private temp dir + a dedicated user-installation profile,
 * and a hard timeout kills runaway jobs. */

export const OFFICE_INPUT_EXTS = new Set([
  'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'doc', 'xls', 'ppt', 'csv',
]);
export const OFFICE_MAX_BYTES = 10 * 1024 * 1024;
const CONVERT_TIMEOUT_MS = 120_000;

type OfficeState = 'unknown' | 'ready' | 'unavailable';
let state: OfficeState = 'unknown';
let profileDir: string | null = null;

export function officeStatus(): { state: OfficeState; ready: boolean } {
  return { state, ready: state === 'ready' };
}

function runSoffice(args: string[], timeoutMs: number): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolveP) => {
    const child = spawn('soffice', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += String(d); });
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already gone */ } }, timeoutMs);
    child.on('error', () => { clearTimeout(timer); resolveP({ code: -1, stderr }); });
    child.on('close', (code) => { clearTimeout(timer); resolveP({ code, stderr }); });
  });
}

/** One-time availability probe (boot). Never throws. */
export async function detectOffice(): Promise<void> {
  try {
    const r = await runSoffice(['--version'], 30_000);
    state = r.code === 0 ? 'ready' : 'unavailable';
  } catch {
    state = 'unavailable';
  }
}

let chain: Promise<unknown> = Promise.resolve();

/** Convert one office document to PDF. Single-flight: jobs queue. */
export function convertOfficeToPdf(input: Buffer, ext: string, workRoot: string): Promise<Buffer> {
  const run = chain.then(() => doConvert(input, ext.toLowerCase(), workRoot));
  chain = run.catch(() => undefined);
  return run;
}

/** Convert a standalone HTML document to PDF through the same
 * single-flight LibreOffice queue (used by the eBook Converter for
 * its PDF output — LibreOffice's text layout shapes Bengali and
 * other complex scripts correctly). HTML is accepted ONLY through
 * this entry point; the office endpoint's format set is unchanged. */
export function convertHtmlToPdf(input: Buffer, workRoot: string): Promise<Buffer> {
  const run = chain.then(() => doConvert(input, 'html', workRoot));
  chain = run.catch(() => undefined);
  return run;
}

async function doConvert(input: Buffer, ext: string, workRoot: string): Promise<Buffer> {
  if (ext !== 'html' && !OFFICE_INPUT_EXTS.has(ext)) throw new Error('UNSUPPORTED_OFFICE_FORMAT');
  const base = join(workRoot, 'office-jobs');
  mkdirSync(base, { recursive: true });
  if (!profileDir) {
    profileDir = join(base, 'profile');
    mkdirSync(profileDir, { recursive: true });
  }
  const dir = mkdtempSync(join(base, 'job-'));
  try {
    const inPath = join(dir, `input.${ext}`);
    writeFileSync(inPath, input);
    const r = await runSoffice([
      '--headless', '--norestore',
      `-env:UserInstallation=file://${profileDir}`,
      '--convert-to', 'pdf', '--outdir', dir, inPath,
    ], CONVERT_TIMEOUT_MS);
    const outPath = join(dir, 'input.pdf');
    if (r.code !== 0 || !existsSync(outPath)) {
      throw new Error('OFFICE_CONVERSION_FAILED');
    }
    return readFileSync(outPath);
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
