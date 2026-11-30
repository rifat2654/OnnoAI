import { writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Db, User } from './db.js';
import { config } from './config.js';

/**
 * Imports the user's Telegram profile photo server-side (Bot API), because
 * Mini App initData usually carries no photo_url — without this, users with a
 * Telegram photo still saw initials. Stored under uploads/avatars and served
 * via /api/avatars like custom uploads. Re-imports only when Telegram's
 * file_unique_id changes. Best-effort: any failure leaves the old state.
 */
export async function importTelegramPhoto(db: Db, u: User): Promise<void> {
  if (!config.botToken) return;
  try {
    const api = `https://api.telegram.org/bot${config.botToken}`;
    const photosRes = await fetch(`${api}/getUserProfilePhotos?user_id=${u.telegram_id}&limit=1`);
    const photos = (await photosRes.json()) as any;
    const sizes = photos?.result?.photos?.[0];
    if (!photos?.ok || !sizes?.length) return;
    const best = sizes[sizes.length - 1]; // largest size of the current photo
    if (!best?.file_unique_id || best.file_unique_id === u.telegram_photo_uid) return;
    const fileRes = await fetch(`${api}/getFile?file_id=${encodeURIComponent(best.file_id)}`);
    const fileJson = (await fileRes.json()) as any;
    const path = fileJson?.result?.file_path;
    if (!fileJson?.ok || !path) return;
    const dl = await fetch(`https://api.telegram.org/file/bot${config.botToken}/${path}`);
    if (!dl.ok) return;
    const buf = Buffer.from(await dl.arrayBuffer());
    if (buf.length === 0 || buf.length > 10 * 1024 * 1024) return;
    const name = `${u.id}-tg${String(best.file_unique_id).replace(/[^A-Za-z0-9_-]/g, '')}.jpg`;
    writeFileSync(join(config.uploadsDir, 'avatars', name), buf);
    if (u.telegram_photo_file && u.telegram_photo_file !== name) {
      const old = join(config.uploadsDir, 'avatars', u.telegram_photo_file);
      if (existsSync(old)) unlinkSync(old);
    }
    db.prepare('UPDATE users SET telegram_photo_file = ?, telegram_photo_uid = ? WHERE id = ?')
      .run(name, best.file_unique_id, u.id);
  } catch { /* best-effort import — never break auth */ }
}
