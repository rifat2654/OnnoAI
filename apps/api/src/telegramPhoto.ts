import { writeFileSync, existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db, User } from './db.js';
import { config } from './config.js';

/**
 * Imports the user's Telegram profile photo server-side (Bot API), because
 * Mini App initData usually carries no photo_url — without this, users with a
 * Telegram photo still saw initials. Stored under uploads/avatars and served
 * via /api/avatars like custom uploads. Re-imports only when Telegram's
 * file_unique_id changes. Best-effort, but every outcome is LOGGED ([tgphoto])
 * so silent failures are visible in the server logs.
 * Returns true when a photo is stored for the user afterwards.
 */
export async function importTelegramPhoto(db: Db, u: User): Promise<boolean> {
  if (!config.botToken) { console.log('[tgphoto] skip: no bot token'); return !!u.telegram_photo_file; }
  try {
    const api = `https://api.telegram.org/bot${config.botToken}`;
    const photosRes = await fetch(`${api}/getUserProfilePhotos?user_id=${u.telegram_id}&limit=1`);
    const photos = (await photosRes.json()) as any;
    if (!photos?.ok) { console.log(`[tgphoto] getUserProfilePhotos not ok for ${u.telegram_id}:`, JSON.stringify(photos).slice(0, 200)); return !!u.telegram_photo_file; }
    const sizes = photos?.result?.photos?.[0];
    if (!sizes?.length) { console.log(`[tgphoto] no profile photos returned for ${u.telegram_id} (none set, or privacy blocks the bot)`); return !!u.telegram_photo_file; }
    const best = sizes[sizes.length - 1]; // largest size of the current photo
    if (!best?.file_unique_id) { console.log(`[tgphoto] photo without file_unique_id for ${u.telegram_id}`); return !!u.telegram_photo_file; }
    if (best.file_unique_id === u.telegram_photo_uid && u.telegram_photo_file) return true; // already current
    const fileRes = await fetch(`${api}/getFile?file_id=${encodeURIComponent(best.file_id)}`);
    const fileJson = (await fileRes.json()) as any;
    const path = fileJson?.result?.file_path;
    if (!fileJson?.ok || !path) { console.log(`[tgphoto] getFile failed for ${u.telegram_id}:`, JSON.stringify(fileJson).slice(0, 200)); return !!u.telegram_photo_file; }
    const dl = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${path}`);
    if (!dl.ok) { console.log(`[tgphoto] file download HTTP ${dl.status} for ${u.telegram_id}`); return !!u.telegram_photo_file; }
    const buf = Buffer.from(await dl.arrayBuffer());
    if (buf.length === 0 || buf.length > 10 * 1024 * 1024) { console.log(`[tgphoto] bad file size ${buf.length} for ${u.telegram_id}`); return !!u.telegram_photo_file; }
    const name = `${u.id}-tg${String(best.file_unique_id).replace(/[^A-Za-z0-9_-]/g, '')}.jpg`;
    mkdirSync(join(config.uploadsDir, 'avatars'), { recursive: true });
    writeFileSync(join(config.uploadsDir, 'avatars', name), buf);
    if (u.telegram_photo_file && u.telegram_photo_file !== name) {
      const old = join(config.uploadsDir, 'avatars', u.telegram_photo_file);
      if (existsSync(old)) unlinkSync(old);
    }
    db.prepare('UPDATE users SET telegram_photo_file = ?, telegram_photo_uid = ? WHERE id = ?')
      .run(name, best.file_unique_id, u.id);
    console.log(`[tgphoto] imported ${name} (${buf.length} bytes) for user ${u.telegram_id}`);
    return true;
  } catch (e) {
    console.log(`[tgphoto] import FAILED for ${u.telegram_id}:`, (e as Error)?.message ?? e);
    return !!u.telegram_photo_file;
  }
}

/** Import with a time budget, so a slow Telegram API never hangs a request. */
export async function importTelegramPhotoBounded(db: Db, u: User, ms = 5000): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      importTelegramPhoto(db, u),
      new Promise((resolve) => { timer = setTimeout(resolve, ms); }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}
