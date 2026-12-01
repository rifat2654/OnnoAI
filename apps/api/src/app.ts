import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { mkdirSync, existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { config, isOwner } from './config.js';
import { SECTIONS } from './sections.js';
import { PRODUCT_SECTIONS, PRODUCT_CATEGORIES, isValidCategory } from './categories.js';
import {
  getUser, registerUser, countUsers,
  createProduct, updateProduct, getProduct, setProductStatus, setProductFiles, deleteProduct, listProducts,
  createAgent, updateAgent, getAgent, setAgentStatus, deleteAgent, listAgents, listAgentsByOwner, canAccessAgent,
  createUserAgent, countAgentsByOwner, setAgentPublication, listPendingSubmissions, MAX_USER_AGENTS, type AgentInput,
  addAgentMessage, listAgentMessages, countAgentMessages, clearAgentMessages,
  createConversation, getConversation, listConversations, ensureActiveConversation, listConversationMessages, deleteConversation,
  setAiModelEnabled, setAiDefaultModel,
  type Db, type Product, type Agent,
} from './db.js';
import { aiConfigured, geminiKeyCount } from './chatProvider.js';
import { engineComplete, engineConfigured, resolveModel, describeModels } from './ai/engine.js';
import { getModel, listProviders } from './ai/registry.js';
import { AiError } from './ai/types.js';
import { buildBackupArchive } from './backup.js';
import { AGENT_TEMPLATES } from './agentTemplates.js';
import { verifyInitData } from './telegramVerify.js';
import {
  validEmail, validPassword, getAccountByEmail, getAccountByUserId, createAccount, publicAccount,
  issueCode, consumeCode, createSession, getSessionAccount, setPassword, markEmailVerified, verifyPassword, updateProfileName,
  deleteSession, deleteAllSessions,
} from './auth.js';
import { getAccountSummary, saveSettings, type UserSettings } from './accountInfo.js';
import { recordReferral, onEmailVerified, getReferralConfig, setReferralConfig, referralTotals } from './referrals.js';
import { importTelegramPhoto, importTelegramPhotoBounded } from './telegramPhoto.js';
import { sendMail, codeEmail, mailerConfigured } from './mailer.js';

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

/** Public agent shape — NEVER includes the system prompt (Owner-only data). */
function publicAgent(a: Agent) {
  return { id: a.id, name: a.name, icon: a.icon, category: a.category, description: a.description, status: a.status };
}
function ownerAgent(a: Agent) {
  return {
    ...publicAgent(a), systemPrompt: a.system_prompt, model: a.model,
    ownerUserId: a.owner_user_id, visibility: a.visibility, approval: a.approval,
    mine: a.owner_user_id != null, createdAt: a.created_at, updatedAt: a.updated_at,
  };
}
function validateAgentBody(body: Record<string, unknown>): { error?: string; value?: { name: string; icon?: string; category?: string; description?: string; systemPrompt: string; model?: string | null } } {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const systemPrompt = typeof body?.systemPrompt === 'string' ? body.systemPrompt.trim() : '';
  const icon = typeof body?.icon === 'string' ? body.icon.trim() : '';
  const category = typeof body?.category === 'string' ? body.category.trim() : '';
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  const model = typeof body?.model === 'string' ? body.model.trim() : '';
  if (name.length < 1 || name.length > 80) return { error: 'Agent name is required (1-80 characters).' };
  if (systemPrompt.length < 1 || systemPrompt.length > 8000) return { error: 'System prompt is required (1-8000 characters).' };
  if (icon.length > 8) return { error: 'Icon is too long (use one emoji).' };
  if (category.length > 40) return { error: 'Category is too long (max 40 characters).' };
  if (description.length > 500) return { error: 'Description is too long (max 500 characters).' };
  if (model.length > 60) return { error: 'Model name is too long (max 60 characters).' };
  return { value: { name, icon: icon || undefined, category: category || undefined, description, systemPrompt, model: model || null } };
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
  mkdirSync(join(config.uploadsDir, 'avatars'), { recursive: true });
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
    emailConfigured: mailerConfigured(),
  }));

  // Resolves the verified Telegram user behind a request (Mini App initData, or dev user locally).
  const telegramUser = (req: express.Request) => {
    if (config.allowDevAuth && req.body?.devUser) {
      return registerUser(db, { telegramId: Number(req.body.devUser.id), username: req.body.devUser.username, firstName: req.body.devUser.first_name ?? 'Dev', lastName: req.body.devUser.last_name });
    }
    const initData: string = req.body?.initData ?? req.header('x-init-data') ?? '';
    const verified = verifyInitData(initData, config.botToken);
    if (!verified) return null;
    return registerUser(db, { telegramId: verified.id, username: verified.username, firstName: verified.first_name, lastName: verified.last_name });
  };
  const withAccount = (u: ReturnType<typeof registerUser>) => {
    const acc = getAccountByUserId(db, u.id);
    const avatarFile = u.avatar_file ?? u.telegram_photo_file;
    return { user: u, isOwner: isOwner(u.telegram_id), account: acc ? publicAccount(acc) : null, avatarUrl: avatarFile ? `/api/avatars/${avatarFile}` : null };
  };

  app.post('/api/auth/telegram', async (req, res) => {
    const u = telegramUser(req);
    if (!u) return res.status(401).json({ error: 'Invalid Telegram auth' });
    // Referral attribution (first-touch, new users only): the Mini App forwards
    // Telegram's start_param (ref_<code>) from a referral deep link.
    const sp = String(req.body?.startParam ?? '');
    if (sp.startsWith('ref_')) {
      const ageMs = Date.now() - new Date(String(u.created_at).replace(' ', 'T') + 'Z').getTime();
      if (ageMs < 10 * 60 * 1000) recordReferral(db, sp.slice(4), u.id);
    }
    // First import is awaited (bounded) so the photo is already in THIS
    // response; later opens refresh in the background when it changed.
    if (!u.telegram_photo_file) {
      await importTelegramPhotoBounded(db, u);
      const fresh = getUser(db, u.telegram_id);
      return res.json(withAccount(fresh ?? u));
    }
    void importTelegramPhoto(db, u);
    return res.json(withAccount(u));
  });

  /* ---------- Email/password accounts (linked to verified Telegram identity) ---------- */
  app.post('/api/auth/register', async (req, res) => {
    const u = telegramUser(req);
    if (!u) return res.status(401).json({ error: 'Open ONNO AI from Telegram to create your account.' });
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!validEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (!validPassword(password)) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    const mine = getAccountByUserId(db, u.id);
    if (mine) {
      // Same owner re-registering with the SAME still-unverified email = send a FRESH code
      // (this is how an account created before email delivery was set up gets verified).
      if (mine.email === email && !mine.email_verified_at) {
        const code = issueCode(db, mine.id, 'verify');
        const mail = codeEmail('verify', code);
        const sent = await sendMail(email, mail.subject, mail.text);
        return res.status(200).json({
          account: publicAccount(mine), emailSent: sent, emailServiceConfigured: mailerConfigured(), resent: true,
          ...(config.allowDevAuth ? { devCode: code } : {}),
        });
      }
      return res.status(409).json({ error: 'This Telegram account already has an ONNO AI account.' });
    }
    if (getAccountByEmail(db, email)) return res.status(409).json({ error: 'This email is already registered. Please log in instead.' });
    const acc = createAccount(db, u.id, email, password);
    const code = issueCode(db, acc.id, 'verify');
    const mail = codeEmail('verify', code);
    const sent = await sendMail(email, mail.subject, mail.text);
    return res.status(201).json({
      account: publicAccount(acc), emailSent: sent, emailServiceConfigured: mailerConfigured(),
      ...(config.allowDevAuth ? { devCode: code } : {}),
    });
  });

  // Fresh verification code for the signed-in Telegram user's unverified account.
  app.post('/api/auth/resend', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Open ONNO AI from Telegram.' });
    const acc = getAccountByUserId(db, u.id);
    if (!acc) return res.status(404).json({ error: 'No account found. Please register first.' });
    if (acc.email_verified_at) return res.status(400).json({ error: 'Your email is already verified.' });
    const code = issueCode(db, acc.id, 'verify');
    const mail = codeEmail('verify', code);
    const sent = await sendMail(acc.email, mail.subject, mail.text);
    return res.json({
      emailSent: sent, emailServiceConfigured: mailerConfigured(),
      ...(config.allowDevAuth ? { devCode: code } : {}),
    });
  });

  app.post('/api/auth/verify-email', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const acc = getAccountByEmail(db, email);
    if (!acc) return res.status(404).json({ error: 'Account not found.' });
    if (acc.email_verified_at) return res.json({ account: publicAccount(acc) });
    if (!consumeCode(db, acc.id, 'verify', String(req.body?.code ?? ''))) return res.status(400).json({ error: 'Invalid or expired code. Please check the code or register again for a new one.' });
    markEmailVerified(db, acc.id);
    onEmailVerified(db, acc.user_id); // referral becomes verified; may earn the referrer Premium (campaign permitting)
    return res.json({ account: publicAccount(getAccountByEmail(db, email)!) });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const acc = getAccountByEmail(db, email);
    if (!acc || !verifyPassword(String(req.body?.password ?? ''), acc.password_hash))
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    if (!acc.email_verified_at) return res.status(403).json({ error: 'Please verify your email first.', needsVerification: true });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(acc.user_id) as unknown as ReturnType<typeof getUser>;
    const token = createSession(db, acc.id);
    return res.json({ token, account: publicAccount(acc), telegramId: user?.telegram_id ?? null });
  });

  app.get('/api/auth/session', (req, res) => {
    const token = (req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const acc = getSessionAccount(db, token);
    if (!acc) return res.status(401).json({ error: 'Session expired. Please log in again.' });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(acc.user_id) as unknown as ReturnType<typeof getUser>;
    return res.json({ account: publicAccount(acc), user: user ?? null, isOwner: user ? isOwner(user.telegram_id) : false });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = (req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    deleteSession(db, token);
    return res.json({ ok: true });
  });

  /* ---------- My Account (ONE summary shared by bot + Mini App) ---------- */
  const anyUser = (req: express.Request) => {
    const u = telegramUser(req);
    if (u) return u;
    const token = (req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const acc = token ? getSessionAccount(db, token) : undefined;
    if (!acc) return null;
    return (db.prepare('SELECT * FROM users WHERE id = ?').get(acc.user_id) as unknown as ReturnType<typeof getUser>) ?? null;
  };

  app.get('/api/me/summary', async (req, res) => {
    let u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    // Self-healing: if the Telegram photo was never imported (e.g. the entry
    // path skipped /api/auth/telegram), fetch it now — awaited, bounded — and
    // answer with the fresh row so THIS response already carries the photo.
    if (!u.telegram_photo_file) {
      await importTelegramPhotoBounded(db, u);
      u = getUser(db, u.telegram_id) ?? u;
    }
    return res.json(getAccountSummary(db, u));
  });

  app.put('/api/me/settings', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const cur = getAccountSummary(db, u).settings;
    const next: UserSettings = {
      theme: ['auto', 'dark', 'light'].includes(req.body?.theme) ? req.body.theme : cur.theme,
      notifications: typeof req.body?.notifications === 'boolean' ? req.body.notifications : cur.notifications,
      language: ['en', 'bn', 'hi', 'ar'].includes(req.body?.language) ? req.body.language : cur.language,
    };
    return res.json({ settings: saveSettings(db, u.id, next) });
  });

  // Sign out every web login session for this account (Telegram identity is unaffected).
  app.post('/api/me/logout-all', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const acc = getAccountByUserId(db, u.id);
    if (!acc) return res.status(400).json({ error: 'No email account is linked yet.' });
    return res.json({ ok: true, sessionsRemoved: deleteAllSessions(db, acc.id) });
  });

  app.post('/api/me/delete-request', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const existing = db.prepare("SELECT id FROM deletion_requests WHERE user_id = ? AND status = 'pending'").get(u.id);
    if (!existing) db.prepare('INSERT INTO deletion_requests (user_id) VALUES (?)').run(u.id);
    return res.json({ ok: true, status: 'pending' });
  });

  app.post('/api/me/report', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const message = String(req.body?.message ?? '').trim();
    if (message.length < 5 || message.length > 2000) return res.status(400).json({ error: 'Please write a few words about the problem (5-2000 characters).' });
    db.prepare('INSERT INTO support_reports (user_id, message) VALUES (?, ?)').run(u.id, message);
    return res.status(201).json({ ok: true });
  });

  /* ---------- Custom profile photo (in-app avatar only) ---------- */
  const avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = extname(file.originalname).toLowerCase();
      if (IMAGE_EXTS.has(ext) && file.mimetype.startsWith('image/')) cb(null, true);
      else cb(new Error('File type not allowed'));
    },
  });
  app.post('/api/me/avatar', avatarUpload.single('avatar'), (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!req.file) return res.status(400).json({ error: 'Please choose an image file (JPG, PNG or WebP, max 5MB).' });
    const ext = extname(req.file.originalname).toLowerCase();
    // Unguessable filename; replacing the photo deletes the old file (old URL dies).
    const name = `${u.id}-${randomBytes(8).toString('hex')}${ext}`;
    writeFileSync(join(config.uploadsDir, 'avatars', name), req.file.buffer);
    if (u.avatar_file) { const old = join(config.uploadsDir, 'avatars', u.avatar_file); if (existsSync(old)) unlinkSync(old); }
    db.prepare('UPDATE users SET avatar_file = ? WHERE id = ?').run(name, u.id);
    return res.json({ avatarUrl: `/api/avatars/${name}` });
  });
  app.delete('/api/me/avatar', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (u.avatar_file) { const f = join(config.uploadsDir, 'avatars', u.avatar_file); if (existsSync(f)) unlinkSync(f); }
    db.prepare('UPDATE users SET avatar_file = NULL WHERE id = ?').run(u.id);
    return res.json({ avatarUrl: null });
  });
  app.get('/api/avatars/:name', (req, res) => {
    const name = String(req.params.name);
    if (!/^\d+-[A-Za-z0-9_-]{8,48}\.(jpg|jpeg|png|webp)$/.test(name)) return res.status(404).json({ error: 'Not found' });
    const path = join(config.uploadsDir, 'avatars', name);
    if (!existsSync(path)) return res.status(404).json({ error: 'Not found' });
    return res.sendFile(path);
  });

  app.post('/api/auth/forgot', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const acc = getAccountByEmail(db, email);
    let devCode: string | undefined; let sent = false;
    if (acc) {
      const code = issueCode(db, acc.id, 'reset');
      const mail = codeEmail('reset', code);
      sent = await sendMail(email, mail.subject, mail.text);
      if (config.allowDevAuth) devCode = code;
    }
    // Generic response either way — never reveals whether an email is registered.
    return res.json({ ok: true, emailSent: sent, emailServiceConfigured: mailerConfigured(), ...(devCode ? { devCode } : {}) });
  });

  app.post('/api/auth/reset', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const newPassword = String(req.body?.newPassword ?? '');
    if (!validPassword(newPassword)) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    const acc = getAccountByEmail(db, email);
    if (!acc || !consumeCode(db, acc.id, 'reset', String(req.body?.code ?? '')))
      return res.status(400).json({ error: 'Invalid or expired code.' });
    setPassword(db, acc.id, newPassword);
    return res.json({ ok: true });
  });

  app.put('/api/auth/profile', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Invalid Telegram auth' });
    const firstName = String(req.body?.firstName ?? '').trim();
    if (!firstName || firstName.length > 60) return res.status(400).json({ error: 'Name is required (max 60 chars).' });
    const lastName = String(req.body?.lastName ?? '').trim().slice(0, 60) || null;
    updateProfileName(db, u.id, firstName, lastName);
    return res.json(withAccount(getUser(db, u.telegram_id)!));
  });

  app.post('/api/auth/change-password', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Invalid Telegram auth' });
    const acc = getAccountByUserId(db, u.id);
    if (!acc) return res.status(404).json({ error: 'No email account linked yet.' });
    if (!verifyPassword(String(req.body?.currentPassword ?? ''), acc.password_hash))
      return res.status(401).json({ error: 'Current password is incorrect.' });
    const newPassword = String(req.body?.newPassword ?? '');
    if (!validPassword(newPassword)) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    setPassword(db, acc.id, newPassword);
    return res.json({ ok: true });
  });

  app.get('/api/me', (req, res) => {
    const id = Number(req.header('x-telegram-id'));
    if (!id) return res.status(401).json({ error: 'Not authenticated' });
    const u = getUser(db, id);
    if (!u) return res.status(404).json({ error: 'Not registered — open the bot and tap /start' });
    return res.json({ user: u, isOwner: isOwner(id) });
  });

  /* ---------- Referral campaign (Owner-only controls; ships DISABLED) ---------- */
  app.get('/api/owner/referral-config', ownerOnly, (_req, res) => {
    return res.json({ config: getReferralConfig(db), totals: referralTotals(db) });
  });
  app.put('/api/owner/referral-config', ownerOnly, (req, res) => {
    const required = Number(req.body?.required);
    const premiumDays = Number(req.body?.premiumDays);
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false.' });
    if (!Number.isInteger(required) || required < 1 || required > 1000) return res.status(400).json({ error: 'Referrals required must be a whole number between 1 and 1000.' });
    if (!Number.isInteger(premiumDays) || premiumDays < 1 || premiumDays > 3650) return res.status(400).json({ error: 'Premium days must be a whole number between 1 and 3650.' });
    const saved = setReferralConfig(db, { enabled: req.body.enabled, required, premiumDays });
    return res.json({ config: saved, totals: referralTotals(db) });
  });

  app.get('/api/owner/stats', ownerOnly, (_req, res) => {
    const openReports = (db.prepare("SELECT COUNT(*) AS c FROM support_reports WHERE status = 'open'").get() as { c: number }).c;
    const pendingDeletions = (db.prepare("SELECT COUNT(*) AS c FROM deletion_requests WHERE status = 'pending'").get() as { c: number }).c;
    return res.json({ totalUsers: countUsers(db), sections: SECTIONS, products: listProducts(db).length, publishedProducts: listProducts(db, { publishedOnly: true }).length, openReports, pendingDeletions });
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


  /* ---------- Onno Agents: public catalog + chat ---------- */
  app.get('/api/agents', (_req, res) => {
    return res.json({ agents: listAgents(db, { publicOnly: true }).map(publicAgent), aiConfigured: aiConfigured() });
  });

  app.get('/api/agents/:id', (req, res) => {
    const a = getAgent(db, Number(req.params.id));
    const u = anyUser(req);
    if (!a || !canAccessAgent(a, u?.id ?? null)) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: publicAgent(a), aiConfigured: aiConfigured() });
  });

  /** The signed-in user's OWN agents (private + any public ones they made). */
  app.get('/api/me/agents', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ agents: listAgentsByOwner(db, u.id).map(ownerAgent), aiConfigured: aiConfigured() });
  });

  /** Agent Builder templates — prefilled forms, not agents. */
  app.get('/api/agent-templates', (_req, res) => res.json({ templates: AGENT_TEMPLATES }));

  function validAgentBody(body: any): { error: string } | { input: AgentInput } {
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const systemPrompt = typeof body?.systemPrompt === 'string' ? body.systemPrompt.trim() : '';
    if (!name || name.length > 80) return { error: 'Agent name is required (max 80 characters).' };
    if (!systemPrompt || systemPrompt.length > 8000) return { error: 'Instructions (system prompt) are required (max 8000 characters).' };
    const icon = typeof body?.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 8) : '🤖';
    const category = typeof body?.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 40) : 'General';
    const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 500) : '';
    const model = typeof body?.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 60) : null;
    return { input: { name, icon, category, description, systemPrompt, model } };
  }

  /** Builder: create a private agent (Phase 3). Born private; public needs Owner approval. */
  app.post('/api/me/agents', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const v = validAgentBody(req.body);
    if ('error' in v) return res.status(400).json({ error: v.error });
    if (countAgentsByOwner(db, u.id) >= MAX_USER_AGENTS) {
      return res.status(400).json({ error: `You can create up to ${MAX_USER_AGENTS} agents.` });
    }
    return res.status(201).json({ agent: ownerAgent(createUserAgent(db, u.id, v.input)) });
  });

  /** Builder: edit my own agent. Editing a PUBLIC agent returns it to pending
   *  approval (it leaves the catalog until the Owner re-approves) — the public
   *  can never be silently swapped. */
  app.put('/api/me/agents/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found' });
    const v = validAgentBody(req.body);
    if ('error' in v) return res.status(400).json({ error: v.error });
    let updated = updateAgent(db, a.id, v.input)!;
    if (updated.visibility === 'public' && updated.approval === 'approved') {
      updated = setAgentPublication(db, a.id, 'public', 'pending')!;
    }
    return res.json({ agent: ownerAgent(updated) });
  });

  /** Builder: delete my own agent (its chat histories go with it). */
  app.delete('/api/me/agents/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found' });
    deleteAgent(db, a.id);
    return res.json({ ok: true });
  });

  /** Builder: submit my agent for public listing (Owner approval required). */
  app.post('/api/me/agents/:id/submit', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found' });
    if (!a.description) return res.status(400).json({ error: 'Add a short description before submitting your agent publicly.' });
    return res.json({ agent: ownerAgent(setAgentPublication(db, a.id, 'public', 'pending')!) });
  });

  /** Builder: withdraw a public/pending agent back to private. */
  app.post('/api/me/agents/:id/withdraw', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: ownerAgent(setAgentPublication(db, a.id, 'private', 'approved')!) });
  });

  /** Owner-only live diagnostics: performs ONE real provider call and reports
   *  the outcome (status/detail on failure). The API key is never included. */
  app.get('/api/owner/ai-test', ownerOnly, async (_req, res) => {
    if (!engineConfigured()) {
      return res.json({ ok: false, configured: false, error: 'No AI provider key is configured (GEMINI_API_KEY missing in Railway Variables).' });
    }
    const started = Date.now();
    try {
      const r = await engineComplete(db, { systemPrompt: 'You are a connection test. Reply with exactly: OK', history: [], message: 'ping' });
      return res.json({ ok: true, configured: true, provider: r.provider, model: r.model, keys: geminiKeyCount(), latencyMs: Date.now() - started, attempts: r.attempts, reply: r.text.slice(0, 120) });
    } catch (e: any) {
      const ae = e instanceof AiError ? e : null;
      return res.json({ ok: false, configured: true, provider: ae?.provider ?? 'gemini', keys: geminiKeyCount(), latencyMs: Date.now() - started, classification: ae?.kind ?? 'network_or_unknown', attempts: ae?.attempts ?? [], error: String(e?.message || e).slice(0, 400) });
    }
  });

  /* ---- Owner backup: MANUAL download only (no scheduled backups).
   * One .tar.gz with a VACUUM INTO snapshot of the live DB plus the
   * uploads tree. Owner-only via ADMIN_SECRET, like every /api/owner
   * route; the secret itself never appears in the archive or response. */
  app.get('/api/owner/backup', ownerOnly, async (_req, res) => {
    let cleanup: (() => void) | null = null;
    try {
      const built = await buildBackupArchive(db, config.uploadsDir);
      cleanup = built.cleanup;
      res.download(built.path, built.filename, (err) => {
        if (cleanup) cleanup();
        if (err && !res.headersSent) res.status(500).json({ error: 'Backup download failed.' });
      });
    } catch (e) {
      if (cleanup) cleanup();
      console.error('[backup] failed:', e instanceof Error ? e.message : e);
      return res.status(500).json({ error: 'Backup failed on the server. Please try again.' });
    }
  });

  /* ---- B1: Owner AI model control (backend foundations) ----
   * Catalog comes from the code registry; the Owner can disable/enable
   * models and choose the default. Ordinary users never see these
   * endpoints (ownerOnly = ADMIN_SECRET) and responses contain no
   * credentials — only model metadata and flags. */
  app.get('/api/owner/ai-models', ownerOnly, (_req, res) => {
    return res.json({
      providers: listProviders().map((p) => ({ ...p, configured: p.id === 'gemini' ? engineConfigured() : false })),
      models: describeModels(db),
      effectiveDefault: resolveModel(db),
    });
  });
  app.put('/api/owner/ai-models/:id', ownerOnly, (req, res) => {
    const m = getModel(req.params.id);
    if (!m) return res.status(404).json({ error: 'Unknown model' });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled (boolean) is required' });
    setAiModelEnabled(db, m.id, req.body.enabled);
    return res.json({ models: describeModels(db), effectiveDefault: resolveModel(db) });
  });
  app.post('/api/owner/ai-models/default', ownerOnly, (req, res) => {
    const modelId = req.body?.modelId ?? null;
    if (modelId !== null) {
      const m = getModel(modelId);
      if (!m) return res.status(400).json({ error: 'Unknown model' });
      const described = describeModels(db).find((d) => d.id === m.id);
      if (!described?.selectable) return res.status(400).json({ error: 'This model cannot be the default (unavailable, restricted, legacy or disabled).' });
    }
    setAiDefaultModel(db, modelId);
    return res.json({ models: describeModels(db), effectiveDefault: resolveModel(db) });
  });

  /** Owner moderation queue: user agents awaiting a public-listing decision. */
  app.get('/api/owner/agent-submissions', ownerOnly, (_req, res) => {
    return res.json({
      submissions: listPendingSubmissions(db).map((a) => ({
        ...ownerAgent(a), ownerName: a.owner_name, ownerUsername: a.owner_username, systemPrompt: a.system_prompt,
      })),
    });
  });
  app.post('/api/owner/agents/:id/approve', ownerOnly, (req, res) => {
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id == null) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: ownerAgent(setAgentPublication(db, a.id, 'public', 'approved')!) });
  });
  app.post('/api/owner/agents/:id/reject', ownerOnly, (req, res) => {
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id == null) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: ownerAgent(setAgentPublication(db, a.id, 'public', 'rejected')!) });
  });

  app.get('/api/agents/:id/messages', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const conversationId = ensureActiveConversation(db, u.id, a.id);
    const messages = listConversationMessages(db, u.id, a.id, conversationId, 100).reverse()
      .map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.created_at }));
    return res.json({ messages, conversationId, messageCount: countAgentMessages(db, u.id, a.id), aiConfigured: aiConfigured() });
  });

  /* ---- chat conversations (sessions) — every route is scoped to the
   * signed-in user AND this agent; a conversation id from another user
   * or another agent simply does not exist here (404). ---- */
  app.get('/api/agents/:id/conversations', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const activeId = ensureActiveConversation(db, u.id, a.id);
    const conversations = listConversations(db, u.id, a.id).map((c) => ({
      id: c.id, createdAt: c.created_at, updatedAt: c.updated_at,
      messageCount: c.message_count ?? 0,
      preview: c.preview ? c.preview.slice(0, 80) : null,
      active: c.id === activeId,
    }));
    return res.json({ conversations, activeConversationId: activeId });
  });

  app.post('/api/agents/:id/conversations', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    ensureActiveConversation(db, u.id, a.id); // backfill legacy history first, so it is preserved untouched
    const c = createConversation(db, u.id, a.id);
    return res.status(201).json({ conversation: { id: c.id, createdAt: c.created_at, updatedAt: c.updated_at, messageCount: 0, preview: null } });
  });

  app.get('/api/agents/:id/conversations/:cid/messages', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const c = getConversation(db, u.id, a.id, Number(req.params.cid));
    if (!c) return res.status(404).json({ error: 'Conversation not found' });
    const messages = listConversationMessages(db, u.id, a.id, c.id, 100).reverse()
      .map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.created_at }));
    return res.json({ messages, conversationId: c.id, aiConfigured: aiConfigured() });
  });

  app.delete('/api/agents/:id/conversations/:cid', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    // Deletes ONLY this conversation's messages — ownership is enforced
    // inside deleteConversation by (user_id, agent_id, conversation id).
    if (!deleteConversation(db, u.id, a.id, Number(req.params.cid))) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    return res.json({ ok: true });
  });

  app.post('/api/agents/:id/chat', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 1 || message.length > 4000) return res.status(400).json({ error: 'Please write a message (1-4000 characters).' });
    if (!engineConfigured()) {
      // Honest state: nothing is stored, nothing is faked — the AI simply
      // is not connected yet (no provider key on the server).
      return res.status(503).json({ error: 'AI is not connected yet', code: 'AI_NOT_CONNECTED' });
    }
    // Conversation: explicit id (must belong to this user+agent) or the
    // active (latest) one. AI context and storage are scoped to it, so a
    // new chat never leaks the previous conversation's context.
    let conversationId: number;
    if (req.body?.conversationId != null) {
      const c = getConversation(db, u.id, a.id, Number(req.body.conversationId));
      if (!c) return res.status(404).json({ error: 'Conversation not found' });
      conversationId = c.id;
    } else {
      conversationId = ensureActiveConversation(db, u.id, a.id);
    }
    const history = listConversationMessages(db, u.id, a.id, conversationId, 20).reverse()
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
    let reply: string;
    try {
      reply = (await engineComplete(db, { systemPrompt: a.system_prompt, history, message, agentModel: a.model })).text;
    } catch (e) {
      console.error('[agents] provider error:', e instanceof Error ? e.message : e);
      // Temporary capacity/quota exhaustion gets an honest, retryable answer
      // (and, like every failure, nothing was stored or charged).
      if (e instanceof AiError && e.temporary) {
        return res.status(503).json({ error: 'The AI service is temporarily busy. Please try again in a moment.', code: 'AI_TEMPORARILY_UNAVAILABLE' });
      }
      return res.status(502).json({ error: 'The AI service could not answer just now. Please try again.' });
    }
    addAgentMessage(db, u.id, a.id, 'user', message, conversationId);
    const saved = addAgentMessage(db, u.id, a.id, 'assistant', reply, conversationId);
    return res.json({ reply, messageId: saved.id, conversationId, messageCount: countAgentMessages(db, u.id, a.id) });
  });

  app.delete('/api/agents/:id/messages', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    clearAgentMessages(db, u.id, a.id);
    return res.json({ ok: true });
  });

  /* ---------- Onno Agents: owner management ---------- */
  app.get('/api/owner/agents', ownerOnly, (_req, res) => {
    return res.json({ agents: listAgents(db).map(ownerAgent), aiConfigured: aiConfigured() });
  });
  app.post('/api/owner/agents', ownerOnly, (req, res) => {
    const { error, value } = validateAgentBody(req.body ?? {});
    if (error) return res.status(400).json({ error });
    const a = createAgent(db, value!, Number(req.header('x-telegram-id')) || undefined);
    return res.status(201).json({ agent: ownerAgent(a) });
  });
  app.put('/api/owner/agents/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!getAgent(db, id)) return res.status(404).json({ error: 'Agent not found' });
    const { error, value } = validateAgentBody(req.body ?? {});
    if (error) return res.status(400).json({ error });
    return res.json({ agent: ownerAgent(updateAgent(db, id, value!)!) });
  });
  app.post('/api/owner/agents/:id/publish', ownerOnly, (req, res) => {
    const a = setAgentStatus(db, Number(req.params.id), 'published');
    if (!a) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: ownerAgent(a) });
  });
  app.post('/api/owner/agents/:id/unpublish', ownerOnly, (req, res) => {
    const a = setAgentStatus(db, Number(req.params.id), 'draft');
    if (!a) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: ownerAgent(a) });
  });
  app.delete('/api/owner/agents/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!getAgent(db, id)) return res.status(404).json({ error: 'Agent not found' });
    deleteAgent(db, id);
    return res.json({ ok: true });
  });

  /* ---------- Static apps ---------- */
  app.use('/app', express.static(join(__dirname, '../public/miniapp'), {
    // The HTML shell must never be served stale (Telegram's WebView caches
    // aggressively); JS/CSS are cache-busted by ?v= query versions instead.
    setHeaders: (res, filePath) => { if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); },
  }));
  app.use('/admin', express.static(join(__dirname, '../public/admin')));

  app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof multer.MulterError || err.message === 'File type not allowed') {
      if (req.path.includes('/avatar'))
        return res.status(400).json({ error: err.message === 'File type not allowed' ? 'Please choose an image file (JPG, PNG or WebP).' : 'Photo too large (max 5MB).' });
      return res.status(400).json({ error: err.message === 'File type not allowed' ? 'File type not allowed. Covers: JPG/PNG/WebP. Files: PDF/ZIP/EPUB/DOCX/TXT/MP3/MP4.' : 'Upload too large (max 50MB).' });
    }
    return res.status(500).json({ error: 'Server error' });
  });

  return app;
}
