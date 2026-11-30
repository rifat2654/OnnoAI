import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { mkdirSync, existsSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { config, isOwner } from './config.js';
import { SECTIONS } from './sections.js';
import { PRODUCT_SECTIONS, PRODUCT_CATEGORIES, isValidCategory } from './categories.js';
import {
  getUser, registerUser, countUsers,
  createProduct, updateProduct, getProduct, setProductStatus, setProductFiles, deleteProduct, listProducts,
  type Db, type Product,
} from './db.js';
import { verifyInitData } from './telegramVerify.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const FILE_EXTS = new Set(['.pdf', '.zip', '.epub', '.docx', '.txt', '.mp3', '.mp4']);

function publicProduct(p: Product) {
  return {
    id: p.id, section: p.section, category: p.category, title: p.title, description: p.description,
    priceTaka: p.price_taka, discountPriceTaka: p.discount_price_taka,
    effectivePriceTaka: p.discount_price_taka ?? p.price_taka,
    isFree: (p.discount_price_taka ?? p.price_taka) === 0,
    status: p.status,
    hasCover: !!p.cover_file, coverUrl: p.cover_file ? `/api/products/${p.id}/cover` : null,
    hasFile: !!p.digital_file, fileName: p.digital_file_name, fileSize: p.digital_file_size,
    createdAt: p.created_at, updatedAt: p.updated_at,
  };
}

function validateProductBody(body: any): { error?: string; value?: { section: string; category: string; title: string; description: string; priceTaka: number; discountPriceTaka: number | null } } {
  const section = String(body?.section ?? '');
  const category = String(body?.category ?? '');
  const title = String(body?.title ?? '').trim();
  const description = String(body?.description ?? '');
  const priceTaka = Number(body?.priceTaka);
  const discountRaw = body?.discountPriceTaka;
  const discountPriceTaka = discountRaw === undefined || discountRaw === null || discountRaw === '' ? null : Number(discountRaw);
  if (!(PRODUCT_SECTIONS as readonly string[]).includes(section)) return { error: 'Section must be market or books' };
  if (!isValidCategory(section, category)) return { error: 'Invalid category for this section' };
  if (!title || title.length > 200) return { error: 'Title is required (max 200 chars)' };
  if (!Number.isInteger(priceTaka) || priceTaka < 0) return { error: 'Price must be a whole number of Taka, 0 or more' };
  if (discountPriceTaka !== null && (!Number.isInteger(discountPriceTaka) || discountPriceTaka < 0 || discountPriceTaka >= priceTaka))
    return { error: 'Discount price must be less than the regular price' };
  return { value: { section, category, title, description, priceTaka, discountPriceTaka } };
}

export function createApp(db: Db) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  mkdirSync(join(config.uploadsDir, 'covers'), { recursive: true });
  mkdirSync(join(config.uploadsDir, 'files'), { recursive: true });
  const storage = multer.diskStorage({
    destination: (req, _file, cb) => cb(null, join(config.uploadsDir, req.path.includes('/cover') ? 'covers' : 'files')),
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${randomBytes(6).toString('hex')}${extname(file.originalname).toLowerCase()}`),
  });
  const upload = multer({
    storage,
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const ext = extname(file.originalname).toLowerCase();
      const ok = req.path.includes('/cover') ? IMAGE_EXTS.has(ext) : FILE_EXTS.has(ext);
      if (ok) cb(null, true); else cb(new Error('File type not allowed'));
    },
  });

  const ownerOnly = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const secretOk = !!config.adminSecret && req.header('x-admin-secret') === config.adminSecret;
    const id = Number(req.header('x-telegram-id'));
    if (secretOk || isOwner(id)) return next();
    return res.status(403).json({ error: 'Owner only' });
  };

  app.get('/health', (_req, res) => res.json({ ok: true, brand: 'ONNO AI', sections: SECTIONS.length }));

  app.get('/api/config', (_req, res) => res.json({
    brand: 'ONNO AI', appVersion: '0.1.0', botUsername: config.botUsername, sections: SECTIONS,
    productCategories: PRODUCT_CATEGORIES, paymentsEnabled: config.paymentsEnabled,
  }));

  app.post('/api/auth/telegram', (req, res) => {
    const initData: string = req.body?.initData ?? '';
    if (config.allowDevAuth && req.body?.devUser) {
      const u = registerUser(db, { telegramId: Number(req.body.devUser.id), username: req.body.devUser.username, firstName: req.body.devUser.first_name ?? 'Dev' });
      return res.json({ user: u, isOwner: isOwner(u.telegram_id) });
    }
    const verified = verifyInitData(initData, config.botToken);
    if (!verified) return res.status(401).json({ error: 'Invalid Telegram auth' });
    const u = registerUser(db, { telegramId: verified.id, username: verified.username, firstName: verified.first_name });
    return res.json({ user: u, isOwner: isOwner(u.telegram_id) });
  });

  app.get('/api/me', (req, res) => {
    const id = Number(req.header('x-telegram-id'));
    if (!id) return res.status(401).json({ error: 'Not authenticated' });
    const u = getUser(db, id);
    if (!u) return res.status(404).json({ error: 'Not registered — open the bot and tap /start' });
    return res.json({ user: u, isOwner: isOwner(id) });
  });

  app.get('/api/owner/stats', ownerOnly, (_req, res) => {
    return res.json({ totalUsers: countUsers(db), sections: SECTIONS, products: listProducts(db).length, publishedProducts: listProducts(db, { publishedOnly: true }).length });
  });

  /* ---------- Products: public (published only) ---------- */
  app.get('/api/products', (req, res) => {
    const items = listProducts(db, {
      publishedOnly: true,
      section: typeof req.query.section === 'string' ? req.query.section : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    return res.json({ products: items.map(publicProduct), paymentsEnabled: config.paymentsEnabled });
  });

  app.get('/api/products/:id', (req, res) => {
    const p = getProduct(db, Number(req.params.id));
    if (!p || p.status !== 'published') return res.status(404).json({ error: 'Product not found' });
    return res.json({ product: publicProduct(p), paymentsEnabled: config.paymentsEnabled });
  });

  app.get('/api/products/:id/cover', (req, res) => {
    const p = getProduct(db, Number(req.params.id));
    if (!p || !p.cover_file) return res.status(404).json({ error: 'No cover' });
    const secretOk = !!config.adminSecret && req.header('x-admin-secret') === config.adminSecret;
    if (p.status !== 'published' && !secretOk) return res.status(404).json({ error: 'No cover' });
    const path = join(config.uploadsDir, 'covers', p.cover_file);
    if (!existsSync(path)) return res.status(404).json({ error: 'No cover' });
    if (p.cover_mime) res.type(p.cover_mime);
    return res.sendFile(path);
  });

  // Digital delivery: free products download now. Paid products require a verified
  // paid order — orders activate only when the payment gateway is switched on.
  app.get('/api/products/:id/download', (req, res) => {
    const p = getProduct(db, Number(req.params.id));
    if (!p || p.status !== 'published' || !p.digital_file) return res.status(404).json({ error: 'File not available' });
    const price = p.discount_price_taka ?? p.price_taka;
    if (price > 0 && !config.paymentsEnabled)
      return res.status(402).json({ error: 'Payments are not open yet. This product will be downloadable after purchase once payments launch.' });
    if (price > 0) return res.status(402).json({ error: 'A verified purchase is required to download this product.' });
    const path = join(config.uploadsDir, 'files', p.digital_file);
    if (!existsSync(path)) return res.status(404).json({ error: 'File not available' });
    return res.download(path, p.digital_file_name ?? 'download');
  });

  /* ---------- Products: owner management ---------- */
  app.get('/api/owner/products', ownerOnly, (_req, res) => {
    return res.json({ products: listProducts(db).map(publicProduct) });
  });

  app.post('/api/owner/products', ownerOnly, (req, res) => {
    const { error, value } = validateProductBody(req.body);
    if (error) return res.status(400).json({ error });
    const p = createProduct(db, value!, Number(req.header('x-telegram-id')) || undefined);
    return res.status(201).json({ product: publicProduct(p) });
  });

  app.put('/api/owner/products/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!getProduct(db, id)) return res.status(404).json({ error: 'Product not found' });
    const { error, value } = validateProductBody(req.body);
    if (error) return res.status(400).json({ error });
    return res.json({ product: publicProduct(updateProduct(db, id, value!)!) });
  });

  app.post('/api/owner/products/:id/publish', ownerOnly, (req, res) => {
    const p = setProductStatus(db, Number(req.params.id), 'published');
    if (!p) return res.status(404).json({ error: 'Product not found' });
    return res.json({ product: publicProduct(p) });
  });

  app.post('/api/owner/products/:id/unpublish', ownerOnly, (req, res) => {
    const p = setProductStatus(db, Number(req.params.id), 'draft');
    if (!p) return res.status(404).json({ error: 'Product not found' });
    return res.json({ product: publicProduct(p) });
  });

  app.post('/api/owner/products/:id/cover', ownerOnly, upload.single('cover'), (req, res) => {
    const id = Number(req.params.id);
    const p = getProduct(db, id);
    if (!p) return res.status(404).json({ error: 'Product not found' });
    if (!req.file) return res.status(400).json({ error: 'No image received' });
    if (p.cover_file) { const old = join(config.uploadsDir, 'covers', p.cover_file); if (existsSync(old)) unlinkSync(old); }
    const updated = setProductFiles(db, id, { cover_file: req.file.filename, cover_mime: req.file.mimetype });
    return res.json({ product: publicProduct(updated!) });
  });

  app.post('/api/owner/products/:id/file', ownerOnly, upload.single('file'), (req, res) => {
    const id = Number(req.params.id);
    const p = getProduct(db, id);
    if (!p) return res.status(404).json({ error: 'Product not found' });
    if (!req.file) return res.status(400).json({ error: 'No file received' });
    if (p.digital_file) { const old = join(config.uploadsDir, 'files', p.digital_file); if (existsSync(old)) unlinkSync(old); }
    const updated = setProductFiles(db, id, { digital_file: req.file.filename, digital_file_name: req.file.originalname, digital_file_size: req.file.size });
    return res.json({ product: publicProduct(updated!) });
  });

  app.delete('/api/owner/products/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id);
    const p = getProduct(db, id);
    if (!p) return res.status(404).json({ error: 'Product not found' });
    if (p.cover_file) { const f = join(config.uploadsDir, 'covers', p.cover_file); if (existsSync(f)) unlinkSync(f); }
    if (p.digital_file) { const f = join(config.uploadsDir, 'files', p.digital_file); if (existsSync(f)) unlinkSync(f); }
    deleteProduct(db, id);
    return res.json({ ok: true });
  });

  /* ---------- Static apps ---------- */
  app.use('/app', express.static(join(__dirname, '../public/miniapp')));
  app.use('/admin', express.static(join(__dirname, '../public/admin')));

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof multer.MulterError || err.message === 'File type not allowed')
      return res.status(400).json({ error: err.message === 'File type not allowed' ? 'File type not allowed. Covers: JPG/PNG/WebP. Files: PDF/ZIP/EPUB/DOCX/TXT/MP3/MP4.' : 'Upload too large (max 50MB).' });
    return res.status(500).json({ error: 'Server error' });
  });

  return app;
}
