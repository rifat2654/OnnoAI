/**
 * Owner backup — MANUAL download only (Rifat explicitly declined
 * automatic/scheduled backups; he downloads a copy whenever he wants).
 *
 * buildBackupArchive produces ONE .tar.gz containing:
 *   onno.db   — a consistent snapshot of the LIVE database, made with
 *               VACUUM INTO (WAL-safe; never a raw copy of a file that
 *               may be mid-write)
 *   uploads/  — a copy of the uploads tree (product covers, product
 *               digital files, avatars) when it exists
 * Everything is staged in a temp dir outside the data volume and the
 * caller cleans it up after the download finishes.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';

const execFileP = promisify(execFile);

export function backupFilename(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `onno-ai-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.tar.gz`;
}

/** Consistent snapshot of a live SQLite database via VACUUM INTO. */
export function snapshotDatabase(db: Db, destPath: string): void {
  db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`);
}

export async function buildBackupArchive(
  db: Db,
  uploadsDir: string,
): Promise<{ path: string; filename: string; cleanup: () => void }> {
  const staging = mkdtempSync(join(tmpdir(), 'onno-backup-'));
  const filename = backupFilename();
  const archivePath = join(tmpdir(), `onno-backup-${randomBytes(4).toString('hex')}.tar.gz`);
  const cleanup = () => {
    rmSync(staging, { recursive: true, force: true });
    rmSync(archivePath, { force: true });
  };
  try {
    snapshotDatabase(db, join(staging, 'onno.db'));
    const entries = ['onno.db'];
    if (existsSync(uploadsDir)) {
      cpSync(uploadsDir, join(staging, 'uploads'), { recursive: true });
      entries.push('uploads');
    }
    await execFileP('tar', ['-czf', archivePath, '-C', staging, ...entries]);
    return { path: archivePath, filename, cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}
