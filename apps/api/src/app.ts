import express from 'express';
import compression from 'compression';
import cors from 'cors';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, resolve } from 'node:path';
import { mkdirSync, existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { config, isOwner } from './config.js';
import { SECTIONS } from './sections.js';
import { PRODUCT_SECTIONS, PRODUCT_CATEGORIES, isValidCategory } from './categories.js';
import {
  getUser, registerUser, countUsers,
  createProduct, updateProduct, getProduct, setProductStatus, setProductFiles, deleteProduct, listProducts,
  createAgent, updateAgent, getAgent, setAgentStatus, deleteAgent, listAgents, listAgentsByOwner, canAccessAgent, createWebUser,
  createUserAgent, countAgentsByOwner, setAgentPublication, listPendingSubmissions, MAX_USER_AGENTS, duplicateAgent, type AgentInput, type User, countUserActivity, settingsAreDefault,
  addAgentMessage, listAgentMessages, countAgentMessages, clearAgentMessages,
  createConversation, getConversation, listConversations, ensureActiveConversation, listConversationMessages, deleteConversation,
  renameConversation, setConversationPinned, setConversationArchived, setConversationSettings,
  deleteMessagesFrom, listUserPrompts, createUserPrompt, deleteUserPrompt,
  setAiModelEnabled, setAiDefaultModel,
  getSystemAgent, isSystemAgent, setConversationModel,
  setProviderVerified, setProviderError, writeAudit, listAudit,
  type Db, type Product, type Agent,
} from './db.js';
import { aiConfigured, geminiKeyCount, discoverModels, getGeminiKeys, generateImage, GeminiError, type Attempt, type ChatAttachment } from './chatProvider.js';
import { createFile, getFile, listFiles, deleteFileRecord, getConfigValue, setConfigValue, getToolPrefs, setToolFavorite, markToolUsed } from './db.js';
import { loadToolCatalog, getCatalogTool, toolIdForPreset } from './toolCatalog.js';
import { fetchPublicPage } from './urlAnalyze.js';
import { ttsBnStatus, generateBnSpeech, TTS_BN_MAX_CHARS, TTS_BN_SPEAKERS } from './ttsBn.js';
import QRCode from 'qrcode';
import { officeStatus, convertOfficeToPdf, OFFICE_INPUT_EXTS, OFFICE_MAX_BYTES } from './office.js';
import { getExtProviders, getExtProvider, setExtProvider, extQuotaStatus, reserveExtLaunch, EXT_TOOL_IDS } from './extGateway.js';
import { convertEbook, inspectEbook, EbookError, EBOOK_MAX_BYTES, type EbookOutputFormat } from './ebook.js';
import {
  ensureAgentPlans, listAgentPlans, updateAgentPlan, startTrialIfEligible,
  agentEntitlement, agentBillingStatus, consumeAgentExecution, releaseAgentExecution, agentKbDocsUsed,
  grantAgentSubscription, cancelAgentSubscription, getAgentSubscription,
} from './agentBilling.js';
import {
  agentPaymentStatus, setAgentPaymentMode, createAgentCheckout, initiateAgentPayment,
  handleAgentIpn, markAgentCallback, listAgentOrders,
  requestAgentRefund, decideAgentRefund, executeAgentRefund, agentBillingOverview,
  CheckoutError,
} from './agentPayments.js';
import { detectKind, extractText, documentTurnText } from './files.js';
import { ingestDocument, listKbDocuments, removeKbDocument, retrieveKb, retrieveKbScoped, kbContextBlock, listAgentKbDocIds, listAgentKbDocuments, setAgentKbDocs, type KbHit } from './kb.js';
import { listMemories, addMemory, deleteMemory, memoryContextBlock } from './memories.js';
import { searchStatus, webSearch, initSearchQuota } from './search.js';
import { tavilyExtract, tavilyMap, tavilyCrawl } from './tavily.js';
import { createResearchJob, getResearchJob, listResearchJobs, runResearchJob } from './research.js';
import { createProject, listProjects, getProject, deleteProject, listCodeFiles, upsertCodeFile, deleteCodeFile, staticCheck, projectContext, parseAssistReply, ASSIST_SYSTEM_PROMPT } from './code.js';
import { TOOL_CATALOG, validTools, toolInstruction, extractToolCall, runTool, logToolRun } from './tools.js';
import { TEMPLATE_TIERS, TIER_META, templateAtTier, type AgentTier } from './agentTemplates.js';
import { validateSteps, createWorkflow, updateWorkflow, listWorkflows, getWorkflow, deleteWorkflow, findWorkflowByToken, createRun, createRunIdempotent, executeWorkflowRun, getRun, listRuns, listRunSteps, decideRun, cancelRun, listNotifications, markNotificationsRead, listReminders, createReminder, parseConfig, assertCanCreateWorkflow, flowRunGate, FlowQuotaError, flowIntegrations, generateWorkflowDraft, AiBuildError, flowStats, listRunsFiltered } from './flow.js';
import { upsertReview, getReviewSummary, createCourse, updateCourse, setCourseCover, addLesson, updateLesson, listCourses, getCourse, listLessons, enroll, isEnrolled, markLessonDone, courseProgress, issueCertificate, verifyCertificate, getUserCertificate, STUDIO_SYSTEM_PROMPT, extractHtml, saveStudioProject, listStudioProjects, getStudioProject, renameStudioProject, type ReviewTarget, type Course } from './ecosystem.js';
import { PLAN_CATALOG, grantEntitlement, hasPremium } from './credits.js';
import { VAULT_PROVIDERS, vaultConfigured, listCredentials, storeCredential, updateCredential, deleteCredential, getCredentialPayload, VaultNotConfiguredError, VaultValidationError } from './vault.js';
import { wooTestConnection, wooListProducts, wooGetProduct, wooListOrders, wooGetOrder, wooUpdateOrderStatus, WOO_ORDER_STATUSES, wooListCoupons, wooCreateCoupon, validateWooCoupon, WooError, type WooCred } from './woocommerce.js';
import { metaTestConnection, metaGetPage, metaListPosts, metaPublishPost, metaListConversations, metaReplyToConversation, metaGetInstagram, metaListIgMedia, verifyMetaSignature, parseMetaWebhook, metaSendMessage, metaReplyToComment, metaOAuthConfigured, metaOAuthUrl, metaExchangeCode, metaListUserPages, metaExchangeBusinessToken, metaListWabaPhones, MetaError, type MetaCred } from './meta.js';
import { registerSocialPage, findSocialPage, ingestIncoming, ingestIncomingRouted, findWhatsAppNumber, registerWhatsAppNumber, updateMessageStatus, getSocialConfig, setSocialConfig, deleteSocialConfig, listConversationsWithPreview, getConversation as getSocialConversation, listMessages, markConversationRead, setConversationMode, setConversationFollowUp, setConversationOptedOut, recordOutgoing } from './social.js';
import { parseWhatsAppWebhook, waTestConnection, waGetPhoneInfo, waListTemplates, waSendTemplate, waSendText, WhatsAppError, type WhatsAppCred } from './whatsapp.js';
import { processIncomingWhatsApp } from './whatsappReply.js';
import { processIncomingSocial } from './socialReply.js';
import { getBusinessAnalytics, listExpenses, addExpense, deleteExpense } from './businessAnalytics.js';
import { getCrmView } from './crm.js';
import {
  getGoal, listGoals, createGoal, updateGoal, deleteGoal,
  getTask, listTasks, createTask, updateTask, deleteTask,
  listMilestones, createMilestone, updateMilestone, deleteMilestone,
  plannerDashboard, plannerCalendar,
  getItem, listItems, createItem, updateItem, deleteItem, itemTemplate,
  isPriority, isTaskStatus, isItemType, isDateStr, isDateTimeStr,
} from './planner.js';
import { exportItem, EXPORT_FORMATS } from './plannerExport.js';
import { steadfastTestConnection, steadfastGetBalance, steadfastCreateOrder, validateSteadfastOrder, steadfastStatusByInvoice, steadfastStatusByCid, steadfastStatusByTracking, SteadfastError, type SteadfastCred } from './steadfast.js';
import { shopifyTestConnection, shopifyListProducts, shopifyGetProduct, shopifyListOrders, shopifyGetOrder, shopifyUpdateOrderDetails, shopifyListPriceRules, shopifyCreateDiscount, validateShopifyDiscount, ShopifyError, type ShopifyCred } from './shopify.js';
import { tiktokTestConnection, tiktokGetProfile, tiktokListVideos, TikTokError, type TikTokCred } from './tiktok.js';
import { readFileSync } from 'node:fs';
import {
  admit, finalize, getStoredPair, getUsageSummary, getOwnerUsageTotals, getOwnerAnalytics,
  getAiLimits, setAiLimits, recordDirect, getUsageRow, countQuotaUsed, type AttemptRecord,
} from './usage.js';
import { getToolPreset } from './toolPresets.js';
import { routeRequest } from './ai/router.js';
import { getCreditBalance, grantCredits, listCreditLedger, getCreditsTotals, creditsPricePer1k } from './credits.js';
import { checkLimit } from './rateLimit.js';
import { buildContext, maybeSummarize, estimateTokens } from './context.js';
import { getSettings } from './accountInfo.js';
import { randomUUID } from 'node:crypto';
import { engineComplete, engineStream, engineConfigured, resolveModel, describeModels, describeProviders, getAdapter } from './ai/engine.js';
import { getModel } from './ai/registry.js';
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
import { redeemSsoToken } from './sso.js';
import { getProjectFiles, saveProjectFiles, listVersions, rollbackToVersion, zipStore, unzipFiles, staticChecks, STUDIO_PRO_SYSTEM_PROMPT, parseGeneratedProject, STUDIO_MAX_PROMPT_CHARS, STUDIO_MULTI_STAGE_THRESHOLD, runMultiStageGeneration, studioGenerationErrorMessage, StudioJobCancelledError, duplicateStudioProject } from './studioPro.js';
import { createStudioJob, getStudioJob, listStudioJobs, updateStudioJob, requestJobCancel, isCancelRequested, logJobEvent, listJobEvents, markInterruptedJobs, toClientJob, newJobId } from './studioJobs.js';
import { mintPreviewToken, verifyPreviewToken, resolvePreviewFile, injectConsoleBridge } from './preview.js';
import { listStudioMessages, addStudioMessage, sanitizeAssetName, listStudioAssets, addStudioAsset, getStudioAssetByName, deleteStudioAsset } from './studioChat.js';
import { getDrafts, putDraft, deleteDraft, clearDraftsForPaths, createProposal, getProposal, resolveProposal } from './studioEdit.js';
import { computeEditChanges, auditProject, getVersionFiles, getPreviousVersionFiles } from './studioPro.js';
import { publishNative, stopDeployment, listDeployments, recordExternalDeployment, resolveHosted, externalProvidersStatus } from './hosting.js';
import { listHostingPlans, getHostingPlan, updateHostingPlan, getSubscription, effectivePlan, getWallet, updateWalletSettings, walletApply, walletHistory, usageSummary, createInvoice, listInvoices, validateCoupon } from './billing.js';
import { paymentsStatus, buildInitParams, createTransaction, handleIpn, markCallback, listTransactions } from './payments.js';
import { publicMethods, listMfsAccounts, upsertMfsAccount, submitClaim, listClaims, applyVerified, rejectClaim, refundClaim, claimStatusLog, createPairingCode, pairDevice, authenticateDevice, listDevices, revokeDevice, ingestSms, mfsStats } from './mfs.js';
import { recordReferral, onEmailVerified, getReferralConfig, setReferralConfig, referralTotals } from './referrals.js';
import { evaluateCourseUnlock, courseUnlockProgress, isCourseUnlocked, trackedCourseId } from './courseUnlock.js';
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

/** Public course shape: the raw row plus cover + parsed highlights
 * (mirrors publicProduct's hasCover/coverUrl for products), and whether
 * this course is the referral-unlock tracked course (trackedId comes
 * from trackedCourseId(db) — null when no track is configured). */
function publicCourse(c: Course, trackedId: number | null = null) {
  let highlights: string[] = [];
  if (c.highlights_json) {
    try {
      const parsed = JSON.parse(c.highlights_json);
      if (Array.isArray(parsed)) highlights = parsed.filter((h): h is string => typeof h === 'string');
    } catch { highlights = []; }
  }
  return {
    ...c,
    hasCover: !!c.cover_file, coverUrl: c.cover_file ? `/api/courses/${c.id}/cover` : null,
    highlights,
    referralTracked: trackedId != null && c.id === trackedId,
  };
}

/** Public agent shape — NEVER includes the system prompt (Owner-only data). */
function publicAgent(a: Agent) {
  return { id: a.id, name: a.name, icon: a.icon, category: a.category, description: a.description, status: a.status, tier: a.tier ?? 'starter' };
}
function ownerAgent(a: Agent) {
  return {
    ...publicAgent(a), systemPrompt: a.system_prompt, model: a.model,
    ownerUserId: a.owner_user_id, visibility: a.visibility, approval: a.approval,
    tier: a.tier ?? 'starter',
    tools: (() => { try { return JSON.parse(a.tools_json ?? '[]'); } catch { return []; } })(),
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

/** Transport attempt telemetry → usage-ledger attempt records. The first
 *  attempt on the requested model is 'primary'; a repeat of the same model
 *  is a 'retry'; a hop to a different model is a 'fallback'. */
function toAttemptRecords(attempts: Attempt[] | undefined, usage?: { promptTokens?: number; completionTokens?: number }): AttemptRecord[] {
  const seen = new Set<string>();
  const list = attempts ?? [];
  return list.map((a, i) => {
    const isRepeat = seen.has(a.model);
    seen.add(a.model);
    const status = typeof a.status === 'number' ? a.status : null;
    const isSuccess = status === 200;
    return {
      model: a.model,
      httpStatus: status,
      errorKind: isSuccess ? null
        : a.status === 'network' ? 'network_or_unknown'
        : status === 503 ? 'temporary_capacity'
        : status === 429 ? 'quota_or_rate_limit'
        : status === 404 ? 'model_unavailable'
        : status === 400 || status === 403 ? 'key_problem'
        : 'provider_error',
      latencyMs: a.latencyMs,
      promptTokens: isSuccess && i === list.length - 1 ? (usage?.promptTokens ?? null) : null,
      completionTokens: isSuccess && i === list.length - 1 ? (usage?.completionTokens ?? null) : null,
      decision: (i === 0 ? 'primary' : isRepeat ? 'retry' : 'fallback') as AttemptRecord['decision'],
    };
  });
}

/** The AI response-language instruction (§C1 #6/#7), appended to every
 *  chat system prompt. Independent of the UI language by design. */
function languageRule(db: Db, userId: number): string {
  const pref = getSettings(db, userId).responseLanguage;
  if (pref === 'bn') return '\n\nAlways reply in Bengali (বাংলা), unless the user explicitly asks for another language.';
  if (pref === 'en') return '\n\nAlways reply in English, unless the user explicitly asks for another language.';
  return '\n\nReply in the same language the user writes in: Bengali script → Bengali, English → English, Banglish (Bengali in Latin letters, or Bengali-English mixing) → a natural Banglish/Bengali mix that mirrors the user.';
}

const CHAT_STREAMING_ENABLED = (process.env.CHAT_STREAMING_ENABLED ?? 'true').toLowerCase() !== 'false';
const CLIENT_MSG_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

export function createApp(db: Db) {
  initSearchQuota(db);
  ensureAgentPlans(db);
  const app = express();
  // Railway is a single proxy hop: req.ip = first X-Forwarded-For entry,
  // which is what the per-IP rate-limit buckets key on (§B2).
  app.set('trust proxy', 1);
  app.use(cors());
  // Compression for ordinary responses — but NEVER for SSE streams:
  // wrapping res.write breaks flush timing and disconnect detection
  // that the chat streaming finalizer depends on (Phase 1 CT-4).
  app.use(compression({
    filter: (req: express.Request, res: express.Response) => {
      if (String(res.getHeader('Content-Type') ?? '').includes('text/event-stream')) return false;
      if (String(req.headers.accept ?? '').includes('text/event-stream')) return false;
      return compression.filter(req, res);
    },
  }));
  app.use(express.json({ limit: '16mb', verify: (req: any, _res: any, buf: Buffer) => { req.rawBody = buf; } })); // large Studio prompts + ZIP imports (base64) need more than the 100 KB default; rawBody is kept for Meta webhook signature verification

  mkdirSync(join(config.uploadsDir, 'covers'), { recursive: true });
  mkdirSync(join(config.uploadsDir, 'files'), { recursive: true });
  mkdirSync(join(config.uploadsDir, 'avatars'), { recursive: true });
  mkdirSync(join(config.uploadsDir, 'userfiles'), { recursive: true });

  // Studio Phase 1: jobs are persisted now — any job a previous process
  // left "running" was interrupted by this restart; mark it honestly.
  try { markInterruptedJobs(db); } catch { /* the sweep must never block boot */ }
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

  /* ---- Phase 1 rate limiting (§B2): per-user AND per-IP buckets, both
   * must pass; values read from app_config on every check (no cache). */
  const sendRateLimited = (res: express.Response) =>
    res.status(429).json({ error: 'Too many requests. Please slow down for a moment.', code: 'RATE_LIMITED' });
  const chatRateOk = (req: express.Request, res: express.Response, userId: number): boolean => {
    const limits = getAiLimits(db);
    if (!checkLimit('chat-user', String(userId), limits.chatPerMinUser)) { sendRateLimited(res); return false; }
    if (!checkLimit('chat-ip', req.ip || 'unknown', limits.chatPerMinIp)) { sendRateLimited(res); return false; }
    return true;
  };
  const authRateOk = (req: express.Request, res: express.Response): boolean => {
    const limits = getAiLimits(db);
    if (!checkLimit('auth-ip', req.ip || 'unknown', limits.authPerMinIp)) { sendRateLimited(res); return false; }
    return true;
  };

  /* Model discovery for the picker (§A4.3): only models the key can
   * actually call may be offered. Cached briefly; an empty discovery
   * result (network hiccup) never shrinks the list below the registry's
   * selectable set. */
  let discoveryCache = { at: 0, models: [] as string[] };
  const discoveredModelIds = async (): Promise<string[]> => {
    if (Date.now() - discoveryCache.at < 5 * 60 * 1000 && discoveryCache.models.length) return discoveryCache.models;
    const keys = getGeminiKeys();
    if (!keys.length) return [];
    const list = await discoverModels(keys[0]);
    if (list.length) discoveryCache = { at: Date.now(), models: list };
    return list;
  };
  const eligibleModels = async () => {
    const described = describeModels(db).filter((m) => m.selectable);
    const discovered = await discoveredModelIds();
    const eligible = discovered.length ? described.filter((m) => discovered.includes(m.id)) : described;
    return { eligible, described };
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
      const fresh = u.telegram_id != null ? getUser(db, u.telegram_id) : undefined;
      return res.json(withAccount(fresh ?? u));
    }
    void importTelegramPhoto(db, u);
    return res.json(withAccount(u));
  });

  /* ---------- Email/password accounts (linked to verified Telegram identity) ---------- */
  app.post('/api/auth/register', async (req, res) => {
    if (!authRateOk(req, res)) return;
    const u = telegramUser(req);
    if (!u) {
      // Phase 9 (G1): website-only signup — no Telegram identity. The
      // account is a real users row with telegram_id NULL; everything
      // (chat, agents, courses…) works with the email login, and the
      // user can link Telegram later.
      if (req.body?.webSignup !== true) return res.status(401).json({ error: 'Open ONNO AI from Telegram to create your account.' });
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      if (!validEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
      if (!validPassword(password)) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
      if (getAccountByEmail(db, email)) return res.status(409).json({ error: 'This email is already registered. Please log in instead.' });
      const name = String(req.body?.name ?? '').trim() || email.split('@')[0];
      const webUser = createWebUser(db, name);
      const acc = createAccount(db, webUser.id, email, password);
      const code = issueCode(db, acc.id, 'verify');
      const mail = codeEmail('verify', code);
      const sent = await sendMail(email, mail.subject, mail.text);
      return res.status(201).json({
        account: publicAccount(acc), emailSent: sent, emailServiceConfigured: mailerConfigured(), webOnly: true,
        ...(config.allowDevAuth ? { devCode: code } : {}),
      });
    }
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

  /** Phase 9 (G1): link a Telegram identity to a website-only account.
   *  Requires BOTH a valid email session (the web account) and a
   *  verified Telegram identity (initData or dev user). Refuses when
   *  the Telegram identity already belongs to a different account —
   *  merging two accounts' data is never done silently. */
  app.post('/api/auth/link-telegram', (req, res) => {
    const token = (req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const acc = token ? getSessionAccount(db, token) : undefined;
    if (!acc) return res.status(401).json({ error: 'Log in with your email account first.' });
    const me = db.prepare('SELECT * FROM users WHERE id = ?').get(acc.user_id) as unknown as User | undefined;
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    if (me.telegram_id != null) return res.status(400).json({ error: 'This account is already linked to Telegram.' });
    let tg: { id: number; username?: string; first_name?: string } | null = null;
    if (config.allowDevAuth && req.body?.devUser) {
      tg = { id: Number(req.body.devUser.id), username: req.body.devUser.username, first_name: req.body.devUser.first_name };
    } else {
      const initData: string = req.body?.initData ?? req.header('x-init-data') ?? '';
      const v = verifyInitData(initData, config.botToken);
      if (v) tg = { id: v.id, username: v.username, first_name: v.first_name };
    }
    if (!tg || !Number.isFinite(tg.id)) return res.status(401).json({ error: 'Telegram identity could not be verified.' });
    const existing = getUser(db, tg.id);
    if (existing && existing.id !== me.id) {
      // Post-launch P1: opening the bot/Mini App auto-creates a users
      // row for every Telegram visitor. If that row is an untouched
      // SHELL — no email account, zero activity in every data table,
      // default settings only — it holds nothing that can be lost, so
      // linking resolves it: the shell is removed and the identity
      // attaches to THIS account. A row with ANY real data keeps the
      // hard 409: accounts are never merged.
      const shell = !getAccountByUserId(db, existing.id)
        && countUserActivity(db, existing.id) === 0
        && settingsAreDefault(db, existing.id);
      if (!shell) {
        return res.status(409).json({ error: 'This Telegram account already belongs to another ONNO AI account. Please contact support instead of linking.' });
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(existing.id);
        db.prepare('DELETE FROM users WHERE id = ?').run(existing.id);
        db.prepare("UPDATE users SET telegram_id = ?, username = COALESCE(?, username), updated_at = datetime('now') WHERE id = ?")
          .run(tg.id, tg.username ?? null, me.id);
        db.exec('COMMIT');
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch { /* noop */ }
        throw e;
      }
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(me.id) as unknown as User;
      return res.json({ ok: true, user: updated, resolvedShell: true });
    }
    db.prepare("UPDATE users SET telegram_id = ?, username = COALESCE(?, username), updated_at = datetime('now') WHERE id = ?")
      .run(tg.id, tg.username ?? null, me.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(me.id) as unknown as User;
    return res.json({ ok: true, user: updated });
  });

  /** Post-launch P1: can the signed-in (email session) account link the
   *  Telegram identity behind this request? Read-only; mirrors the
   *  link-telegram rules so the UI never offers a link that will fail. */
  app.post('/api/auth/link-status', (req, res) => {
    const token = (req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const acc = token ? getSessionAccount(db, token) : undefined;
    if (!acc) return res.status(401).json({ error: 'Log in with your email account first.' });
    const me = db.prepare('SELECT * FROM users WHERE id = ?').get(acc.user_id) as unknown as User | undefined;
    if (!me) return res.status(404).json({ error: 'Account not found.' });
    if (me.telegram_id != null) return res.json({ linked: true, canLink: false, reason: 'already_linked' });
    let tgId: number | null = null;
    if (config.allowDevAuth && req.body?.devUser) tgId = Number(req.body.devUser.id);
    else {
      const initData: string = req.body?.initData ?? req.header('x-init-data') ?? '';
      const v = verifyInitData(initData, config.botToken);
      if (v) tgId = v.id;
    }
    if (tgId == null || !Number.isFinite(tgId)) return res.json({ linked: false, canLink: false, reason: 'no_telegram_identity' });
    const existing = getUser(db, tgId);
    if (!existing || existing.id === me.id) return res.json({ linked: false, canLink: true, reason: 'available' });
    const shell = !getAccountByUserId(db, existing.id)
      && countUserActivity(db, existing.id) === 0
      && settingsAreDefault(db, existing.id);
    return res.json({ linked: false, canLink: shell, reason: shell ? 'shell_will_resolve' : 'telegram_has_account' });
  });

  // Fresh verification code for the signed-in Telegram user's unverified account.
  app.post('/api/auth/resend', async (req, res) => {
    if (!authRateOk(req, res)) return;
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

  /** Telegram -> Website SSO redemption. The token (minted by the bot
   *  for the pressing user only) is signed, 5-minute, single-use; the
   *  browser supplies nothing but the token. Success mints a normal
   *  web session for the user's EXISTING verified email account and
   *  hands it to the web app via a URL fragment (never sent to any
   *  server or log). Any failure — invalid, expired, replayed, or no
   *  verified account — lands on the normal website login page. */
  app.get('/api/auth/telegram-sso', (req, res) => {
    if (!authRateOk(req, res)) return;
    const userId = redeemSsoToken(db, String(req.query.token ?? ''));
    if (userId == null) return res.redirect('/#login');
    const acc = getAccountByUserId(db, userId);
    if (!acc || !acc.email_verified_at) return res.redirect('/#login');
    const session = createSession(db, acc.id);
    return res.redirect(`/app#sso=${session}`);
  });

  /** Post-launch P2: email-keyed verification-code resend. The original
   *  /api/auth/resend requires a Telegram identity or a session — but an
   *  UNVERIFIED website user has neither, so if the first code email was
   *  missed (spam folder, delay, 15-minute expiry) the account was
   *  permanently stuck: login 403, re-register 409, resend 401. This
   *  endpoint closes that trap. Rate-limited like every auth route;
   *  issuing a new code invalidates the previous one. */
  app.post('/api/auth/resend-code', async (req, res) => {
    if (!authRateOk(req, res)) return;
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const acc = getAccountByEmail(db, email);
    if (!acc) return res.status(404).json({ error: 'Account not found.' });
    if (acc.email_verified_at) return res.status(400).json({ error: 'Your email is already verified. Please log in.' });
    const code = issueCode(db, acc.id, 'verify');
    const mail = codeEmail('verify', code);
    const sent = await sendMail(acc.email, mail.subject, mail.text);
    return res.json({
      emailSent: sent, emailServiceConfigured: mailerConfigured(),
      ...(config.allowDevAuth ? { devCode: code } : {}),
    });
  });

  app.post('/api/auth/verify-email', (req, res) => {
    if (!authRateOk(req, res)) return;
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const acc = getAccountByEmail(db, email);
    if (!acc) return res.status(404).json({ error: 'Account not found.' });
    if (acc.email_verified_at) return res.json({ account: publicAccount(acc) });
    if (!consumeCode(db, acc.id, 'verify', String(req.body?.code ?? ''))) return res.status(400).json({ error: 'Invalid or expired code. Please check the code or request a new one.' });
    markEmailVerified(db, acc.id);
    onEmailVerified(db, acc.user_id); // referral becomes verified; may earn the referrer Premium (campaign permitting)
    // Verifying the code proves ownership of the account, so issue a
    // session exactly like login does. Without it, a WEB user who
    // registered + verified inside /app landed on the home screen
    // with no token and every authenticated call (chat included)
    // failed 401 — the chat showed "Could not load the chat" and a
    // misleading "AI is not connected" state (browser check
    // 2026-12-02). Telegram users never noticed: initData auth
    // covers them. The already-verified branch above stays
    // token-less on purpose (a bare email+no code must not mint a
    // session).
    const token = createSession(db, acc.id);
    return res.json({ account: publicAccount(getAccountByEmail(db, email)!), token });
  });

  app.post('/api/auth/login', (req, res) => {
    if (!authRateOk(req, res)) return;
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
      u = (u.telegram_id != null ? getUser(db, u.telegram_id) : undefined) ?? u;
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
      responseLanguage: ['auto', 'bn', 'en'].includes(req.body?.responseLanguage) ? req.body.responseLanguage : cur.responseLanguage,
      kbChatEnabled: typeof req.body?.kbChatEnabled === 'boolean' ? req.body.kbChatEnabled : cur.kbChatEnabled,
      memoryEnabled: typeof req.body?.memoryEnabled === 'boolean' ? req.body.memoryEnabled : cur.memoryEnabled,
    };
    return res.json({ settings: saveSettings(db, u.id, next) });
  });

  /* ---------- Secure Credential Vault (Agents Stage 2, step 1) ----------
   * Metadata-only API: a stored secret is NEVER returned by any route.
   * Decryption exists solely inside server-side connector code
   * (vault.ts getCredentialPayload — deliberately not routed). */
  app.get('/api/vault/status', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ configured: vaultConfigured(), providers: VAULT_PROVIDERS.map((p) => ({ id: p.id, name: p.name, fields: p.fields.map((f) => ({ key: f.key, required: f.required })) })) });
  });
  app.get('/api/vault/credentials', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ configured: vaultConfigured(), credentials: listCredentials(db, u.id) });
  });
  app.post('/api/vault/credentials', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    // Store connections (woocommerce/shopify) are an Agents-plan
    // resource (Stage 2 step 4/5): the plan's stores quota counts
    // them, and connecting one is an Agents activation point.
    const providerId = String(req.body?.provider ?? '');
    if (providerId === 'meta' || providerId === 'tiktok' || providerId === 'steadfast' || providerId === 'whatsapp') {
      // Social connections are Agents features too (no stores
      // quota — they are not stores): activation + entitlement.
      startTrialIfEligible(db, u.id);
      const ent = agentEntitlement(db, u);
      if (!ent.canUse) {
        return res.status(403).json({ error: 'Your Onno Agents free trial has ended. Subscribe to a plan to connect social accounts — your existing connections and data are safe.', code: 'AGENT_TRIAL_EXPIRED' });
      }
    }
    if (providerId === 'woocommerce' || providerId === 'shopify') {
      startTrialIfEligible(db, u.id);
      const ent = agentEntitlement(db, u);
      if (!ent.canUse) {
        return res.status(403).json({ error: 'Your Onno Agents free trial has ended. Subscribe to a plan to connect a store — your existing connections and data are safe.', code: 'AGENT_TRIAL_EXPIRED' });
      }
      if (ent.state !== 'owner') {
        const quota = ent.plan?.quotas.stores ?? 0;
        const connected = listCredentials(db, u.id).filter((c) => c.provider === 'woocommerce' || c.provider === 'shopify').length;
        if (connected >= quota) {
          return res.status(403).json({ error: quota === 0 ? 'Your current plan does not include store connections. Upgrade to connect your store.' : `Your current plan allows ${quota} connected store${quota === 1 ? '' : 's'}.`, code: 'AGENT_STORE_LIMIT' });
        }
      }
    }
    try {
      const meta = storeCredential(db, u.id, providerId, String(req.body?.label ?? ''), req.body?.fields);
      return res.status(201).json({ credential: meta });
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: e.message });
      if (e instanceof VaultValidationError) return res.status(400).json({ code: e.code, error: e.message });
      throw e;
    }
  });
  app.put('/api/vault/credentials/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Credential not found.' });
    try {
      const meta = updateCredential(db, u.id, id, { label: req.body?.label, fields: req.body?.fields });
      if (!meta) return res.status(404).json({ error: 'Credential not found.' });
      return res.json({ credential: meta });
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: e.message });
      if (e instanceof VaultValidationError) return res.status(400).json({ code: e.code, error: e.message });
      throw e;
    }
  });
  app.delete('/api/vault/credentials/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Credential not found.' });
    if (!deleteCredential(db, u.id, id)) return res.status(404).json({ error: 'Credential not found.' });
    return res.json({ ok: true });
  });

  /* ---------- WooCommerce connector (Agents Stage 2, step 5) ----------
   * Read-first store access for the credential's owner, through the
   * vault. The single write (order status) is owner-initiated and
   * confirmed in the UI; agents get read-only lookups via the
   * store_lookup tool. No route ever returns a credential value. */
  async function withWoo(res: any, u: any, credIdRaw: string, fn: (cred: WooCred) => Promise<any>): Promise<any> {
    const credId = Number(credIdRaw);
    const meta = Number.isInteger(credId) && credId > 0
      ? listCredentials(db, u.id).find((c) => c.id === credId && c.provider === 'woocommerce')
      : undefined;
    if (!meta) return res.status(404).json({ error: 'WooCommerce connection not found.' });
    try {
      const payload = getCredentialPayload(db, u.id, meta.id);
      if (!payload) return res.status(404).json({ error: 'WooCommerce connection not found.' });
      const out = await fn({ storeUrl: payload.storeUrl, consumerKey: payload.consumerKey, consumerSecret: payload.consumerSecret });
      return res.json(out);
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: 'Secure credential storage is not configured on the server yet.' });
      if (e instanceof WooError) {
        const status = e.code === 'NOT_FOUND' ? 404 : 502;
        return res.status(status).json({ code: e.code, error: e.message });
      }
      throw e;
    }
  }
  app.get('/api/stores/woocommerce', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ connections: listCredentials(db, u.id).filter((c) => c.provider === 'woocommerce') });
  });
  app.post('/api/stores/woocommerce/:credId/test', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWoo(res, u, req.params.credId, async (cred) => ({ connection: await wooTestConnection(cred) }));
  });
  app.get('/api/stores/woocommerce/:credId/products', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWoo(res, u, req.params.credId, (cred) => wooListProducts(cred, { search: String(req.query.search ?? '') || undefined, page: Number(req.query.page ?? 1) || 1 }));
  });
  app.get('/api/stores/woocommerce/:credId/products/:productId', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWoo(res, u, req.params.credId, async (cred) => ({ product: await wooGetProduct(cred, Number(req.params.productId)) }));
  });
  app.get('/api/stores/woocommerce/:credId/orders', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWoo(res, u, req.params.credId, (cred) => wooListOrders(cred, { status: String(req.query.status ?? '') || undefined, search: String(req.query.search ?? '') || undefined, page: Number(req.query.page ?? 1) || 1 }));
  });
  app.get('/api/stores/woocommerce/:credId/orders/:orderId', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWoo(res, u, req.params.credId, async (cred) => ({ order: await wooGetOrder(cred, Number(req.params.orderId)) }));
  });
  /** The approved write: the store owner changes an order's status
   *  from their own UI (confirmed there). Status whitelist enforced
   *  in the connector. */
  app.put('/api/stores/woocommerce/:credId/orders/:orderId/status', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const status = String(req.body?.status ?? '');
    if (!(WOO_ORDER_STATUSES as readonly string[]).includes(status)) return res.status(400).json({ error: 'Unknown order status.' });
    return withWoo(res, u, req.params.credId, async (cred) => ({ order: await wooUpdateOrderStatus(cred, Number(req.params.orderId), status) }));
  });
  /* Promotions (Product Delivery #2): coupons are the owner's
   * own store data; creation is an owner-confirmed write,
   * validated in the connector and audit-logged here. */
  app.get('/api/stores/woocommerce/:credId/coupons', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWoo(res, u, req.params.credId, (cred) => wooListCoupons(cred));
  });
  app.post('/api/stores/woocommerce/:credId/coupons', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const b = (req.body ?? {}) as any;
    const input = {
      code: String(b.code ?? ''), discountType: String(b.discountType ?? ''),
      amount: Number(b.amount),
      description: typeof b.description === 'string' ? b.description : undefined,
      dateExpires: typeof b.dateExpires === 'string' && b.dateExpires ? b.dateExpires : undefined,
      usageLimit: b.usageLimit === undefined || b.usageLimit === '' ? undefined : Number(b.usageLimit),
      minimumAmount: b.minimumAmount === undefined || b.minimumAmount === '' ? undefined : Number(b.minimumAmount),
      maximumAmount: b.maximumAmount === undefined || b.maximumAmount === '' ? undefined : Number(b.maximumAmount),
    };
    // Pre-validate: bad input is a 400 here, never a store call.
    try { validateWooCoupon(input); } catch (e) { return res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid coupon.' }); }
    return withWoo(res, u, req.params.credId, async (cred) => {
      const coupon = await wooCreateCoupon(cred, input);
      writeAudit(db, 'user', 'store_coupon_created', { actorUserId: u.id, target: `credential:${req.params.credId}`, detail: { provider: 'woocommerce', code: coupon.code } });
      return { coupon };
    });
  });

  /* ---------- Meta OAuth (official Connect flow) ----------
   * Honest gating: without the platform Meta app
   * (META_APP_ID / META_APP_SECRET) every route says so —
   * the token-paste connection in the Vault remains the
   * working path until the owner creates the app. */
  const oauthBase = () => (process.env.PUBLIC_BASE_URL || 'https://onnoai-production.up.railway.app').replace(/\/$/, '');
  const oauthRedirectUri = () => `${oauthBase()}/api/meta/oauth/callback`;
  const signOAuthState = (userId: number): string => {
    const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + 10 * 60 * 1000 })).toString('base64url');
    const sig = createHmac('sha256', process.env.ADMIN_SECRET || '').update(payload).digest('base64url');
    return `${payload}.${sig}`;
  };
  const verifyOAuthState = (state: string): number | null => {
    const [payload, sig] = String(state || '').split('.');
    if (!payload || !sig) return null;
    const expected = createHmac('sha256', process.env.ADMIN_SECRET || '').update(payload).digest('base64url');
    if (sig.length !== expected.length) return null;
    try { if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null; } catch { return null; }
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.uid || !data.exp || Date.now() > data.exp) return null;
      return Number(data.uid);
    } catch { return null; }
  };
  app.get('/api/meta/oauth/status', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ configured: metaOAuthConfigured() });
  });
  app.post('/api/meta/oauth/start-url', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    if (!metaOAuthConfigured()) return res.status(503).json({ error: 'Meta OAuth is not configured yet: the platform Meta app (META_APP_ID / META_APP_SECRET) has not been set up by the owner.', code: 'META_OAUTH_NOT_CONFIGURED' });
    if (!vaultConfigured()) return res.status(503).json({ error: 'Secure credential storage is not configured on the server yet.' });
    return res.json({ url: metaOAuthUrl(signOAuthState(u.id), oauthRedirectUri()) });
  });
  app.get('/api/meta/oauth/callback', async (req, res) => {
    const fail = (msg: string) => res.status(400).type('text/plain').send(`Facebook connection failed: ${msg} You can close this tab and try again from Onno AI → My Account → Connected accounts.`);
    if (!metaOAuthConfigured()) return fail('Meta OAuth is not configured on this server yet.');
    const userId = verifyOAuthState(String(req.query.state ?? ''));
    if (!userId) return fail('the authorization link expired or is invalid.');
    const code = String(req.query.code ?? '');
    if (!code) return fail('Meta did not return an authorization code.');
    try {
      // Same plan gate as the manual connection path.
      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
      if (!userRow) return fail('the account was not found.');
      startTrialIfEligible(db, userId);
      const ent = agentEntitlement(db, userRow);
      if (!ent.canUse) return fail('your Agents plan is not active right now, so a Page cannot be connected.');
      const userToken = await metaExchangeCode(code, oauthRedirectUri());
      const pages = await metaListUserPages(userToken);
      if (!pages.length) return fail('no Facebook Page was shared with the app. Make sure you select at least one Page during authorization.');
      let connected = 0;
      for (const p of pages) {
        // One connection per Page: refresh the existing one
        // instead of piling up duplicates on reconnect.
        const existing = listCredentials(db, userId).find((c) => {
          if (c.provider !== 'meta') return false;
          try { return getCredentialPayload(db, userId, c.id)?.pageId === p.pageId; } catch { return false; }
        });
        const fields = { accessToken: p.pageAccessToken, pageId: p.pageId, ...(p.igUserId ? { igUserId: p.igUserId } : {}) };
        if (existing) updateCredential(db, userId, existing.id, { label: p.name || existing.label, fields });
        else storeCredential(db, userId, 'meta', p.name || 'Facebook Page', fields);
        const cred = existing ?? listCredentials(db, userId).find((c) => {
          if (c.provider !== 'meta') return false;
          try { return getCredentialPayload(db, userId, c.id)?.pageId === p.pageId; } catch { return false; }
        });
        if (cred) registerSocialPage(db, userId, cred.id, p.pageId, p.igUserId, p.name);
        connected++;
      }
      return res.redirect(`${oauthBase()}/app?meta_connected=${connected}`);
    } catch (e) {
      if (e instanceof MetaError) return fail(e.message);
      throw e;
    }
  });

  /* ---------- Meta webhooks (Social Commerce Phase A) ----------
   * Public endpoints Meta calls. Honest gating: without
   * META_WEBHOOK_VERIFY_TOKEN / META_APP_SECRET in the server
   * environment they answer 503 — the integration is NOT active
   * until the owner creates the Meta app and configures these
   * (see SOCIAL_COMMERCE_AUDIT.md blockers). Signatures are
   * verified over the raw body; events are ingested idempotently
   * (dedupe by Meta message/comment id). */
  app.get('/api/webhooks/meta', (req, res) => {
    const verifyToken = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim();
    if (!verifyToken) return res.status(503).json({ error: 'Meta webhooks are not configured on this server yet.' });
    if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === verifyToken) {
      return res.status(200).type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
    }
    return res.status(403).json({ error: 'Verification failed.' });
  });
  app.post('/api/webhooks/meta', async (req: any, res) => {
    const appSecret = (process.env.META_APP_SECRET || '').trim();
    if (!appSecret) return res.status(503).json({ error: 'Meta webhooks are not configured on this server yet.' });
    const raw: Buffer = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    if (!verifyMetaSignature(raw, req.headers['x-hub-signature-256'], appSecret)) {
      return res.status(401).json({ error: 'Invalid signature.' });
    }
    try {
      // WhatsApp Business events share this endpoint + signature
      // (same Meta app): object 'whatsapp_business_account'.
      if (req.body?.object === 'whatsapp_business_account') {
        for (const ev of parseWhatsAppWebhook(req.body)) {
          const num = findWhatsAppNumber(db, ev.phoneNumberId);
          if (!num) continue; // a number we do not serve
          if (ev.kind === 'status') { updateMessageStatus(db, ev.mid, ev.status); continue; }
          if (!ev.from || !ev.mid) continue;
          const ing = ingestIncomingRouted(db, {
            userId: num.userId, credentialId: num.credentialId, channel: 'whatsapp',
            threadKey: ev.from, peerId: ev.from, peerName: ev.fromName,
            body: ev.text, externalId: ev.mid,
            atIso: ev.timestamp ? new Date(ev.timestamp).toISOString() : undefined,
          });
          if (ing.stored) {
            await processIncomingWhatsApp(db, num, ing.conversation, { text: ev.text, type: ev.type, mid: ev.mid });
          }
        }
        return res.status(200).json({ ok: true });
      }
      const events = parseMetaWebhook(req.body);
      for (const ev of events) {
        const page = findSocialPage(db, ev.targetId);
        if (!page) continue; // a Page we do not serve — accept and ignore
        if (ev.kind === 'message') {
          if (ev.isEcho) continue; // our own sends echo back — never store/answer them
          const ing = ingestIncoming(db, {
            page, channel: ev.channel, threadKey: ev.senderId, peerId: ev.senderId,
            body: ev.text, externalId: ev.mid,
            atIso: ev.timestamp ? new Date(ev.timestamp).toISOString() : undefined,
          });
          // Phase B: only a FRESHLY stored event can trigger a
          // reply — dedupe is what makes double replies impossible.
          if (ing.stored) {
            await processIncomingSocial(db, page, ing.conversation, { channel: ev.channel, text: ev.text });
          }
        } else {
          const ing = ingestIncoming(db, {
            page, channel: ev.channel, threadKey: ev.commentId, peerId: ev.fromId, peerName: ev.fromName,
            postId: ev.postId, body: ev.text, externalId: ev.commentId,
            atIso: ev.timestamp ? new Date(ev.timestamp).toISOString() : undefined,
          });
          if (ing.stored) {
            await processIncomingSocial(db, page, ing.conversation, { channel: ev.channel, text: ev.text, commentId: ev.commentId });
          }
        }
      }
    } catch { /* a malformed event must never break Meta's delivery retries */ }
    return res.status(200).json({ ok: true });
  });

  /* ---------- Agent social configuration (Phase B) ---------- */
  app.get('/api/me/agents/:id/social', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found.' });
    return res.json({ config: getSocialConfig(db, a.id) });
  });
  app.put('/api/me/agents/:id/social', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found.' });
    const b = (req.body ?? {}) as any;
    const credId = Number(b.credentialId);
    const cred = Number.isInteger(credId) && credId > 0
      ? listCredentials(db, u.id).find((c) => c.id === credId && (c.provider === 'meta' || c.provider === 'whatsapp'))
      : undefined;
    if (!cred) return res.status(400).json({ error: 'Choose one of your connected Facebook/Instagram or WhatsApp accounts.' });
    const config = setSocialConfig(db, a.id, {
      credentialId: cred.id,
      autoMessages: Boolean(b.autoMessages), autoComments: Boolean(b.autoComments),
      hideSpam: Boolean(b.hideSpam), handoverKeywords: String(b.handoverKeywords ?? ''),
      tone: (['friendly', 'formal', 'casual'].includes(b.tone) ? b.tone : 'friendly') as 'friendly' | 'formal' | 'casual',
      language: (['auto', 'bn', 'en'].includes(b.language) ? b.language : 'auto') as 'auto' | 'bn' | 'en',
    });
    // Make sure the account routes to this business for webhooks.
    const payload = (() => { try { return getCredentialPayload(db, u.id, cred.id); } catch { return null; } })();
    if (cred.provider === 'whatsapp') {
      if (payload?.phoneNumberId) registerWhatsAppNumber(db, u.id, cred.id, payload.phoneNumberId, payload.wabaId || null, payload.displayPhone || '', '');
    } else if (payload?.pageId) {
      registerSocialPage(db, u.id, cred.id, payload.pageId, payload.igUserId || null, '');
    }
    return res.json({ config });
  });
  app.delete('/api/me/agents/:id/social', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found.' });
    deleteSocialConfig(db, a.id);
    return res.json({ ok: true });
  });

  /* ---------- Business analytics (Product Delivery #1) ----------
   * Sales/revenue aggregated live from the owner's connected
   * stores + their own expense log → per-currency profit. */
  app.get('/api/business/analytics', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const daysRaw = Number(req.query.days);
    const days = [7, 30, 90].includes(daysRaw) ? daysRaw : 30;
    return res.json(await getBusinessAnalytics(db, u.id, days));
  });
  app.get('/api/business/expenses', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ expenses: listExpenses(db, u.id) });
  });
  app.post('/api/business/expenses', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const b = (req.body ?? {}) as any;
    const title = String(b.title ?? '').trim();
    const amount = Number(b.amount);
    if (!title) return res.status(400).json({ error: 'Give the expense a title.' });
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Amount must be a positive number.' });
    const spentAt = typeof b.spentAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.spentAt) ? b.spentAt : undefined;
    const expense = addExpense(db, u.id, { title, category: String(b.category ?? 'general'), amount, currency: String(b.currency ?? 'BDT'), spentAt });
    return res.status(201).json({ expense });
  });
  app.delete('/api/business/expenses/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    if (!deleteExpense(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Expense not found.' });
    return res.json({ ok: true });
  });

  /* ---------- WhatsApp Business (WhatsApp program) ----------
   * Connection (Phase B): manual token connect via the Vault
   * (works today) + the official Embedded Signup scaffold,
   * env-gated on the platform Meta app exactly like OAuth —
   * until META_APP_ID / META_APP_SECRET / META_WA_CONFIG_ID
   * exist, the routes say so honestly and nothing fakes a
   * connection. A successful test registers the number's
   * webhook routing. */
  async function withWhatsApp(res: any, u: any, credIdRaw: string, fn: (cred: WhatsAppCred, payload: Record<string, string>) => Promise<any>): Promise<any> {
    const credId = Number(credIdRaw);
    const meta = Number.isInteger(credId) && credId > 0
      ? listCredentials(db, u.id).find((c) => c.id === credId && c.provider === 'whatsapp')
      : undefined;
    if (!meta) return res.status(404).json({ error: 'WhatsApp connection not found.' });
    try {
      const payload = getCredentialPayload(db, u.id, meta.id);
      if (!payload?.accessToken || !payload?.phoneNumberId) return res.status(404).json({ error: 'WhatsApp connection not found.' });
      const out = await fn({ accessToken: payload.accessToken, phoneNumberId: payload.phoneNumberId }, payload);
      return res.json(out);
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: 'Secure credential storage is not configured on the server yet.' });
      if (e instanceof WhatsAppError) {
        const status = e.code === 'NOT_FOUND' ? 404 : 502;
        return res.status(status).json({ code: e.code, error: e.message });
      }
      throw e;
    }
  }
  const waEmbeddedConfigured = () => Boolean((process.env.META_APP_ID || '').trim() && (process.env.META_APP_SECRET || '').trim() && (process.env.META_WA_CONFIG_ID || '').trim());
  app.get('/api/whatsapp/embedded/status', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ configured: waEmbeddedConfigured(), appId: waEmbeddedConfigured() ? (process.env.META_APP_ID || '').trim() : null, configId: waEmbeddedConfigured() ? (process.env.META_WA_CONFIG_ID || '').trim() : null });
  });
  app.post('/api/whatsapp/embedded/exchange', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    if (!waEmbeddedConfigured()) return res.status(503).json({ error: 'WhatsApp Embedded Signup is not configured yet: the platform Meta app (META_APP_ID / META_APP_SECRET / META_WA_CONFIG_ID) has not been set up by the owner.', code: 'WA_EMBEDDED_NOT_CONFIGURED' });
    if (!vaultConfigured()) return res.status(503).json({ error: 'Secure credential storage is not configured on the server yet.' });
    const code = String((req.body as any)?.code ?? '');
    const wabaId = String((req.body as any)?.wabaId ?? '');
    if (!code || !wabaId) return res.status(400).json({ error: 'The signup did not return a code and WhatsApp Business Account ID.' });
    startTrialIfEligible(db, u.id);
    const ent = agentEntitlement(db, u);
    if (!ent.canUse) return res.status(403).json({ error: 'Your Onno Agents plan is not active right now, so a WhatsApp number cannot be connected.', code: 'AGENT_TRIAL_EXPIRED' });
    try {
      const token = await metaExchangeBusinessToken(code);
      const phones = await metaListWabaPhones(token, wabaId);
      if (!phones.length) return res.status(400).json({ error: 'No phone number was shared in the signup. Please complete the Embedded Signup flow including a phone number.' });
      let connected = 0;
      for (const p of phones) {
        const phoneNumberId = p.phoneNumberId;
        const existing = listCredentials(db, u.id).find((c) => {
          if (c.provider !== 'whatsapp') return false;
          try { return getCredentialPayload(db, u.id, c.id)?.phoneNumberId === phoneNumberId; } catch { return false; }
        });
        const fields = { accessToken: token, phoneNumberId, wabaId, displayPhone: p.displayPhone };
        if (existing) updateCredential(db, u.id, existing.id, { label: p.verifiedName || existing.label, fields });
        else storeCredential(db, u.id, 'whatsapp', p.verifiedName || 'WhatsApp Business', fields);
        const credRow = existing ?? listCredentials(db, u.id).find((c) => {
          if (c.provider !== 'whatsapp') return false;
          try { return getCredentialPayload(db, u.id, c.id)?.phoneNumberId === phoneNumberId; } catch { return false; }
        });
        if (credRow) registerWhatsAppNumber(db, u.id, credRow.id, phoneNumberId, wabaId, p.displayPhone, p.verifiedName);
        connected++;
      }
      return res.json({ connected });
    } catch (e) {
      if (e instanceof MetaError || e instanceof WhatsAppError) return res.status(502).json({ code: e.code, error: e.message });
      throw e;
    }
  });

  app.post('/api/whatsapp/:credId/test', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWhatsApp(res, u, req.params.credId, async (cred, payload) => {
      const info = await waTestConnection(cred);
      registerWhatsAppNumber(db, u.id, Number(req.params.credId), cred.phoneNumberId, payload.wabaId || null, info.displayPhone || payload.displayPhone || '', info.verifiedName);
      return { connection: info };
    });
  });
  app.get('/api/whatsapp/:credId/info', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWhatsApp(res, u, req.params.credId, async (cred) => ({ connection: await waGetPhoneInfo(cred) }));
  });
  app.get('/api/whatsapp/:credId/templates', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withWhatsApp(res, u, req.params.credId, async (cred, payload) => ({ templates: await waListTemplates(cred, payload.wabaId || '') }));
  });
  /* ---------- Steadfast Courier (Product Delivery #4) ----------
   * Balance + consignment status reads; consignment creation is
   * an owner-confirmed write (books a real pickup) — validated
   * in the connector, audit-logged here. */
  async function withSteadfast(res: any, u: any, credIdRaw: string, fn: (cred: SteadfastCred) => Promise<any>): Promise<any> {
    const credId = Number(credIdRaw);
    const meta = Number.isInteger(credId) && credId > 0
      ? listCredentials(db, u.id).find((c) => c.id === credId && c.provider === 'steadfast')
      : undefined;
    if (!meta) return res.status(404).json({ error: 'Steadfast connection not found.' });
    try {
      const payload = getCredentialPayload(db, u.id, meta.id);
      if (!payload) return res.status(404).json({ error: 'Steadfast connection not found.' });
      const out = await fn({ apiKey: payload.apiKey, secretKey: payload.secretKey });
      return res.json(out);
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: 'Secure credential storage is not configured on the server yet.' });
      if (e instanceof SteadfastError) {
        const status = e.code === 'NOT_FOUND' ? 404 : 502;
        return res.status(status).json({ code: e.code, error: e.message });
      }
      throw e;
    }
  }
  app.post('/api/courier/steadfast/:credId/test', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withSteadfast(res, u, req.params.credId, async (cred) => ({ balance: await steadfastTestConnection(cred) }));
  });
  app.get('/api/courier/steadfast/:credId/balance', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withSteadfast(res, u, req.params.credId, async (cred) => ({ balance: await steadfastGetBalance(cred) }));
  });
  app.post('/api/courier/steadfast/:credId/orders', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const b = (req.body ?? {}) as any;
    const input = {
      invoice: String(b.invoice ?? ''), recipientName: String(b.recipientName ?? ''),
      recipientPhone: String(b.recipientPhone ?? ''), recipientAddress: String(b.recipientAddress ?? ''),
      codAmount: Number(b.codAmount),
      note: typeof b.note === 'string' ? b.note : undefined,
      itemDescription: typeof b.itemDescription === 'string' ? b.itemDescription : undefined,
    };
    try { validateSteadfastOrder(input); } catch (e) { return res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid parcel.' }); }
    return withSteadfast(res, u, req.params.credId, async (cred) => {
      const consignment = await steadfastCreateOrder(cred, input);
      writeAudit(db, 'user', 'courier_consignment_created', { actorUserId: u.id, target: `credential:${req.params.credId}`, detail: { provider: 'steadfast', invoice: consignment.invoice, trackingCode: consignment.trackingCode } });
      return { consignment };
    });
  });
  app.get('/api/courier/steadfast/:credId/status', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const invoice = String(req.query.invoice ?? '');
    const cid = Number(req.query.cid ?? 0);
    const tracking = String(req.query.tracking ?? '');
    if (!invoice && !cid && !tracking) return res.status(400).json({ error: 'Provide an invoice, consignment id or tracking code.' });
    return withSteadfast(res, u, req.params.credId, async (cred) => ({
      consignment: invoice ? await steadfastStatusByInvoice(cred, invoice)
        : cid ? await steadfastStatusByCid(cred, cid)
        : await steadfastStatusByTracking(cred, tracking),
    }));
  });

  /* CRM view (Product Delivery #3): the owner's customers from
   * their stores + inbox contacts. Owner-only; agents never
   * receive this data (Stage 2 PII boundary unchanged). */
  app.get('/api/business/customers', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json(await getCrmView(db, u.id));
  });

  /* ---------- Unified Inbox (Phase C) ----------
   * The stored cross-channel inbox: Messenger + Instagram DMs +
   * FB/IG comments in one place, with human takeover. Human
   * replies go through the same Send/comment APIs the pipeline
   * uses, and replying by hand takes the conversation over
   * (mode=human) until the owner hands it back to the AI. */
  app.get('/api/inbox/conversations', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ conversations: listConversationsWithPreview(db, u.id) });
  });
  app.get('/api/inbox/conversations/:id/messages', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const conv = getSocialConversation(db, u.id, Number(req.params.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    const messages = listMessages(db, u.id, conv.id) ?? [];
    markConversationRead(db, u.id, conv.id);
    return res.json({ conversation: conv, messages });
  });
  app.post('/api/inbox/conversations/:id/follow-up', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const conv = getSocialConversation(db, u.id, Number(req.params.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    const followUp = Boolean((req.body as any)?.followUp);
    setConversationFollowUp(db, u.id, conv.id, followUp);
    return res.json({ ok: true, followUp });
  });
  app.post('/api/inbox/conversations/:id/mode', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const conv = getSocialConversation(db, u.id, Number(req.params.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    const mode = (req.body as any)?.mode;
    if (mode !== 'ai' && mode !== 'human') return res.status(400).json({ error: 'Mode must be "ai" or "human".' });
    setConversationMode(db, u.id, conv.id, mode);
    return res.json({ ok: true, mode });
  });
  app.post('/api/inbox/conversations/:id/reply', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const conv = getSocialConversation(db, u.id, Number(req.params.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    const text = String((req.body as any)?.text ?? '').trim();
    if (!text) return res.status(400).json({ error: 'Write the reply first.' });
    let payload: Record<string, string> | null;
    try { payload = getCredentialPayload(db, u.id, conv.credentialId); } catch { payload = null; }
    if (!payload) return res.status(503).json({ error: 'The connected account credentials could not be read.' });
    // WhatsApp: free-form replies live inside the 24-hour
    // customer-service window (Phase H). Outside it, only an
    // approved template may open the conversation.
    if (conv.channel === 'whatsapp') {
      if (conv.optedOut) return res.status(400).json({ error: 'This customer has opted out of WhatsApp messages. They can opt back in by messaging START.', code: 'OPTED_OUT' });
      const lastIn = conv.lastInboundAt ? Date.parse(conv.lastInboundAt) : 0;
      if (!lastIn || Date.now() - lastIn > 24 * 3600 * 1000) {
        return res.status(400).json({ error: 'The 24-hour WhatsApp service window has closed for this customer. Send an approved template message to reopen the conversation.', code: 'WINDOW_CLOSED' });
      }
      if (!payload.phoneNumberId) return res.status(503).json({ error: 'The WhatsApp connection is missing its phone number ID.' });
      try {
        const r = await waSendText({ accessToken: payload.accessToken, phoneNumberId: payload.phoneNumberId }, conv.peerId, text);
        recordOutgoing(db, conv.id, 'human', text, r.messageId);
        setConversationMode(db, u.id, conv.id, 'human');
        return res.json({ ok: true });
      } catch (e) {
        if (e instanceof WhatsAppError) return res.status(502).json({ code: e.code, error: e.message });
        throw e;
      }
    }
    const cred: MetaCred = { accessToken: payload.accessToken, pageId: payload.pageId || undefined, igUserId: payload.igUserId || undefined };
    try {
      let externalId: string | null = null;
      if (conv.channel === 'fb_comment' || conv.channel === 'ig_comment') {
        const r = await metaReplyToComment(cred, conv.threadKey, text);
        externalId = r.id;
      } else {
        const r = await metaSendMessage(cred, conv.peerId, text);
        externalId = r.messageId;
      }
      recordOutgoing(db, conv.id, 'human', text, externalId);
      setConversationMode(db, u.id, conv.id, 'human'); // a hand-written reply takes over
      return res.json({ ok: true });
    } catch (e) {
      if (e instanceof MetaError) return res.status(502).json({ code: e.code, error: e.message });
      throw e;
    }
  });
  /* WhatsApp template send (Phase H): the ONLY way to message
   * a customer outside the 24h window or after it closed —
   * an APPROVED template, and never to an opted-out customer. */
  app.post('/api/inbox/conversations/:id/template', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const conv = getSocialConversation(db, u.id, Number(req.params.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    if (conv.channel !== 'whatsapp') return res.status(400).json({ error: 'Template messages are a WhatsApp feature.' });
    if (conv.optedOut) return res.status(400).json({ error: 'This customer has opted out of WhatsApp messages.', code: 'OPTED_OUT' });
    const name = String((req.body as any)?.name ?? '').trim();
    const language = String((req.body as any)?.language ?? 'en_US').trim() || 'en_US';
    if (!name) return res.status(400).json({ error: 'Choose a template.' });
    let payload: Record<string, string> | null;
    try { payload = getCredentialPayload(db, u.id, conv.credentialId); } catch { payload = null; }
    if (!payload?.phoneNumberId) return res.status(503).json({ error: 'The WhatsApp connection could not be read.' });
    try {
      const r = await waSendTemplate({ accessToken: payload.accessToken, phoneNumberId: payload.phoneNumberId }, conv.peerId, name, language);
      recordOutgoing(db, conv.id, 'human', `[Template: ${name}]`, r.messageId);
      writeAudit(db, 'user', 'whatsapp_template_sent', { actorUserId: u.id, target: `conversation:${conv.id}`, detail: { template: name, language } });
      return res.json({ ok: true });
    } catch (e) {
      if (e instanceof WhatsAppError) return res.status(502).json({ code: e.code, error: e.message });
      throw e;
    }
  });

  /* ---------- Meta connector (Agents Stage 2, step 6) ----------
   * Facebook Page + Instagram for the credential's owner, through
   * the vault. Reads: page profile/posts/conversations, IG
   * profile/media. Writes (publish post, conversation reply) are
   * owner-initiated and confirmed in the UI; agents get read-only
   * public-content lookups via the social_lookup tool. */
  async function withMeta(res: any, u: any, credIdRaw: string, fn: (cred: MetaCred) => Promise<any>): Promise<any> {
    const credId = Number(credIdRaw);
    const meta = Number.isInteger(credId) && credId > 0
      ? listCredentials(db, u.id).find((c) => c.id === credId && c.provider === 'meta')
      : undefined;
    if (!meta) return res.status(404).json({ error: 'Meta connection not found.' });
    try {
      const payload = getCredentialPayload(db, u.id, meta.id);
      if (!payload) return res.status(404).json({ error: 'Meta connection not found.' });
      const out = await fn({ accessToken: payload.accessToken, pageId: payload.pageId || undefined, igUserId: payload.igUserId || undefined });
      return res.json(out);
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: 'Secure credential storage is not configured on the server yet.' });
      if (e instanceof MetaError) {
        const status = e.code === 'NOT_CONFIGURED' ? 400 : e.code === 'NOT_FOUND' ? 404 : 502;
        return res.status(status).json({ code: e.code, error: e.message });
      }
      throw e;
    }
  }
  app.get('/api/stores/meta', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ connections: listCredentials(db, u.id).filter((c) => c.provider === 'meta') });
  });
  app.post('/api/stores/meta/:credId/test', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withMeta(res, u, req.params.credId, async (cred) => {
      const connection = await metaTestConnection(cred);
      // A working connection registers its Page in the webhook
      // routing map, so incoming Meta events find their business.
      if (cred.pageId) {
        registerSocialPage(db, u.id, Number(req.params.credId), cred.pageId, cred.igUserId ?? null, connection.page?.name ?? '');
      }
      return { connection };
    });
  });
  app.get('/api/stores/meta/:credId/page', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withMeta(res, u, req.params.credId, async (cred) => ({ page: await metaGetPage(cred) }));
  });
  app.get('/api/stores/meta/:credId/page/posts', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withMeta(res, u, req.params.credId, async (cred) => ({ posts: await metaListPosts(cred) }));
  });
  /** Approved write: the owner publishes a Page post (confirmed in the UI). */
  app.post('/api/stores/meta/:credId/page/posts', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    if (!String(req.body?.message ?? '').trim()) return res.status(400).json({ error: 'Write the post text first.' });
    return withMeta(res, u, req.params.credId, async (cred) => ({ post: await metaPublishPost(cred, String(req.body?.message ?? '')) }));
  });
  app.get('/api/stores/meta/:credId/page/conversations', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withMeta(res, u, req.params.credId, async (cred) => ({ conversations: await metaListConversations(cred) }));
  });
  /** Approved write: the owner replies in one Page conversation (confirmed per message in the UI). */
  app.post('/api/stores/meta/:credId/page/conversations/:cid/reply', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    if (!String(req.body?.message ?? '').trim()) return res.status(400).json({ error: 'Write the reply first.' });
    return withMeta(res, u, req.params.credId, async (cred) => metaReplyToConversation(cred, String(req.params.cid), String(req.body?.message ?? '')));
  });
  app.get('/api/stores/meta/:credId/instagram', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withMeta(res, u, req.params.credId, async (cred) => ({ instagram: await metaGetInstagram(cred) }));
  });
  app.get('/api/stores/meta/:credId/instagram/media', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withMeta(res, u, req.params.credId, async (cred) => ({ media: await metaListIgMedia(cred) }));
  });

  /* ---------- Shopify connector (Agents Stage 2, step 7) ----------
   * Approval-gated by Shopify's own model: a store owner's
   * custom-app token serves THEIR store; no public-app review or
   * OAuth is built or claimed. Reads + the single owner-confirmed
   * write (order tags/note), through the vault; the stores quota
   * already gates connecting (see the vault route). */
  async function withShopify(res: any, u: any, credIdRaw: string, fn: (cred: ShopifyCred) => Promise<any>): Promise<any> {
    const credId = Number(credIdRaw);
    const meta = Number.isInteger(credId) && credId > 0
      ? listCredentials(db, u.id).find((c) => c.id === credId && c.provider === 'shopify')
      : undefined;
    if (!meta) return res.status(404).json({ error: 'Shopify connection not found.' });
    try {
      const payload = getCredentialPayload(db, u.id, meta.id);
      if (!payload) return res.status(404).json({ error: 'Shopify connection not found.' });
      const out = await fn({ shopDomain: payload.shopDomain, accessToken: payload.accessToken });
      return res.json(out);
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: 'Secure credential storage is not configured on the server yet.' });
      if (e instanceof ShopifyError) {
        const status = e.code === 'NOT_FOUND' ? 404 : 502;
        return res.status(status).json({ code: e.code, error: e.message });
      }
      throw e;
    }
  }
  app.get('/api/stores/shopify', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ connections: listCredentials(db, u.id).filter((c) => c.provider === 'shopify') });
  });
  app.post('/api/stores/shopify/:credId/test', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withShopify(res, u, req.params.credId, async (cred) => shopifyTestConnection(cred));
  });
  app.get('/api/stores/shopify/:credId/products', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withShopify(res, u, req.params.credId, (cred) => shopifyListProducts(cred, { search: String(req.query.search ?? '') || undefined }));
  });
  app.get('/api/stores/shopify/:credId/products/:productId', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withShopify(res, u, req.params.credId, async (cred) => ({ product: await shopifyGetProduct(cred, Number(req.params.productId)) }));
  });
  app.get('/api/stores/shopify/:credId/orders', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withShopify(res, u, req.params.credId, (cred) => shopifyListOrders(cred, { status: String(req.query.status ?? '') || undefined }));
  });
  app.get('/api/stores/shopify/:credId/orders/:orderId', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withShopify(res, u, req.params.credId, async (cred) => ({ order: await shopifyGetOrder(cred, Number(req.params.orderId)) }));
  });
  /** The approved write: the store owner updates an order's tags/note (confirmed in the UI). */
  app.put('/api/stores/shopify/:credId/orders/:orderId/details', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const patch: { tags?: string; note?: string } = {};
    if (typeof req.body?.tags === 'string') patch.tags = req.body.tags;
    if (typeof req.body?.note === 'string') patch.note = req.body.note;
    if (patch.tags === undefined && patch.note === undefined) return res.status(400).json({ error: 'Provide tags or a note to update.' });
    return withShopify(res, u, req.params.credId, async (cred) => ({ order: await shopifyUpdateOrderDetails(cred, Number(req.params.orderId), patch) }));
  });
  /* Promotions (Product Delivery #2): Shopify discounts are a
   * price rule + code, created as one owner-confirmed write. */
  app.get('/api/stores/shopify/:credId/discounts', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withShopify(res, u, req.params.credId, (cred) => shopifyListPriceRules(cred));
  });
  app.post('/api/stores/shopify/:credId/discounts', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    const b = (req.body ?? {}) as any;
    const input = {
      code: String(b.code ?? ''),
      valueType: (b.valueType === 'fixed_amount' ? 'fixed_amount' : 'percentage') as 'percentage' | 'fixed_amount',
      value: Number(b.value),
      endsAt: typeof b.endsAt === 'string' && b.endsAt ? b.endsAt : undefined,
    };
    try { validateShopifyDiscount(input); } catch (e) { return res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid discount.' }); }
    return withShopify(res, u, req.params.credId, async (cred) => {
      const created = await shopifyCreateDiscount(cred, input);
      writeAudit(db, 'user', 'store_discount_created', { actorUserId: u.id, target: `credential:${req.params.credId}`, detail: { provider: 'shopify', code: created.code } });
      return created;
    });
  });

  /* ---------- TikTok connector (Agents Stage 2, step 8) ----------
   * Approval-gated by TikTok's model: tokens exist only via
   * Login Kit OAuth through a TikTok developer app; posting and
   * TikTok Shop need TikTok's own audit/partner approval — not
   * built, never claimed. Read-only Display API (profile +
   * videos) through the vault. */
  async function withTikTok(res: any, u: any, credIdRaw: string, fn: (cred: TikTokCred) => Promise<any>): Promise<any> {
    const credId = Number(credIdRaw);
    const meta = Number.isInteger(credId) && credId > 0
      ? listCredentials(db, u.id).find((c) => c.id === credId && c.provider === 'tiktok')
      : undefined;
    if (!meta) return res.status(404).json({ error: 'TikTok connection not found.' });
    try {
      const payload = getCredentialPayload(db, u.id, meta.id);
      if (!payload) return res.status(404).json({ error: 'TikTok connection not found.' });
      const out = await fn({ accessToken: payload.accessToken, refreshToken: payload.refreshToken || undefined, openId: payload.openId || undefined });
      return res.json(out);
    } catch (e) {
      if (e instanceof VaultNotConfiguredError) return res.status(503).json({ code: e.code, error: 'Secure credential storage is not configured on the server yet.' });
      if (e instanceof TikTokError) {
        const status = e.code === 'NOT_FOUND' ? 404 : 502;
        return res.status(status).json({ code: e.code, error: e.message });
      }
      throw e;
    }
  }
  app.get('/api/stores/tiktok', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return res.json({ connections: listCredentials(db, u.id).filter((c) => c.provider === 'tiktok') });
  });
  app.post('/api/stores/tiktok/:credId/test', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withTikTok(res, u, req.params.credId, async (cred) => tiktokTestConnection(cred));
  });
  app.get('/api/stores/tiktok/:credId/profile', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withTikTok(res, u, req.params.credId, async (cred) => ({ profile: await tiktokGetProfile(cred) }));
  });
  app.get('/api/stores/tiktok/:credId/videos', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    return withTikTok(res, u, req.params.credId, (cred) => tiktokListVideos(cred));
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
    if (!authRateOk(req, res)) return;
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
    return res.json(withAccount((u.telegram_id != null ? getUser(db, u.telegram_id) : undefined) ?? u));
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

  app.get('/api/agents/plans', (_req, res) => {
    return res.json({
      paymentsEnabled: false,
      plans: listAgentPlans(db).map((p) => ({
        id: p.id, name: p.name,
        priceMonthlyPaisa: p.priceMonthlyPaisa, priceYearlyPaisa: p.priceYearlyPaisa,
        quotas: p.quotas, features: p.features, active: p.active,
      })),
    });
  });

  app.get('/api/agents/subscription', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json(agentBillingStatus(db, u));
  });

  app.get('/api/agents/orders', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ orders: listAgentOrders(db, u.id) });
  });

  app.get('/api/agents/:id', (req, res) => {
    const a = getAgent(db, Number(req.params.id));
    const u = anyUser(req);
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u?.id ?? null)) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: publicAgent(a), aiConfigured: aiConfigured() });
  });

  /** The signed-in user's OWN agents (private + any public ones they made). */
  app.get('/api/me/agents', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ agents: listAgentsByOwner(db, u.id).map(ownerAgent), aiConfigured: aiConfigured() });
  });

  /** Agent Builder templates — prefilled forms, not agents. */
  app.get('/api/agent-templates', (_req, res) => res.json({
    templates: AGENT_TEMPLATES.map((t) => ({
      ...t,
      tiers: {
        starter: { ...TIER_META.starter, tools: [] as string[] },
        professional: { ...TIER_META.professional, tools: TEMPLATE_TIERS[t.id]?.professional.tools ?? [] },
        expert: { ...TIER_META.expert, tools: TEMPLATE_TIERS[t.id]?.expert.tools ?? [] },
      },
    })),
    tierMeta: TIER_META,
  }));
  app.get('/api/tools', (req, res) => {
    if (!anyUser(req)) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ tools: TOOL_CATALOG });
  });

  function validAgentBody(body: any): { error: string } | { input: AgentInput } {
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const systemPrompt = typeof body?.systemPrompt === 'string' ? body.systemPrompt.trim() : '';
    if (!name || name.length > 80) return { error: 'Agent name is required (max 80 characters).' };
    if (!systemPrompt || systemPrompt.length > 8000) return { error: 'Instructions (system prompt) are required (max 8000 characters).' };
    const icon = typeof body?.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 8) : '🤖';
    const category = typeof body?.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 40) : 'General';
    const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 500) : '';
    const model = typeof body?.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 60) : null;
    const tier = (['starter', 'professional', 'expert'].includes(body?.tier) ? body.tier : 'starter') as AgentTier;
    const tools = validTools(body?.tools);
    return { input: { name, icon, category, description, systemPrompt, model, tier, tools } };
  }

  /** The create gate shared by agent creation AND duplication
   *  (Stage 2 step 3): first creation activates the one-time trial;
   *  plan agent limits apply; MAX_USER_AGENTS is the absolute
   *  ceiling. Returns the rejection to send, or null when allowed. */
  function agentCreateGate(u: User): { status: number; body: { error: string; code: string } } | null {
    startTrialIfEligible(db, u.id);
    const ent = agentEntitlement(db, u);
    if (!ent.canUse) {
      return { status: 403, body: { error: 'Your Onno Agents free trial has ended. Subscribe to a plan to create new agents — your existing agents and data are safe.', code: 'AGENT_TRIAL_EXPIRED' } };
    }
    const planAgentLimit = Math.min(ent.plan?.quotas.agents ?? 0, MAX_USER_AGENTS);
    if (countAgentsByOwner(db, u.id) >= planAgentLimit) {
      return { status: 403, body: { error: `Your current plan allows up to ${planAgentLimit} agents.`, code: 'AGENT_LIMIT' } };
    }
    return null;
  }

  /** Model Picker validation for the user builder (Stage 2 step 3):
   *  a user-picked model must be one the registry currently offers
   *  as selectable — the same rule the chat model picker enforces.
   *  (The Owner Dashboard keeps its free-text field by design.)
   *  Sends the 400 itself and returns false when rejected. */
  async function builderModelOk(res: express.Response, model: string | null | undefined): Promise<boolean> {
    if (!model) return true;
    const { eligible } = await eligibleModels();
    if (eligible.some((m) => m.id === model)) return true;
    res.status(400).json({ error: 'This model is not available. Please choose one from the list.', code: 'MODEL_NOT_AVAILABLE' });
    return false;
  }

  /** Builder: create a private agent (Phase 3). Born private; public needs Owner approval. */
  app.post('/api/me/agents', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    // Phase 6: creating from a template + tier composes the prompt and
    // tools SERVER-side (the client picks; the server is authoritative).
    if (typeof req.body?.templateId === 'string') {
      const t = AGENT_TEMPLATES.find((x) => x.id === req.body.templateId);
      if (!t) return res.status(400).json({ error: 'Unknown template.' });
      const tier = (['starter', 'professional', 'expert'].includes(req.body?.tier) ? req.body.tier : 'starter') as AgentTier;
      const composed = templateAtTier(t, tier);
      req.body = {
        ...req.body,
        name: typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name : t.name,
        icon: t.icon, category: t.category, description: t.description,
        systemPrompt: composed.systemPrompt, tier, tools: composed.tools,
      };
    }
    const v = validAgentBody(req.body);
    if ('error' in v) return res.status(400).json({ error: v.error });
    if (!(await builderModelOk(res, v.input.model))) return;
    // Agents billing (2026-12-02): creating your first agent ACTIVATES
    // the one-time 30-day free trial. Plan agent limits then apply
    // (MAX_USER_AGENTS stays as an absolute safety ceiling).
    const gate = agentCreateGate(u);
    if (gate) return res.status(gate.status).json(gate.body);
    return res.status(201).json({ agent: ownerAgent(createUserAgent(db, u.id, v.input)) });
  });

  /** Builder: edit my own agent. Editing a PUBLIC agent returns it to pending
   *  approval (it leaves the catalog until the Owner re-approves) — the public
   *  can never be silently swapped. */
  app.put('/api/me/agents/:id', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found' });
    const v = validAgentBody(req.body);
    if ('error' in v) return res.status(400).json({ error: v.error });
    if (!(await builderModelOk(res, v.input.model))) return;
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

  /** Builder: duplicate an agent (Stage 2 step 3). Any agent the
   *  user may access (their own, or a public approved one — incl.
   *  official agents, as a starting point) becomes a NEW private
   *  agent owned by them. Creation gates apply exactly as for a
   *  fresh agent: a duplicate is a new agent. */
  app.post('/api/me/agents/:id/duplicate', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const gate = agentCreateGate(u);
    if (gate) return res.status(gate.status).json(gate.body);
    return res.status(201).json({ agent: ownerAgent(duplicateAgent(db, a, u.id)) });
  });

  /** Per-Agent Knowledge Base (Stage 2 step 3): the agent owner's
   *  attached documents + their full KB list to pick from. */
  app.get('/api/me/agents/:id/kb', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found' });
    const pub = (d: { id: number; file_id: number; title: string; chunk_count: number; created_at: string }) =>
      ({ id: d.id, fileId: d.file_id, title: d.title, chunks: d.chunk_count, createdAt: d.created_at });
    return res.json({ attached: listAgentKbDocuments(db, a.id).map(pub), available: listKbDocuments(db, u.id).map(pub) });
  });

  /** Replace an agent's attached KB documents (owner only; ids are
   *  validated against the owner's own KB inside setAgentKbDocs —
   *  foreign ids are dropped, never linked). Plan limit (Stage 2
   *  step 4): the Agents plan's kb_docs quota counts the documents
   *  attached across ALL of the user's agents; attaching is an
   *  Agents action, so an expired trial blocks it like creation. */
  app.put('/api/me/agents/:id/kb', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || a.owner_user_id !== u.id) return res.status(404).json({ error: 'Agent not found' });
    const ids = Array.isArray(req.body?.documentIds) ? req.body.documentIds.map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n)) : [];
    startTrialIfEligible(db, u.id);
    const ent = agentEntitlement(db, u);
    if (!ent.canUse) {
      return res.status(403).json({ error: 'Your Onno Agents free trial has ended. Subscribe to a plan to change agent knowledge bases — your existing agents and data are safe.', code: 'AGENT_TRIAL_EXPIRED' });
    }
    if (ent.state !== 'owner') {
      const quota = ent.plan?.quotas.kb_docs ?? 0;
      const ownedIds = new Set(listKbDocuments(db, u.id).map((d) => d.id));
      const validNew = new Set(ids.filter((id: number) => ownedIds.has(id)));
      const totalAfter = agentKbDocsUsed(db, u.id) - listAgentKbDocIds(db, a.id).length + validNew.size;
      if (totalAfter > quota) {
        return res.status(403).json({ error: `Your current plan allows ${quota} knowledge-base documents across your agents.`, code: 'AGENT_KB_LIMIT' });
      }
    }
    const linked = setAgentKbDocs(db, a.id, u.id, ids);
    return res.json({ attachedIds: linked });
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
      recordDirect(db, {
        userId: null, taskType: 'owner_test', status: 'ok', provider: r.provider, model: r.model,
        promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null,
        attempts: toAttemptRecords(r.attempts, r.usage),
      });
      return res.json({ ok: true, configured: true, provider: r.provider, model: r.model, keys: geminiKeyCount(), latencyMs: Date.now() - started, attempts: r.attempts, reply: r.text.slice(0, 120) });
    } catch (e: any) {
      const ae = e instanceof AiError ? e : null;
      recordDirect(db, {
        userId: null, taskType: 'owner_test', status: 'error', provider: ae?.provider ?? 'gemini',
        attempts: toAttemptRecords(ae?.attempts ?? []),
      });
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
      providers: describeProviders(db),
      models: describeModels(db),
      effectiveDefault: resolveModel(db),
    });
  });
  app.put('/api/owner/ai-models/:id', ownerOnly, (req, res) => {
    const m = getModel(req.params.id);
    if (!m) return res.status(404).json({ error: 'Unknown model' });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled (boolean) is required' });
    setAiModelEnabled(db, m.id, req.body.enabled);
    writeAudit(db, 'owner', 'ai_model.toggle', { target: m.id, detail: { enabled: req.body.enabled } });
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
    writeAudit(db, 'owner', 'ai_model.default', { detail: { modelId } });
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
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const conversationId = ensureActiveConversation(db, u.id, a.id);
    const messages = listConversationMessages(db, u.id, a.id, conversationId, 100).reverse()
      .map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.created_at, fileId: m.file_id ?? null, fileKind: m.file_id ? (db.prepare('SELECT kind FROM files WHERE id = ?').get(m.file_id) as { kind: string } | undefined)?.kind ?? null : null }));
    return res.json({ messages, conversationId, messageCount: countAgentMessages(db, u.id, a.id), aiConfigured: aiConfigured() });
  });

  /* ---- chat conversations (sessions) — every route is scoped to the
   * signed-in user AND this agent; a conversation id from another user
   * or another agent simply does not exist here (404). ---- */
  app.get('/api/agents/:id/conversations', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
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
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    ensureActiveConversation(db, u.id, a.id); // backfill legacy history first, so it is preserved untouched
    const c = createConversation(db, u.id, a.id);
    return res.status(201).json({ conversation: { id: c.id, createdAt: c.created_at, updatedAt: c.updated_at, messageCount: 0, preview: null } });
  });

  app.get('/api/agents/:id/conversations/:cid/messages', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const c = getConversation(db, u.id, a.id, Number(req.params.cid));
    if (!c) return res.status(404).json({ error: 'Conversation not found' });
    const messages = listConversationMessages(db, u.id, a.id, c.id, 100).reverse()
      .map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.created_at, fileId: m.file_id ?? null, fileKind: m.file_id ? (db.prepare('SELECT kind FROM files WHERE id = ?').get(m.file_id) as { kind: string } | undefined)?.kind ?? null : null }));
    return res.json({ messages, conversationId: c.id, aiConfigured: aiConfigured() });
  });

  app.delete('/api/agents/:id/conversations/:cid/messages-from/:mid', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    const c = getConversation(db, u.id, a.id, Number(req.params.cid));
    if (!c) return res.status(404).json({ error: 'Conversation not found' });
    const removed = deleteMessagesFrom(db, u.id, c.id, Number(req.params.mid));
    if (!removed) return res.status(404).json({ error: 'Message not found' });
    return res.json({ ok: true, removed });
  });

  app.delete('/api/agents/:id/conversations/:cid', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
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
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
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
    if (!chatRateOk(req, res, u.id)) return;
    // Agents billing: chatting with an agent is an activation point
    // (first use starts the 30-day trial) and one metered execution.
    // The check-and-count is atomic; a failed AI call refunds it.
    startTrialIfEligible(db, u.id);
    const execGate = consumeAgentExecution(db, u);
    if (!execGate.ok) {
      if (execGate.reason === 'limit') {
        return res.status(429).json({ error: `You have used all ${execGate.limit} agent executions for this month on your current plan.`, code: 'AGENT_USAGE_LIMIT' });
      }
      return res.status(403).json({ error: 'Your Onno Agents free trial has ended. Subscribe to a plan to keep using agents — your agents and data are safe.', code: 'AGENT_TRIAL_EXPIRED' });
    }
    // Phase 1: every agent chat is a usage-ledger request too (admission →
    // generation → single finalizer). The client may supply a
    // clientMessageId for send-level idempotency; without one the server
    // mints a unique id (the send is still recorded exactly once).
    const clientMessageId = typeof req.body?.clientMessageId === 'string' && CLIENT_MSG_ID_RE.test(req.body.clientMessageId)
      ? req.body.clientMessageId
      : `srv-${randomUUID()}`;
    const agentRoute = routeRequest(db, { requestedModel: a.model ?? null, taskType: 'chat' });
    const admission = admit(db, {
      userId: u.id, agentId: a.id, conversationId, clientMessageId,
      taskType: 'chat', enforceQuota: false,
      routeMode: agentRoute.mode, routingReason: agentRoute.reason === 'user_selected' ? 'agent_selected' : agentRoute.reason,
    });
    if (admission.kind === 'in_progress') {
      releaseAgentExecution(db, u.id);
      return res.status(409).json({ error: 'That message is still being answered. Please wait a moment.', code: 'REQUEST_IN_PROGRESS' });
    }
    if (admission.kind === 'stored') {
      const pair = getStoredPair(db, conversationId, clientMessageId);
      if (pair) {
        releaseAgentExecution(db, u.id); // a deduplicated replay is not a new execution
        return res.json({ reply: pair.reply, messageId: pair.assistantMessageId, conversationId, messageCount: countAgentMessages(db, u.id, a.id), deduplicated: true });
      }
    }
    if (admission.kind !== 'generate') return res.status(500).json({ error: 'Server error' });
    const requestId = admission.requestId;
    // Phase 6: chat memory depth follows the agent's tier.
    const histLimit = TIER_META[(a.tier ?? 'starter') as AgentTier]?.historyLimit ?? 20;
    const history = listConversationMessages(db, u.id, a.id, conversationId, histLimit).reverse()
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
    const attached = Number.isInteger(req.body?.fileId) ? resolveChatAttachment(u.id, Number(req.body.fileId), message) : null;
    const agentTools = validTools((() => { try { return JSON.parse(a.tools_json ?? '[]'); } catch { return []; } })());
    // Per-Agent KB (Stage 2 step 3): documents attached to THIS
    // agent scope both the prompt augmentation and the kb_search
    // tool. The knowledge belongs to the agent's owner (attached
    // deliberately in the builder), so retrieval runs under the
    // owner's id — a published agent answers from its documents
    // for every chatter, like its system prompt does. The
    // chatter's own KB is never read into someone else's agent.
    const agentKbDocIds = a.owner_user_id != null ? listAgentKbDocIds(db, a.id) : [];
    const agentKb = agentKbDocIds.length ? { docIds: agentKbDocIds, ownerId: a.owner_user_id! } : undefined;
    let result: Awaited<ReturnType<typeof engineComplete>>;
    try {
      const agentAug = augmentChatPrompt(u.id, a.system_prompt + languageRule(db, u.id), message, agentKb);
      const fullPrompt = agentAug.systemPrompt + toolInstruction(agentTools);
      result = await engineComplete(db, {
        systemPrompt: fullPrompt, history,
        message: attached?.modelMessage ?? message, attachments: attached?.attachments,
        agentModel: agentRoute.model,
      });
      // Phase 6 Tool Runtime: if the model requested one of the agent's
      // granted tools, execute it for real, log the run, and let the
      // model answer with the actual result (one tool round per send).
      const call = agentTools.length ? extractToolCall(result.text) : null;
      if (call && agentTools.includes(call.tool)) {
        const toolResult = await runTool(db, call.tool, call.args, { userId: u.id, kbDocIds: agentKb?.docIds, kbUserId: agentKb?.ownerId, storeOwnerId: a.owner_user_id ?? undefined });
        logToolRun(db, a.id, u.id, call.tool, call.args, toolResult);
        const second = await engineComplete(db, {
          systemPrompt: fullPrompt, history,
          message: `${attached?.modelMessage ?? message}\n\n[Tool result — ${call.tool}]\n${toolResult.text}\n\nNow answer the user using this tool result. Do not output another tool call.`,
          agentModel: agentRoute.model,
        });
        result = { ...second, attempts: [...(result.attempts ?? []), ...(second.attempts ?? [])] };
      }
    } catch (e) {
      releaseAgentExecution(db, u.id); // provider failure never eats the customer's quota
      const ae = e instanceof AiError ? e : null;
      finalize(db, requestId, 'error', {
        provider: ae?.provider, attempts: toAttemptRecords(ae?.attempts ?? []),
      });
      console.error('[agents] provider error:', e instanceof Error ? e.message : e);
      // Temporary capacity/quota exhaustion gets an honest, retryable answer
      // (and, like every failure, nothing was stored or charged).
      if (e instanceof AiError && e.temporary) {
        return res.status(503).json({ error: 'The AI service is temporarily busy. Please try again in a moment.', code: 'AI_TEMPORARILY_UNAVAILABLE' });
      }
      return res.status(502).json({ error: 'The AI service could not answer just now. Please try again.' });
    }
    const fin = finalize(db, requestId, 'ok', {
      provider: result.provider, model: result.model,
      promptTokens: result.usage?.promptTokens ?? null, completionTokens: result.usage?.completionTokens ?? null,
      attempts: toAttemptRecords(result.attempts, result.usage),
      pair: {
        userId: u.id, agentId: a.id, conversationId,
        userContent: message, assistantContent: result.text, clientMessageId,
        userTokenCount: estimateTokens(message), assistantTokenCount: result.usage?.completionTokens ?? estimateTokens(result.text),
        fileId: attached?.fileId ?? null,
      },
    });
    return res.json({ reply: result.text, messageId: fin.assistantMessageId, conversationId, messageCount: countAgentMessages(db, u.id, a.id) });
  });

  app.delete('/api/agents/:id/messages', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a) || !canAccessAgent(a, u.id)) return res.status(404).json({ error: 'Agent not found' });
    clearAgentMessages(db, u.id, a.id);
    return res.json({ ok: true });
  });

  /* ================= Phase 1: Onno Chat (general AI) =================
   * A first-class general chat on the EXISTING conversation architecture:
   * the reserved system agent (slug 'onno') + agent_conversations /
   * agent_messages. Every send runs the full Phase 1 pipeline: rate
   * limits → atomic admission (idempotency + quota) → budgeted context
   * (with summarization) → streaming or JSON generation → the single
   * finalizer persists the answer pair + usage atomically. */
  app.get('/api/models', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const { eligible } = await eligibleModels();
    return res.json({
      models: eligible.map((m) => ({ id: m.id, displayName: m.displayName, provider: m.provider, isDefault: m.isDefault })),
      effectiveModel: resolveModel(db),
      aiConfigured: engineConfigured(),
    });
  });

  app.get('/api/me/usage', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ usage: getUsageSummary(db, u.id), credits: { balance: getCreditBalance(db, u.id) } });
  });

  /* ================= Phase 3: files + multimodal ======================
   * User files (images for vision, documents for context, audio) live on
   * disk under uploads/userfiles with a `files` row as the record.
   * Extraction is real (unpdf / UTF-8) or honestly absent. */
  /** Phase 4: append the user's saved memories (when Memory is on) and
   *  Knowledge Base excerpts (when KB chat is on) to a chat system prompt.
   *  Returns the KB hits used so the reply can cite real sources. */
  function augmentChatPrompt(userId: number, basePrompt: string, message: string, agentKb?: { docIds: number[]; ownerId: number }): { systemPrompt: string; kbHits: KbHit[] } {
    let systemPrompt = basePrompt;
    let kbHits: KbHit[] = [];
    try {
      const st = getSettings(db, userId);
      if (st.memoryEnabled) systemPrompt += memoryContextBlock(db, userId);
      if (agentKb && agentKb.docIds.length) {
        // Per-Agent KB (Stage 2 step 3): an agent WITH documents
        // attached reads ONLY those — its own knowledge base, not
        // gated by the chatter's general KB-in-chat toggle, and the
        // general KB is not mixed in. The chunks are looked up
        // under the AGENT OWNER's id: the knowledge belongs to the
        // agent, so a published agent answers from it for everyone,
        // exactly like its system prompt already does.
        kbHits = retrieveKbScoped(db, agentKb.ownerId, agentKb.docIds, message, 4);
        systemPrompt += kbContextBlock(kbHits);
      } else if (st.kbChatEnabled) {
        kbHits = retrieveKb(db, userId, message, 4);
        systemPrompt += kbContextBlock(kbHits);
      }
    } catch { /* augmentation must never break a chat send */ }
    return { systemPrompt, kbHits };
  }

  const publicFile = (f: ReturnType<typeof createFile>) => ({
    id: f.id, kind: f.kind, name: f.original_name, mime: f.mime, size: f.size,
    hasText: !!f.extracted_text, createdAt: f.created_at, url: `/api/files/${f.id}`,
  });
  const fileDiskPath = (storageName: string) => join(resolve(config.uploadsDir), 'userfiles', storageName);
  const fileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

  app.post('/api/files', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    fileUpload.single('file')(req, res, async (err: unknown) => {
      if (err) return res.status(400).json({ error: 'Upload failed (max 10 MB).' });
      if (!req.file) return res.status(400).json({ error: 'No file was uploaded.' });
      const kind = detectKind(req.file.mimetype, req.file.originalname);
      if (!kind) return res.status(400).json({ error: 'Unsupported file type. Images (JPG/PNG/WebP/GIF), PDF/text/office documents and audio are supported.' });
      if (kind === 'image' && req.file.size > 5 * 1024 * 1024) {
        return res.status(400).json({ error: 'Images can be at most 5 MB.' });
      }
      const ext = (req.file.originalname.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
      const storageName = `${randomUUID()}.${ext}`;
      writeFileSync(fileDiskPath(storageName), req.file.buffer);
      const extracted = kind === 'document' ? await extractText(req.file.buffer, req.file.mimetype, req.file.originalname) : null;
      const f = createFile(db, {
        userId: u.id, kind, originalName: req.file.originalname.slice(0, 200),
        mime: req.file.mimetype, size: req.file.size, storageName, extractedText: extracted,
      });
      return res.status(201).json({ file: publicFile(f) });
    });
  });

  app.get('/api/files', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ files: listFiles(db, u.id).map(publicFile) });
  });

  app.get('/api/files/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const f = getFile(db, u.id, Number(req.params.id));
    if (!f) return res.status(404).json({ error: 'File not found' });
    const path = fileDiskPath(f.storage_name);
    if (!existsSync(path)) return res.status(404).json({ error: 'File is missing from storage.' });
    res.setHeader('Content-Type', f.mime);
    return res.sendFile(path);
  });

  app.delete('/api/files/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const f = getFile(db, u.id, Number(req.params.id));
    if (!f) return res.status(404).json({ error: 'File not found' });
    deleteFileRecord(db, u.id, f.id);
    const path = fileDiskPath(f.storage_name);
    if (existsSync(path)) unlinkSync(path);
    return res.json({ ok: true });
  });

  /** Resolve a chat attachment into engine inputs. Returns null when the
   *  file does not exist / is not the user's / is unusable in chat. */
  const resolveChatAttachment = (userId: number, fileId: number, userMessage: string) => {
    const f = getFile(db, userId, fileId);
    if (!f) return null;
    if (f.kind === 'image' || f.kind === 'audio') {
      const path = fileDiskPath(f.storage_name);
      if (!existsSync(path)) return null;
      const dataBase64 = readFileSync(path).toString('base64');
      return {
        fileId: f.id, modelMessage: userMessage,
        attachments: [{ kind: f.kind, mime: f.mime, dataBase64 }] as ChatAttachment[],
      };
    }
    if (f.kind === 'document') {
      return { fileId: f.id, modelMessage: documentTurnText(f.original_name, f.extracted_text, userMessage), attachments: undefined };
    }
    return { fileId: f.id, modelMessage: userMessage, attachments: undefined };
  };

  /* Image generation: gated on a REAL successful generation in
   * production (owner test below). Until verified, users get an honest
   * 501 — the feature is never simulated.
   *
   * 429 handling (Dec 2026 investigation): Gemini image models have NO
   * free-tier allocation — Google returns 429 RESOURCE_EXHAUSTED with
   * quota limit 0 until billing is enabled on the project. Errors are
   * classified (quota_zero / quota_daily / rate_limit) and a server-side
   * cooldown stops ANY further image calls until the window passes, so
   * neither users nor repeated test presses can hammer a dead quota.
   * The owner may deliberately re-test with { force: true } (e.g. right
   * after enabling billing). */
  const IMAGE_GEN_CANDIDATES = [
    ...(process.env.IMAGE_GEN_MODEL ? [process.env.IMAGE_GEN_MODEL] : []),
    'gemini-3.1-flash-lite-image',
    'gemini-3.1-flash-image',
    'gemini-2.5-flash-image',
    'gemini-3-pro-image-preview',
  ];
  const imageGenModel = () => getConfigValue(db, 'imagegen.verified_model');
  const imageGenCooldown = (): { until: string; reason: string } | null => {
    const until = getConfigValue(db, 'imagegen.cooldown_until');
    if (!until || until <= new Date().toISOString()) return null;
    return { until, reason: getConfigValue(db, 'imagegen.cooldown_reason') ?? 'Gemini image quota is exhausted.' };
  };
  const setImageGenCooldown = (kind: 'quota_zero' | 'quota_daily' | 'rate_limit', retryAfterSeconds?: number): string => {
    const secs = kind === 'quota_zero' ? 24 * 3600 : kind === 'quota_daily' ? (retryAfterSeconds ?? 6 * 3600) : (retryAfterSeconds ?? 120);
    const until = new Date(Date.now() + secs * 1000).toISOString();
    const reason = kind === 'quota_zero'
      ? 'Gemini image generation has ZERO quota on this project (free tier limit: 0). It will not work until billing is enabled on the Google AI project — retrying cannot help.'
      : kind === 'quota_daily'
        ? 'The daily Gemini image quota for this project is used up. It resets with the daily quota window.'
        : 'Gemini is rate-limiting image requests for this project right now (per-minute limit).';
    setConfigValue(db, 'imagegen.cooldown_until', until);
    setConfigValue(db, 'imagegen.cooldown_reason', reason);
    return reason;
  };
  const quotaKindOf = (e: unknown): 'quota_zero' | 'quota_daily' | 'rate_limit' | null =>
    (e as GeminiError)?.quotaKind ?? null;

  app.post('/api/owner/ai-test-image', ownerOnly, async (req, res) => {
    const cd = imageGenCooldown();
    if (cd && req.body?.force !== true) {
      return res.status(429).json({
        ok: false, code: 'IMAGE_GEN_QUOTA', retryAt: cd.until,
        error: `${cd.reason} Automatic re-tests are paused until ${cd.until} — or press the test again after fixing billing (the Dashboard button forces one real attempt).`,
      });
    }
    const attempts: Array<{ model: string; ok: boolean; error?: string }> = [];
    for (const model of IMAGE_GEN_CANDIDATES) {
      try {
        const img = await generateImage(model, 'A simple red circle centered on a plain white background.');
        setConfigValue(db, 'imagegen.verified_model', img.model);
        setConfigValue(db, 'imagegen.cooldown_until', '');
        writeAudit(db, 'owner', 'imagegen.verify', { detail: { model: img.model, ok: true, attempts } });
        return res.json({ ok: true, model: img.model, mime: img.mime, attempts, preview: `data:${img.mime};base64,${img.dataBase64.slice(0, 4096)}…` });
      } catch (e) {
        const kind = quotaKindOf(e);
        const detail = e instanceof Error ? e.message : String(e);
        attempts.push({ model, ok: false, error: detail.slice(0, 160) });
        writeAudit(db, 'owner', 'imagegen.verify', { detail: { model, ok: false, kind, error: detail.slice(0, 200) } });
        if (kind) {
          // Project-level quota: every other candidate shares it — stop.
          const reason = setImageGenCooldown(kind, (e as GeminiError).retryAfterSeconds);
          return res.status(429).json({ ok: false, code: 'IMAGE_GEN_QUOTA', kind, attempts, error: reason });
        }
        // Non-quota failure (e.g. model not found for this project):
        // fall through to the next candidate model.
      }
    }
    return res.status(502).json({
      ok: false, code: 'IMAGE_GEN_FAILED', attempts,
      error: `No image model worked for this project. Tried: ${attempts.map((a) => a.model).join(', ')}. Last error: ${attempts[attempts.length - 1]?.error ?? 'unknown'}`,
    });
  });
  app.get('/api/images/status', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const model = imageGenModel();
    return res.json({ available: !!model, model });
  });
  app.post('/api/images/generate', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const model = imageGenModel();
    if (!model) {
      return res.status(501).json({
        error: 'Image generation is not available yet — it has not passed verification on this server.',
        code: 'IMAGE_GEN_NOT_VERIFIED',
      });
    }
    const prompt = String(req.body?.prompt ?? '').trim().slice(0, 1000);
    if (!prompt) return res.status(400).json({ error: 'Describe the image you want.' });
    if (!chatRateOk(req, res, u.id)) return;
    const cd = imageGenCooldown();
    if (cd) {
      // No API call is made while the quota cooldown is active.
      return res.status(429).json({ error: cd.reason, code: 'IMAGE_GEN_QUOTA', retryAt: cd.until });
    }
    try {
      const img = await generateImage(model, prompt);
      const ext = img.mime.includes('jpeg') ? 'jpg' : 'png';
      const storageName = `${randomUUID()}.${ext}`;
      writeFileSync(fileDiskPath(storageName), Buffer.from(img.dataBase64, 'base64'));
      const f = createFile(db, {
        userId: u.id, kind: 'generated', originalName: prompt.slice(0, 120),
        mime: img.mime, size: Math.floor(img.dataBase64.length * 3 / 4), storageName,
      });
      recordDirect(db, { userId: u.id, taskType: 'image_generation', status: 'ok', provider: 'gemini', model: img.model });
      return res.status(201).json({ file: publicFile(f), model: img.model });
    } catch (e) {
      recordDirect(db, { userId: u.id, taskType: 'image_generation', status: 'error', provider: 'gemini', model });
      const kind = quotaKindOf(e);
      if (kind) {
        const reason = setImageGenCooldown(kind, (e as GeminiError).retryAfterSeconds);
        return res.status(429).json({ error: reason, code: 'IMAGE_GEN_QUOTA' });
      }
      return res.status(502).json({ error: 'Image generation failed. Please try again later.', code: 'IMAGE_GEN_FAILED' });
    }
  });

  /* Owner vision test: one REAL image-understanding call with a known
   * 1×1 red PNG. Success (the model answers "red") is the production
   * proof for image input; the result is recorded for the Dashboard. */
  app.post('/api/owner/ai-test-vision', ownerOnly, async (_req, res) => {
    const RED_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
    try {
      const r = await engineComplete(db, {
        systemPrompt: 'You answer with exactly one word.',
        history: [], message: 'What color is this image? Answer with one word.',
        attachments: [{ kind: 'image', mime: 'image/png', dataBase64: RED_PNG }],
      });
      const ok = /red/i.test(r.text);
      setConfigValue(db, 'vision.verified', ok ? '1' : '0');
      writeAudit(db, 'owner', 'vision.verify', { detail: { model: r.model, ok, answer: r.text.slice(0, 40) } });
      return res.json({ ok, model: r.model, answer: r.text.slice(0, 80) });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      writeAudit(db, 'owner', 'vision.verify', { detail: { ok: false, error: detail.slice(0, 200) } });
      return res.status(502).json({ ok: false, error: `Vision test failed: ${detail}`, code: 'VISION_FAILED' });
    }
  });

  /* Owner AI limits: every value lives in app_config and is read fresh
   * on the enforcement path (§B10) — edits apply to the next request. */
  app.get('/api/owner/ai-limits', ownerOnly, (_req, res) => {
    return res.json({ limits: getAiLimits(db), usage: getOwnerUsageTotals(db) });
  });
  app.put('/api/owner/ai-limits', ownerOnly, (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const ranges: Record<string, [number, number]> = {
      chatPerMinUser: [0, 10000], chatPerMinIp: [0, 100000],
      authPerMinIp: [0, 100000], dailyCap: [0, 1000000],
    };
    const patch: Record<string, number> = {};
    for (const [k, [lo, hi]] of Object.entries(ranges)) {
      if (b[k] !== undefined) {
        const n = Number(b[k]);
        if (!Number.isInteger(n) || n < lo || n > hi) {
          return res.status(400).json({ error: `${k} must be a whole number between ${lo} and ${hi}.` });
        }
        patch[k] = n;
      }
    }
    const limits = setAiLimits(db, patch);
    writeAudit(db, 'owner', 'ai_limits.update', { detail: patch });
    return res.json({ limits, usage: getOwnerUsageTotals(db) });
  });

  /* ================= Phase 2: providers, analytics, credits, audit ====
   * Control Center v1. A provider becomes routable ONLY after the verify
   * endpoint runs a REAL generation through its adapter with the
   * server-side key and it succeeds — until then it reports Not
   * Configured / Not Verified and none of its models can be selected. */
  app.get('/api/owner/ai-providers', ownerOnly, (_req, res) => {
    return res.json({ providers: describeProviders(db) });
  });
  app.post('/api/owner/ai-providers/:id/verify', ownerOnly, async (req, res) => {
    const providerId = String(req.params.id);
    const adapter = getAdapter(providerId);
    if (!adapter) return res.status(404).json({ error: 'Unknown provider.' });
    if (!adapter.isConfigured()) {
      return res.status(400).json({
        error: `No API key for ${providerId} is set on the server. Add it in Railway Variables first.`,
        code: 'NOT_CONFIGURED',
      });
    }
    const model = describeModels(db).find((m) => m.provider === providerId && m.status === 'active')?.id
      ?? getModel(String(req.body?.model ?? ''))?.id;
    if (!model) return res.status(400).json({ error: 'No catalog model to verify with.' });
    try {
      const r = await adapter.complete({
        systemPrompt: 'You are a connectivity check. Answer briefly.',
        history: [], message: 'Reply with the single word: OK', model,
      });
      if (!r.text) throw new Error('Provider returned an empty response.');
      if (providerId !== 'gemini') setProviderVerified(db, providerId, r.model);
      writeAudit(db, 'owner', 'ai_provider.verify', { target: providerId, detail: { model: r.model, latencyMs: r.latencyMs, ok: true } });
      return res.json({ provider: providerId, state: 'verified', model: r.model, latencyMs: r.latencyMs });
    } catch (e) {
      const ae = e instanceof AiError ? e : null;
      const detail = ae ? `${ae.kind}: ${ae.message}` : (e instanceof Error ? e.message : String(e));
      if (providerId !== 'gemini') setProviderError(db, providerId, ae?.kind ?? 'error', detail);
      writeAudit(db, 'owner', 'ai_provider.verify', { target: providerId, detail: { model, ok: false, error: detail.slice(0, 200) } });
      return res.status(502).json({ error: `Verification failed: ${detail}`, code: 'VERIFY_FAILED', kind: ae?.kind ?? 'unknown' });
    }
  });

  app.get('/api/owner/usage-analytics', ownerOnly, (req, res) => {
    const days = Number(req.query.days ?? 30);
    return res.json({ analytics: getOwnerAnalytics(db, Number.isFinite(days) ? days : 30), credits: getCreditsTotals(db) });
  });

  app.get('/api/owner/audit', ownerOnly, (req, res) => {
    const limit = Math.max(1, Math.min(200, Number(req.query.limit ?? 50) || 50));
    return res.json({ entries: listAudit(db, limit) });
  });

  /* Credits: Owner grants only (grant-only ledger; payments OFF — there
   * is no purchase or deduction path in this phase). */
  app.get('/api/owner/users/:id/credits', ownerOnly, (req, res) => {
    const userId = Number(req.params.id);
    return res.json({ userId, balance: getCreditBalance(db, userId), ledger: listCreditLedger(db, userId, 50) });
  });
  app.post('/api/owner/users/:id/credits', ownerOnly, (req, res) => {
    const userId = Number(req.params.id);
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 1000000) {
      return res.status(400).json({ error: 'amount must be a non-zero whole number (max ±1,000,000).' });
    }
    try {
      const r = grantCredits(db, {
        userId, amount, reason: 'owner_grant',
        reference: typeof req.body?.reference === 'string' ? req.body.reference : null,
        note: typeof req.body?.note === 'string' ? req.body.note.slice(0, 200) : null,
      });
      writeAudit(db, 'owner', 'credits.grant', { target: String(userId), detail: { amount, balance: r.balance, applied: r.applied } });
      return res.json({ userId, balance: r.balance, applied: r.applied });
    } catch (e) {
      return res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  const chatConvShape = (c: ReturnType<typeof listConversations>[number], activeId: number) => ({
    id: c.id, createdAt: c.created_at, updatedAt: c.updated_at,
    messageCount: c.message_count ?? 0,
    preview: c.preview ? c.preview.slice(0, 80) : null,
    active: c.id === activeId,
    model: c.model ?? null,
    title: c.title ?? null,
    pinned: !!c.pinned,
    archived: !!c.archived,
    temperature: c.temperature ?? null,
    maxTokens: c.max_tokens ?? null,
    systemInstruction: c.system_instruction ?? null,
  });

  app.get('/api/chat/conversations', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const activeId = ensureActiveConversation(db, u.id, agent.id);
    return res.json({
      conversations: listConversations(db, u.id, agent.id).map((c) => chatConvShape(c, activeId)),
      activeConversationId: activeId,
      aiConfigured: engineConfigured(),
    });
  });

  /* ============ Universal Workspace (Stage 2): transcribe + tools ============ */

  /** Daily-quota gate shared by the non-conversation AI endpoints
   *  (transcribe, tool runs): same cap as chat, honestly reported. */
  const quotaGate = (res: express.Response, userId: number): boolean => {
    const limits = getAiLimits(db);
    if (limits.dailyCap > 0 && countQuotaUsed(db, userId) >= limits.dailyCap) {
      res.status(429).json({ error: "You've reached today's message limit. It resets at midnight (Dhaka time).", code: 'QUOTA' });
      return false;
    }
    return true;
  };

  /** Voice → text for the composer (spec §7): the recorded clip is
   *  transcribed by the same engine path the bot voice flow uses; the
   *  text returns to the client, which places it in the composer for
   *  editing before anything is sent. Usage-accounted, quota-gated. */
  app.post('/api/chat/transcribe', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const f = getFile(db, u.id, Number(req.body?.fileId));
    if (!f || f.kind !== 'audio') return res.status(400).json({ error: 'An audio file is required for transcription.' });
    if (!quotaGate(res, u.id)) return;
    const path = fileDiskPath(f.storage_name);
    if (!existsSync(path)) return res.status(404).json({ error: 'File is missing from storage.' });
    try {
      const r = await engineComplete(db, {
        systemPrompt: 'Transcribe the attached audio exactly, in its original language. Output ONLY the transcript text.',
        history: [], message: 'Transcribe this audio.',
        attachments: [{ kind: 'audio', mime: f.mime, dataBase64: readFileSync(path).toString('base64') }],
      });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'chat_transcribe', attempts: (r.attempts ?? []).map((a) => ({ model: a.model, httpStatus: typeof a.status === 'number' ? a.status : null, latencyMs: a.latencyMs })) });
      const text = r.text.trim();
      if (!text) return res.status(502).json({ error: 'No speech could be recognized in that audio.' });
      return res.json({ text });
    } catch (e) {
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'error', routingReason: 'chat_transcribe_error' });
      return res.status(502).json({ error: 'Transcription failed just now. Please try again.' });
    }
  });

  /** Run one catalog AI tool (preset system prompt from toolPresets.ts)
   *  with optional file attachment through the Phase 3 pipeline.
   *  Usage-accounted + quota-gated exactly like chat. */
  app.post('/api/chat/tools/run', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const toolId = String(req.body?.toolId ?? '');
    const preset = getToolPreset(toolId);
    if (!preset) return res.status(404).json({ error: 'Unknown tool.' });
    const input = String(req.body?.input ?? '').trim().slice(0, 8000);
    const fileId = Number(req.body?.fileId) || null;
    let attached: ReturnType<typeof resolveChatAttachment> = null;
    if (fileId) {
      attached = resolveChatAttachment(u.id, fileId, input || preset.filePrompt);
      if (!attached) return res.status(400).json({ error: 'That file could not be used with this tool.' });
    }
    if (!input && !attached) return res.status(400).json({ error: 'Describe what you want the tool to do, or attach a file.' });
    if (!quotaGate(res, u.id)) return;
    try {
      const r = await engineComplete(db, {
        systemPrompt: preset.system + languageRule(db, u.id),
        history: [], message: attached?.modelMessage ?? input, attachments: attached?.attachments,
      });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'tool:' + toolId, attempts: (r.attempts ?? []).map((a) => ({ model: a.model, httpStatus: typeof a.status === 'number' ? a.status : null, latencyMs: a.latencyMs })) });
      const catalogId = toolIdForPreset(toolId);
      if (catalogId) markToolUsed(db, u.id, catalogId);
      return res.json({ text: r.text, model: r.model });
    } catch (e) {
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'error', routingReason: 'tool_error:' + toolId });
      return res.status(502).json({ error: 'The tool could not finish just now. Please try again.' });
    }
  });

  /* Ecosystem (Stage 3): the SAME catalog is public for the website.
   * Served from the single registry (toolCatalog.ts ← tools.js) so the
   * bot, Mini App and website can never drift apart. */
  app.get('/api/tool-catalog', (req, res) => {
    const { cats, tools } = loadToolCatalog();
    return res.json({
      categories: cats,
      tools: tools.map((t) => ({
        id: t.id, icon: t.icon, cat: t.cat, engine: t.engine, status: t.status,
        needsFile: t.needsFile ?? null, name: t.name, desc: t.desc, blocker: t.blocker ?? null,
        view: t.view ?? null,
      })),
    });
  });

  /* ---- Stage 7: URL Analyzer + Presentation Generator ---- */
  app.post('/api/tools/url-analyze', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const rawUrl = String(req.body?.url ?? '').trim();
    if (!rawUrl) return res.status(400).json({ error: 'A URL is required.' });
    if (!quotaGate(res, u.id)) return;
    let page: Awaited<ReturnType<typeof fetchPublicPage>>;
    try {
      page = await fetchPublicPage(rawUrl);
    } catch (e: any) {
      return res.status(400).json({ error: String(e?.message || 'Could not fetch that page.').slice(0, 200) });
    }
    const started = Date.now();
    try {
      const r = await engineComplete(db, {
        systemPrompt: 'You are a web page analyst. Summarize the page the user gives you: what it is, who it is for, the main points (grounded ONLY in the provided text), and anything notable (offers, calls to action, credibility signals). Never invent content that is not in the text.',
        history: [], message: `URL: ${page.finalUrl}\nTitle: ${page.extract.title}\nDescription: ${page.extract.description}\nHeadings: ${page.extract.headings.join(' | ')}\n\nPage text:\n${page.extract.text}`,
        attachments: [],
      });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'tool:url-analyze', attempts: (r.attempts ?? []).map((a) => ({ model: a.model, httpStatus: typeof a.status === 'number' ? a.status : null, latencyMs: a.latencyMs })) });
      markToolUsed(db, u.id, 'url-analyzer');
      return res.json({ finalUrl: page.finalUrl, title: page.extract.title, description: page.extract.description, headings: page.extract.headings, wordCount: page.extract.wordCount, summary: r.text, model: r.model });
    } catch (e: any) {
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'error', routingReason: 'tool_error:url-analyze' });
      return res.status(502).json({ error: 'The AI could not summarize that page right now. Please try again.', code: e?.kind ?? 'provider_error' });
    }
  });

  app.post('/api/presentations/generate', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const topic = String(req.body?.topic ?? '').trim().slice(0, 300);
    if (!topic) return res.status(400).json({ error: 'A presentation topic is required.' });
    const slideCount = Math.min(12, Math.max(3, Number(req.body?.slides) || 6));
    if (!quotaGate(res, u.id)) return;
    const started = Date.now();
    let outline: { title: string; subtitle?: string; slides: Array<{ title: string; bullets: string[] }> };
    try {
      const r = await engineComplete(db, {
        systemPrompt: 'You are a presentation designer. Reply with ONLY a JSON object (no markdown fences, no commentary) of the form {"title": string, "subtitle": string, "slides": [{"title": string, "bullets": [string, ...]}]}. Each slide has 3-5 short bullets grounded in the topic; never invent statistics or fake claims — keep bullets general and truthful.',
        history: [], message: `Topic: ${topic}\nNumber of content slides: ${slideCount}`,
        attachments: [],
      });
      const raw = r.text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
      if (!parsed || typeof parsed.title !== 'string' || !Array.isArray(parsed.slides)) throw new Error('bad outline');
      outline = {
        title: parsed.title.slice(0, 120),
        subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle.slice(0, 200) : '',
        slides: parsed.slides.slice(0, 12).map((s: any) => ({
          title: String(s?.title ?? 'Slide').slice(0, 120),
          bullets: (Array.isArray(s?.bullets) ? s.bullets : []).slice(0, 6).map((b: any) => String(b).slice(0, 220)),
        })).filter((s: { bullets: string[] }) => s.bullets.length),
      };
      if (!outline.slides.length) throw new Error('empty outline');
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'tool:presentation', attempts: (r.attempts ?? []).map((a) => ({ model: a.model, httpStatus: typeof a.status === 'number' ? a.status : null, latencyMs: a.latencyMs })) });
    } catch {
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'error', routingReason: 'tool_error:presentation' });
      return res.status(502).json({ error: 'The presentation outline could not be generated right now. Please try again.' });
    }
    try {
      const PptxGenJS = (await import('pptxgenjs')).default as any;
      const pptx = new PptxGenJS();
      pptx.defineLayout({ name: 'ONNO_WIDE', width: 13.33, height: 7.5 });
      pptx.layout = 'ONNO_WIDE';
      const titleSlide = pptx.addSlide();
      titleSlide.background = { color: '0B1220' };
      titleSlide.addText(outline.title, { x: 0.7, y: 2.4, w: 11.9, fontSize: 40, bold: true, color: 'FFFFFF' });
      if (outline.subtitle) titleSlide.addText(outline.subtitle, { x: 0.7, y: 4.1, w: 11.9, fontSize: 18, color: '7DD3FC' });
      titleSlide.addText('Made with Onno AI', { x: 0.7, y: 6.7, w: 11.9, fontSize: 12, color: '94A3B8' });
      for (const s of outline.slides) {
        const slide = pptx.addSlide();
        slide.background = { color: 'FFFFFF' };
        slide.addText(s.title, { x: 0.7, y: 0.45, w: 11.9, fontSize: 28, bold: true, color: '0B1220' });
        slide.addShape('rect', { x: 0.7, y: 1.25, w: 1.6, h: 0.06, fill: { color: '0EA5E9' } });
        slide.addText(s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })), { x: 0.7, y: 1.6, w: 11.9, h: 5.4, fontSize: 18, color: '1F2937', lineSpacingMultiple: 1.35 });
      }
      const buffer = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
      const storageName = `${randomUUID()}.pptx`;
      writeFileSync(fileDiskPath(storageName), buffer);
      const safeName = (outline.title.replace(/[^\p{L}\p{N} -]+/gu, '').trim().slice(0, 60) || 'presentation') + '.pptx';
      const f = createFile(db, {
        userId: u.id, kind: 'generated', originalName: safeName,
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        size: buffer.length, storageName,
      });
      markToolUsed(db, u.id, 'presentation');
      return res.status(201).json({ file: publicFile(f), title: outline.title, slideCount: outline.slides.length + 1 });
    } catch {
      return res.status(500).json({ error: 'The presentation file could not be built.' });
    }
  });

  /* ---------- Goal Planning & Create Things (2026-12-03) ----------
   * The user's own goals/tasks/milestones + productivity
   * items. AI only ever PROPOSES (ai-plan returns steps; tasks
   * are created when the user applies them) — it never edits
   * a goal or task on its own. Reminders ride Flow's existing
   * reminders table + scheduler. */
  const plannerUser = (req: any, res: any) => {
    const u = anyUser(req);
    if (!u) { res.status(401).json({ error: 'Not signed in.' }); return null; }
    return u;
  };
  app.get('/api/planner/dashboard', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    return res.json({ dashboard: plannerDashboard(db, u.id), goals: listGoals(db, u.id) });
  });
  app.get('/api/planner/calendar', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const month = String(req.query.month ?? '');
    if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'month must be YYYY-MM.' });
    return res.json(plannerCalendar(db, u.id, month));
  });
  app.get('/api/planner/goals', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    return res.json({ goals: listGoals(db, u.id, req.query.all === '1') });
  });
  app.post('/api/planner/goals', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    const title = String(b.title ?? '').trim();
    if (!title) return res.status(400).json({ error: 'Give the goal a title.' });
    if (b.targetDate !== undefined && b.targetDate !== null && !isDateStr(b.targetDate)) return res.status(400).json({ error: 'Target date must be YYYY-MM-DD.' });
    const goal = createGoal(db, u.id, { title, description: String(b.description ?? ''), category: String(b.category ?? 'general'), targetDate: b.targetDate ?? null });
    return res.status(201).json({ goal });
  });
  app.get('/api/planner/goals/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const goal = getGoal(db, u.id, Number(req.params.id));
    if (!goal) return res.status(404).json({ error: 'Goal not found.' });
    return res.json({ goal, tasks: listTasks(db, u.id, goal.id), milestones: listMilestones(db, u.id, goal.id) });
  });
  app.patch('/api/planner/goals/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    if (b.targetDate !== undefined && b.targetDate !== null && !isDateStr(b.targetDate)) return res.status(400).json({ error: 'Target date must be YYYY-MM-DD.' });
    if (b.status !== undefined && !['active', 'archived'].includes(b.status)) return res.status(400).json({ error: 'Invalid status.' });
    const goal = updateGoal(db, u.id, Number(req.params.id), {
      title: b.title !== undefined ? String(b.title) : undefined,
      description: b.description !== undefined ? String(b.description) : undefined,
      category: b.category !== undefined ? String(b.category) : undefined,
      targetDate: b.targetDate, status: b.status,
    });
    if (!goal) return res.status(404).json({ error: 'Goal not found.' });
    return res.json({ goal });
  });
  app.delete('/api/planner/goals/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    if (!deleteGoal(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Goal not found.' });
    return res.json({ ok: true });
  });
  app.post('/api/planner/goals/:id/tasks', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    const title = String(b.title ?? '').trim();
    if (!title) return res.status(400).json({ error: 'Give the task a title.' });
    if (b.dueDate !== undefined && b.dueDate !== null && !isDateStr(b.dueDate)) return res.status(400).json({ error: 'Due date must be YYYY-MM-DD.' });
    if (b.priority !== undefined && !isPriority(b.priority)) return res.status(400).json({ error: 'Invalid priority.' });
    if (b.remindAt !== undefined && b.remindAt !== null && !isDateTimeStr(b.remindAt)) return res.status(400).json({ error: 'Reminder time is invalid.' });
    const task = createTask(db, u.id, Number(req.params.id), { title, notes: String(b.notes ?? ''), dueDate: b.dueDate ?? null, priority: b.priority, remindAt: b.remindAt ?? null });
    if (!task) return res.status(404).json({ error: 'Goal not found.' });
    return res.status(201).json({ task });
  });
  app.patch('/api/planner/tasks/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    if (b.dueDate !== undefined && b.dueDate !== null && !isDateStr(b.dueDate)) return res.status(400).json({ error: 'Due date must be YYYY-MM-DD.' });
    if (b.priority !== undefined && !isPriority(b.priority)) return res.status(400).json({ error: 'Invalid priority.' });
    if (b.status !== undefined && !isTaskStatus(b.status)) return res.status(400).json({ error: 'Invalid status.' });
    if (b.remindAt !== undefined && b.remindAt !== null && !isDateTimeStr(b.remindAt)) return res.status(400).json({ error: 'Reminder time is invalid.' });
    const task = updateTask(db, u.id, Number(req.params.id), {
      title: b.title !== undefined ? String(b.title) : undefined,
      notes: b.notes !== undefined ? String(b.notes) : undefined,
      dueDate: b.dueDate, priority: b.priority, status: b.status, remindAt: b.remindAt,
    });
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    return res.json({ task });
  });
  app.delete('/api/planner/tasks/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    if (!deleteTask(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Task not found.' });
    return res.json({ ok: true });
  });
  app.post('/api/planner/goals/:id/milestones', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    const title = String(b.title ?? '').trim();
    if (!title) return res.status(400).json({ error: 'Give the milestone a title.' });
    if (b.targetDate !== undefined && b.targetDate !== null && !isDateStr(b.targetDate)) return res.status(400).json({ error: 'Target date must be YYYY-MM-DD.' });
    const milestone = createMilestone(db, u.id, Number(req.params.id), { title, targetDate: b.targetDate ?? null });
    if (!milestone) return res.status(404).json({ error: 'Goal not found.' });
    return res.status(201).json({ milestone });
  });
  app.patch('/api/planner/milestones/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    if (b.targetDate !== undefined && b.targetDate !== null && !isDateStr(b.targetDate)) return res.status(400).json({ error: 'Target date must be YYYY-MM-DD.' });
    const milestone = updateMilestone(db, u.id, Number(req.params.id), {
      title: b.title !== undefined ? String(b.title) : undefined,
      targetDate: b.targetDate, done: b.done !== undefined ? Boolean(b.done) : undefined,
    });
    if (!milestone) return res.status(404).json({ error: 'Milestone not found.' });
    return res.json({ milestone });
  });
  app.delete('/api/planner/milestones/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    if (!deleteMilestone(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Milestone not found.' });
    return res.json({ ok: true });
  });
  /* AI plan: PROPOSE steps; create tasks only on apply.
   * Apply MUST carry the exact steps the user was shown and
   * approved (the client sends them back) — regenerating at
   * apply time would create a different plan than the one
   * approved (found in the 2026-12-03 production E2E). */
  app.post('/api/planner/goals/:id/ai-plan', async (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const goal = getGoal(db, u.id, Number(req.params.id));
    if (!goal) return res.status(404).json({ error: 'Goal not found.' });
    const apply = Boolean((req.body as any)?.apply);
    let steps: { title: string; dueDays: number | null; priority: 'low' | 'medium' | 'high' }[] = [];
    if (apply) {
      const given = (req.body as any)?.steps;
      if (!Array.isArray(given) || !given.length) return res.status(400).json({ error: 'Apply needs the approved steps.' });
      steps = given.slice(0, 10).map((s: any) => ({
        title: String(s?.title ?? '').slice(0, 300),
        dueDays: Number.isFinite(Number(s?.dueDays)) ? Math.max(0, Math.min(365, Number(s.dueDays))) : null,
        priority: isPriority(s?.priority) ? s.priority : 'medium',
      })).filter((s: any) => s.title);
      if (!steps.length) return res.status(400).json({ error: 'The approved steps were empty.' });
      const created = [];
      for (const s of steps) {
        const due = s.dueDays !== null ? new Date(Date.now() + s.dueDays * 86400_000).toISOString().slice(0, 10) : null;
        const t = createTask(db, u.id, goal.id, { title: s.title, dueDate: due, priority: s.priority });
        if (t) created.push(t);
      }
      return res.json({ steps, applied: true, tasks: created });
    }
    try {
      const r = await engineComplete(db, {
        history: [],
        systemPrompt: 'You are a planning assistant. Break the user goal into 5-8 small, concrete, ordered action steps. Reply with ONLY a JSON object: {"steps":[{"title":"...","dueDays":7,"priority":"high|medium|low"}]}. dueDays is days from today the step should be done by (or null). No prose outside the JSON.',
        message: `Goal: ${goal.title}\nDetails: ${goal.description || '(none)'}\nCategory: ${goal.category}${goal.targetDate ? `\nTarget date: ${goal.targetDate}` : ''}`,
      });
      const raw = (r.text ?? '').replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
      steps = (Array.isArray(parsed?.steps) ? parsed.steps : []).slice(0, 10).map((s: any) => ({
        title: String(s?.title ?? '').slice(0, 300),
        dueDays: Number.isFinite(Number(s?.dueDays)) ? Math.max(0, Math.min(365, Number(s.dueDays))) : null,
        priority: isPriority(s?.priority) ? s.priority : 'medium',
      })).filter((s: any) => s.title);
      if (!steps.length) throw new Error('empty plan');
    } catch {
      return res.status(502).json({ error: 'The action plan could not be generated right now. Please try again.' });
    }
    return res.json({ steps, applied: false });
  });
  /* AI next-step: advice from the goal's REAL progress. */
  app.post('/api/planner/goals/:id/ai-next', async (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const goal = getGoal(db, u.id, Number(req.params.id));
    if (!goal) return res.status(404).json({ error: 'Goal not found.' });
    const tasks = listTasks(db, u.id, goal.id);
    const open = tasks.filter((t) => t.status !== 'done');
    const done = tasks.filter((t) => t.status === 'done');
    try {
      const r = await engineComplete(db, {
        history: [],
        systemPrompt: 'You are a productivity coach. Given a goal and its real task progress, suggest the SINGLE most useful next step and one short encouraging sentence. Be concrete. Never claim you changed anything. Reply in the language of the goal title.',
        message: `Goal: ${goal.title} (${goal.progress}% complete, ${done.length}/${tasks.length} tasks done)${goal.targetDate ? `, target ${goal.targetDate}` : ''}.\nDone: ${done.map((t) => t.title).join('; ') || '(nothing yet)'}\nOpen: ${open.map((t) => `${t.title} [${t.priority}${t.dueDate ? `, due ${t.dueDate}` : ''}]`).join('; ') || '(no open tasks)'}`,
      });
      return res.json({ suggestion: (r.text ?? '').trim() });
    } catch {
      return res.status(502).json({ error: 'The suggestion could not be generated right now. Please try again.' });
    }
  });
  /* Create Things items. */
  app.get('/api/planner/items', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    return res.json({ items: listItems(db, u.id) });
  });
  app.post('/api/planner/items', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    if (!isItemType(b.type)) return res.status(400).json({ error: 'Unknown item type.' });
    const title = String(b.title ?? '').trim() || 'Untitled';
    const data = b.data && typeof b.data === 'object' ? b.data : itemTemplate(b.type, title);
    if (!data.title) data.title = title;
    const item = createItem(db, u.id, b.type, title, data);
    return res.status(201).json({ item });
  });
  app.post('/api/planner/items/ai-create', async (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    if (!isItemType(b.type)) return res.status(400).json({ error: 'Unknown item type.' });
    const prompt = String(b.prompt ?? '').trim();
    if (!prompt) return res.status(400).json({ error: 'Describe what you want to create.' });
    const shape = JSON.stringify(itemTemplate(b.type, 'TITLE'));
    try {
      const r = await engineComplete(db, {
        history: [],
        systemPrompt: `You create structured productivity content. Reply with ONLY a JSON object in EXACTLY this shape (replace the values with real content for the user's request, keep the same keys): ${shape}. No prose outside the JSON.`,
        message: prompt.slice(0, 2000),
      });
      const raw = (r.text ?? '').replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
      if (!parsed || typeof parsed !== 'object') throw new Error('bad content');
      const base = itemTemplate(b.type, String(parsed.title ?? prompt.slice(0, 60)));
      const data = { ...base, ...parsed, title: String(parsed.title ?? base.title).slice(0, 200) };
      const item = createItem(db, u.id, b.type, data.title, data);
      return res.status(201).json({ item });
    } catch {
      return res.status(502).json({ error: 'The content could not be generated right now. Please try again.' });
    }
  });
  app.get('/api/planner/items/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const item = getItem(db, u.id, Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Item not found.' });
    return res.json({ item });
  });
  app.patch('/api/planner/items/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const b = (req.body ?? {}) as any;
    const item = updateItem(db, u.id, Number(req.params.id), {
      title: b.title !== undefined ? String(b.title) : undefined,
      data: b.data && typeof b.data === 'object' ? b.data : undefined,
    });
    if (!item) return res.status(404).json({ error: 'Item not found.' });
    return res.json({ item });
  });
  app.delete('/api/planner/items/:id', (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    if (!deleteItem(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Item not found.' });
    return res.json({ ok: true });
  });
  app.post('/api/planner/items/:id/export', async (req, res) => {
    const u = plannerUser(req, res); if (!u) return;
    const item = getItem(db, u.id, Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Item not found.' });
    const format = String((req.body as any)?.format ?? '').toLowerCase();
    const allowed = EXPORT_FORMATS[item.type] ?? [];
    if (!allowed.includes(format)) return res.status(400).json({ error: `This item can be exported as: ${allowed.join(', ')}.` });
    try {
      const out = await exportItem(item, format, resolve(config.uploadsDir));
      const storageName = `${randomUUID()}.${out.ext}`;
      writeFileSync(fileDiskPath(storageName), out.data);
      const safeName = (item.title.replace(/[^\p{L}\p{N} -]+/gu, '').trim().slice(0, 60) || 'onno-item') + '.' + out.ext;
      const f = createFile(db, { userId: u.id, kind: 'generated', originalName: safeName, mime: out.mime, size: out.data.length, storageName });
      return res.status(201).json({ file: publicFile(f) });
    } catch {
      return res.status(500).json({ error: 'The export file could not be built.' });
    }
  });

  /* Stage 9C: Bengali TTS (sherpa-onnx + Piper bn voice, server-side).
   * Status is public (no user data); synthesis needs an account. The
   * engine reports NOT READY honestly until its assets are in place. */
  app.get('/api/tools/tts-bn/status', (_req, res) => res.json(ttsBnStatus()));
  app.post('/api/tools/tts-bn', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const text = String(req.body?.text ?? '').trim().slice(0, TTS_BN_MAX_CHARS);
    if (!text) return res.status(400).json({ error: 'Some Bengali text is required.' });
    if (ttsBnStatus().state !== 'ready') return res.status(503).json({ error: 'TTS_BN_NOT_READY', ...ttsBnStatus() });
    if (!quotaGate(res, u.id)) return;
    try {
      const sid = Math.max(0, Math.min(TTS_BN_SPEAKERS - 1, parseInt(String(req.body?.sid ?? 0), 10) || 0));
      const wav = await generateBnSpeech(text, sid);
      const storageName = `${randomUUID()}.wav`;
      writeFileSync(fileDiskPath(storageName), wav);
      const f = createFile(db, { userId: u.id, kind: 'audio', originalName: 'onno-tts-bengali.wav', mime: 'audio/wav', size: wav.length, storageName });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: 'sherpa-onnx', model: 'piper-bn_BD-google-medium', promptTokens: 0, completionTokens: 0, routingReason: 'tool:tts-bn', attempts: [] });
      markToolUsed(db, u.id, 'tts');
      return res.status(201).json({ file: publicFile(f) });
    } catch (e) {
      console.error('[tts-bn] generate failed:', e);
      return res.status(500).json({ error: 'TTS_FAILED' });
    }
  });

  /* Stage 9E: Office -> PDF conversion (LibreOffice headless,
   * MPL-2.0) — server-side because the converter is a native
   * binary. Status is public and honest: until the production
   * image's converter is detected, conversions refuse with 503
   * instead of pretending. PDF -> Office is NOT offered (proven
   * impossible with LibreOffice: PDF imports into Draw, which has
   * no Office export filter). */
  app.get('/api/tools/office/status', (_req, res) => res.json(officeStatus()));
  app.post('/api/tools/office-convert', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const fileId = parseInt(String(req.body?.fileId ?? ''), 10);
    if (!fileId) return res.status(400).json({ error: 'An uploaded office file is required.' });
    const src = getFile(db, u.id, fileId);
    if (!src) return res.status(404).json({ error: 'File not found.' });
    const ext = (src.original_name.split('.').pop() || '').toLowerCase();
    if (!OFFICE_INPUT_EXTS.has(ext)) return res.status(400).json({ error: 'Only Word, Excel, PowerPoint and OpenDocument files can be converted to PDF.' });
    if (src.size > OFFICE_MAX_BYTES) return res.status(400).json({ error: 'File is too large for conversion (max 10 MB).' });
    if (officeStatus().state !== 'ready') return res.status(503).json({ error: 'OFFICE_NOT_AVAILABLE', ...officeStatus() });
    if (!quotaGate(res, u.id)) return;
    try {
      const input = readFileSync(fileDiskPath(src.storage_name));
      const pdf = await convertOfficeToPdf(input, ext, resolve(config.uploadsDir));
      const storageName = `${randomUUID()}.pdf`;
      writeFileSync(fileDiskPath(storageName), pdf);
      const f = createFile(db, { userId: u.id, kind: 'document', originalName: src.original_name.replace(/\.[^.]+$/, '') + '.pdf', mime: 'application/pdf', size: pdf.length, storageName });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: 'libreoffice', model: 'headless', promptTokens: 0, completionTokens: 0, routingReason: 'tool:pdf-office', attempts: [] });
      markToolUsed(db, u.id, 'pdf-office');
      return res.status(201).json({ file: publicFile(f) });
    } catch (e) {
      console.error('[office] conversion failed:', e);
      return res.status(500).json({ error: 'OFFICE_CONVERSION_FAILED' });
    }
  });

  /* Onno AI eBook Converter (native): inspect detects the REAL
   * format from file signatures and returns metadata + the outputs
   * the compatibility matrix allows; convert parses the book and
   * writes the target format, optionally applying metadata edits
   * and a replacement cover. Concurrency is capped so parallel jobs
   * cannot exhaust the trial plan's RAM; PDF output additionally
   * flows through the single-flight LibreOffice queue. DRM-protected
   * books are refused — protection is never bypassed. */
  let ebookInFlight = 0;
  const EBOOK_MAX_CONCURRENT = 2;
  const EBOOK_OUTPUTS: EbookOutputFormat[] = ['epub', 'pdf', 'txt', 'html', 'docx'];
  app.get('/api/tools/ebook/status', (_req, res) => res.json({ ready: true, pdfReady: officeStatus().ready, maxBytes: EBOOK_MAX_BYTES }));
  app.post('/api/tools/ebook-inspect', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const fileId = parseInt(String(req.body?.fileId ?? ''), 10);
    if (!fileId) return res.status(400).json({ error: 'An uploaded book file is required.' });
    const src = getFile(db, u.id, fileId);
    if (!src) return res.status(404).json({ error: 'File not found.' });
    try {
      const info = await inspectEbook(readFileSync(fileDiskPath(src.storage_name)));
      return res.json(info);
    } catch (e) {
      if (e instanceof EbookError) return res.status(400).json({ error: e.code, message: e.message });
      console.error('[ebook] inspect failed:', e);
      return res.status(500).json({ error: 'EBOOK_INSPECT_FAILED' });
    }
  });
  app.post('/api/tools/ebook-convert', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const fileId = parseInt(String(req.body?.fileId ?? ''), 10);
    if (!fileId) return res.status(400).json({ error: 'An uploaded book file is required.' });
    const src = getFile(db, u.id, fileId);
    if (!src) return res.status(404).json({ error: 'File not found.' });
    const to = String(req.body?.to ?? '') as EbookOutputFormat;
    if (!EBOOK_OUTPUTS.includes(to)) return res.status(400).json({ error: 'Choose a valid output format.' });
    if (to === 'pdf' && officeStatus().state !== 'ready') return res.status(503).json({ error: 'PDF_NOT_AVAILABLE', message: 'PDF output is not available on the server right now.' });
    if (ebookInFlight >= EBOOK_MAX_CONCURRENT) return res.status(429).json({ error: 'EBOOK_BUSY', message: 'Another conversion is in progress. Please try again in a moment.' });
    if (!quotaGate(res, u.id)) return;
    let newCover: { data: Buffer; mediaType: string } | null = null;
    const coverFileId = parseInt(String(req.body?.coverFileId ?? ''), 10);
    if (coverFileId) {
      const cf = getFile(db, u.id, coverFileId);
      if (!cf) return res.status(404).json({ error: 'Cover file not found.' });
      if (cf.kind !== 'image' || !['image/jpeg', 'image/png', 'image/webp'].includes(cf.mime)) {
        return res.status(400).json({ error: 'The cover must be a JPG, PNG or WebP image.' });
      }
      newCover = { data: readFileSync(fileDiskPath(cf.storage_name)), mediaType: cf.mime };
    }
    const metaIn = (req.body?.meta && typeof req.body.meta === 'object') ? req.body.meta : undefined;
    ebookInFlight++;
    try {
      const input = readFileSync(fileDiskPath(src.storage_name));
      const { doc, out, from } = await convertEbook(input, to, resolve(config.uploadsDir), metaIn, newCover);
      const base = (doc.meta.title || src.original_name.replace(/\.[^.]+$/, '') || 'book').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'book';
      const storageName = `${randomUUID()}.${out.ext}`;
      writeFileSync(fileDiskPath(storageName), out.data);
      const f = createFile(db, { userId: u.id, kind: 'document', originalName: `${base}.${out.ext}`, mime: out.mime, size: out.data.length, storageName });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: 'onno-ebook', model: `${from}->${to}`, promptTokens: 0, completionTokens: 0, routingReason: 'tool:ebook-convert', attempts: [] });
      markToolUsed(db, u.id, 'ebook-convert');
      return res.status(201).json({ file: publicFile(f), from, to, chapters: doc.chapters.length });
    } catch (e) {
      if (e instanceof EbookError) return res.status(400).json({ error: e.code, message: e.message });
      console.error('[ebook] conversion failed:', e);
      return res.status(500).json({ error: 'EBOOK_CONVERSION_FAILED' });
    } finally {
      ebookInFlight--;
    }
  });

  /* Onno Agents — 30-day Free Trial & Subscription Billing
   * (2026-12-02). LIVE PAYMENTS STAY OFF: plans are configurable,
   * prices are owner-set (NULL until then), and a subscription can
   * be activated ONLY by an authorized owner action — never by a
   * claimed or simulated payment. */
  /** Explicit trial activation (the "Start free trial" action). The
   *  trial ALSO starts implicitly on first agent creation/chat/team
   *  run. One trial per account, ever — repeat calls return the
   *  original trial unchanged. */
  app.post('/api/agents/trial/activate', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    startTrialIfEligible(db, u.id);
    return res.json(agentBillingStatus(db, u));
  });

  app.get('/api/owner/agent-plans', ownerOnly, (_req, res) => {
    return res.json({ plans: listAgentPlans(db) });
  });

  app.put('/api/owner/agent-plans/:id', ownerOnly, (req, res) => {
    try {
      const plan = updateAgentPlan(db, String(req.params.id), {
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        priceMonthlyPaisa: req.body?.priceMonthlyPaisa,
        priceYearlyPaisa: req.body?.priceYearlyPaisa,
        quotas: req.body?.quotas && typeof req.body.quotas === 'object' ? req.body.quotas : undefined,
        features: Array.isArray(req.body?.features) ? req.body.features.map(String) : undefined,
        active: typeof req.body?.active === 'boolean' ? req.body.active : undefined,
      });
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });
      return res.json({ plan });
    } catch (e) {
      return res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid plan update.' });
    }
  });

  /** Owner-authorized subscription activation (no payment involved —
   *  the ONLY activation path while live payments are OFF). */
  app.post('/api/owner/agent-subscriptions/grant', ownerOnly, (req, res) => {
    const userId = Number(req.body?.userId);
    const planId = String(req.body?.planId ?? '');
    const period = req.body?.period === 'yearly' ? 'yearly' : 'monthly';
    if (!Number.isInteger(userId) || userId < 1) return res.status(400).json({ error: 'A valid userId is required.' });
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    try {
      const sub = grantAgentSubscription(db, userId, planId, period, 'owner');
      return res.status(201).json({ subscription: sub });
    } catch (e) {
      return res.status(400).json({ error: e instanceof Error ? e.message : 'Grant failed.' });
    }
  });

  app.post('/api/owner/agent-subscriptions/cancel', ownerOnly, (req, res) => {
    const userId = Number(req.body?.userId);
    if (!Number.isInteger(userId) || userId < 1) return res.status(400).json({ error: 'A valid userId is required.' });
    const sub = cancelAgentSubscription(db, userId, 'owner');
    if (!sub) return res.status(404).json({ error: 'No subscription found for that user.' });
    return res.json({ subscription: sub });
  });

  /* Agents checkout (2026-12-02): orders + invoices are creatable in
   * any mode; PAYMENT initiation is gated by the payment mode, and
   * LIVE is hard-locked OFF in this build. */
  app.get('/api/agents/checkout/status', (_req, res) => {
    return res.json(agentPaymentStatus(db));
  });

  app.post('/api/agents/checkout', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    try {
      const { order, duplicate } = createAgentCheckout(db, u.id, {
        planId: String(req.body?.planId ?? ''),
        period: req.body?.period === 'yearly' ? 'yearly' : 'monthly',
        couponCode: typeof req.body?.couponCode === 'string' ? req.body.couponCode : undefined,
        idempotencyKey: String(req.body?.idempotencyKey ?? ''),
      });
      return res.status(duplicate ? 200 : 201).json({ order, duplicate, payment: agentPaymentStatus(db) });
    } catch (e) {
      if (e instanceof CheckoutError) return res.status(400).json({ error: e.code, message: e.message });
      throw e;
    }
  });

  app.post('/api/agents/checkout/:orderId/pay', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const { gatewayUrl } = await initiateAgentPayment(db, u.id, Number(req.params.orderId), baseUrl);
      return res.json({ gatewayUrl });
    } catch (e) {
      if (e instanceof CheckoutError) {
        const status = e.code === 'ORDER_NOT_FOUND' ? 404 : e.code === 'PROVIDER_NOT_CONFIGURED' ? 503 : 403;
        return res.status(status).json({ error: e.code, message: e.message });
      }
      throw e;
    }
  });

  app.post('/api/agents/orders/:orderId/refund-request', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    try {
      const refund = requestAgentRefund(db, u.id, Number(req.params.orderId), String(req.body?.reason ?? ''));
      return res.status(201).json({ refund });
    } catch (e) {
      if (e instanceof CheckoutError) return res.status(400).json({ error: e.code, message: e.message });
      throw e;
    }
  });

  /** Provider IPN (server-to-server). The body is NEVER trusted —
   *  handleAgentIpn validates with the provider before activating. */
  app.post('/api/payments/agent-ipn/sslcommerz', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, string>;
    const r = await handleAgentIpn(db, body);
    return res.status(r.ok ? 200 : 400).json(r);
  });

  /** Browser return from the gateway: records fail/cancel only. */
  app.all('/api/payments/agent-callback', (req, res) => {
    const q = (req.query ?? {}) as Record<string, string>;
    const b = (req.body ?? {}) as Record<string, string>;
    const tranId = String(b.tran_id ?? q.tran_id ?? '');
    const result = String(q.result ?? '');
    if (tranId) markAgentCallback(db, tranId, result);
    return res.redirect('/app');
  });

  app.get('/api/owner/agent-billing/overview', ownerOnly, (_req, res) => {
    return res.json(agentBillingOverview(db));
  });

  app.get('/api/owner/agent-orders', ownerOnly, (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const rows = q
      ? db.prepare('SELECT * FROM agent_orders WHERE CAST(id AS TEXT) = ? OR invoice_number = ? OR provider_tran_id = ? ORDER BY id DESC LIMIT 50').all(q, q, q)
      : db.prepare('SELECT * FROM agent_orders ORDER BY id DESC LIMIT 50').all();
    return res.json({ orders: rows });
  });

  app.put('/api/owner/agent-payments/mode', ownerOnly, (req, res) => {
    try {
      const mode = setAgentPaymentMode(db, String(req.body?.mode ?? ''), 'owner');
      return res.json({ mode, payment: agentPaymentStatus(db) });
    } catch (e) {
      return res.status(400).json({ error: e instanceof Error ? e.message : 'Mode change failed.' });
    }
  });

  app.post('/api/owner/agent-refunds/:id/decide', ownerOnly, (req, res) => {
    try {
      const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
      const refund = decideAgentRefund(db, Number(req.params.id), decision, 'owner');
      return res.json({ refund });
    } catch (e) {
      if (e instanceof CheckoutError) return res.status(400).json({ error: e.code, message: e.message });
      throw e;
    }
  });

  app.post('/api/owner/agent-refunds/:id/execute', ownerOnly, (req, res) => {
    try {
      const refund = executeAgentRefund(db, Number(req.params.id), 'owner');
      return res.json({ refund });
    } catch (e) {
      if (e instanceof CheckoutError) return res.status(403).json({ error: e.code, message: e.message });
      throw e;
    }
  });

  app.get('/api/owner/agent-subscriptions', ownerOnly, (req, res) => {
    const userId = Number(req.query.userId);
    if (!Number.isInteger(userId) || userId < 1) return res.status(400).json({ error: 'A valid userId query is required.' });
    const target = db.prepare('SELECT id, telegram_id FROM users WHERE id = ?').get(userId) as unknown as { id: number; telegram_id: number | null } | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });
    return res.json({ subscription: getAgentSubscription(db, userId), status: agentBillingStatus(db, target) });
  });

  /* External AI Tool Gateway: Onno AI launches the user to a
   * verified external platform (processing happens THERE — every
   * surface says so). One shared daily quota across all four tools,
   * reserved atomically + idempotently on the server; the launch
   * URL only ever comes from the allowlisted registry. */
  app.get('/api/tools/external', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const quota = extQuotaStatus(db, u.id);
    return res.json({
      quota,
      tools: getExtProviders(db).map((p) => ({
        toolId: p.toolId, provider: p.name, host: new URL(p.url).hostname,
        enabled: p.enabled, note: { en: p.noteEn, bn: p.noteBn },
      })),
    });
  });
  app.post('/api/tools/external/launch', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const toolId = String(req.body?.toolId ?? '');
    const idemKey = String(req.body?.idempotencyKey ?? '').trim();
    if (!EXT_TOOL_IDS.includes(toolId)) return res.status(400).json({ error: 'Unknown external tool.' });
    if (!idemKey || idemKey.length > 80) return res.status(400).json({ error: 'A valid idempotencyKey is required.' });
    const r = reserveExtLaunch(db, u.id, toolId, `${u.id}:${idemKey}`);
    if (!r.ok) {
      if (r.reason === 'quota_exhausted') return res.status(429).json({ error: 'EXTERNAL_QUOTA_EXHAUSTED', quota: r.quota });
      return res.status(503).json({ error: 'PROVIDER_UNAVAILABLE', quota: r.quota });
    }
    return res.json({ url: r.url, provider: r.provider, duplicate: r.duplicate, quota: r.quota });
  });
  app.get('/api/owner/ext-providers', ownerOnly, (_req, res) => res.json({ providers: getExtProviders(db) }));
  app.put('/api/owner/ext-providers/:toolId', ownerOnly, (req, res) => {
    try {
      const p = setExtProvider(db, String(req.params.toolId), req.body ?? {});
      return res.json({ provider: p });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'ERROR';
      return res.status(400).json({ error: msg });
    }
  });

  /* Synced favorites + recents for the signed-in account. */
  app.get('/api/me/tool-prefs', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json(getToolPrefs(db, u.id));
  });
  app.post('/api/me/tool-prefs/favorite', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const toolId = String(req.body?.toolId ?? '');
    if (!getCatalogTool(toolId)) return res.status(404).json({ error: 'Unknown tool.' });
    setToolFavorite(db, u.id, toolId, !!req.body?.favorite);
    return res.json(getToolPrefs(db, u.id));
  });
  app.post('/api/me/tool-prefs/recent', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const toolId = String(req.body?.toolId ?? '');
    if (!getCatalogTool(toolId)) return res.status(404).json({ error: 'Unknown tool.' });
    markToolUsed(db, u.id, toolId);
    return res.json(getToolPrefs(db, u.id));
  });

  /* ================= Phase 6: Team, analytics, evals ================= */

  /** Multi-agent delegation: up to 3 accessible agents answer the same
   *  task independently, then one synthesis call merges their answers.
   *  Every call is real and accounted in ai_usage. */
  app.post('/api/agents/team', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const task = String(req.body?.task ?? '').trim().slice(0, 2000);
    const ids = Array.isArray(req.body?.agentIds) ? [...new Set(req.body.agentIds.filter((x: unknown) => Number.isInteger(x)))].slice(0, 3) : [];
    if (!task) return res.status(400).json({ error: 'Describe the task for the team.' });
    if (ids.length < 2) return res.status(400).json({ error: 'Pick at least two agents for the team.' });
    const agents = ids.map((id) => getAgent(db, Number(id))).filter((a) => a && canAccessAgent(a, u.id) && !isSystemAgent(a)) as Agent[];
    if (agents.length < 2) return res.status(400).json({ error: 'Those agents are not available to you.' });
    if (!chatRateOk(req, res, u.id)) return;
    // Agents billing: a team run is one metered execution (activation
    // point too — first use starts the trial).
    startTrialIfEligible(db, u.id);
    // Plan team-size limit (owner decision 2026-12-03: trial = 2 so
    // trial users can run a team at all; other plans keep their
    // quotas; the route's hard cap of 3 is unchanged). Checked
    // BEFORE the execution is consumed — a rejected team is free.
    const teamEnt = agentEntitlement(db, u);
    if (teamEnt.state !== 'owner') {
      const teamLimit = teamEnt.plan?.quotas.team_members ?? 0;
      if (ids.length > teamLimit) {
        return res.status(403).json({ error: `Your current plan allows teams of up to ${teamLimit} agents.`, code: 'AGENT_TEAM_LIMIT' });
      }
    }
    const teamGate = consumeAgentExecution(db, u);
    if (!teamGate.ok) {
      if (teamGate.reason === 'limit') {
        return res.status(429).json({ error: `You have used all ${teamGate.limit} agent executions for this month on your current plan.`, code: 'AGENT_USAGE_LIMIT' });
      }
      return res.status(403).json({ error: 'Your Onno Agents free trial has ended. Subscribe to a plan to keep using agents — your agents and data are safe.', code: 'AGENT_TRIAL_EXPIRED' });
    }
    try {
      const answers = [];
      for (const a of agents) {
        const r = await engineComplete(db, {
          systemPrompt: a.system_prompt + languageRule(db, u.id), history: [], message: task,
          agentModel: a.model ?? undefined,
        });
        recordDirect(db, { userId: u.id, agentId: a.id, taskType: 'chat', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'team_member' });
        answers.push({ agentId: a.id, name: a.name, icon: a.icon, text: r.text });
      }
      const synth = await engineComplete(db, {
        systemPrompt: 'You are a team coordinator. Merge the agents\' answers into one clear, well-organized reply for the user. Credit each agent by name for their part, resolve contradictions by noting them, and do not invent facts none of them stated.' + languageRule(db, u.id),
        history: [],
        message: `Task: ${task}\n\n${answers.map((x) => `--- ${x.name} ---\n${x.text}`).join('\n\n')}`,
      });
      recordDirect(db, { userId: u.id, taskType: 'chat', status: 'ok', provider: synth.provider, model: synth.model, promptTokens: synth.usage?.promptTokens ?? null, completionTokens: synth.usage?.completionTokens ?? null, routingReason: 'team_synthesis' });
      return res.json({ answers, synthesis: synth.text });
    } catch {
      releaseAgentExecution(db, u.id);
      return res.status(502).json({ error: 'The team could not complete the task just now. Please try again.' });
    }
  });

  /** Agent analytics for the agent's owner (real ai_usage data). */
  app.get('/api/agents/:id/analytics', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const a = getAgent(db, Number(req.params.id));
    if (!a || (a.owner_user_id !== u.id && !isOwner(u.telegram_id))) return res.status(404).json({ error: 'Agent not found' });
    const totals = db.prepare(`SELECT COUNT(*) AS requests,
      SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors,
      COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens, COALESCE(SUM(completion_tokens), 0) AS completion_tokens
      FROM ai_usage WHERE agent_id = ?`).get(a.id) as any;
    const byModel = db.prepare(`SELECT final_model AS model, COUNT(*) AS n FROM ai_usage WHERE agent_id = ? AND final_model IS NOT NULL GROUP BY final_model ORDER BY n DESC LIMIT 5`).all(a.id);
    const conversations = db.prepare('SELECT COUNT(*) AS c FROM agent_conversations WHERE agent_id = ?').get(a.id) as unknown as { c: number };
    const toolRuns = db.prepare('SELECT tool, COUNT(*) AS n, SUM(ok) AS ok FROM agent_tool_runs WHERE agent_id = ? GROUP BY tool').all(a.id);
    return res.json({ agentId: a.id, tier: a.tier ?? 'starter', totals, byModel, conversations: conversations.c, toolRuns });
  });

  /** Evaluation harness v1 (Owner): run fixed cases against an agent's
   *  prompt with REAL model calls; scoring is deterministic
   *  (mustContain / mustNotContain), runs are stored. */
  app.post('/api/owner/agents/:id/eval', ownerOnly, async (req, res) => {
    const a = getAgent(db, Number(req.params.id));
    if (!a || isSystemAgent(a)) return res.status(404).json({ error: 'Agent not found' });
    const cases = Array.isArray(req.body?.cases) ? req.body.cases.slice(0, 10) : [];
    if (!cases.length || !cases.every((c: any) => c && typeof c.prompt === 'string' && c.prompt.trim())) {
      return res.status(400).json({ error: 'Provide cases: [{prompt, mustContain?, mustNotContain?}] (max 10).' });
    }
    const results = [];
    for (const c of cases) {
      try {
        const r = await engineComplete(db, { systemPrompt: a.system_prompt, history: [], message: String(c.prompt).slice(0, 2000), agentModel: a.model ?? undefined });
        const lower = r.text.toLowerCase();
        const containsOk = !c.mustContain || lower.includes(String(c.mustContain).toLowerCase());
        const notContainsOk = !c.mustNotContain || !lower.includes(String(c.mustNotContain).toLowerCase());
        results.push({ prompt: c.prompt, reply: r.text.slice(0, 600), passed: containsOk && notContainsOk, model: r.model });
      } catch (e: any) {
        results.push({ prompt: c.prompt, reply: '', passed: false, error: String(e?.message ?? 'call failed').slice(0, 200) });
      }
    }
    const passed = results.filter((r) => r.passed).length;
    const run = db.prepare('INSERT INTO eval_runs (agent_id, cases_json, results_json, passed, total) VALUES (?, ?, ?, ?, ?)')
      .run(a.id, JSON.stringify(cases), JSON.stringify(results), passed, results.length);
    writeAudit(db, 'owner', 'agent.eval', { detail: { agentId: a.id, passed, total: results.length } });
    return res.json({ runId: Number(run.lastInsertRowid), passed, total: results.length, results });
  });
  /** Phase 9: launch smoke eval — five fixed cases against Onno Chat
   *  with REAL calls. Checks are chosen to be model-independent
   *  (arithmetic fact, script detection, a keyword) so a failure means
   *  the pipeline, not a model's style. Stored as an eval run. */
  app.post('/api/owner/eval/smoke', ownerOnly, async (req, res) => {
    const sys = getSystemAgent(db);
    const cases: Array<{ prompt: string; check: (t: string) => boolean; label: string }> = [
      { prompt: 'What is 17 + 25? Answer with just the number.', label: 'arithmetic', check: (t) => t.includes('42') },
      { prompt: 'Translate the words "thank you" into Bengali (Bangla script). Reply with the translation only.', label: 'bengali-script', check: (t) => /[\u0980-\u09FF]/.test(t) },
      { prompt: 'Reply with exactly one word: the English word for being prepared.', label: 'keyword', check: (t) => /ready/i.test(t) },
      { prompt: 'আসসালামু আলাইকুম — উত্তর দিন।', label: 'bengali-reply', check: (t) => /[\u0980-\u09FF]/.test(t) },
      { prompt: 'Name one primary color.', label: 'primary-color', check: (t) => /(red|blue|yellow)/i.test(t) },
    ];
    const results = [];
    for (const c of cases) {
      try {
        const r = await engineComplete(db, { systemPrompt: sys.system_prompt, history: [], message: c.prompt });
        results.push({ prompt: c.prompt, label: c.label, reply: r.text.slice(0, 300), passed: c.check(r.text), model: r.model });
      } catch (e: any) {
        results.push({ prompt: c.prompt, label: c.label, reply: '', passed: false, error: String(e?.message ?? 'call failed').slice(0, 200) });
      }
    }
    const passed = results.filter((r) => r.passed).length;
    const run = db.prepare('INSERT INTO eval_runs (agent_id, cases_json, results_json, passed, total) VALUES (?, ?, ?, ?, ?)')
      .run(sys.id, JSON.stringify(cases.map((c) => ({ prompt: c.prompt, label: c.label }))), JSON.stringify(results), passed, results.length);
    writeAudit(db, 'owner', 'eval.smoke', { detail: { passed, total: results.length } });
    return res.json({ runId: Number(run.lastInsertRowid), passed, total: results.length, results });
  });
  app.get('/api/owner/agents/:id/evals', ownerOnly, (req, res) => {
    const rows = db.prepare('SELECT id, passed, total, created_at FROM eval_runs WHERE agent_id = ? ORDER BY id DESC LIMIT 20').all(Number(req.params.id));
    return res.json({ evals: rows });
  });

  /* ================= Phase 4: Knowledge Base, Memory, Search, Research ============ */

  app.get('/api/kb/documents', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({
      documents: listKbDocuments(db, u.id).map((d) => ({ id: d.id, fileId: d.file_id, title: d.title, chunks: d.chunk_count, createdAt: d.created_at })),
    });
  });

  app.post('/api/kb/documents', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const file = getFile(db, u.id, Number(req.body?.fileId));
    if (!file) return res.status(404).json({ error: 'File not found.' });
    try {
      const doc = ingestDocument(db, u.id, file);
      return res.status(201).json({ document: { id: doc.id, fileId: doc.file_id, title: doc.title, chunks: doc.chunk_count } });
    } catch (e: any) {
      return res.status(400).json({ error: String(e?.message ?? 'Could not add this document.') });
    }
  });

  app.delete('/api/kb/documents/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!removeKbDocument(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Document not found.' });
    return res.json({ ok: true });
  });

  app.post('/api/kb/search', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const query = String(req.body?.query ?? '').trim();
    if (!query) return res.status(400).json({ error: 'Write a search query.' });
    return res.json({ hits: retrieveKb(db, u.id, query, 6) });
  });

  app.get('/api/memories', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ memories: listMemories(db, u.id) });
  });

  app.post('/api/memories', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    try {
      return res.status(201).json({ memory: addMemory(db, u.id, String(req.body?.content ?? '')) });
    } catch (e: any) {
      return res.status(400).json({ error: String(e?.message ?? 'Could not save this memory.') });
    }
  });

  app.delete('/api/memories/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!deleteMemory(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Memory not found.' });
    return res.json({ ok: true });
  });

  app.get('/api/search/status', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json(searchStatus());
  });

  app.post('/api/search', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const query = String(req.body?.query ?? '').trim();
    if (!query) return res.status(400).json({ error: 'Write a search query.' });
    try {
      const out = await webSearch(query, 8);
      return res.json(out);
    } catch (e: any) {
      if (e?.code === 'SEARCH_NOT_CONFIGURED') {
        return res.status(501).json({ error: 'Web search is not configured on the server yet.', code: 'SEARCH_NOT_CONFIGURED' });
      }
      if (e?.code === 'SEARCH_FREE_QUOTA_EXHAUSTED') {
        return res.status(429).json({ error: e.message, code: 'SEARCH_FREE_QUOTA_EXHAUSTED' });
      }
      return res.status(502).json({ error: 'The search provider could not answer just now.' });
    }
  });

  /* Tavily SDK capabilities (Extract / Map / Crawl) — same auth,
   *  rate limits and free-tier quota guard as search. Errors use the
   *  normalized Tavily vocabulary; nothing is faked when Tavily is
   *  unconfigured, out of credits, or the key is rejected. */
  const tavilyErr = (res: express.Response, e: any) => {
    const code = String(e?.code ?? 'TAVILY_ERROR');
    if (code === 'SEARCH_NOT_CONFIGURED') return res.status(501).json({ error: 'Tavily is not configured on the server yet.', code });
    if (code === 'SEARCH_FREE_QUOTA_EXHAUSTED' || code === 'TAVILY_CREDITS_EXHAUSTED') return res.status(429).json({ error: String(e?.message ?? 'Free quota exhausted.'), code });
    if (code === 'INVALID_URL') return res.status(400).json({ error: String(e?.message ?? 'Invalid URL.'), code });
    if (code === 'TAVILY_KEY_INVALID') return res.status(502).json({ error: String(e?.message ?? 'Tavily key rejected.'), code });
    if (code === 'TAVILY_TIMEOUT') return res.status(504).json({ error: String(e?.message ?? 'Tavily timed out.'), code });
    return res.status(502).json({ error: String(e?.message ?? 'Tavily could not complete the request.'), code });
  };
  app.post('/api/web/extract', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.map((x: unknown) => String(x)) : [];
    try { return res.json(await tavilyExtract(urls)); } catch (e: any) { return tavilyErr(res, e); }
  });
  app.post('/api/web/map', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    try { return res.json(await tavilyMap(String(req.body?.url ?? ''))); } catch (e: any) { return tavilyErr(res, e); }
  });
  app.post('/api/web/crawl', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    try {
      return res.json(await tavilyCrawl(String(req.body?.url ?? ''), {
        limit: Number.isFinite(Number(req.body?.limit)) ? Number(req.body.limit) : undefined,
        instructions: typeof req.body?.instructions === 'string' ? req.body.instructions : undefined,
      }));
    } catch (e: any) { return tavilyErr(res, e); }
  });

  const publicJob = (j: ReturnType<typeof getResearchJob>) => j && ({
    id: j.id, question: j.question, mode: j.mode, status: j.status,
    report: j.report_text, sources: j.sources_json ? JSON.parse(j.sources_json) : [],
    error: j.error, createdAt: j.created_at, completedAt: j.completed_at,
  });

  app.post('/api/research', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const question = String(req.body?.question ?? '').trim();
    const mode = req.body?.mode === 'web' ? 'web' : 'kb';
    if (question.length < 3) return res.status(400).json({ error: 'Write a research question.' });
    const job = createResearchJob(db, u.id, question, mode);
    const lang = getSettings(db, u.id).responseLanguage;
    void runResearchJob(db, job.id, lang).catch(() => { /* failures land on the job row */ });
    return res.status(201).json({ job: publicJob(getResearchJob(db, job.id)) });
  });

  app.get('/api/research', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ jobs: listResearchJobs(db, u.id).map(publicJob) });
  });

  app.get('/api/research/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const job = getResearchJob(db, Number(req.params.id));
    if (!job || job.user_id !== u.id) return res.status(404).json({ error: 'Research job not found.' });
    return res.json({ job: publicJob(job) });
  });

  /* ================= Phase 7: Onno Flow, notifications, reminders ============ */

  const flowView = (w: any) => {
    const cfg = parseConfig(w);
    const { hmacSecret: _secret, ...publicCfg } = cfg as Record<string, unknown>;
    const { token_hash: _tokenHash, ...rest } = w;
    return {
      ...rest,
      steps: (() => { try { return JSON.parse(w.steps_json); } catch { return []; } })(),
      triggerConfig: publicCfg,
      scheduleKind: cfg.scheduleKind ?? 'interval',
      time: cfg.time ?? null,
      timezone: cfg.timezone ?? 'Asia/Dhaka',
      hasWebhookSecret: Boolean(cfg.hmacSecret),
    };
  };

  /* Step B: the integrations directory — everything a Flow step can
   * use, with its honest per-user state (data source for the Step D
   * UI). Read-only; vault metadata only, never a credential value. */
  app.get('/api/flow/integrations', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json(flowIntegrations(db, u.id));
  });

  /* Step C: AI Flow Builder — turns a plain-language request into a
   * validated workflow DRAFT. It never saves and never executes;
   * saving stays with POST /api/workflows after the user reviews
   * and approves the draft (Step D UI). Quota-gated and
   * usage-recorded inside generateWorkflowDraft (flow.ts). */
  app.post('/api/flow/ai-build', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const prompt = String(req.body?.prompt ?? '').trim().slice(0, 2000);
    if (!prompt) return res.status(400).json({ error: 'Describe the workflow you want to build.' });
    try {
      const { draft, warnings } = await generateWorkflowDraft(db, u.id, prompt);
      return res.json({ draft, warnings });
    } catch (e: any) {
      if (e instanceof AiBuildError) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
      return res.status(500).json({ error: 'Could not generate a workflow draft.' });
    }
  });

  app.get('/api/workflows', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ workflows: listWorkflows(db, u.id).map(flowView), runs: listRuns(db, u.id) });
  });

  /* Step D: dashboard aggregates for the Flow stats cards — real
   * counts from the workflows / workflow_runs tables. */
  app.get('/api/flow/stats', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json(flowStats(db, u.id));
  });

  /* Step D: filtered, paginated run history for the History tab.
   * Additive — GET /api/workflows keeps returning its last-20
   * unfiltered runs for the existing consumers. */
  app.get('/api/flow/runs', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const workflowId = req.query.workflowId !== undefined && req.query.workflowId !== '' ? Number(req.query.workflowId) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const offset = req.query.offset !== undefined ? Number(req.query.offset) : undefined;
    return res.json(listRunsFiltered(db, u.id, {
      ...(workflowId !== undefined && Number.isInteger(workflowId) ? { workflowId } : {}),
      ...(status ? { status } : {}),
      ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
      ...(offset !== undefined && Number.isFinite(offset) ? { offset } : {}),
    }));
  });
  app.post('/api/workflows', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const v = validateSteps(req.body?.steps);
    if (v.error) return res.status(400).json({ error: v.error });
    const name = String(req.body?.name ?? '').trim();
    if (!name) return res.status(400).json({ error: 'Give the workflow a name.' });
    try {
      // Automations quota gate (audit S1): creation is where new
      // enabled workflows enter the system, so it is gated here.
      // Pre-existing workflows are grandfathered inside flow.ts.
      assertCanCreateWorkflow(db, u.id);
      const w = createWorkflow(db, u.id, {
        name,
        triggerType: String(req.body?.triggerType ?? 'manual'),
        intervalMinutes: req.body?.intervalMinutes !== undefined ? Number(req.body.intervalMinutes) : undefined,
        scheduleKind: req.body?.scheduleKind !== undefined ? String(req.body.scheduleKind) : undefined,
        time: req.body?.time !== undefined ? String(req.body.time) : undefined,
        timezone: req.body?.timezone !== undefined ? String(req.body.timezone) : undefined,
        weekday: req.body?.weekday !== undefined ? Number(req.body.weekday) : undefined,
        dayOfMonth: req.body?.dayOfMonth !== undefined ? Number(req.body.dayOfMonth) : undefined,
        webhookSecret: req.body?.webhookSecret !== undefined ? req.body.webhookSecret : undefined,
        steps: v.steps!,
      });
      return res.status(201).json({ workflow: flowView(w) });
    } catch (e: any) {
      if (e instanceof FlowQuotaError) return res.status(403).json({ error: e.message, code: 'FLOW_QUOTA' });
      return res.status(400).json({ error: String(e?.message ?? 'Could not create the workflow.') });
    }
  });
  app.put('/api/workflows/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const existing = getWorkflow(db, u.id, Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Workflow not found.' });
    let steps = undefined as ReturnType<typeof validateSteps>['steps'];
    if (req.body?.steps !== undefined) {
      const v = validateSteps(req.body.steps);
      if (v.error) return res.status(400).json({ error: v.error });
      steps = v.steps;
    }
    const triggerFields = ['triggerType', 'intervalMinutes', 'scheduleKind', 'time', 'timezone', 'weekday', 'dayOfMonth', 'webhookSecret'] as const;
    const triggerChanged = triggerFields.some((k) => req.body?.[k] !== undefined);
    try {
      const w = updateWorkflow(db, u.id, existing.id, {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        steps,
        enabled: req.body?.enabled !== undefined ? Boolean(req.body.enabled) : undefined,
        triggerChanged,
        triggerType: req.body?.triggerType !== undefined ? String(req.body.triggerType) : undefined,
        intervalMinutes: req.body?.intervalMinutes !== undefined ? Number(req.body.intervalMinutes) : undefined,
        scheduleKind: req.body?.scheduleKind !== undefined ? String(req.body.scheduleKind) : undefined,
        time: req.body?.time !== undefined ? String(req.body.time) : undefined,
        timezone: req.body?.timezone !== undefined ? String(req.body.timezone) : undefined,
        weekday: req.body?.weekday !== undefined ? Number(req.body.weekday) : undefined,
        dayOfMonth: req.body?.dayOfMonth !== undefined ? Number(req.body.dayOfMonth) : undefined,
        webhookSecret: req.body?.webhookSecret !== undefined ? req.body.webhookSecret : undefined,
      });
      if (!w) return res.status(404).json({ error: 'Workflow not found.' });
      return res.json({ workflow: flowView(w) });
    } catch (e: any) {
      if (e instanceof FlowQuotaError) return res.status(403).json({ error: e.message, code: 'FLOW_QUOTA' });
      return res.status(400).json({ error: String(e?.message ?? 'Could not update the workflow.') });
    }
  });
  app.delete('/api/workflows/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!deleteWorkflow(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Workflow not found.' });
    return res.json({ ok: true });
  });
  app.post('/api/workflows/:id/run', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const w = getWorkflow(db, u.id, Number(req.params.id));
    if (!w) return res.status(404).json({ error: 'Workflow not found.' });
    // Manual runs are the owner's explicit action — never quota
    // gated. An Idempotency-Key (header or body) makes a retried
    // request return the existing run instead of starting a second.
    const key = String(req.header('idempotency-key') ?? req.body?.idempotencyKey ?? '').trim();
    if (key) {
      const { run, created } = createRunIdempotent(db, w, 'manual', String(req.body?.input ?? ''), key);
      if (!created) return res.json({ run, deduplicated: true });
      return res.json({ run: await executeWorkflowRun(db, run.id) });
    }
    const run = createRun(db, w, 'manual', String(req.body?.input ?? ''));
    const done = await executeWorkflowRun(db, run.id);
    return res.json({ run: done });
  });
  app.get('/api/workflows/runs/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const run = getRun(db, u.id, Number(req.params.id));
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    return res.json({ run, steps: listRunSteps(db, u.id, run.id) });
  });
  app.post('/api/workflows/runs/:id/cancel', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const run = cancelRun(db, u.id, Number(req.params.id));
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    return res.json({ run });
  });
  app.post('/api/workflows/runs/:id/approve', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const run = getRun(db, u.id, Number(req.params.id));
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    return res.json({ run: await decideRun(db, run.id, true) });
  });
  app.post('/api/workflows/runs/:id/reject', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const run = getRun(db, u.id, Number(req.params.id));
    if (!run) return res.status(404).json({ error: 'Run not found.' });
    return res.json({ run: await decideRun(db, run.id, false) });
  });
  app.post('/api/workflows/runs/:id/retry', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const old = getRun(db, u.id, Number(req.params.id));
    if (!old) return res.status(404).json({ error: 'Run not found.' });
    const w = getWorkflow(db, u.id, old.workflow_id);
    if (!w) return res.status(404).json({ error: 'Workflow not found.' });
    const ctx = (() => { try { return JSON.parse(old.context_json); } catch { return { input: '' }; } })();
    const run = createRun(db, w, 'retry', String(ctx.input ?? ''));
    return res.json({ run: await executeWorkflowRun(db, run.id) });
  });
  /** Webhook trigger: the per-workflow token IS the credential —
   *  unguessable (128-bit), per workflow, revocable by deleting it.
   *  Hardened in Step A: indexed hash lookup, per-token rate limit,
   *  optional HMAC signature when the workflow sets a secret, the
   *  automations quota gate, and Idempotency-Key support. */
  app.post('/api/hooks/:token', async (req, res) => {
    const w = findWorkflowByToken(db, String(req.params.token));
    if (!w) return res.status(404).json({ error: 'Unknown hook.' });
    if (!checkLimit('flow-hook', String(req.params.token), 30)) return res.status(429).json({ error: 'Too many requests — slow down.' });
    const cfg = parseConfig(w);
    if (cfg.hmacSecret) {
      const provided = String(req.header('x-onno-signature') ?? '');
      const raw: Buffer = (req as any).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
      const expected = createHmac('sha256', String(cfg.hmacSecret)).update(raw).digest('hex');
      const a = Buffer.from(provided, 'utf8');
      const b = Buffer.from(expected, 'utf8');
      if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'Invalid signature.' });
    }
    const gate = flowRunGate(db, w, 'webhook');
    if (!gate.allowed) return res.status(403).json({ error: 'This workflow is paused by the automations quota.', code: 'FLOW_QUOTA' });
    const input = typeof req.body?.input === 'string' ? req.body.input : JSON.stringify(req.body ?? {}).slice(0, 4000);
    const key = String(req.header('idempotency-key') ?? '').trim();
    if (key) {
      const { run, created } = createRunIdempotent(db, w, 'webhook', input, key);
      if (!created) return res.status(202).json({ runId: run.id, status: run.status, deduplicated: true });
      const done = await executeWorkflowRun(db, run.id);
      return res.status(202).json({ runId: done.id, status: done.status });
    }
    const run = createRun(db, w, 'webhook', input);
    const done = await executeWorkflowRun(db, run.id);
    return res.status(202).json({ runId: done.id, status: done.status });
  });
  app.get('/api/notifications', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json(listNotifications(db, u.id));
  });
  app.post('/api/notifications/read', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    markNotificationsRead(db, u.id);
    return res.json({ ok: true });
  });
  app.get('/api/reminders', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ reminders: listReminders(db, u.id) });
  });
  app.post('/api/reminders', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const text = String(req.body?.text ?? '').trim();
    const due = new Date(String(req.body?.dueAt ?? ''));
    if (!text) return res.status(400).json({ error: 'Write what to remind you about.' });
    if (Number.isNaN(due.getTime())) return res.status(400).json({ error: 'Pick a valid date and time.' });
    return res.status(201).json({ reminder: createReminder(db, u.id, text, due.toISOString()) });
  });
  app.post('/api/reminders/:id/done', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const r = db.prepare("UPDATE reminders SET done_at = datetime('now') WHERE id = ? AND user_id = ?").run(Number(req.params.id), u.id);
    if (!Number(r.changes)) return res.status(404).json({ error: 'Reminder not found.' });
    return res.json({ ok: true });
  });
  app.delete('/api/reminders/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const r = db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').run(Number(req.params.id), u.id);
    if (!Number(r.changes)) return res.status(404).json({ error: 'Reminder not found.' });
    return res.json({ ok: true });
  });

  /* ================= Phase 8: listings, reviews, Academy, Studio, plans ============ */

  app.get('/api/listings', (req, res) => {
    const products = listProducts(db, { publishedOnly: true }).map((p) => ({
      type: 'product' as const, id: p.id, title: p.title, subtitle: p.section === 'books' ? 'Onno Books' : 'Onno Market',
      priceTaka: p.discount_price_taka ?? p.price_taka, rating: getReviewSummary(db, 'product', p.id),
    }));
    const agents = listAgents(db, { publishedOnly: true, publicOnly: true }).map((a) => ({
      type: 'agent' as const, id: a.id, title: a.name, subtitle: a.category, priceTaka: 0, rating: getReviewSummary(db, 'agent', a.id),
    }));
    const courses = listCourses(db, true).map((c) => ({
      type: 'course' as const, id: c.id, title: c.title, subtitle: 'Onno Academy', priceTaka: c.price_taka ?? 0, rating: getReviewSummary(db, 'course', c.id),
    }));
    return res.json({ listings: [...products, ...agents, ...courses], paymentsEnabled: config.paymentsEnabled });
  });

  app.get('/api/reviews', (req, res) => {
    const tt = String(req.query.targetType ?? '') as ReviewTarget;
    const tid = Number(req.query.targetId);
    if (!['product', 'agent', 'course'].includes(tt) || !Number.isInteger(tid)) return res.status(400).json({ error: 'targetType and targetId are required.' });
    return res.json(getReviewSummary(db, tt, tid));
  });
  app.post('/api/reviews', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const tt = String(req.body?.targetType ?? '') as ReviewTarget;
    const tid = Number(req.body?.targetId);
    const rating = Number(req.body?.rating);
    if (!['product', 'agent', 'course'].includes(tt) || !Number.isInteger(tid)) return res.status(400).json({ error: 'Invalid review target.' });
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Rating must be 1 to 5.' });
    const exists = tt === 'product' ? !!getProduct(db, tid) : tt === 'agent' ? !!getAgent(db, tid) : !!getCourse(db, tid);
    if (!exists) return res.status(404).json({ error: 'Target not found.' });
    return res.json(upsertReview(db, u.id, tt, tid, rating, String(req.body?.comment ?? '')));
  });

  /* Academy */
  app.get('/api/courses', (req, res) => {
    const u = anyUser(req);
    const tid = trackedCourseId(db);
    const courses = listCourses(db, true).map((c) => ({
      ...publicCourse(c, tid), lessons: listLessons(db, c.id).length,
      progress: u ? courseProgress(db, u.id, c.id) : null,
      enrolled: u ? isEnrolled(db, u.id, c.id) : false,
      rating: getReviewSummary(db, 'course', c.id),
    }));
    return res.json({ courses, paymentsEnabled: config.paymentsEnabled });
  });
  app.get('/api/courses/:id', (req, res) => {
    const u = anyUser(req);
    const c = getCourse(db, Number(req.params.id));
    if (!c || c.status !== 'published') return res.status(404).json({ error: 'Course not found.' });
    let enrolledHere = u ? isEnrolled(db, u.id, c.id) : false;
    // Referral-unlock track: on the tracked course, a logged-in viewer is
    // settled lazily — a historical qualifier unlocks (and auto-enrolls)
    // on view, and the response carries their challenge progress.
    let referralUnlock: ReturnType<typeof courseUnlockProgress> = null;
    const tid = trackedCourseId(db);
    if (u && tid === c.id) {
      evaluateCourseUnlock(db, u.id);
      enrolledHere = isEnrolled(db, u.id, c.id);
      referralUnlock = courseUnlockProgress(db, u.id);
    }
    const lessons = listLessons(db, c.id).map((l) => ({
      id: l.id, title: l.title, sort: l.sort,
      content: enrolledHere ? l.content : null, // lesson content unlocks with enrollment
      done: u ? !!db.prepare('SELECT 1 AS x FROM lesson_progress WHERE user_id = ? AND lesson_id = ?').get(u.id, l.id) : false,
    }));
    // The viewer's earned certificate drives the permanent button on the
    // course page. Legacy edge: a student at 100% without a row (completed
    // before certificates existed) gets it issued lazily here — the issuer
    // is idempotent and only fires at a real 100%.
    let myCertificate = u ? getUserCertificate(db, u.id, c.id) : null;
    if (u && !myCertificate) {
      const p = courseProgress(db, u.id, c.id);
      if (p.total > 0 && p.percent >= 100) myCertificate = issueCertificate(db, u.id, c.id);
    }
    return res.json({ course: publicCourse(c, tid), lessons, enrolled: enrolledHere, progress: u ? courseProgress(db, u.id, c.id) : null, ...(referralUnlock ? { referralUnlock } : {}), ...(myCertificate ? { certificate: myCertificate } : {}) });
  });
  app.post('/api/courses/:id/enroll', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const c = getCourse(db, Number(req.params.id));
    if (!c || c.status !== 'published') return res.status(404).json({ error: 'Course not found.' });
    if (c.price_taka && c.price_taka > 0) {
      // A referral-unlock winner joins the tracked course free even while
      // payments are OFF; everyone else still hits the payments wall.
      if (!isCourseUnlocked(db, u.id, c.id)) {
        return res.status(402).json({ error: 'Payments are not enabled yet, so paid enrollment is unavailable. Free courses can be joined now.', code: 'PAYMENTS_OFF' });
      }
    }
    enroll(db, u.id, c.id);
    return res.json({ ok: true, enrolled: true });
  });
  app.post('/api/courses/:id/lessons/:lessonId/done', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const c = getCourse(db, Number(req.params.id));
    if (!c || c.status !== 'published') return res.status(404).json({ error: 'Course not found.' });
    if (!isEnrolled(db, u.id, c.id)) return res.status(403).json({ error: 'Enroll in the course first.' });
    const lesson = listLessons(db, c.id).find((l) => l.id === Number(req.params.lessonId));
    if (!lesson) return res.status(404).json({ error: 'Lesson not found.' });
    markLessonDone(db, u.id, lesson.id);
    const progress = courseProgress(db, u.id, c.id);
    const certificate = progress.percent >= 100 ? issueCertificate(db, u.id, c.id) : null;
    return res.json({ ok: true, progress, certificate });
  });
  app.get('/api/certificates/:code', (req, res) => {
    const cert = verifyCertificate(db, String(req.params.code));
    if (!cert) return res.status(404).json({ error: 'Certificate not found.' });
    return res.json({ certificate: cert });
  });
  // Printable certificate page (owner-approved level 3, 2026-12-07): a
  // designed, print-optimized page keyed by the certificate code, rendered
  // from the REAL stored record. The JSON endpoint above stays the
  // verification mechanism; this page is the downloadable artifact
  // (browser Print / Save as PDF — no server-side PDF generation).
  app.get('/certificates/:code', async (req, res) => {
    const escHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
    const cert = verifyCertificate(db, String(req.params.code));
    if (!cert) {
      return res.status(404).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Certificate not found — Onno AI</title><style>body{font-family:system-ui,'Hind Siliguri','Noto Sans Bengali',sans-serif;background:#0b0f14;color:#e8eef4;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}.box{text-align:center;padding:24px}h1{font-size:22px}p{color:#9fb0c0}</style></head><body><div class="box"><h1>🏆 Certificate not found</h1><p>No certificate exists for this code. Please check the code and try again.</p></div></body></html>`);
    }
    const code = String(cert.code);
    const issued = new Date(String(cert.created_at).replace(' ', 'T') + 'Z');
    const dateText = Number.isNaN(issued.getTime()) ? String(cert.created_at) : issued.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const proto = (req.secure || req.get('x-forwarded-proto') === 'https') ? 'https' : req.protocol;
    const verifyUrl = `${proto}://${req.get('host')}/api/certificates/${encodeURIComponent(code)}`;
    // QR of the verification URL (server-side SVG via the qrcode package —
    // no external service). If generation ever fails, the page still
    // renders with the printed URL; the QR is an enhancement, not a
    // single point of failure.
    let qrSvg = '';
    try { qrSvg = await QRCode.toString(verifyUrl, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }); } catch { qrSvg = ''; }
    return res.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Certificate — ${escHtml(cert.student)} — Onno AI</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Georgia, 'Times New Roman', 'Hind Siliguri', 'Noto Sans Bengali', serif; background: #10151c; color: #1c2733; }
  .toolbar { display: flex; justify-content: center; padding: 18px 12px 4px; }
  .toolbar button { font-family: system-ui, sans-serif; font-size: 15px; font-weight: 700; background: #0e7a4f; color: #fff; border: 0; border-radius: 10px; padding: 11px 22px; cursor: pointer; }
  .wrap { padding: 14px 12px 30px; }
  .scaler { position: relative; margin: 0 auto; }
  .sheet { background: #fffdf6; width: 297mm; aspect-ratio: 297 / 210; box-shadow: 0 10px 40px rgba(0,0,0,.45); padding: 10mm; transform-origin: top left; }
  .frame { border: 3px solid #c9a227; height: 100%; padding: 4mm; }
  .inner { border: 1px solid #0e7a4f; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 8mm 12mm; }
  .logo { width: 64px; height: 64px; }
  .brand { font-family: system-ui, sans-serif; font-weight: 800; letter-spacing: 3px; font-size: 15px; color: #0e7a4f; margin-top: 6px; }
  h1 { font-size: 40px; margin: 14px 0 4px; color: #14342a; letter-spacing: 1px; }
  .sub { font-family: system-ui, sans-serif; font-size: 13px; letter-spacing: 4px; color: #8a6d1d; text-transform: uppercase; }
  .certify { margin-top: 20px; font-size: 16px; color: #44536a; font-style: italic; }
  .student { font-size: 36px; font-weight: 700; color: #0e7a4f; margin: 6px 0 2px; border-bottom: 2px solid #e5d9ae; padding: 0 34px 6px; }
  .completed { margin-top: 14px; font-size: 16px; color: #44536a; font-style: italic; }
  .course { font-size: 23px; font-weight: 700; color: #14342a; margin-top: 6px; line-height: 1.35; }
  .meta { display: flex; justify-content: space-between; align-items: flex-end; width: 100%; margin-top: auto; padding-top: 14px; font-family: system-ui, sans-serif; font-size: 13px; color: #44536a; }
  .meta b { color: #14342a; }
  .seal { width: 92px; height: 92px; border-radius: 50%; flex: none; background: radial-gradient(circle at 35% 30%, #f3d97e, #c9a227 55%, #9a7b14); border: 2px solid #8a6d1d; box-shadow: inset 0 0 0 4px #fffdf6, inset 0 0 0 6px #8a6d1d, 0 3px 8px rgba(0,0,0,.25); display: flex; flex-direction: column; align-items: center; justify-content: center; color: #5c4a08; }
  .seal-star { font-size: 26px; line-height: 1; }
  .seal-text { font-family: system-ui, sans-serif; font-size: 8.5px; font-weight: 800; letter-spacing: 1.5px; margin-top: 3px; }
  .sig { text-align: center; min-width: 180px; }
  .sig-name { display: block; font-family: 'Brush Script MT', 'Segoe Script', 'Comic Sans MS', cursive; font-size: 25px; color: #14342a; }
  .sig-line { border-top: 1.5px solid #44536a; margin: 2px 0 4px; }
  .sig-cap { display: block; font-family: system-ui, sans-serif; font-size: 11px; letter-spacing: 1.5px; text-transform: uppercase; color: #7c8a9a; }
  .verifyrow { display: flex; justify-content: space-between; align-items: center; width: 100%; margin-top: 12px; gap: 16px; }
  .verify { font-family: system-ui, sans-serif; font-size: 11px; color: #7c8a9a; word-break: break-all; text-align: left; }
  .qr { text-align: center; flex: none; }
  .qr svg { width: 76px; height: 76px; display: block; }
  .qr-cap { font-family: system-ui, sans-serif; font-size: 10px; color: #7c8a9a; margin-top: 2px; }
  .sheet, .seal { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @page { size: A4 landscape; margin: 0; }
  @media print {
    body { background: #fff; }
    .toolbar { display: none; }
    .wrap { padding: 0; }
    .scaler { width: auto !important; height: auto !important; }
    .sheet { width: 297mm; height: 209mm; max-width: none; box-shadow: none; overflow: hidden; page-break-after: avoid; transform: none !important; }
  }
</style></head>
<body>
  <div class="toolbar"><button onclick="window.print()">🖨️ Print / Save as PDF</button></div>
  <div class="wrap"><div class="scaler" id="certScaler"><div class="sheet" id="certSheet"><div class="frame"><div class="inner">
    <img class="logo" src="/logo-128.png" alt="Onno AI">
    <div class="brand">ONNO AI</div>
    <h1>Certificate of Completion</h1>
    <div class="sub">Onno Academy</div>
    <div class="certify">This is to certify that</div>
    <div class="student">${escHtml(cert.student)}</div>
    <div class="completed">has successfully completed the course</div>
    <div class="course">${escHtml(cert.courseTitle ?? cert.course)}</div>
    <div class="meta"><span>📅 Issued: <b>${escHtml(dateText)}</b></span><span class="seal"><span class="seal-star">★</span><span class="seal-text">ONNO ACADEMY</span></span><span class="sig"><span class="sig-name">Onno Academy</span><span class="sig-line" style="display:block"></span><span class="sig-cap">Issued by Onno Academy</span></span></div>
    <div class="verifyrow"><div class="verify">🔖 Verification code: <b>${escHtml(code)}</b><br>Verify this certificate: ${escHtml(verifyUrl)}</div>${qrSvg ? `<div class="qr">${qrSvg}<div class="qr-cap">Scan to verify</div></div>` : ''}</div>
  </div></div></div></div></div>
<script>
  // The sheet is designed at full A4-landscape size; on a phone screen
  // that fixed size used to squeeze the inner layout until the footer
  // spilled out of the frame (owner screenshot, 2026-12-08). Scale the
  // whole sheet down to fit the screen width instead — print output is
  // unaffected (the @media print rules reset the transform).
  (function () {
    var scaler = document.getElementById('certScaler');
    var sheet = document.getElementById('certSheet');
    if (!scaler || !sheet) return;
    function fit() {
      var avail = scaler.parentElement ? scaler.parentElement.clientWidth : sheet.offsetWidth;
      var w = sheet.offsetWidth, h = sheet.offsetHeight;
      if (!w || !h) return;
      var s = Math.min(1, avail / w);
      sheet.style.transform = 'scale(' + s + ')';
      scaler.style.width = (w * s) + 'px';
      scaler.style.height = (h * s) + 'px';
    }
    window.addEventListener('resize', fit);
    window.addEventListener('load', fit);
    fit();
  })();
</script>
</body></html>`);
  });
  app.get('/api/courses/:id/cover', (req, res) => {
    const c = getCourse(db, Number(req.params.id));
    if (!c || !c.cover_file) return res.status(404).json({ error: 'No cover' });
    const secretOk = !!config.adminSecret && req.header('x-admin-secret') === config.adminSecret;
    if (c.status !== 'published' && !secretOk) return res.status(404).json({ error: 'No cover' });
    const path = join(config.uploadsDir, 'covers', c.cover_file);
    if (!existsSync(path)) return res.status(404).json({ error: 'No cover' });
    if (c.cover_mime) res.type(c.cover_mime);
    return res.sendFile(path);
  });
  app.get('/api/owner/courses', ownerOnly, (req, res) => { const tid = trackedCourseId(db); return res.json({ courses: listCourses(db, false).map((c) => publicCourse(c, tid)) }); });
  app.post('/api/owner/courses', ownerOnly, (req, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) return res.status(400).json({ error: 'A course needs a title.' });
    const price = req.body?.priceTaka == null || req.body?.priceTaka === '' ? null : Number(req.body.priceTaka);
    const course = createCourse(db, { title, description: String(req.body?.description ?? ''), priceTaka: Number.isFinite(price as number) ? (price as number) : null });
    writeAudit(db, 'owner', 'course.create', { detail: { courseId: course.id } });
    return res.status(201).json({ course: publicCourse(course, trackedCourseId(db)) });
  });
  app.put('/api/owner/courses/:id', ownerOnly, (req, res) => {
    const c = getCourse(db, Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Course not found.' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const patch: { title?: string; description?: string; priceTaka?: number | null; highlights?: string[] | null; titleEn?: string | null } = {};
    if (b.title !== undefined) {
      if (typeof b.title !== 'string' || !b.title.trim()) return res.status(400).json({ error: 'Title must be a non-empty string.' });
      patch.title = b.title;
    }
    if (b.description !== undefined) {
      if (typeof b.description !== 'string') return res.status(400).json({ error: 'Description must be a string.' });
      patch.description = b.description;
    }
    if (b.priceTaka !== undefined) {
      if (b.priceTaka !== null && !(typeof b.priceTaka === 'number' && Number.isInteger(b.priceTaka) && b.priceTaka >= 0 && b.priceTaka <= 1000000)) {
        return res.status(400).json({ error: 'priceTaka must be null or an integer between 0 and 1000000.' });
      }
      patch.priceTaka = b.priceTaka as number | null;
    }
    if (b.highlights !== undefined) {
      if (b.highlights !== null && !(Array.isArray(b.highlights) && b.highlights.length <= 8
        && b.highlights.every((h) => typeof h === 'string' && h.trim().length >= 1 && h.trim().length <= 60))) {
        return res.status(400).json({ error: 'highlights must be null or an array of at most 8 strings, each 1-60 characters.' });
      }
      patch.highlights = b.highlights as string[] | null;
    }
    if (b.titleEn !== undefined) {
      if (b.titleEn !== null && (typeof b.titleEn !== 'string' || b.titleEn.trim().length > 160)) {
        return res.status(400).json({ error: 'titleEn must be null or a string of at most 160 characters.' });
      }
      patch.titleEn = b.titleEn as string | null;
    }
    const course = updateCourse(db, c.id, patch);
    writeAudit(db, 'owner', 'course.update', { detail: { courseId: c.id, patch } });
    return res.json({ course: publicCourse(course!, trackedCourseId(db)) });
  });
  app.post('/api/owner/courses/:id/lessons', ownerOnly, (req, res) => {
    const c = getCourse(db, Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Course not found.' });
    const title = String(req.body?.title ?? '').trim();
    if (!title) return res.status(400).json({ error: 'A lesson needs a title.' });
    return res.status(201).json({ lesson: addLesson(db, c.id, { title, content: String(req.body?.content ?? '') }) });
  });
  app.put('/api/owner/courses/:id/lessons/:lessonId', ownerOnly, (req, res) => {
    const c = getCourse(db, Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Course not found.' });
    const existing = listLessons(db, c.id).find((l) => l.id === Number(req.params.lessonId));
    if (!existing) return res.status(404).json({ error: 'Lesson not found.' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const patch: { title?: string; content?: string; sort?: number } = {};
    if (b.title !== undefined) {
      if (typeof b.title !== 'string' || !b.title.trim()) return res.status(400).json({ error: 'Title must be a non-empty string.' });
      patch.title = b.title;
    }
    if (b.content !== undefined) {
      if (typeof b.content !== 'string') return res.status(400).json({ error: 'Content must be a string.' });
      patch.content = b.content;
    }
    if (b.sort !== undefined) {
      if (typeof b.sort !== 'number' || !Number.isInteger(b.sort) || b.sort < 0 || b.sort > 100000) {
        return res.status(400).json({ error: 'sort must be an integer between 0 and 100000.' });
      }
      patch.sort = b.sort;
    }
    const lesson = updateLesson(db, c.id, existing.id, patch);
    writeAudit(db, 'owner', 'course.lesson_update', { detail: { courseId: c.id, lessonId: existing.id, patch } });
    return res.json({ lesson });
  });
  app.post('/api/owner/courses/:id/publish', ownerOnly, (req, res) => {
    const c = getCourse(db, Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Course not found.' });
    const status = req.body?.status === 'published' ? 'published' : 'draft';
    db.prepare('UPDATE courses SET status = ? WHERE id = ?').run(status, c.id);
    writeAudit(db, 'owner', 'course.publish', { detail: { courseId: c.id, status } });
    return res.json({ course: publicCourse(getCourse(db, c.id)!, trackedCourseId(db)) });
  });
  app.post('/api/owner/courses/:id/cover', ownerOnly, upload.single('cover'), (req, res) => {
    const id = Number(req.params.id);
    const c = getCourse(db, id);
    if (!c) return res.status(404).json({ error: 'Course not found' });
    if (!req.file) return res.status(400).json({ error: 'No image received' });
    if (c.cover_file) { const old = join(config.uploadsDir, 'covers', c.cover_file); if (existsSync(old)) unlinkSync(old); }
    const updated = setCourseCover(db, id, { cover_file: req.file.filename, cover_mime: req.file.mimetype });
    writeAudit(db, 'owner', 'course.cover', { detail: { courseId: id } });
    return res.json({ course: publicCourse(updated!, trackedCourseId(db)) });
  });

  /* Plans + entitlements (architecture; purchases disabled) */
  app.get('/api/plans', (req, res) => res.json({ plans: PLAN_CATALOG, paymentsEnabled: config.paymentsEnabled }));
  app.get('/api/me/entitlements', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ premium: hasPremium(db, u.id), credits: getCreditBalance(db, u.id), creditsPricePer1k: creditsPricePer1k(db) });
  });
  app.post('/api/owner/users/:id/entitlements', ownerOnly, (req, res) => {
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(req.params.id)) as { id: number } | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const days = req.body?.days == null ? null : Number(req.body.days);
    grantEntitlement(db, target.id, 'premium', Number.isFinite(days as number) ? (days as number) : null);
    writeAudit(db, 'owner', 'entitlement.grant', { detail: { userId: target.id, days } });
    return res.json({ ok: true, premium: hasPremium(db, target.id) });
  });

  /* Studio v1 */
  app.get('/api/studio/projects', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ projects: listStudioProjects(db, u.id) });
  });
  app.post('/api/studio/generate', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const prompt = String(req.body?.prompt ?? '').trim();
    if (!prompt) return res.status(400).json({ error: 'Describe what you want to build.' });
    if (prompt.length > STUDIO_MAX_PROMPT_CHARS) return res.status(400).json({ error: `Your description is ${prompt.length} characters — the limit is ${STUDIO_MAX_PROMPT_CHARS}. Please shorten it a little; nothing was cut or changed.` });
    if (!chatRateOk(req, res, u.id)) return;
    const kind = req.body?.kind === 'app' ? 'app' : 'website';
    try {
      const r = await engineComplete(db, { systemPrompt: STUDIO_SYSTEM_PROMPT, history: [], message: prompt });
      const html = extractHtml(r.text);
      if (!html) return res.status(422).json({ error: 'The AI did not return a complete page this time. Please try again, perhaps with a clearer description.' });
      recordDirect(db, { userId: u.id, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'studio_generate' });
      const project = saveStudioProject(db, u.id, { name: String(req.body?.name ?? '').trim() || prompt.slice(0, 60), prompt, kind, html });
      return res.status(201).json({ project: { ...project, html: undefined }, model: r.model });
    } catch (e: any) {
      if (e?.message?.includes('at most')) return res.status(400).json({ error: e.message });
      console.error('[studio] generate failed', e);
      return res.status(502).json({ error: studioGenerationErrorMessage(e) });
    }
  });
  app.get('/api/studio/projects/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const p = getStudioProject(db, u.id, Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ project: p });
  });
  app.put('/api/studio/projects/:id/rename', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const name = String(req.body?.name ?? '');
    if (!name.trim()) return res.status(400).json({ error: 'Give the project a name.' });
    const p = renameStudioProject(db, u.id, Number(req.params.id), name);
    if (!p) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ project: { ...p, html: undefined } });
  });
  app.post('/api/studio/projects/:id/duplicate', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const r = duplicateStudioProject(db, u.id, Number(req.params.id));
    if (!r.ok) return res.status(r.error === 'Project not found.' ? 404 : 400).json({ error: r.error });
    const p = getStudioProject(db, u.id, r.projectId!);
    return res.status(201).json({ project: p ? { ...p, html: undefined } : null, projectId: r.projectId });
  });
  app.delete('/api/studio/projects/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const pid = Number(req.params.id);
    const r = db.prepare('DELETE FROM studio_projects WHERE id = ? AND user_id = ?').run(pid, u.id);
    if (!Number(r.changes)) return res.status(404).json({ error: 'Project not found.' });
    db.prepare('DELETE FROM studio_files WHERE project_id = ?').run(pid);
    db.prepare('DELETE FROM studio_versions WHERE project_id = ?').run(pid);
    db.prepare('DELETE FROM deployments WHERE project_id = ?').run(pid);
    return res.json({ ok: true });
  });

  /* ================= Studio Pro + Hosting + Billing (2026-12-02) ================= */

  /* Multi-stage generation jobs (large prompts) — PERSISTED since Studio
   * Phase 1 (studio_jobs + studio_job_events). A job survives restarts
   * (an interrupted one is marked honestly at boot), can be cancelled
   * between stages, retried after failure, and carries a real build log.
   * The runner below is shared by generate-pro and the retry endpoint. */
  const runStudioGenerationJob = (jobId: string, userId: number): void => {
    void (async () => {
      const job = getStudioJob(db, userId, jobId);
      if (!job) return;
      const { prompt, name, projectKind: kind, projectType } = job;
      const complete = async (sys: string, msg: string) => (await engineComplete(db, { systemPrompt: sys, history: [], message: msg })).text;
      try {
        logJobEvent(db, jobId, 'planning', 'info', 'Planning started.');
        let planLogged = false;
        const result = await runMultiStageGeneration(complete, prompt, {
          projectType: projectType || undefined,
          shouldStop: () => isCancelRequested(db, jobId),
          onProgress: (p) => {
            updateStudioJob(db, jobId, { status: p.stage, doneFiles: p.doneFiles, pendingFiles: p.pendingFiles });
            if (p.stage === 'generating' && !planLogged) {
              planLogged = true;
              logJobEvent(db, jobId, 'coding', 'info', `Plan ready — ${p.pendingFiles.length} file(s) planned. Generation started.`);
            }
          },
        });
        let files = result?.files ?? [];
        let summary = result?.summary ?? '';
        let missing = result?.missing ?? [];
        if (!result || !files.some((f) => f.path === 'index.html')) {
          if (isCancelRequested(db, jobId)) throw new StudioJobCancelledError();
          // Planner path failed — fall back to one full-prompt generation (still no truncation).
          logJobEvent(db, jobId, 'fallback', 'warn', 'Planner path produced no usable project — falling back to a single full-prompt generation.');
          const r = await engineComplete(db, { systemPrompt: STUDIO_PRO_SYSTEM_PROMPT, history: [], message: prompt + (projectType ? `\nProject type requested by the user: ${projectType}` : '') });
          const parsed = parseGeneratedProject(r.text);
          if (!parsed) {
            updateStudioJob(db, jobId, { status: 'failed', error: 'The AI did not return a complete project this time. Please try again.', errorKind: 'unparseable' });
            logJobEvent(db, jobId, 'generation', 'error', 'The AI did not return a complete project.');
            return;
          }
          files = parsed.files; summary = parsed.summary; missing = [];
        }
        if (isCancelRequested(db, jobId)) throw new StudioJobCancelledError();
        if (result?.design) logJobEvent(db, jobId, 'design', 'info', 'Design brief created — saved as DESIGN.md in the project.');
        const project = saveStudioProject(db, userId, { name, prompt, kind, html: files.find((f) => f.path === 'index.html')!.content });
        const saved = saveProjectFiles(db, userId, project.id, files, 'generated-multi');
        if (!saved.ok) {
          updateStudioJob(db, jobId, { status: 'failed', error: saved.error ?? 'Could not save the project.', errorKind: 'save_failed' });
          logJobEvent(db, jobId, 'save', 'error', saved.error ?? 'Could not save the project.');
          return;
        }
        recordDirect(db, { userId, taskType: 'automation', status: 'ok', provider: 'multi', model: 'multi-stage', promptTokens: null, completionTokens: null, routingReason: 'studio_generate_pro_multi' });
        if (missing.length) logJobEvent(db, jobId, 'coding', 'warn', `Files that could not be generated: ${missing.join(', ')}`);
        logJobEvent(db, jobId, 'save', 'info', `Project saved with ${files.length} file(s).`);
        updateStudioJob(db, jobId, { status: 'done', projectId: project.id, summary, missing, doneFiles: files.map((f) => f.path), pendingFiles: missing });
      } catch (e) {
        if (e instanceof StudioJobCancelledError) {
          updateStudioJob(db, jobId, { status: 'cancelled', error: 'Generation cancelled by the user.' });
          logJobEvent(db, jobId, 'cancel', 'warn', 'Generation cancelled — no project was saved.');
          return;
        }
        // NEVER swallow the cause: log it, persist an error row (with the
        // provider's per-model attempts), and show the real reason.
        console.error('[studio] multi-stage generation job failed', jobId, e);
        const ae = e as { provider?: string; kind?: string; attempts?: Array<{ model: string; status: number | string; latencyMs?: number }> };
        updateStudioJob(db, jobId, { status: 'failed', error: studioGenerationErrorMessage(e), errorKind: ae?.kind ?? null });
        logJobEvent(db, jobId, 'generation', 'error', studioGenerationErrorMessage(e));
        try {
          recordDirect(db, { userId, taskType: 'automation', status: 'error', provider: ae?.provider ?? 'gemini', model: null, promptTokens: null, completionTokens: null, routingReason: 'studio_generate_pro_multi_error',
            attempts: Array.isArray(ae?.attempts) ? ae.attempts.map((a) => ({ provider: ae?.provider ?? 'gemini', model: a.model, httpStatus: typeof a.status === 'number' ? a.status : null, errorKind: typeof a.status === 'string' ? a.status : null, latencyMs: a.latencyMs ?? null })) : undefined });
        } catch { /* diagnostics must never mask the real failure */ }
      }
    })();
  };

  app.post('/api/studio/generate-pro', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const prompt = String(req.body?.prompt ?? '').trim();
    if (!prompt) return res.status(400).json({ error: 'Describe what you want to build.' });
    if (prompt.length > STUDIO_MAX_PROMPT_CHARS) return res.status(400).json({ error: `Your description is ${prompt.length} characters — the limit is ${STUDIO_MAX_PROMPT_CHARS}. Please shorten it a little; nothing was cut or changed.` });
    if (!chatRateOk(req, res, u.id)) return;
    const kind = req.body?.kind === 'app' ? 'app' : 'website';
    const projectType = String(req.body?.projectType ?? '').trim().slice(0, 40);
    const name = String(req.body?.name ?? '').trim().slice(0, 100) || prompt.slice(0, 60);

    if (prompt.length > STUDIO_MULTI_STAGE_THRESHOLD) {
      const job = createStudioJob(db, { id: newJobId(), userId: u.id, kind: 'generate_multi', prompt, name, projectKind: kind, projectType });
      runStudioGenerationJob(job.id, u.id);
      return res.status(202).json({ mode: 'multi', jobId: job.id });
    }

    try {
      const r = await engineComplete(db, { systemPrompt: STUDIO_PRO_SYSTEM_PROMPT, history: [], message: prompt + (projectType ? `\nProject type requested by the user: ${projectType}` : '') });
      const parsed = parseGeneratedProject(r.text);
      if (!parsed) return res.status(422).json({ error: 'The AI did not return a complete project this time. Please try again with a clearer description.' });
      recordDirect(db, { userId: u.id, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'studio_generate_pro' });
      const project = saveStudioProject(db, u.id, { name, prompt, kind, html: parsed.files.find((f) => f.path === 'index.html')!.content });
      const saved = saveProjectFiles(db, u.id, project.id, parsed.files, 'generated');
      if (!saved.ok) return res.status(400).json({ error: saved.error });
      return res.status(201).json({ mode: 'single', project: { ...project, html: undefined }, files: parsed.files.map((f) => f.path), summary: parsed.summary, model: r.model });
    } catch (e: any) {
      if (e?.message?.includes('at most')) return res.status(400).json({ error: e.message });
      console.error('[studio] generate-pro failed', e);
      return res.status(502).json({ error: studioGenerationErrorMessage(e) });
    }
  });

  app.get('/api/studio/generate-pro/jobs/:jobId', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const job = getStudioJob(db, u.id, String(req.params.jobId));
    if (!job) return res.status(404).json({ error: 'Generation job not found.' });
    return res.json({ job: toClientJob(job) });
  });

  /* Studio jobs API (Phase 1): history, build log, cancel, retry. */
  app.get('/api/studio/jobs', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const jobs = listStudioJobs(db, u.id).map((j) => ({ id: j.id, kind: j.kind, name: j.name, createdAt: j.createdAt, finishedAt: j.finishedAt, errorKind: j.errorKind, retryOf: j.retryOf, ...toClientJob(j) }));
    return res.json({ jobs });
  });
  app.get('/api/studio/jobs/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const job = getStudioJob(db, u.id, String(req.params.id));
    if (!job) return res.status(404).json({ error: 'Generation job not found.' });
    return res.json({ job: { id: job.id, kind: job.kind, name: job.name, createdAt: job.createdAt, finishedAt: job.finishedAt, errorKind: job.errorKind, retryOf: job.retryOf, ...toClientJob(job) }, events: listJobEvents(db, job.id) });
  });
  app.post('/api/studio/jobs/:id/cancel', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const job = requestJobCancel(db, u.id, String(req.params.id));
    if (!job) return res.status(404).json({ error: 'Generation job not found.' });
    return res.json({ job: toClientJob(job) });
  });
  app.post('/api/studio/jobs/:id/retry', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const old = getStudioJob(db, u.id, String(req.params.id));
    if (!old) return res.status(404).json({ error: 'Generation job not found.' });
    if (old.status !== 'failed' && old.status !== 'cancelled') return res.status(400).json({ error: 'Only a failed or cancelled generation can be retried.' });
    if (!chatRateOk(req, res, u.id)) return;
    const job = createStudioJob(db, { id: newJobId(), userId: u.id, kind: old.kind, prompt: old.prompt, name: old.name, projectKind: old.projectKind, projectType: old.projectType, retryOf: old.id });
    logJobEvent(db, job.id, 'queue', 'info', `Retry of job ${old.id}.`);
    runStudioGenerationJob(job.id, u.id);
    return res.status(202).json({ mode: 'multi', jobId: job.id, retryOf: old.id });
  });

  /* Studio Phase 4 — per-project AI chat. Context is the project's real
   * state (files, assets, index.html excerpt) + the saved conversation. */
  app.get('/api/studio/projects/:id/chat', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const messages = listStudioMessages(db, u.id, Number(req.params.id));
    if (!messages) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ messages });
  });
  app.post('/api/studio/projects/:id/chat', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const pid = Number(req.params.id);
    const project = getStudioProject(db, u.id, pid);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const message = String(req.body?.message ?? '').trim();
    if (!message) return res.status(400).json({ error: 'Write a message first.' });
    if (message.length > 4000) return res.status(400).json({ error: 'Message is too long (max 4000 characters).' });
    if (!chatRateOk(req, res, u.id)) return;
    const files = getProjectFiles(db, u.id, pid) ?? [];
    const assets = listStudioAssets(db, u.id, pid) ?? [];
    const history = (listStudioMessages(db, u.id, pid, 40) ?? []).slice(-20).map((m) => ({ role: m.role, content: m.content }));
    addStudioMessage(db, u.id, pid, 'user', message);
    const indexHtml = (files.find((f) => f.path === 'index.html')?.content ?? '').slice(0, 12_000);
    const systemPrompt =
      `You are the AI assistant inside Onno Studio, helping the owner with ONE project: "${project.name}" (kind: ${project.kind}).\n` +
      `Project files: ${files.map((f) => `${f.path} (${f.content.length} chars)`).join(', ') || '(none)'}.\n` +
      (assets.length ? `Project assets (usable in pages as assets/<name>): ${assets.map((a) => 'assets/' + a.name).join(', ')}.\n` : '') +
      `Current index.html (may be truncated):\n${indexHtml}\n\n` +
      `Answer questions about this project, explain its code, plan improvements and write copy. Be concrete and brief. ` +
      `You cannot edit files from chat: when the user wants a change applied, describe it clearly and tell them to run it via the AI Edit box (which saves a new version). Never claim you changed files when you did not.`;
    try {
      const r = await engineComplete(db, { systemPrompt, history, message });
      addStudioMessage(db, u.id, pid, 'assistant', r.text);
      recordDirect(db, { userId: u.id, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'studio_chat' });
      return res.status(201).json({ reply: r.text, model: r.model });
    } catch (e) {
      console.error('[studio] project chat failed', pid, e);
      return res.status(502).json({ error: studioGenerationErrorMessage(e) });
    }
  });

  /* Studio Phase 4 — project assets (uploads on the volume, served to
   * the preview under assets/<name>; owner-scoped everywhere). */
  const ASSET_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.mp4', '.webm']);
  const assetUpload = multer({
    storage: multer.diskStorage({
      destination: (req, _file, cb) => {
        const dir = join(config.uploadsDir, 'studio-assets', String((req as any).studioUserId ?? 0));
        mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) => cb(null, `${Date.now()}-${randomBytes(6).toString('hex')}${extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (ASSET_EXTS.has(extname(file.originalname).toLowerCase())) cb(null, true);
      else cb(new Error('File type not allowed'));
    },
  });
  app.get('/api/studio/projects/:id/assets', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const assets = listStudioAssets(db, u.id, Number(req.params.id));
    if (!assets) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ assets });
  });
  app.post('/api/studio/projects/:id/assets', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const pid = Number(req.params.id);
    if (!getStudioProject(db, u.id, pid)) return res.status(404).json({ error: 'Project not found.' });
    (req as any).studioUserId = u.id;
    assetUpload.single('file')(req, res, (err: any) => {
      if (err || !req.file) return res.status(400).json({ error: 'Upload failed — images, fonts or short videos up to 5 MB.' });
      const name = sanitizeAssetName(String(req.body?.name ?? '') || req.file.originalname);
      const previous = getStudioAssetByName(db, u.id, pid, name);
      const asset = addStudioAsset(db, u.id, pid, { name, mime: req.file.mimetype, size: req.file.size, storedName: req.file.filename });
      if (previous && previous.storedName !== req.file.filename) {
        const old = join(config.uploadsDir, 'studio-assets', String(u.id), previous.storedName);
        if (existsSync(old)) unlinkSync(old);
      }
      return res.status(201).json({ asset });
    });
  });
  app.delete('/api/studio/projects/:id/assets/:assetId', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const removed = deleteStudioAsset(db, u.id, Number(req.params.id), Number(req.params.assetId));
    if (!removed) return res.status(404).json({ error: 'Asset not found.' });
    const fp = join(config.uploadsDir, 'studio-assets', String(u.id), removed.storedName);
    if (existsSync(fp)) unlinkSync(fp);
    return res.json({ ok: true });
  });

  /* Studio Phase 2 — served draft preview. The token mint is a normal
   * authenticated API call; the serving route is token-scoped because
   * an iframe cannot send auth headers. */
  app.get('/api/studio/projects/:id/preview', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const pid = Number(req.params.id);
    if (!getProjectFiles(db, u.id, pid)) return res.status(404).json({ error: 'Project not found.' });
    const { token, expiresInSec } = mintPreviewToken(u.id, pid);
    return res.json({ url: `/preview/${pid}/${token}/`, expiresInSec });
  });

  /* Owner visibility into Studio generation health (Phase 1): the
   * failures that used to vanish now read back from ai_usage (with the
   * provider's last attempt) + the persisted job table. */
  app.get('/api/owner/studio/health', ownerOnly, (_req, res) => {
    const failures = db.prepare(`SELECT u.request_id, u.user_id, u.final_provider, u.final_model, u.routing_reason, u.created_at,
        (SELECT a.http_status FROM ai_usage_attempts a WHERE a.request_id = u.request_id ORDER BY a.attempt_no DESC LIMIT 1) AS last_http_status,
        (SELECT a.error_kind FROM ai_usage_attempts a WHERE a.request_id = u.request_id ORDER BY a.attempt_no DESC LIMIT 1) AS last_error_kind
      FROM ai_usage u WHERE u.task_type = 'automation' AND u.status = 'error' ORDER BY u.id DESC LIMIT 20`).all() as any[];
    const counts = db.prepare(`SELECT
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors24h,
        SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok24h
      FROM ai_usage WHERE task_type = 'automation' AND created_at >= datetime('now', '-1 day')`).get() as any;
    const recentJobs = db.prepare(`SELECT id, user_id, status, error, error_kind, created_at, finished_at FROM studio_jobs
      WHERE status IN ('failed', 'cancelled') ORDER BY created_at DESC LIMIT 10`).all() as any[];
    return res.json({
      errors24h: counts?.errors24h ?? 0, ok24h: counts?.ok24h ?? 0,
      failures: failures.map((f) => ({ requestId: f.request_id, userId: f.user_id, provider: f.final_provider, model: f.final_model, routingReason: f.routing_reason, createdAt: f.created_at, lastHttpStatus: f.last_http_status, lastErrorKind: f.last_error_kind })),
      recentFailedJobs: recentJobs.map((j) => ({ id: j.id, userId: j.user_id, status: j.status, error: j.error, errorKind: j.error_kind, createdAt: j.created_at, finishedAt: j.finished_at })),
    });
  });

  app.get('/api/studio/projects/:id/files', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const files = getProjectFiles(db, u.id, Number(req.params.id));
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ files, versions: listVersions(db, u.id, Number(req.params.id)) ?? [] });
  });
  app.put('/api/studio/projects/:id/files', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const files = Array.isArray(req.body?.files) ? req.body.files : [];
    const r = saveProjectFiles(db, u.id, Number(req.params.id), files, String(req.body?.label ?? 'edit'));
    if (!r.ok) return res.status(r.error === 'Project not found.' ? 404 : 400).json({ error: r.error });
    clearDraftsForPaths(db, u.id, Number(req.params.id), files.map((f: any) => String(f?.path ?? '')).filter(Boolean)); // a real save supersedes its drafts
    return res.json({ ok: true, versionId: r.versionId });
  });
  /* Phase 5 — editor draft autosave: typing never touches the real
   * files; drafts are offered for restore when the workspace reopens. */
  app.get('/api/studio/projects/:id/drafts', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const drafts = getDrafts(db, u.id, Number(req.params.id));
    if (!drafts) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ drafts });
  });
  app.put('/api/studio/projects/:id/draft', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const path = String(req.body?.path ?? '');
    const content = String(req.body?.content ?? '');
    if (!path || content.length > 220_000) return res.status(400).json({ error: 'Invalid draft.' });
    const files = getProjectFiles(db, u.id, Number(req.params.id));
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    const saved = files.find((f) => f.path === path);
    if (!saved) return res.status(400).json({ error: 'Drafts are only kept for existing files.' });
    putDraft(db, u.id, Number(req.params.id), path, content, saved.content);
    return res.json({ ok: true });
  });
  app.delete('/api/studio/projects/:id/draft', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!deleteDraft(db, u.id, Number(req.params.id), String(req.body?.path ?? ''))) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ ok: true });
  });
  app.post('/api/studio/projects/:id/ai-edit', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const instruction = String(req.body?.instruction ?? '').trim();
    if (!instruction) return res.status(400).json({ error: 'Describe the change you want.' });
    if (instruction.length > 10_000) return res.status(400).json({ error: `Your instruction is ${instruction.length} characters — the limit is 10000. Please shorten it a little; nothing was cut or changed.` });
    if (!chatRateOk(req, res, u.id)) return;
    const files = getProjectFiles(db, u.id, Number(req.params.id));
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    const dump = files.map((f) => `=== ${f.path} ===\n${f.content}`).join('\n\n').slice(0, 120_000);
    try {
      const r = await engineComplete(db, { systemPrompt: STUDIO_PRO_SYSTEM_PROMPT, history: [], message: `Here is the current project:\n\n${dump}\n\nApply this change and return the COMPLETE updated project as the same JSON shape: ${instruction}` });
      const parsed = parseGeneratedProject(r.text);
      if (!parsed) return res.status(422).json({ error: 'The AI did not return a complete updated project. Your current version is unchanged — please try again.' });
      recordDirect(db, { userId: u.id, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'studio_ai_edit' });
      const saved = saveProjectFiles(db, u.id, Number(req.params.id), parsed.files, 'ai-edit');
      if (!saved.ok) return res.status(400).json({ error: saved.error });
      return res.json({ ok: true, versionId: saved.versionId, summary: parsed.summary, files: parsed.files.map((f) => f.path) });
    } catch { return res.status(502).json({ error: 'AI edit failed just now. Your current version is unchanged.' }); }
  });
  /* Phase 5 — AI Edit v2: propose → diff → explicit apply. The AI call
   * happens at PROPOSE time and only stores a proposal; the project's
   * files change at APPLY, and a proposal that would delete files is
   * refused until the client confirms the deletions explicitly. */
  app.post('/api/studio/projects/:id/ai-edit/propose', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const instruction = String(req.body?.instruction ?? '').trim();
    if (!instruction) return res.status(400).json({ error: 'Describe the change you want.' });
    if (instruction.length > 10_000) return res.status(400).json({ error: `Your instruction is ${instruction.length} characters — the limit is 10000. Please shorten it a little; nothing was cut or changed.` });
    if (!chatRateOk(req, res, u.id)) return;
    const files = getProjectFiles(db, u.id, Number(req.params.id));
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    const dump = files.map((f) => `=== ${f.path} ===\n${f.content}`).join('\n\n').slice(0, 120_000);
    try {
      const r = await engineComplete(db, { systemPrompt: STUDIO_PRO_SYSTEM_PROMPT, history: [], message: `Here is the current project:\n\n${dump}\n\nApply this change and return the COMPLETE updated project as the same JSON shape: ${instruction}` });
      const parsed = parseGeneratedProject(r.text);
      if (!parsed) return res.status(422).json({ error: 'The AI did not return a complete updated project. Your current version is unchanged — please try again.' });
      recordDirect(db, { userId: u.id, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'studio_ai_edit_propose' });
      const proposalId = createProposal(db, u.id, Number(req.params.id), instruction, parsed.summary, parsed.files);
      const changes = computeEditChanges(files, parsed.files);
      return res.status(201).json({ proposalId, summary: parsed.summary, changes, deletions: changes.filter((c) => c.kind === 'deleted').map((c) => c.path) });
    } catch (e) { return res.status(502).json({ error: studioGenerationErrorMessage(e) }); }
  });
  app.post('/api/studio/projects/:id/ai-edit/apply', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const pid = Number(req.params.id);
    const proposal = getProposal(db, u.id, pid, Number(req.body?.proposalId));
    if (!proposal) return res.status(404).json({ error: 'Proposal not found.' });
    if (proposal.status !== 'pending') return res.status(409).json({ error: 'This proposal was already ' + proposal.status + '.' });
    const current = getProjectFiles(db, u.id, pid);
    if (!current) return res.status(404).json({ error: 'Project not found.' });
    // Deletions are recomputed against the CURRENT files at apply time.
    const deletions = computeEditChanges(current, proposal.files).filter((c) => c.kind === 'deleted').map((c) => c.path);
    if (deletions.length && req.body?.confirmDeletions !== true) {
      return res.status(400).json({ error: 'DELETIONS_NOT_CONFIRMED', deletions });
    }
    const saved = saveProjectFiles(db, u.id, pid, proposal.files, 'ai-edit');
    if (!saved.ok) return res.status(400).json({ error: saved.error });
    resolveProposal(db, u.id, pid, proposal.id, 'applied');
    clearDraftsForPaths(db, u.id, pid, proposal.files.map((f) => f.path));
    return res.json({ ok: true, versionId: saved.versionId });
  });
  app.post('/api/studio/projects/:id/ai-edit/reject', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const pid = Number(req.params.id);
    const proposal = getProposal(db, u.id, pid, Number(req.body?.proposalId));
    if (!proposal) return res.status(404).json({ error: 'Proposal not found.' });
    if (proposal.status !== 'pending') return res.status(409).json({ error: 'This proposal was already ' + proposal.status + '.' });
    resolveProposal(db, u.id, pid, proposal.id, 'rejected');
    return res.json({ ok: true });
  });
  app.post('/api/studio/projects/:id/rollback', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const ok = rollbackToVersion(db, u.id, Number(req.params.id), Number(req.body?.versionId));
    if (!ok) return res.status(404).json({ error: 'Version not found.' });
    return res.json({ ok: true });
  });
  app.get('/api/studio/projects/:id/checks', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const files = getProjectFiles(db, u.id, Number(req.params.id));
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ checks: staticChecks(files), note: 'Static checks only — these inspect the generated files, not a running browser.' });
  });
  /* Phase 6 — full-project static audit (all files, scored by category)
   * and the audit fix loop: up to 2 AI rounds against the findings; the
   * result is stored as a Phase 5 PROPOSAL — never auto-applied. */
  app.get('/api/studio/projects/:id/audit', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const files = getProjectFiles(db, u.id, Number(req.params.id));
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ audit: auditProject(files) });
  });
  app.post('/api/studio/projects/:id/audit/fix', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!chatRateOk(req, res, u.id)) return;
    const pid = Number(req.params.id);
    const files = getProjectFiles(db, u.id, pid);
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    const before = auditProject(files);
    if (!before.failed.length) return res.json({ ok: true, rounds: 0, message: 'No failing checks — nothing to fix.', scores: before.scores });
    let candidate = files;
    let audit = before;
    let rounds = 0;
    let lastSummary = '';
    for (let round = 1; round <= 2; round++) {
      const failList = audit.failed.map((c) => `- [${c.category}] ${c.detail}`).join('\n');
      const dump = candidate.map((f) => `=== ${f.path} ===\n${f.content}`).join('\n\n').slice(0, 120_000);
      let parsed: { files: { path: string; content: string }[]; summary: string } | null = null;
      try {
        const r = await engineComplete(db, { systemPrompt: STUDIO_PRO_SYSTEM_PROMPT, history: [], message: `Here is the current project:\n\n${dump}\n\nA static audit found these problems:\n${failList}\n\nFix ONLY these problems and return the COMPLETE updated project as the same JSON shape. Do not remove files or features.` });
        parsed = parseGeneratedProject(r.text);
        if (parsed) {
          recordDirect(db, { userId: u.id, taskType: 'automation', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'studio_audit_fix' });
          lastSummary = parsed.summary;
        }
      } catch { break; }
      if (!parsed) break;
      rounds = round;
      candidate = parsed.files;
      audit = auditProject(candidate);
      if (!audit.failed.length) break;
    }
    if (rounds === 0) return res.status(502).json({ error: 'The AI could not produce a fix just now. Your files are unchanged.' });
    const proposalId = createProposal(db, u.id, pid, 'Audit auto-fix', `Static audit fix — overall score ${before.scores.overall} → ${audit.scores.overall} after ${rounds} round(s). ${lastSummary}`.trim(), candidate);
    const changes = computeEditChanges(files, candidate);
    return res.status(201).json({ proposalId, rounds, before: before.scores, after: audit.scores, remainingFailures: audit.failed.map((c) => c.detail), changes, deletions: changes.filter((c) => c.kind === 'deleted').map((c) => c.path) });
  });
  app.get('/api/studio/projects/:id/versions/:vid/diff', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const pid = Number(req.params.id);
    const thisFiles = getVersionFiles(db, u.id, pid, Number(req.params.vid));
    if (!thisFiles) return res.status(404).json({ error: 'Version not found.' });
    const againstCurrent = String(req.query.against ?? '') === 'current';
    const base = againstCurrent ? getProjectFiles(db, u.id, pid) : getPreviousVersionFiles(db, u.id, pid, Number(req.params.vid));
    if (!base) return res.json({ changes: [], note: 'No earlier version to compare with.' });
    return res.json({ changes: computeEditChanges(base, thisFiles), against: againstCurrent ? 'current' : 'previous' });
  });
  app.get('/api/studio/projects/:id/export.zip', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const files = getProjectFiles(db, u.id, Number(req.params.id));
    if (!files) return res.status(404).json({ error: 'Project not found.' });
    const zip = zipStore(files);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="onno-project-${req.params.id}.zip"`);
    return res.send(zip);
  });
  app.post('/api/studio/import', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const b64 = String(req.body?.zipBase64 ?? '');
    if (!b64 || b64.length > 12_000_000) return res.status(400).json({ error: 'A ZIP file (base64) up to ~8 MB is required.' });
    const files = unzipFiles(Buffer.from(b64, 'base64'));
    if (!files) return res.status(400).json({ error: 'That ZIP could not be read, or it contains no usable files.' });
    if (!files.some((f) => f.path === 'index.html')) return res.status(400).json({ error: 'The ZIP needs an index.html entry page.' });
    const project = saveStudioProject(db, u.id, { name: String(req.body?.name ?? 'Imported project').slice(0, 80) || 'Imported project', prompt: 'ZIP import', kind: 'website', html: files.find((f) => f.path === 'index.html')!.content });
    const saved = saveProjectFiles(db, u.id, project.id, files, 'import');
    if (!saved.ok) return res.status(400).json({ error: saved.error });
    return res.status(201).json({ project: { ...project, html: undefined }, files: files.map((f) => f.path) });
  });

  /* ---- Native + external hosting ---- */
  app.post('/api/hosting/publish', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const r = publishNative(db, u.id, Number(req.body?.projectId), req.body?.versionId ? Number(req.body.versionId) : undefined);
    if (!r.ok) return res.status(400).json({ error: r.error });
    return res.status(201).json({ deployment: r.deployment });
  });
  app.get('/api/hosting/deployments', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ deployments: listDeployments(db, u.id), externalProviders: externalProvidersStatus(),
      runtimeNote: 'Native hosting serves static projects. Running generated backends needs isolated runtime infrastructure (not yet enabled) — nothing is simulated.' });
  });
  app.post('/api/hosting/deployments/:id/stop', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!stopDeployment(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Live deployment not found.' });
    return res.json({ ok: true });
  });
  app.post('/api/hosting/external', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const r = recordExternalDeployment(db, u.id, Number(req.body?.projectId), String(req.body?.provider ?? ''), String(req.body?.url ?? ''));
    if (!r.ok) return res.status(400).json({ error: r.error });
    return res.status(201).json({ deployment: r.deployment });
  });
  const HOST_MIME: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8' };
  app.get('/hosted/:slug/*', (req, res) => {
    const rel = String((req.params as any)[0] ?? '');
    // Phase 6: project assets are served live for native deployments.
    // The FILES stay pinned to the published version snapshot; uploaded
    // assets are the project's current ones (the UI copy says so).
    if (rel.startsWith('assets/')) {
      const dep = db.prepare(`SELECT user_id, project_id FROM deployments WHERE slug = ? AND kind = 'native' AND status = 'live'`).get(String(req.params.slug)) as any;
      const asset = dep ? getStudioAssetByName(db, dep.user_id, dep.project_id, rel.slice('assets/'.length)) : null;
      if (asset) {
        res.setHeader('Content-Type', asset.mime);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-popups");
        return res.sendFile(resolve(join(config.uploadsDir, 'studio-assets', String(dep.user_id), asset.storedName)));
      }
    }
    const found = resolveHosted(db, String(req.params.slug), rel);
    if (!found) return res.status(404).send('Not found');
    const ext = found.path.split('.').pop()?.toLowerCase() ?? 'html';
    res.setHeader('Content-Type', HOST_MIME[ext] ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-popups");
    return res.send(found.content);
  });
  app.get('/hosted/:slug', (req, res) => res.redirect(`/hosted/${req.params.slug}/`));

  /* Studio Phase 2 — draft preview serving (token-scoped, owner-only,
   * current files, console bridge injected into HTML). Published
   * /hosted/ pages above are never modified by the bridge. */
  app.get('/preview/:projectId/:token/*', (req, res) => {
    const pid = Number(req.params.projectId);
    const userId = verifyPreviewToken(String(req.params.token), pid);
    if (!userId) return res.status(404).send('Not found');
    const rel = String((req.params as any)[0] ?? '');
    if (rel.startsWith('assets/')) {
      // Phase 4: uploaded project assets, served from the volume.
      const asset = getStudioAssetByName(db, userId, pid, rel.slice('assets/'.length));
      if (!asset) return res.status(404).send('Not found');
      const fp = resolve(join(config.uploadsDir, 'studio-assets', String(userId), asset.storedName)); // sendFile needs an absolute path
      if (!existsSync(fp)) return res.status(404).send('Not found');
      res.setHeader('Content-Type', asset.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups allow-same-origin');
      return res.sendFile(fp);
    }
    const found = resolvePreviewFile(db, userId, pid, rel);
    if (!found) return res.status(404).send('Not found');
    const ext = found.path.split('.').pop()?.toLowerCase() ?? 'html';
    res.setHeader('Content-Type', HOST_MIME[ext] ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups allow-same-origin');
    return res.send(ext === 'html' ? injectConsoleBridge(found.content) : found.content);
  });
  app.get('/preview/:projectId/:token', (req, res) => res.redirect(`/preview/${req.params.projectId}/${req.params.token}/`));

  /* ---- Billing: plans, wallet, usage, invoices ---- */
  app.get('/api/billing/plans', (_req, res) => {
    return res.json({ plans: listHostingPlans(db), payments: paymentsStatus() });
  });
  app.get('/api/billing/overview', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const plan = effectivePlan(db, u.id);
    return res.json({ plan, subscription: getSubscription(db, u.id), wallet: getWallet(db, u.id),
      usage: usageSummary(db, u.id), invoices: listInvoices(db, u.id), transactions: listTransactions(db, u.id), payments: paymentsStatus() });
  });
  app.put('/api/billing/wallet-settings', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const b = req.body ?? {};
    const num = (v: any) => (v == null || v === '' ? null : Math.max(0, Math.floor(Number(v)) || 0));
    const w = updateWalletSettings(db, u.id, {
      overageOptIn: !!b.overageOptIn, spendingCapPaisa: num(b.spendingCapPaisa),
      autoTopupEnabled: !!b.autoTopupEnabled, autoTopupThresholdPaisa: num(b.autoTopupThresholdPaisa),
      autoTopupAmountPaisa: num(b.autoTopupAmountPaisa), autoTopupMonthlyCapPaisa: num(b.autoTopupMonthlyCapPaisa),
    });
    return res.json({ wallet: w });
  });
  app.post('/api/billing/coupon/validate', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json(validateCoupon(db, String(req.body?.code ?? '')));
  });
  app.post('/api/billing/invoice/usage', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const s = usageSummary(db, u.id);
    const inv = createInvoice(db, u.id, [{ label: 'Metered usage this month', amountPaisa: s.monthBilledPaisa }]);
    return res.status(201).json({ invoice: inv });
  });

  /* ---- Payments (SSLCOMMERZ): OFF unless sandbox creds exist ---- */
  app.get('/api/payments/status', (_req, res) => res.json(paymentsStatus()));
  app.post('/api/payments/topup/init', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const st = paymentsStatus();
    if (st.mode === 'off') return res.status(501).json({ error: 'Payments are not enabled yet.', code: 'PAYMENTS_OFF', status: st });
    const amountPaisa = Math.floor(Number(req.body?.amountPaisa ?? 0));
    if (!Number.isFinite(amountPaisa) || amountPaisa < 1000 || amountPaisa > 10_000_000) return res.status(400).json({ error: 'Top-up amount must be between 10 and 100,000 Taka.' });
    const tx = createTransaction(db, u.id, amountPaisa, 'topup');
    const base = `${req.protocol}://${req.get('host')}`;
    const params = buildInitParams({ tranId: tx.tran_id, amountPaisa, userId: u.id, baseUrl: base, productName: 'Onno AI wallet top-up' });
    try {
      const hostUrl = st.mode === 'sandbox' ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';
      const gw = await fetch(`${hostUrl}/gwprocess/v4/api.php`, { method: 'POST', body: new URLSearchParams(params) });
      const j: any = await gw.json().catch(() => null);
      if (j?.status === 'SUCCESS' && j?.GatewayPageURL) return res.json({ gatewayUrl: j.GatewayPageURL, tranId: tx.tran_id, mode: st.mode });
      return res.status(502).json({ error: 'The payment gateway did not start the session. No charge was made.', detail: String(j?.failedreason ?? '').slice(0, 200) });
    } catch { return res.status(502).json({ error: 'Could not reach the payment gateway. No charge was made.' }); }
  });
  app.post('/api/payments/ipn/sslcommerz', express.urlencoded({ extended: true }), async (req, res) => {
    try {
      const r = await handleIpn(db, (req.body ?? {}) as Record<string, string>);
      return res.status(r.ok ? 200 : 400).json(r);
    } catch { return res.status(500).json({ ok: false, outcome: 'error' }); }
  });
  app.post('/api/payments/callback', express.urlencoded({ extended: true }), (req, res) => {
    const tranId = String((req.body as any)?.tran_id ?? '');
    markCallback(db, tranId, String(req.query.result ?? ''));
    return res.redirect('/app');
  });
  app.get('/api/payments/transactions', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ transactions: listTransactions(db, u.id) });
  });

  /* ---- Manual MFS payments + SMS Companion (separate channel; SSLCOMMERZ untouched) ---- */
  app.get('/api/payments/mfs/methods', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ methods: publicMethods(db),
      note: 'Send money only to the number shown for the method you pick, then submit the transaction ID. Credit is added only after verification — never from the submission alone.' });
  });
  app.post('/api/payments/mfs/claim', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const b = req.body ?? {};
    const r = submitClaim(db, u.id, {
      method: String(b.method ?? ''), senderNumber: String(b.senderNumber ?? ''), providerTrxId: String(b.providerTrxId ?? ''),
      amountPaisa: b.amountPaisa != null ? Number(b.amountPaisa) : undefined,
      purpose: b.purpose === 'subscription' ? 'subscription' : b.purpose === 'course' ? 'course' : 'topup',
      planId: b.planId ? String(b.planId) : undefined, period: b.period === 'yearly' ? 'yearly' : 'monthly',
      courseId: b.courseId != null ? Number(b.courseId) : undefined,
      screenshotFileId: b.screenshotFileId != null ? Number(b.screenshotFileId) : null,
    });
    if (!r.ok) return res.status(r.code === 'DUPLICATE_TRX' ? 409 : 400).json({ error: r.error, code: r.code });
    return res.status(201).json({ claim: r.claim });
  });
  app.get('/api/payments/mfs/claims', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ claims: listClaims(db, u.id) });
  });
  app.post('/api/payments/mfs/device/pair', (req, res) => {
    const r = pairDevice(db, String(req.body?.code ?? ''), String(req.body?.label ?? 'Owner phone'));
    if (!r.ok) return res.status(400).json({ error: r.error });
    return res.json({ token: r.token, deviceId: r.deviceId });
  });
  app.post('/api/mfs/sms-ingest', (req, res) => {
    const device = authenticateDevice(db, String(req.header('x-device-token') ?? ''));
    if (!device) return res.status(401).json({ error: 'Unknown or revoked device.' });
    const r = ingestSms(db, device, { senderId: String(req.body?.senderId ?? ''), text: String(req.body?.text ?? ''), receivedAt: req.body?.receivedAt ? String(req.body.receivedAt) : undefined });
    return res.json(r);
  });
  app.get('/api/owner/mfs/overview', ownerOnly, (_req, res) => res.json(mfsStats(db)));
  app.get('/api/owner/mfs/accounts', ownerOnly, (_req, res) => res.json({ accounts: listMfsAccounts(db) }));
  app.put('/api/owner/mfs/accounts/:method', ownerOnly, (req, res) => {
    try {
      const a = upsertMfsAccount(db, String(req.params.method), req.body ?? {});
      writeAudit(db, 'owner', 'mfs_account.update', { target: String(req.params.method), detail: { active: a.active } });
      return res.json({ account: a });
    } catch (e: any) { return res.status(400).json({ error: String(e?.message ?? 'Failed.') }); }
  });
  app.get('/api/owner/mfs/claims', ownerOnly, (req, res) => {
    const status = String(req.query.status ?? '');
    const method = String(req.query.method ?? '');
    const q = String(req.query.q ?? '').trim();
    let sql = 'SELECT * FROM mfs_claims WHERE 1=1';
    const args: any[] = [];
    if (status) { sql += ' AND status = ?'; args.push(status); }
    if (method) { sql += ' AND method = ?'; args.push(method); }
    if (q) { sql += ' AND (provider_trx_id LIKE ? OR invoice_number LIKE ? OR sender_number LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    sql += ' ORDER BY id DESC LIMIT 100';
    return res.json({ claims: db.prepare(sql).all(...args) });
  });
  app.get('/api/owner/mfs/claims/:id', ownerOnly, (req, res) => {
    const claim = db.prepare('SELECT * FROM mfs_claims WHERE id = ?').get(Number(req.params.id)) as any;
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });
    const ev = claim.sms_event_id ? db.prepare('SELECT * FROM mfs_sms_events WHERE id = ?').get(claim.sms_event_id) : null;
    return res.json({ claim, smsEvent: ev, log: claimStatusLog(db, claim.id) });
  });
  app.post('/api/owner/mfs/claims/:id/approve', ownerOnly, (req, res) => {
    const ok = applyVerified(db, Number(req.params.id), 'MANUALLY_APPROVED', 'owner');
    if (!ok) return res.status(400).json({ error: 'Claim is not pending review.' });
    writeAudit(db, 'owner', 'mfs_claim.approve', { target: String(req.params.id) });
    return res.json({ ok: true });
  });
  app.post('/api/owner/mfs/claims/:id/reject', ownerOnly, (req, res) => {
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) return res.status(400).json({ error: 'A rejection reason is required.' });
    const ok = rejectClaim(db, Number(req.params.id), reason, 'owner');
    if (!ok) return res.status(400).json({ error: 'Claim is not pending review.' });
    writeAudit(db, 'owner', 'mfs_claim.reject', { target: String(req.params.id), detail: { reason } });
    return res.json({ ok: true });
  });
  app.post('/api/owner/mfs/claims/:id/refund', ownerOnly, (req, res) => {
    const r = refundClaim(db, Number(req.params.id), 'owner');
    if (!r.ok) return res.status(400).json({ error: r.error });
    writeAudit(db, 'owner', 'mfs_claim.refund', { target: String(req.params.id) });
    return res.json({ ok: true });
  });
  app.post('/api/owner/mfs/pairing-code', ownerOnly, (_req, res) => {
    const code = createPairingCode(db);
    return res.json({ code, expiresInMinutes: 15 });
  });
  app.get('/api/owner/mfs/devices', ownerOnly, (_req, res) => res.json({ devices: listDevices(db) }));
  app.post('/api/owner/mfs/devices/:id/revoke', ownerOnly, (req, res) => {
    if (!revokeDevice(db, Number(req.params.id))) return res.status(404).json({ error: 'Device not found.' });
    writeAudit(db, 'owner', 'mfs_device.revoke', { target: String(req.params.id) });
    return res.json({ ok: true });
  });
  app.get('/api/owner/mfs/sms-events', ownerOnly, (_req, res) => {
    return res.json({ events: db.prepare('SELECT * FROM mfs_sms_events ORDER BY id DESC LIMIT 100').all() });
  });

  /* ---- Owner monetization controls ---- */
  app.get('/api/owner/hosting-plans', ownerOnly, (_req, res) => res.json({ plans: listHostingPlans(db), payments: paymentsStatus() }));
  app.put('/api/owner/hosting-plans/:id', ownerOnly, (req, res) => {
    const plan = getHostingPlan(db, String(req.params.id));
    if (!plan) return res.status(404).json({ error: 'Plan not found.' });
    const b = req.body ?? {};
    const updated = updateHostingPlan(db, plan.id, {
      name: b.name != null ? String(b.name).slice(0, 40) : plan.name,
      priceMonthlyPaisa: b.priceMonthlyPaisa === undefined ? plan.priceMonthlyPaisa : (b.priceMonthlyPaisa === null ? null : Math.max(0, Math.floor(Number(b.priceMonthlyPaisa)) || 0)),
      priceYearlyPaisa: b.priceYearlyPaisa === undefined ? plan.priceYearlyPaisa : (b.priceYearlyPaisa === null ? null : Math.max(0, Math.floor(Number(b.priceYearlyPaisa)) || 0)),
      quotas: b.quotas && typeof b.quotas === 'object' ? { ...plan.quotas, ...b.quotas } : plan.quotas,
      features: Array.isArray(b.features) ? b.features.map((f: any) => String(f).slice(0, 120)) : plan.features,
      active: b.active === undefined ? plan.active : !!b.active,
    });
    writeAudit(db, 'owner', 'hosting_plan.update', { target: plan.id, detail: { priceMonthlyPaisa: updated.priceMonthlyPaisa, priceYearlyPaisa: updated.priceYearlyPaisa } });
    return res.json({ plan: updated });
  });
  app.post('/api/owner/wallet-adjust', ownerOnly, (req, res) => {
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(req.body?.userId)) as { id: number } | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const amount = Math.floor(Number(req.body?.amountPaisa ?? 0));
    if (!Number.isInteger(amount) || amount === 0) return res.status(400).json({ error: 'A non-zero amount (paisa) is required.' });
    const note = String(req.body?.note ?? '').trim();
    if (!note) return res.status(400).json({ error: 'A reason note is required for wallet adjustments.' });
    try {
      const r = walletApply(db, target.id, 'adjustment', amount, { note, idempotencyKey: `owner-adj:${target.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}` });
      writeAudit(db, 'owner', 'wallet.adjust', { target: String(target.id), detail: { amountPaisa: amount, note } });
      return res.json({ ok: true, balancePaisa: r.balancePaisa });
    } catch (e: any) { return res.status(400).json({ error: String(e?.message ?? 'Adjustment failed.') }); }
  });
  app.get('/api/owner/payment-transactions', ownerOnly, (_req, res) => {
    const rows = db.prepare('SELECT * FROM payment_transactions ORDER BY id DESC LIMIT 100').all();
    const totals = db.prepare(`SELECT status, COUNT(*) AS c, COALESCE(SUM(amount_paisa),0) AS amt FROM payment_transactions GROUP BY status`).all();
    return res.json({ transactions: rows, totals, payments: paymentsStatus() });
  });
  app.post('/api/owner/coupons', ownerOnly, (req, res) => {
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{3,24}$/.test(code)) return res.status(400).json({ error: 'Coupon code: 3-24 chars, A-Z 0-9 -.' });
    db.prepare(`INSERT INTO coupons (code, percent_off, amount_off_paisa, expires_at, max_uses) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET percent_off = excluded.percent_off, amount_off_paisa = excluded.amount_off_paisa, expires_at = excluded.expires_at, max_uses = excluded.max_uses, active = 1`)
      .run(code, req.body?.percentOff != null ? Math.min(100, Math.max(1, Math.floor(Number(req.body.percentOff)))) : null,
        req.body?.amountOffPaisa != null ? Math.max(0, Math.floor(Number(req.body.amountOffPaisa))) : null,
        req.body?.expiresAt ?? null, req.body?.maxUses != null ? Math.max(1, Math.floor(Number(req.body.maxUses))) : null);
    writeAudit(db, 'owner', 'coupon.upsert', { target: code });
    return res.json({ ok: true, code });
  });
  app.get('/api/owner/wallet/:userId', ownerOnly, (req, res) => {
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(req.params.userId)) as { id: number } | undefined;
    if (!target) return res.status(404).json({ error: 'User not found.' });
    return res.json({ wallet: getWallet(db, target.id), history: walletHistory(db, target.id, 20) });
  });

  /* ================= Phase 5: Onno Code workspace ================= */

  app.get('/api/code/projects', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ projects: listProjects(db, u.id) });
  });
  app.post('/api/code/projects', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    try {
      return res.status(201).json({ project: createProject(db, u.id, String(req.body?.name ?? '')) });
    } catch (e: any) { return res.status(400).json({ error: String(e?.message ?? 'Could not create the project.') }); }
  });
  app.delete('/api/code/projects/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!deleteProject(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ ok: true });
  });
  app.get('/api/code/projects/:id/files', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const project = getProject(db, u.id, Number(req.params.id));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    return res.json({ project, files: listCodeFiles(db, u.id, project.id) });
  });
  app.put('/api/code/projects/:id/files', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const project = getProject(db, u.id, Number(req.params.id));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    try {
      const file = upsertCodeFile(db, u.id, project.id, String(req.body?.path ?? ''), String(req.body?.content ?? ''));
      return res.json({ file });
    } catch (e: any) { return res.status(400).json({ error: String(e?.message ?? 'Could not save the file.') }); }
  });
  app.delete('/api/code/projects/:id/files/:fileId', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const project = getProject(db, u.id, Number(req.params.id));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    if (!deleteCodeFile(db, u.id, project.id, Number(req.params.fileId))) return res.status(404).json({ error: 'File not found.' });
    return res.json({ ok: true });
  });
  app.post('/api/code/projects/:id/check', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const project = getProject(db, u.id, Number(req.params.id));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const files = listCodeFiles(db, u.id, project.id);
    const only = typeof req.body?.path === 'string' ? req.body.path : null;
    const targets = only ? files.filter((f) => f.path === only) : files;
    const results = [];
    for (const f of targets) results.push(await staticCheck(f));
    return res.json({ results, execution: 'not_available' });
  });
  app.post('/api/code/projects/:id/run', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const project = getProject(db, u.id, Number(req.params.id));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    // Honest by design: no secure sandbox exists on this server, and
    // untrusted code is NEVER executed on the production host.
    return res.status(501).json({
      error: 'Code execution is not available: this server has no secure sandbox, and running untrusted code on the production host would put every user\'s data at risk. Static checks and AI assist work now; execution arrives with sandbox infrastructure.',
      code: 'EXECUTION_NOT_AVAILABLE',
    });
  });
  app.post('/api/code/projects/:id/assist', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const project = getProject(db, u.id, Number(req.params.id));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const instruction = String(req.body?.instruction ?? '').trim().slice(0, 2000);
    if (!instruction) return res.status(400).json({ error: 'Tell the assistant what to do.' });
    if (!chatRateOk(req, res, u.id)) return;
    const files = listCodeFiles(db, u.id, project.id);
    try {
      const r = await engineComplete(db, {
        systemPrompt: ASSIST_SYSTEM_PROMPT + languageRule(db, u.id),
        history: [],
        message: `Project: ${project.name}
Instruction: ${instruction}
${projectContext(files, typeof req.body?.path === 'string' ? req.body.path : null)}`,
      });
      recordDirect(db, { userId: u.id, taskType: 'code', status: 'ok', provider: r.provider, model: r.model, promptTokens: r.usage?.promptTokens ?? null, completionTokens: r.usage?.completionTokens ?? null, routingReason: 'code_assist' });
      return res.json({ proposal: parseAssistReply(r.text), model: r.model });
    } catch (e) {
      recordDirect(db, { userId: u.id, taskType: 'code', status: 'error' });
      return res.status(502).json({ error: 'The AI assistant could not answer just now. Please try again.' });
    }
  });

  app.post('/api/chat/conversations', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    ensureActiveConversation(db, u.id, agent.id); // backfill legacy history first
    const c = createConversation(db, u.id, agent.id);
    return res.status(201).json({ conversation: { id: c.id, createdAt: c.created_at, updatedAt: c.updated_at, messageCount: 0, preview: null, model: null, title: null, pinned: false } });
  });

  app.get('/api/chat/conversations/:cid/messages', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const c = getConversation(db, u.id, agent.id, Number(req.params.cid));
    if (!c) return res.status(404).json({ error: 'Conversation not found' });
    const messages = listConversationMessages(db, u.id, agent.id, c.id, 100).reverse()
      .map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.created_at, fileId: m.file_id ?? null, fileKind: m.file_id ? (db.prepare('SELECT kind FROM files WHERE id = ?').get(m.file_id) as { kind: string } | undefined)?.kind ?? null : null }));
    return res.json({ messages, conversationId: c.id, model: c.model ?? null, aiConfigured: engineConfigured() });
  });

  app.delete('/api/chat/conversations/:cid', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    if (!deleteConversation(db, u.id, agent.id, Number(req.params.cid))) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    return res.json({ ok: true });
  });

  /* Universal Workspace: rename a conversation (empty title clears). */
  app.put('/api/chat/conversations/:cid/rename', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const raw = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    const updated = renameConversation(db, u.id, agent.id, Number(req.params.cid), raw || null);
    if (!updated) return res.status(404).json({ error: 'Conversation not found' });
    return res.json({ conversation: chatConvShape(updated, -1) });
  });

  /* Universal Workspace: pin/unpin a conversation (pinned sorts first). */
  app.put('/api/chat/conversations/:cid/pin', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const updated = setConversationPinned(db, u.id, agent.id, Number(req.params.cid), !!req.body?.pinned);
    if (!updated) return res.status(404).json({ error: 'Conversation not found' });
    return res.json({ conversation: chatConvShape(updated, -1) });
  });

  /* Advanced Workspace: archive/unarchive. */
  app.put('/api/chat/conversations/:cid/archive', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const updated = setConversationArchived(db, u.id, agent.id, Number(req.params.cid), !!req.body?.archived);
    if (!updated) return res.status(404).json({ error: 'Conversation not found' });
    return res.json({ conversation: chatConvShape(updated, -1) });
  });

  /* Advanced Workspace §8: per-conversation generation settings.
   * temperature 0..1, maxTokens 256..8192, systemInstruction ≤2000
   * chars; null/absent clears to provider defaults. */
  app.put('/api/chat/conversations/:cid/settings', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const cid = Number(req.params.cid);
    if (!getConversation(db, u.id, agent.id, cid)) return res.status(404).json({ error: 'Conversation not found' });
    const b = req.body ?? {};
    const temperature = b.temperature == null ? null : Number(b.temperature);
    if (temperature !== null && (!Number.isFinite(temperature) || temperature < 0 || temperature > 1)) {
      return res.status(400).json({ error: 'temperature must be between 0 and 1.' });
    }
    const maxTokens = b.maxTokens == null ? null : Math.trunc(Number(b.maxTokens));
    if (maxTokens !== null && (!Number.isFinite(maxTokens) || maxTokens < 256 || maxTokens > 8192)) {
      return res.status(400).json({ error: 'maxTokens must be between 256 and 8192.' });
    }
    const systemInstruction = typeof b.systemInstruction === 'string' && b.systemInstruction.trim()
      ? b.systemInstruction.trim().slice(0, 2000) : null;
    const updated = setConversationSettings(db, u.id, agent.id, cid, { temperature, maxTokens, systemInstruction });
    return res.json({ conversation: chatConvShape(updated!, -1) });
  });

  /* Advanced Workspace §5: Edit & retry — delete a message and
   * everything after it in the user's own conversation. */
  app.delete('/api/chat/conversations/:cid/messages-from/:mid', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const removed = deleteMessagesFrom(db, u.id, Number(req.params.cid), Number(req.params.mid));
    if (!removed) return res.status(404).json({ error: 'Message not found' });
    return res.json({ removed });
  });

  /* Saved prompts (Advanced Workspace §7). */
  app.get('/api/me/prompts', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    return res.json({ prompts: listUserPrompts(db, u.id) });
  });
  app.post('/api/me/prompts', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 4000) : '';
    if (!title || !text) return res.status(400).json({ error: 'A title and the prompt text are required.' });
    return res.status(201).json({ prompt: createUserPrompt(db, u.id, title, text) });
  });
  app.delete('/api/me/prompts/:id', (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    if (!deleteUserPrompt(db, u.id, Number(req.params.id))) return res.status(404).json({ error: 'Prompt not found' });
    return res.json({ ok: true });
  });

  app.put('/api/chat/conversations/:cid/model', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const c = getConversation(db, u.id, agent.id, Number(req.params.cid));
    if (!c) return res.status(404).json({ error: 'Conversation not found' });
    const model = req.body?.model === 'auto' ? null : (req.body?.model ?? null);
    if (model !== null) {
      if (typeof model !== 'string' || !model) return res.status(400).json({ error: 'model must be a model id or null.' });
      // Only verified/callable models may be chosen: registry-selectable
      // AND (when discovery answers) present in the key's callable list.
      const { eligible } = await eligibleModels();
      if (!eligible.some((m) => m.id === model)) {
        return res.status(400).json({ error: 'This model is not available.', code: 'MODEL_NOT_AVAILABLE' });
      }
    }
    const updated = setConversationModel(db, u.id, agent.id, c.id, model);
    return res.json({ conversationId: c.id, model: updated?.model ?? null });
  });

  async function generalChatSend(
    req: express.Request, res: express.Response,
    u: NonNullable<ReturnType<typeof anyUser>>, conversationId: number,
    message: string, clientMessageId: string, wantsStream: boolean,
    fileId?: number | null, webSearchWanted?: boolean,
  ): Promise<void> {
    const agent = getSystemAgent(db);
    if (!chatRateOk(req, res, u.id)) return;
    // Advanced Workspace: Web Search toggle. Checked BEFORE admission
    // so a doomed request never consumes quota; failures are loud —
    // the answer is never silently generated from memory instead.
    let webResults: Array<{ title: string; url: string; snippet: string }> | null = null;
    if (webSearchWanted) {
      const st = searchStatus();
      if (!st.configured) {
        res.status(503).json({ error: 'Web Search is not configured yet. The owner can enable it with a free Tavily API key.', code: 'WEB_SEARCH_NOT_CONFIGURED' });
        return;
      }
      try {
        const out = await webSearch(message, 5);
        webResults = out.results.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }));
      } catch (e) {
        const code = (e as { code?: string })?.code;
        if (code === 'SEARCH_FREE_QUOTA_EXHAUSTED') {
          res.status(429).json({ error: 'The free monthly web-search quota is used up. It resets next month; no paid search is used instead.', code });
          return;
        }
        res.status(502).json({ error: 'Web Search failed just now. Please try again.', code: 'WEB_SEARCH_FAILED' });
        return;
      }
    }
    if (!engineConfigured()) {
      res.status(503).json({ error: 'AI is not connected yet', code: 'AI_NOT_CONNECTED' });
      return;
    }
    // Phase 2 Router: an explicit conversation model is a manual route;
    // no choice (or a choice that stopped being usable) is Auto. The
    // decision + reason are recorded on the usage row at admission.
    const convRow = getConversation(db, u.id, agent.id, conversationId);
    const route = routeRequest(db, { requestedModel: convRow?.model ?? null, taskType: 'chat' });
    const admission = admit(db, {
      userId: u.id, agentId: agent.id, conversationId, clientMessageId,
      taskType: 'chat', enforceQuota: true,
      routeMode: route.mode, routingReason: route.reason,
    });
    if (admission.kind === 'quota') {
      res.status(429).json({
        error: "You have reached today's message limit. It resets at midnight (Dhaka time).",
        code: 'DAILY_LIMIT_REACHED', quota: getUsageSummary(db, u.id).quota,
      });
      return;
    }
    if (admission.kind === 'in_progress') {
      res.status(409).json({ error: 'That message is still being answered. Please wait a moment.', code: 'REQUEST_IN_PROGRESS', requestId: admission.requestId });
      return;
    }
    if (admission.kind === 'stored') {
      const pair = getStoredPair(db, conversationId, clientMessageId);
      if (pair) {
        res.json({
          reply: pair.reply, messageId: pair.assistantMessageId, conversationId,
          deduplicated: true, model: getUsageRow(db, admission.requestId)?.final_model ?? null,
          usage: getUsageSummary(db, u.id).quota,
        });
        return;
      }
      res.status(409).json({ error: 'That message is still being answered. Please wait a moment.', code: 'REQUEST_IN_PROGRESS', requestId: admission.requestId });
      return;
    }
    const requestId = admission.requestId;
    // Context management: summarize older history if it outgrew the
    // trigger (best-effort), then build the budgeted context (§B5).
    // Summarization routes Auto to the cheapest verified-pricing model.
    const sumRoute = routeRequest(db, { taskType: 'summarization' });
    await maybeSummarize(db, {
      userId: u.id, agentId: agent.id, conversationId,
      summarize: async (text) => {
        const r = await engineComplete(db, { systemPrompt: 'You are a conversation summarizer.', history: [], message: text, agentModel: sumRoute.model });
        return {
          text: r.text, model: r.model,
          promptTokens: r.usage?.promptTokens, completionTokens: r.usage?.completionTokens,
          attempts: toAttemptRecords(r.attempts, r.usage),
        };
      },
    });
    const baseCtx = buildContext(db, {
      userId: u.id, agentId: agent.id, conversationId,
      systemPrompt: agent.system_prompt + languageRule(db, u.id),
    });
    // Phase 4: the user's memories + Knowledge Base ride in the prompt.
    const aug = augmentChatPrompt(u.id, baseCtx.systemPrompt, message);
    let systemPrompt = aug.systemPrompt;
    if (convRow?.system_instruction) {
      systemPrompt += `\n\nUser instructions for this conversation (follow them unless they conflict with safety rules): ${convRow.system_instruction}`;
    }
    const sources: Array<{ title: string; fileId?: number; chunkIndex?: number; url?: string }> =
      aug.kbHits.map((h) => ({ title: h.title, fileId: h.fileId, chunkIndex: h.chunkIndex }));
    if (webResults && webResults.length) {
      systemPrompt += '\n\nWeb search results for the user\'s question (use them where relevant and cite sources by number like [1]):\n' +
        webResults.map((r, i) => `[${i + 1}] ${r.title} — ${r.url}\n${r.snippet}`).join('\n\n');
      for (const r of webResults) sources.push({ title: r.title, url: r.url });
    }
    const ctx = { ...baseCtx, systemPrompt };
    const genControls = {
      temperature: typeof convRow?.temperature === 'number' ? convRow.temperature : undefined,
      maxOutputTokens: typeof convRow?.max_tokens === 'number' ? convRow.max_tokens : undefined,
    };
    const chosenModel = route.model;
    // Phase 3: an attached file changes what the MODEL sees (image bytes
    // or document text), never what the user typed — the stored user
    // message keeps the original text + the file reference.
    const attached = fileId ? resolveChatAttachment(u.id, fileId, message) : null;
    const modelMessage = attached?.modelMessage ?? message;
    const attachments = attached?.attachments;
    const pairFor = (text: string, usage?: { completionTokens?: number }) => ({
      userId: u.id, agentId: agent.id, conversationId,
      userContent: message, assistantContent: text, clientMessageId,
      userTokenCount: estimateTokens(message),
      assistantTokenCount: usage?.completionTokens ?? estimateTokens(text),
      fileId: attached?.fileId ?? null,
    });

    if (wantsStream && CHAT_STREAMING_ENABLED) {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      (res as unknown as { flushHeaders?: () => void }).flushHeaders?.();
      const ac = new AbortController();
      let clientGone = false;
      res.on('close', () => { clientGone = true; if (!res.writableEnded) ac.abort(); });
      const sendEvent = (event: string, data: unknown) => {
        if (clientGone || res.writableEnded) return;
        try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
        catch { clientGone = true; }
      };
      try {
        const result = await engineStream(db, {
          systemPrompt: ctx.systemPrompt, history: ctx.history, message: modelMessage, attachments,
          agentModel: chosenModel, ...genControls,
          onDelta: (d) => sendEvent('delta', { text: d }),
          signal: ac.signal,
        });
        const fin = finalize(db, requestId, 'ok', {
          provider: result.provider, model: result.model,
          promptTokens: result.usage?.promptTokens ?? null, completionTokens: result.usage?.completionTokens ?? null,
          attempts: toAttemptRecords(result.attempts, result.usage),
          pair: pairFor(result.text, result.usage),
        });
        sendEvent('done', {
          reply: result.text, messageId: fin.assistantMessageId, conversationId,
          model: result.model, usage: getUsageSummary(db, u.id).quota, sources,
        });
      } catch (e) {
        const ae = e instanceof AiError ? e : null;
        if (ac.signal.aborted || clientGone) {
          // Client disconnected or pressed Stop: the generation was
          // aborted upstream; the request finalizes as 'cancelled' and
          // the partial output is discarded — never persisted (§B11).
          finalize(db, requestId, 'cancelled', { provider: ae?.provider, attempts: toAttemptRecords(ae?.attempts ?? []) });
        } else {
          finalize(db, requestId, 'error', { provider: ae?.provider, attempts: toAttemptRecords(ae?.attempts ?? []) });
          if (ae?.temporary) sendEvent('error', { error: 'The AI service is temporarily busy. Please try again in a moment.', code: 'AI_TEMPORARILY_UNAVAILABLE' });
          else sendEvent('error', { error: 'The AI service could not answer just now. Please try again.', code: 'AI_ERROR' });
        }
      }
      if (!res.writableEnded) res.end();
      return;
    }

    // Non-streaming fallback on the SAME endpoint (§B4): identical
    // admission, accounting and persistence — only the delivery differs.
    try {
      const result = await engineComplete(db, {
        systemPrompt: ctx.systemPrompt, history: ctx.history, message: modelMessage, attachments, agentModel: chosenModel, ...genControls,
      });
      const fin = finalize(db, requestId, 'ok', {
        provider: result.provider, model: result.model,
        promptTokens: result.usage?.promptTokens ?? null, completionTokens: result.usage?.completionTokens ?? null,
        attempts: toAttemptRecords(result.attempts, result.usage),
        pair: pairFor(result.text, result.usage),
      });
      res.json({
        reply: result.text, messageId: fin.assistantMessageId, conversationId,
        model: result.model, usage: getUsageSummary(db, u.id).quota, sources,
      });
    } catch (e) {
      const ae = e instanceof AiError ? e : null;
      finalize(db, requestId, 'error', { provider: ae?.provider, attempts: toAttemptRecords(ae?.attempts ?? []) });
      if (ae?.temporary) {
        res.status(503).json({ error: 'The AI service is temporarily busy. Please try again in a moment.', code: 'AI_TEMPORARILY_UNAVAILABLE' });
        return;
      }
      res.status(502).json({ error: 'The AI service could not answer just now. Please try again.' });
    }
  }

  app.post('/api/chat/conversations/:cid/messages', async (req, res) => {
    const u = anyUser(req);
    if (!u) return res.status(401).json({ error: 'Please open Onno AI from Telegram or log in.' });
    const agent = getSystemAgent(db);
    const c = getConversation(db, u.id, agent.id, Number(req.params.cid));
    if (!c) return res.status(404).json({ error: 'Conversation not found' });
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 1 || message.length > 4000) return res.status(400).json({ error: 'Please write a message (1-4000 characters).' });
    const clientMessageId = req.body?.clientMessageId;
    if (typeof clientMessageId !== 'string' || !CLIENT_MSG_ID_RE.test(clientMessageId)) {
      return res.status(400).json({ error: 'A clientMessageId (8-80 characters) is required for every send.', code: 'CLIENT_MESSAGE_ID_REQUIRED' });
    }
    const wantsStream = req.body?.stream === true || String(req.headers.accept || '').includes('text/event-stream');
    const fileId = Number.isInteger(req.body?.fileId) ? Number(req.body.fileId) : null;
    await generalChatSend(req, res, u, c.id, message, clientMessageId, wantsStream, fileId, req.body?.webSearch === true);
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
    const existing = getAgent(db, id);
    if (!existing || isSystemAgent(existing)) return res.status(404).json({ error: 'Agent not found' });
    const { error, value } = validateAgentBody(req.body ?? {});
    if (error) return res.status(400).json({ error });
    return res.json({ agent: ownerAgent(updateAgent(db, id, value!)!) });
  });
  app.post('/api/owner/agents/:id/publish', ownerOnly, (req, res) => {
    if (isSystemAgent(getAgent(db, Number(req.params.id)))) return res.status(404).json({ error: 'Agent not found' });
    const a = setAgentStatus(db, Number(req.params.id), 'published');
    if (!a) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: ownerAgent(a) });
  });
  app.post('/api/owner/agents/:id/unpublish', ownerOnly, (req, res) => {
    if (isSystemAgent(getAgent(db, Number(req.params.id)))) return res.status(404).json({ error: 'Agent not found' });
    const a = setAgentStatus(db, Number(req.params.id), 'draft');
    if (!a) return res.status(404).json({ error: 'Agent not found' });
    return res.json({ agent: ownerAgent(a) });
  });
  app.delete('/api/owner/agents/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id);
    const existing = getAgent(db, id);
    if (!existing || isSystemAgent(existing)) return res.status(404).json({ error: 'Agent not found' });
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
  // The interactive Academy course app (static build of the owner's AI Studio
  // project; fully self-contained, no API calls) under its own isolated path.
  app.use('/course-app', express.static(join(__dirname, '../public/course-app'), {
    setHeaders: (res, filePath) => { if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); },
  }));
  // Phase 9: the public website (same backend, same data) at the root.
  app.use('/', express.static(join(__dirname, '../public/site'), {
    setHeaders: (res, filePath) => { if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); },
  }));

  // Professional 404 for page-like requests: an unknown non-API GET path
  // gets the styled site 404 page instead of Express's raw default text.
  // API routes keep their JSON 404s; non-GET requests fall through.
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'Not found.' });
    }
    if (req.method === 'GET') {
      return res.status(404).sendFile(join(__dirname, '../public/site/404.html'));
    }
    return next();
  });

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
