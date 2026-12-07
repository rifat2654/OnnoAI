'use strict';
/* Onno AI Mini App — real functional SPA. Data comes from /api/config and
   verified Telegram auth (/api/auth/telegram). No fake stats or balances. */

const tg = (window.Telegram && window.Telegram.WebApp) || null;
const $app = document.getElementById('app');

const ICONS = {
  chat: '<svg viewBox="0 0 24 24"><path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM7 9h10v2H7zm0 4h7v2H7z"/></svg>',
  agents: '<svg viewBox="0 0 24 24"><path d="M12 2a2 2 0 0 1 2 2v1h3a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4h3V4a2 2 0 0 1 2-2zM8.5 13.5A1.8 1.8 0 1 0 8.5 9.9a1.8 1.8 0 0 0 0 3.6zm7 0a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM8 18.5h8a3 3 0 0 0-3-1.6h-2A3 3 0 0 0 8 18.5z"/></svg>',
  flow: '<svg viewBox="0 0 24 24"><path d="M13 2 4.5 13.5H11L9.8 22 19 9.8h-6.5z"/></svg>',
  studio: '<svg viewBox="0 0 24 24"><path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/></svg>',
  market: '<svg viewBox="0 0 24 24"><path d="M3 3h3l2.7 12.4A2 2 0 0 0 10.7 17h7.9a2 2 0 0 0 2-1.6L22 7H6.1l-.5-2.5A1 1 0 0 0 4.6 3.7H3zm7 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm9 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/></svg>',
  books: '<svg viewBox="0 0 24 24"><path d="M6 2h13a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 2a0 0 0 0 0 0 0v14h13V4zM7 7h9v2H7zm0 4h9v2H7z"/></svg>',
  academy: '<svg viewBox="0 0 24 24"><path d="M12 3 1 8.5l11 5.5 9-4.5V15h2V8.5zm-6 8.6V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.4l-6 3z"/></svg>',
  help: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm.1 17.3a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4zM12 5.5c2 0 3.5 1.3 3.5 3 0 2.3-2.7 2.4-2.7 4h-2.1c0-2.5 2.6-2.7 2.6-4.1 0-.6-.5-1-1.2-1-.8 0-1.3.5-1.4 1.4H8.5C8.6 6.9 10 5.5 12 5.5z"/></svg>',
  info: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm.1 15.5h-2.2V10h2.2zm0-9.7a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M9.5 16.2 5.3 12l-1.8 1.8 6 6L21 8.4 19.2 6.6z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><path d="M10 2a8 8 0 1 0 4.9 14.3l5 5 1.5-1.5-5-5A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z"/></svg>',
  empty: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM8 10.5h8V12H8zM8.5 15.5c1-1 2.2-1.4 3.5-1.4s2.5.4 3.5 1.4l-1 1.2c-.7-.6-1.5-.9-2.5-.9s-1.8.3-2.5.9z"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM11 2h2v3h-2zm0 17h2v3h-2zM2 11h3v2H2zm17 0h3v2h-3zM4.2 4.2l1.4-1.4 2.1 2.1-1.4 1.4zm12.1 12.1 1.4-1.4 2.1 2.1-1.4 1.4zm2.1-12.1 1.4 1.4-2.1 2.1-1.4-1.4zM6.3 17.7l1.4 1.4-2.1 2.1-1.4-1.4z"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20.6 14.2A8.5 8.5 0 0 1 9.8 3.4a.6.6 0 0 0-.7-.8 10 10 0 1 0 12.3 12.3.6.6 0 0 0-.8-.7z"/></svg>',
};
const TILE = { agents: 't-agents', flow: 't-flow', studio: 't-studio', market: 't-market', books: 't-books', academy: 't-academy', chat: 't-agents' };
/* Universal Workspace (spec §2/§3): in NAVIGATION surfaces (home grid,
 * Explore, search) the Studio card is replaced IN POSITION by the
 * Onno AI Chat card. sections.ts data is untouched — the bot menu and
 * website keep their config; the Studio backend, projects and hosting
 * are fully preserved and live inside Chat as the Website & App
 * Builder tool. */
const CHAT_SECTION = { id: 'chat', title: 'Onno AI Chat', emoji: '💬', tagline: 'Chat, 100+ tools & the Website Builder', description: 'Your universal AI workspace.', features: [], status: 'live' };
function navSections() {
  return (state.config ? state.config.sections : []).map((s) => (s.id === 'studio' ? CHAT_SECTION : s));
}

const settings = Object.assign(
  { theme: 'auto', haptics: true, reduceMotion: false },
  JSON.parse(localStorage.getItem('onno-settings') || '{}')
);
function saveSettings() { localStorage.setItem('onno-settings', JSON.stringify(settings)); }

const state = { config: null, user: null, isOwner: false, account: null, avatarUrl: null, sessionToken: localStorage.getItem('onno-session') || null, view: 'home', detail: null, prevView: 'home', query: '', shopSection: 'market', shopQuery: '', shopCategory: 'All', products: null };
/* ---------- i18n (language registry lives in i18n.js) ---------- */
let LANG = localStorage.getItem('onno-lang') || 'en';
if (!I18N.meta[LANG]) LANG = 'en';
function t(k, vars) {
  let str = (I18N[LANG] && I18N[LANG][k]) ?? I18N.en[k] ?? k;
  if (vars) for (const [a, b] of Object.entries(vars)) str = str.replaceAll('{' + a + '}', String(b));
  return str;
}
function et(e) { return (I18N.errors[LANG] && I18N.errors[LANG][e]) || e; }
function secL(sec) { const L = I18N.sections[LANG] && I18N.sections[LANG][sec.id]; return L ? { ...sec, tagline: L.tagline, description: L.description, features: L.features } : sec; }
function applyLang() {
  document.documentElement.lang = LANG;
  document.documentElement.dir = I18N.meta[LANG].dir;
  document.querySelectorAll('.nav-btn').forEach((b) => {
    const span = b.querySelector('span');
    if (span) span.textContent = t('nav' + b.dataset.nav.charAt(0).toUpperCase() + b.dataset.nav.slice(1));
  });
}
async function setLang(l, save) {
  if (!I18N.meta[l]) return;
  LANG = l; localStorage.setItem('onno-lang', l); applyLang();
  // Save BEFORE re-rendering: My Account adopts the server's saved language,
  // so the PUT must land before the summary is re-fetched.
  if (save) { try { await apiSend('/api/me/settings', 'PUT', { language: l }); } catch {} }
  const v = state.view;
  if (typeof VIEWS !== 'undefined' && VIEWS[v]) navigate(v);
  else if (typeof AUTH_VIEWS !== 'undefined' && AUTH_VIEWS[v]) AUTH_VIEWS[v]();
}


/* Locale-aware formatting (§C1 #9): Bengali digits/grouping in bn, the
   active locale otherwise — one helper, used by every Phase 1 surface. */
function fmtNum(n) {
  try { return new Intl.NumberFormat(LANG === 'bn' ? 'bn-BD' : LANG, { maximumFractionDigits: 0 }).format(Number(n) || 0); }
  catch { return String(n ?? 0); }
}
function fmtDate(d) {
  const str = String(d || '');
  try { return new Intl.DateTimeFormat(LANG === 'bn' ? 'bn-BD' : LANG, { dateStyle: 'medium' }).format(new Date(str.replace(' ', 'T') + (str.endsWith('Z') ? '' : 'Z'))); }
  catch { return str.slice(0, 10); }
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// Escape FIRST (call on esc() output): turns bare http(s) URLs into tappable
// links — Telegram's WebView opens them in the in-app browser. Used for
// lesson content so the course app + video-source links are one tap away.
function linkify(escaped) {
  return String(escaped).replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener" style="color:var(--accent);word-break:break-all">${u}</a>`);
}
function haptic(type) {
  if (!settings.haptics || !tg || !tg.HapticFeedback) return;
  try { type === 'select' ? tg.HapticFeedback.selectionChanged() : tg.HapticFeedback.impactOccurred('light'); } catch {}
}
function resolvedTheme() {
  if (settings.theme !== 'auto') return settings.theme;
  return (tg && tg.colorScheme) || 'dark';
}
function applyTheme() {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  // #themeQuick holds both icons statically; CSS shows moon in dark mode
  // and sun in light mode with a smooth rotate/scale morph.
  document.body.classList.toggle('reduce-motion', !!settings.reduceMotion);
  if (tg) { try { tg.setHeaderColor(t === 'dark' ? '#0b1026' : '#e2e8fb'); tg.setBackgroundColor(t === 'dark' ? '#070a18' : '#eef1fc'); } catch {} }
}

/* ---------- states ---------- */
function loadingView() {
  $app.innerHTML = `<div class="skel" style="height:104px;border-radius:24px"></div>
    <div class="skel" style="height:22px;width:45%;margin:24px 0 12px"></div>
    <div class="grid">${'<div class="skel" style="height:158px"></div>'.repeat(4)}</div>`;
}
/* A user-gated view whose load failed: a signed-out visitor gets
 * the Login screen (not a bare error page — that was a dead end
 * found in Button Audit #2); a signed-in user gets the error page;
 * an expired session is handled by errorView's own guard. */
function gatedFail(msg) {
  $app.innerHTML = '';
  if (!state.user && !state.sessionExpired) return loginView(t('loginRequired'));
  return errorView(msg);
}
function errorView(msg) {
  // A just-expired session already routed to Login inside apiGet —
  // never paint an error page over it.
  if (state.sessionExpired) { loginView(t('sessionExpired')); return; }
  $app.innerHTML = `<div class="state"><div class="big">${ICONS.empty}</div>
    <h3>${t('wentWrong')}</h3><p>${esc(msg || t('loadError'))}</p>
    <button class="btn" id="retryBtn">${t('retry')}</button></div>`;
  document.getElementById('retryBtn').onclick = () => { haptic(); init(); };
}
function emptyState(title, text) {
  return `<div class="state"><div class="big">${ICONS.empty}</div><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
}

/* ---------- shared pieces ---------- */
function displayName() {
  if (state.user) return state.user.first_name || t('friend');
  const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  return (u && u.first_name) || t('friend');
}
function avatarHtml(cls) {
  if (state.avatarUrl) return `<img class="avatar ${cls || ''}" src="${esc(state.avatarUrl)}" alt="" loading="lazy" decoding="async">`;
  const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (u && u.photo_url) return `<img class="avatar ${cls || ''}" src="${esc(u.photo_url)}" alt="" loading="lazy" decoding="async">`;
  const initials = (displayName().trim()[0] || 'O').toUpperCase();
  return `<div class="avatar avatar-fallback ${cls || ''}" aria-hidden="true">${esc(initials)}</div>`;
}
function cardHtml(s) {
  const L = secL(s);
  return `<button class="card" data-section="${s.id}" aria-label="${esc(s.title)}">
    <span class="tile ${TILE[s.id]}">${ICONS[s.id]}</span>
    <h3>${esc(s.title)}</h3><p>${esc(L.tagline)}</p>
    <span class="badge">${s.status === 'live' ? t('badgeLive') : t('comingSoon')}</span></button>`;
}
function bindCards(root) {
  root.querySelectorAll('[data-section]').forEach((el) => el.addEventListener('click', () => {
    haptic();
    const id = el.dataset.section;
    if (id === 'chat') { openOnnoChat(); }
    else if (id === 'market' || id === 'books') openShop(id);
    else if (id === 'agents') openAgents();
    else if (id === 'flow') { state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home'; flowView(); }
    else if (id === 'academy') { state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home'; academyView(); }
    else if (id === 'studio') { state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home'; studioView(); }
    else openSection(id);
  }));
}
function priceText(p) {
  if (p.isFree) return `<span style="color:#34d399;font-weight:800">${t('free')}</span>`;
  return (p.discountPriceTaka != null ? `<span style="text-decoration:line-through;color:var(--muted);font-weight:400;margin-right:6px">৳${p.priceTaka}</span>` : '') + `<span style="font-weight:800">৳${p.effectivePriceTaka}</span>`;
}
async function openShop(section) {
  navRegister('shop:' + section, () => openShop(section));
  state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home';
  state.shopSection = section; state.view = 'shop'; state.products = null;
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('is-active'));
  $app.innerHTML = `<div class="skel" style="height:46px;margin-bottom:12px"></div><div class="grid">${'<div class="skel" style="height:210px"></div>'.repeat(4)}</div>`;
  window.scrollTo({ top: 0 });
  try {
    const r = await fetch(`/api/products?section=${section}`);
    if (!r.ok) throw new Error();
    state.products = (await r.json()).products;
  } catch { state.products = []; $app.innerHTML = ''; errorView(t('couldNotLoadProducts')); return; }
  shopView();
}
function shopView() {
  const section = state.shopSection;
  const meta = state.config.sections.find((s) => s.id === section);
  const cats = ['All', ...(state.config.productCategories[section] || [])];
  const catLabel = (c) => (c === 'All' ? t('all') : c);
  const q = state.shopQuery.trim().toLowerCase();
  const items = (state.products || []).filter((p) =>
    (state.shopCategory === 'All' || p.category === state.shopCategory) &&
    (!q || (p.title + ' ' + p.description).toLowerCase().includes(q)));
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>${esc(meta.title)}</h2><span>${items.length} ${t('productsWord')}</span></div>
    <label class="search">${ICONS.search}<input id="sq" type="search" placeholder="${t('searchProducts')}" value="${esc(state.shopQuery)}" aria-label="${t('searchProducts')}"></label>
    <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px">${cats.map((c) => `<button data-cat="${esc(c)}" class="chip" style="cursor:pointer;${state.shopCategory === c ? 'background:var(--grad);color:#fff;border-color:transparent' : ''}">${esc(catLabel(c))}</button>`).join('')}</div>
    ${items.length ? `<div class="grid">${items.map((p) => `
      <button class="card" data-product="${p.id}" style="padding:0;overflow:hidden;text-align:left">
        ${p.hasCover ? `<img src="${esc(p.coverUrl)}" alt="" loading="lazy" decoding="async" style="width:100%;height:110px;object-fit:cover;display:block">` : `<span class="tile ${TILE[section]}" style="width:100%;height:110px;border-radius:0;margin:0">${ICONS[section]}</span>`}
        <span style="display:block;padding:12px 13px 13px"><h3>${esc(p.title)}</h3>
        <p style="min-height:30px">${esc(p.category)} • ${esc(p.description.slice(0, 60))}${p.description.length > 60 ? '…' : ''}</p>
        <span style="display:block;margin-top:8px">${priceText(p)}</span></span></button>`).join('')}</div>`
      : emptyState(section === 'books' ? t('noBooksTitle') : t('noProductsTitle'), t('shopEmptyText'))}
  `;
  const input = document.getElementById('sq');
  input.addEventListener('input', () => { state.shopQuery = input.value; const pos = input.selectionStart; shopView(); const n = document.getElementById('sq'); n.focus(); n.setSelectionRange(pos, pos); });
  $app.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { state.shopCategory = b.dataset.cat; haptic('select'); shopView(); }));
  $app.querySelectorAll('[data-product]').forEach((el) => el.addEventListener('click', () => { haptic(); productView(Number(el.dataset.product)); }));
}
async function productView(id) {
  navRegister('product:' + id, () => productView(id));
  let p = (state.products || []).find((x) => x.id === id);
  if (!p) { try { const r = await fetch(`/api/products/${id}`); if (r.ok) p = (await r.json()).product; } catch {} }
  if (!p) return errorView(t('productNotFound'));
  state.prevShop = true;
  const buyArea = p.isFree
    ? (p.hasFile
      ? `<a class="btn" style="display:block;text-align:center;text-decoration:none" href="/api/products/${p.id}/download">${t('downloadFree')}</a>`
      : `<p style="text-align:center;color:var(--muted);font-size:13px;margin-top:14px">${t('freeFilePending')}</p>`)
    : `<button class="btn" id="buyBtn" style="width:100%">${t('buyNow')} — ৳${p.effectivePriceTaka}</button>
       <p style="text-align:center;color:var(--muted);font-size:12.5px;margin-top:10px">${t('paymentsNote')}</p>`;
  $app.innerHTML = `
    ${p.hasCover ? `<img src="${esc(p.coverUrl)}" alt="" decoding="async" style="width:100%;height:210px;object-fit:cover;border-radius:20px;border:1px solid var(--border)">` : ''}
    <div class="detail-hero" style="padding-top:16px"><span class="badge">${esc(p.category).toUpperCase()}</span>
      <h1 style="margin-top:8px">${esc(p.title)}</h1>
      <p>${esc(p.description || '')}</p>
      <p style="font-size:19px;margin-top:12px">${priceText(p)}</p></div>
    ${buyArea}
    <button class="btn" id="backShop" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:12px">${t('backTo')} ${state.shopSection === 'books' ? t('booksWord') : t('marketWord')}</button>`;
  const bb = document.getElementById('backShop'); if (bb) bb.onclick = () => { haptic(); state.view = 'shop'; shopView(); };
  const buy = document.getElementById('buyBtn');
  if (buy) buy.onclick = () => { haptic(); const msg = t('paymentsAlert'); if (tg && tg.showAlert) tg.showAlert(msg); else alert(msg); };
  window.scrollTo({ top: 0 });
}

/* ---------- auth (registration / login / verify / recovery) ---------- */
async function apiPost(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data: d };
}
function formMsg(el, text, ok) { el.textContent = text; el.className = 'form-msg ' + (ok ? 'ok' : 'err'); }
function authShell(inner) {
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('is-active'));
  if (tg && tg.BackButton) tg.BackButton.hide();
  $app.innerHTML = `<div class="form-card">${inner}</div>`;
  window.scrollTo({ top: 0 });
}
function registerView(note) {
  state.view = 'register';
  if (!state.user && !(tg && tg.initData)) {
    /* Web (no Telegram): email registration inside /app — the flow
     * the landing page already offered. Until now /app only said
     * "accounts are created inside Telegram", so a website user who
     * landed here could log in but never sign up (browser check
     * 2026-12-02). Same endpoints, same verification step. */
    authShell(`
      <h1>${t('createYourAccount')}</h1>
      <p class="sub">${t('webRegisterSub')}</p>
      ${note ? `<p class="form-msg err">${esc(note)}</p>` : ''}
      <div class="field"><label for="rName">${t('nameLabel')}</label><input id="rName" type="text" autocomplete="name"></div>
      <div class="field"><label for="rEmail">${t('emailLabel')}</label><input id="rEmail" type="email" autocomplete="email" placeholder="you@gmail.com"></div>
      <div class="field"><label for="rPw">${t('passwordLabel')}</label><input id="rPw" type="password" autocomplete="new-password" placeholder="••••••••"></div>
      <div class="field"><label for="rPw2">${t('confirmPassword')}</label><input id="rPw2" type="password" autocomplete="new-password" placeholder="••••••••"></div>
      <p class="form-msg" id="rMsg"></p>
      <button class="btn" id="rBtn" style="width:100%">${t('createAccount')}</button>
      <div class="link-row"><span style="color:var(--muted)">${t('alreadyRegistered')}</span><button class="link-btn" id="goLogin">${t('logIn')}</button></div>`);
    document.getElementById('goLogin').onclick = () => loginView();
    document.getElementById('rBtn').onclick = async () => {
      const name = document.getElementById('rName').value.trim();
      const email = document.getElementById('rEmail').value.trim();
      const pw = document.getElementById('rPw').value, pw2 = document.getElementById('rPw2').value;
      const msg = document.getElementById('rMsg');
      if (pw !== pw2) return formMsg(msg, t('passwordsMismatch'));
      const { ok, data } = await apiPost('/api/auth/register', { webSignup: true, name, email, password: pw });
      if (!ok) return formMsg(msg, et(data.error) || t('registrationFailed'));
      state.account = data.account;
      verifyView(email, data.emailSent
        ? (data.resent ? t('welcomeBackCode') : t('accountCreatedCode'))
        : t('accountCreatedSetup') + SETUP_NOTICE(), true);
    };
    return;
  }
  if (!state.user) {
    authShell(`<h1>${t('createYourAccount')}</h1><p class="sub">${t('registerGateText')}</p>
      <p class="form-msg err">${t('openFromBotFirst')}</p>
      <button class="btn" style="width:100%" onclick="location.reload()">${t('reload')}</button>`);
    return;
  }
  authShell(`
    <h1>${t('welcomeTo')}</h1>
    <p class="sub">${t('registerSub')} — ${esc(displayName())}.</p>
    ${note ? `<p class="form-msg err">${esc(note)}</p>` : ''}
    <div class="field"><label for="rEmail">${t('emailLabel')}</label><input id="rEmail" type="email" autocomplete="email" placeholder="you@gmail.com"></div>
    <div class="field"><label for="rPw">${t('passwordLabel')}</label><input id="rPw" type="password" autocomplete="new-password" placeholder="••••••••"></div>
    <div class="field"><label for="rPw2">${t('confirmPassword')}</label><input id="rPw2" type="password" autocomplete="new-password" placeholder="••••••••"></div>
    <p class="form-msg" id="rMsg"></p>
    <button class="btn" id="rBtn" style="width:100%">${t('createAccount')}</button>
    <div class="link-row"><span style="color:var(--muted)">${t('alreadyRegistered')}</span><button class="link-btn" id="goLogin">${t('logIn')}</button></div>`);
  document.getElementById('goLogin').onclick = () => loginView();
  document.getElementById('rBtn').onclick = async () => {
    const email = document.getElementById('rEmail').value.trim();
    const pw = document.getElementById('rPw').value, pw2 = document.getElementById('rPw2').value;
    const msg = document.getElementById('rMsg');
    if (pw !== pw2) return formMsg(msg, t('passwordsMismatch'));
    const { ok, data } = await apiPost('/api/auth/register', { initData: tg ? tg.initData : '', email, password: pw });
    if (!ok) return formMsg(msg, et(data.error) || t('registrationFailed'));
    state.account = data.account;
    verifyView(email, data.emailSent
      ? (data.resent ? t('welcomeBackCode') : t('accountCreatedCode'))
      : t('accountCreatedSetup') + SETUP_NOTICE());
  };
}
const SETUP_NOTICE = () => t('setupNotice');
function verifyView(email, note, webMode) {
  state.view = 'verify';
  // No explicit note (e.g. returning unverified user): only warn when email is truly off.
  if (note === undefined) note = state.config && !state.config.emailConfigured ? SETUP_NOTICE() : '';
  authShell(`
    <h1>${t('verifyTitle')}</h1>
    <p class="sub">${t('verifySubPre')} <b>${esc(email)}</b>${t('verifySubPost')}</p>
    ${note ? `<p class="form-msg ok">${esc(note)}</p>` : ''}
    <div class="field"><label for="vCode">${t('verificationCode')}</label><input id="vCode" class="code-input" inputmode="numeric" maxlength="6" placeholder="••••••"></div>
    <p class="form-msg" id="vMsg"></p>
    <button class="btn" id="vBtn" style="width:100%">${t('verifyBtn')}</button>
    <div class="link-row"><button class="link-btn" id="vBack">← ${t('back')}</button>${webMode ? '' : `<button class="link-btn" id="vResend">${t('resendCode')}</button>`}</div>`);
  document.getElementById('vBack').onclick = () => registerView();
  const vResendBtn = document.getElementById('vResend');
  if (vResendBtn) vResendBtn.onclick = async () => {
    const msg = document.getElementById('vMsg');
    formMsg(msg, t('sendingCode'));
    const { ok, data } = await apiPost('/api/auth/resend', { initData: tg ? tg.initData : '' });
    if (!ok) return formMsg(msg, et(data.error) || t('couldNotResend'));
    formMsg(msg, data.emailSent
      ? t('freshCodeSent')
      : (data.emailServiceConfigured ? t('emailSendFailed') : SETUP_NOTICE()), data.emailSent);
  };
  document.getElementById('vBtn').onclick = async () => {
    const msg = document.getElementById('vMsg');
    const { ok, data } = await apiPost('/api/auth/verify-email', { email, code: document.getElementById('vCode').value });
    if (!ok) return formMsg(msg, et(data.error) || t('verificationFailed'));
    // The server issues a session on verification (like login) —
    // store it, or a web user lands home with no token and every
    // authenticated screen (chat included) fails to load.
    if (data.token) { state.sessionToken = data.token; localStorage.setItem('onno-session', data.token); sessionExpiredHandled = false; state.sessionExpired = false; }
    state.account = data.account;
    haptic(); navigate('home');
    openDeepSectionIfAny();
    openDeepToolIfAny();
  };
}
function loginView(note) {
  state.view = 'login';
  authShell(`
    <h1>${t('welcomeBack')}</h1>
    <p class="sub">${t('loginSub')}</p>
    ${note ? `<p class="form-msg err">${esc(note)}</p>` : ''}
    <div class="field"><label for="lEmail">${t('emailWord')}</label><input id="lEmail" type="email" autocomplete="email" placeholder="you@gmail.com"></div>
    <div class="field"><label for="lPw">${t('passwordWord')}</label><input id="lPw" type="password" autocomplete="current-password" placeholder="••••••••"></div>
    <p class="form-msg" id="lMsg"></p>
    <button class="btn" id="lBtn" style="width:100%">${t('logIn')}</button>
    <div class="link-row"><button class="link-btn" id="goForgot">${t('forgotPassword')}</button><button class="link-btn" id="goRegister">${t('createAccountLink')}</button></div>`);
  document.getElementById('goRegister').onclick = () => registerView();
  document.getElementById('goForgot').onclick = () => forgotView();
  document.getElementById('lBtn').onclick = async () => {
    const email = document.getElementById('lEmail').value.trim();
    const msg = document.getElementById('lMsg');
    const { ok, status, data } = await apiPost('/api/auth/login', { email, password: document.getElementById('lPw').value });
    if (!ok) {
      if (data.needsVerification) return verifyView(email, t('notVerifiedYetNote'));
      return formMsg(msg, et(data.error) || t('loginFailed'));
    }
    if (state.user && data.telegramId && data.telegramId !== state.user.telegram_id)
      return formMsg(msg, t('differentTelegram'));
    state.sessionToken = data.token; localStorage.setItem('onno-session', data.token);
    sessionExpiredHandled = false; state.sessionExpired = false;
    state.account = data.account;
    // Post-launch P1: a website account (no Telegram linked yet) that
    // logs in inside the Mini App gets ONE clear offer to unify the
    // two identities — only when the server says it is safe.
    try {
      const ls = await apiPost('/api/auth/link-status', { initData: tg ? tg.initData : '' });
      if (ls.ok && ls.data.canLink) return linkPromptView();
    } catch { /* linking is optional; never block login */ }
    haptic(); navigate('account');
  };
}
function linkPromptView() {
  state.view = 'link';
  authShell(`
    <h1>${t('linkTitle')}</h1>
    <p class="sub">${t('linkSub')}</p>
    <p class="form-msg" id="linkMsg"></p>
    <button class="btn" id="linkBtn" style="width:100%">${t('linkBtn')}</button>
    <div class="link-row"><button class="link-btn" id="linkSkip">${t('linkSkip')}</button><span></span></div>`);
  document.getElementById('linkSkip').onclick = () => navigate('account');
  document.getElementById('linkBtn').onclick = async () => {
    const msg = document.getElementById('linkMsg');
    const { ok, data } = await apiPost('/api/auth/link-telegram', { initData: tg ? tg.initData : '' });
    if (!ok) return formMsg(msg, et(data.error) || t('somethingWrong'));
    state.account = null; // force a fresh summary under the unified identity
    haptic(); navigate('account');
  };
}
function forgotView() {
  state.view = 'forgot';
  authShell(`
    <h1>${t('resetTitle')}</h1>
    <p class="sub">${t('resetSub')}</p>
    <div class="field"><label for="fEmail">${t('emailWord')}</label><input id="fEmail" type="email" autocomplete="email" placeholder="you@gmail.com"></div>
    <p class="form-msg" id="fMsg"></p>
    <button class="btn" id="fBtn" style="width:100%">${t('sendResetCode')}</button>
    <div class="link-row"><button class="link-btn" id="fBack">${t('backToLogin')}</button><span></span></div>`);
  document.getElementById('fBack').onclick = () => loginView();
  document.getElementById('fBtn').onclick = async () => {
    const email = document.getElementById('fEmail').value.trim();
    const msg = document.getElementById('fMsg');
    const { ok, data } = await apiPost('/api/auth/forgot', { email });
    if (!ok) return formMsg(msg, t('somethingWrong'));
    resetView(email, data.emailSent ? t('resetCodeSent') : t('resetCodeMaybe'));
  };
}
function resetView(email, note) {
  state.view = 'reset';
  authShell(`
    <h1>${t('setNewPassword')}</h1>
    <p class="sub">${esc(note || '')}</p>
    <div class="field"><label for="xCode">${t('resetCodeLabel')}</label><input id="xCode" class="code-input" inputmode="numeric" maxlength="6" placeholder="••••••"></div>
    <div class="field"><label for="xPw">${t('newPasswordShort')}</label><input id="xPw" type="password" autocomplete="new-password" placeholder="••••••••"></div>
    <p class="form-msg" id="xMsg"></p>
    <button class="btn" id="xBtn" style="width:100%">${t('saveNewPassword')}</button>`);
  document.getElementById('xBtn').onclick = async () => {
    const msg = document.getElementById('xMsg');
    const { ok, data } = await apiPost('/api/auth/reset', { email, code: document.getElementById('xCode').value, newPassword: document.getElementById('xPw').value });
    if (!ok) return formMsg(msg, et(data.error) || t('resetFailed'));
    loginView(); formMsg(document.getElementById('lMsg'), t('passwordChangedLogin'), true);
  };
}

/* ---------- views ---------- */
function homeView() {
  const secs = navSections();
  const roleChip = state.user
    ? `<span class="chip"><span class="dot"></span>${state.isOwner ? t('ownerAccount') : t('memberChip')}</span>`
    : `<span class="chip"><span class="dot"></span>${t('guestChip')}</span>`;
  $app.innerHTML = `
    <section class="hero"><div class="profile">${avatarHtml()}
      <div><h1>${t('welcome')}, ${esc(displayName())} 👋</h1>
      <p class="sub">${t('homeSub')}</p>
      ${roleChip}</div></div></section>
    <button class="card" id="onnoChatCta" style="width:100%;text-align:left;margin-bottom:4px">
      <span class="tile t-agents">${ICONS.agents}</span>
      <h3>${t('chatWithOnno')}</h3><p>${t('onnoChatSub')}</p>
      <span class="badge">${t('badgeLive')}</span></button>
    <div class="section-title"><h2>${t('exploreOnno')}</h2><span>${secs.length} ${t('sectionsWord')}</span></div>
    <div class="grid">${secs.map(cardHtml).join('')}</div>
    <div class="section-title"><h2>${t('needAnything')}</h2></div>
    <div class="quick">
      <button data-goto="help">${ICONS.help} ${t('helpFaq')}</button>
      <button data-goto="about">${ICONS.info} ${t('aboutOnno')}</button>
    </div>`;
  bindCards($app);
  bindGoto($app);
  const cta = document.getElementById('onnoChatCta');
  if (cta) cta.onclick = () => { haptic(); openOnnoChat(); };
}
function exploreView() {
  const q = state.query.trim().toLowerCase();
  const secs = navSections().filter((s) => { const L = secL(s); return !q || (s.title + ' ' + L.tagline + ' ' + L.description).toLowerCase().includes(q); });
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>${t('exploreTitle')}</h2><span>${secs.length} ${t('ofWord')} ${state.config.sections.length}</span></div>
    <label class="search">${ICONS.search}<input id="q" type="search" placeholder="${t('searchSections')}" value="${esc(state.query)}" aria-label="${t('searchSections')}"></label>
    ${(!q || ('onno chat ' + t('onnoChat')).toLowerCase().includes(q)) ? `<button class="row-card" id="onnoChatRow">
        <span class="tile t-agents">${ICONS.agents}</span>
        <span><h3>${t('onnoChat')}</h3><p>${t('onnoChatSub')}</p></span>
        <span class="badge" style="margin:0 0 0 auto">${t('badgeLive')}</span></button>` : ''}
    ${(!q || ('knowledge base ' + t('kbTitle')).toLowerCase().includes(q)) ? `<button class="row-card" id="kbRow">
        <span class="tile t-books">📚</span>
        <span><h3>${t('kbTitle')}</h3><p>${t('kbSub')}</p></span>
        <span class="badge" style="margin:0 0 0 auto">${t('badgeLive')}</span></button>` : ''}
    ${(!q || ('deep research ' + t('researchTitle')).toLowerCase().includes(q)) ? `<button class="row-card" id="researchRow">
        <span class="tile t-agents">🔬</span>
        <span><h3>${t('researchTitle')}</h3><p>${t('researchSub')}</p></span>
        <span class="badge" style="margin:0 0 0 auto">${t('badgeLive')}</span></button>` : ''}
    ${(!q || ('my memory ' + t('memoryTitle')).toLowerCase().includes(q)) ? `<button class="row-card" id="memoryRow">
        <span class="tile t-market">🧠</span>
        <span><h3>${t('memoryTitle')}</h3><p>${t('memorySub')}</p></span>
        <span class="badge" style="margin:0 0 0 auto">${t('badgeLive')}</span></button>` : ''}
    ${(!q || ('onno code ' + t('codeTitle')).toLowerCase().includes(q)) ? `<button class="row-card" id="codeRow">
        <span class="tile t-flow">💻</span>
        <span><h3>${t('codeTitle')}</h3><p>${t('codeSub')}</p></span>
        <span class="badge" style="margin:0 0 0 auto">${t('badgeLive')}</span></button>` : ''}
    ${(!q || ('agent team ' + t('teamTitle')).toLowerCase().includes(q)) ? `<button class="row-card" id="teamRow">
        <span class="tile t-agents">👥</span>
        <span><h3>${t('teamTitle')}</h3><p>${t('teamSub')}</p></span>
        <span class="badge" style="margin:0 0 0 auto">${t('badgeLive')}</span></button>` : ''}
    ${secs.length ? secs.map((s) => { const L = secL(s); return `<button class="row-card" data-section="${s.id}">
        <span class="tile ${TILE[s.id]}">${ICONS[s.id]}</span>
        <span><h3>${esc(s.title)}</h3><p>${esc(L.description)}</p></span>
        <span class="badge" style="margin:0 0 0 auto">${t('soon')}</span></button>`; }).join('')
      : emptyState(t('noSectionsTitle'), t('noSectionsText'))}
  `;
  const input = document.getElementById('q');
  input.addEventListener('input', () => { state.query = input.value; const pos = input.selectionStart; exploreView(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(pos, pos); });
  bindCards($app);
  const ocr = document.getElementById('onnoChatRow');
  if (ocr) ocr.onclick = () => { haptic(); openOnnoChat(); };
  const kbRow = document.getElementById('kbRow');
  if (kbRow) kbRow.onclick = () => { haptic(); navigate('kb'); };
  const rsRow = document.getElementById('researchRow');
  if (rsRow) rsRow.onclick = () => { haptic(); navigate('research'); };
  const memRow = document.getElementById('memoryRow');
  if (memRow) memRow.onclick = () => { haptic(); navigate('memory'); };
  const codeRow = document.getElementById('codeRow');
  if (codeRow) codeRow.onclick = () => { haptic(); navigate('code'); };
  const teamRow = document.getElementById('teamRow');
  if (teamRow) teamRow.onclick = () => { haptic(); navigate('team'); };
}
/* Session-expiry safety net (found in Button Audit #2, 2026-12-03):
 * a web session token that dies mid-visit used to leave every
 * user-gated view on a bare error page — a dead end. Now the first
 * 401 with a stored token clears it and routes to Login with a
 * clear note. Telegram users carry no token (initData per request),
 * so this can never fire for them; auth endpoints use apiPost, so
 * it cannot loop. */
let sessionExpiredHandled = false;
function handleSessionExpired() {
  if (sessionExpiredHandled) return;
  sessionExpiredHandled = true;
  state.sessionExpired = true;
  state.sessionToken = null;
  state.user = null; state.account = null; state.isOwner = false;
  try { localStorage.removeItem('onno-session'); } catch (e) {}
  loginView(t('sessionExpired'));
}
async function apiGet(path) {
  const headers = {};
  if (tg) headers['x-init-data'] = tg.initData;
  if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
  const r = await fetch(path, { headers });
  if (r.status === 401 && state.sessionToken) handleSessionExpired();
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}
async function apiSend(path, method, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
  const r = await fetch(path, { method, headers, body: JSON.stringify({ initData: tg ? tg.initData : '', ...(body || {}) }) });
  if (r.status === 401 && state.sessionToken) handleSessionExpired();
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}


/* ---------- Onno Agents: catalog, my agents, chat ---------- */
async function openAgents() {
  state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home';
  state.view = 'agents'; state.agents = null; state.myAgents = null; state.agentTab = state.agentTab || 'explore';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('is-active'));
  $app.innerHTML = `<div class="skel" style="height:46px;margin-bottom:12px"></div><div class="grid">${'<div class="skel" style="height:170px"></div>'.repeat(4)}</div>`;
  window.scrollTo({ top: 0 });
  try {
    const r = await fetch('/api/agents');
    if (!r.ok) throw new Error();
    const d = await r.json();
    state.agents = d.agents; state.aiConfigured = !!d.aiConfigured;
  } catch { state.agents = []; $app.innerHTML = ''; errorView(t('couldNotLoadAgents')); return; }
  if (state.user || state.sessionToken) {
    try { const d = await apiGet('/api/me/agents'); if (d.ok) { state.myAgents = d.data.agents; } } catch { state.myAgents = []; }
  }
  agentsView();
}
/** Agents trial/subscription card (2026-12-02): one status source —
 *  GET /api/agents/subscription — the same payload the bot's My
 *  Account and the website read. While payments are OFF there is NO
 *  checkout button anywhere; plans show "Price not set" until the
 *  owner sets prices. */
async function loadAgentBillingCard() {
  const host = document.getElementById('agentBillingCard');
  if (!host) return;
  try {
    const [sub, plansRes] = await Promise.all([apiGet('/api/agents/subscription'), apiGet('/api/agents/plans')]);
    if (!sub || !sub.ok) return;
    const s = sub.data;
    const plans = (plansRes && plansRes.ok && plansRes.data.plans) || [];
    const fmtDate = (isoStr) => { try { return new Date(isoStr).toISOString().slice(0, 10); } catch { return ''; } };
    let head = '';
    if (s.state === 'owner') head = `<b>${t('agbOwner')}</b>`;
    else if (s.state === 'trial') head = `<b>🎁 ${t('agbTrial')}</b> • ${t('agbDaysLeft', { days: s.trial.daysRemaining })} • ${t('agbEnds', { date: fmtDate(s.trial.expiresAt) })}`;
    else if (s.state === 'subscribed') head = `<b>${t('agbCurrent')}: ${esc(s.plan ? s.plan.name : '')}</b>${s.subscription && s.subscription.currentPeriodEnd ? ' • ' + t('agbEnds', { date: fmtDate(s.subscription.currentPeriodEnd) }) : ''}`;
    else if (s.state === 'trial_expired') head = `<b>⏰ ${t('agbExpired')}</b>`;
    else head = `<b>🎁 ${t('agbTrial')}</b> • 30 days`;
    const price = (p) => p.priceMonthlyPaisa == null ? t('agbPriceNotSet') : '৳' + (p.priceMonthlyPaisa / 100).toLocaleString() + '/mo';
    host.innerHTML = `
    <div class="prod" style="cursor:default;margin-bottom:14px">
      <div class="info" style="width:100%">
        <h3 style="margin-bottom:6px">🤖 ${t('agbTitle')}</h3>
        <p style="margin:0 0 6px">${head}</p>
        ${s.plan ? `<p style="margin:0 0 6px;color:var(--muted);font-size:12.5px">${t('agbUsage', { used: s.usage.executionsUsed, limit: s.usage.executionsLimit })} • ${t('agbAgents', { n: s.plan.quotas.agents })}</p>` : ''}
        ${s.state === 'none' ? `<button class="btn" id="agbStart" style="width:100%;margin:4px 0 8px">🎁 ${t('agbStart')}</button>` : ''}
        <div style="display:flex;gap:7px;flex-wrap:wrap;margin:6px 0">
          ${plans.filter((p) => p.id !== 'trial').map((p) => `<span class="chip" ${p.priceMonthlyPaisa == null ? '' : `data-buy="${p.id}" style="cursor:pointer"`} style="cursor:default">${esc(p.name)} — ${t('agbAgents', { n: p.quotas.agents })}, ${t('agbExec', { n: p.quotas.executions_monthly })} • ${price(p)}${p.priceMonthlyPaisa == null ? '' : ' • ' + t('agbBuy')}</span>`).join('')}
        </div>
        <p style="margin:0;color:var(--muted);font-size:12px">💳 ${t('agbPayOff')}</p>
        <div id="agbOrders"></div>
      </div>
    </div>`;
    host.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => openAgentCheckout(b.getAttribute('data-buy'))));
    loadAgentOrders();
    const startBtn = document.getElementById('agbStart');
    if (startBtn) startBtn.onclick = async () => {
      startBtn.disabled = true;
      const r = await apiSend('/api/agents/trial/activate', 'POST', {});
      if (r.ok) loadAgentBillingCard();
      else startBtn.disabled = false;
    };
  } catch { /* the card is informational; the agents UI works without it */ }
}

/** My agent-subscription orders (history under the plan card). */
async function loadAgentOrders() {
  const host = document.getElementById('agbOrders');
  if (!host) return;
  try {
    const r = await apiGet('/api/agents/orders');
    const orders = (r && r.ok && r.data.orders) || [];
    if (!orders.length) return;
    host.innerHTML = `<p style="margin:10px 0 4px;font-size:12.5px;color:var(--muted)">${t('agbOrdersTitle')}</p>` + orders.slice(0, 5).map((o) => `
      <p style="margin:0 0 3px;font-size:12.5px">🧾 ${esc(o.invoiceNumber || ('#' + o.id))} — ${esc(o.planId)} (${esc(o.period)}) • ৳${(o.amountPaisa / 100).toLocaleString()} • <b>${esc(o.status)}</b>${o.isSandbox ? ' • sandbox' : ''}</p>`).join('');
  } catch { /* informational only */ }
}

/** Checkout sheet: plan + period + coupon → order + invoice review.
 *  While payment mode is DISABLED there is NO pay button — only the
 *  honest notice. In sandbox mode the pay button calls the real
 *  initiation endpoint (which itself refuses when the provider is
 *  not configured). */
async function openAgentCheckout(planId) {
  const plansRes = await apiGet('/api/agents/plans');
  const plan = ((plansRes && plansRes.data.plans) || []).find((p) => p.id === planId);
  if (!plan) return;
  const stRes = await apiGet('/api/agents/checkout/status');
  const payStatus = (stRes && stRes.data) || { mode: 'disabled', message: t('agbPayOff') };
  document.getElementById('sheetTitle').textContent = '🧾 ' + plan.name;
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const sheetBody = document.getElementById('sheetBody');
  sheetBody.innerHTML = `
    <div class="seg" role="group" style="margin-bottom:12px">
      <button id="coMonthly" aria-pressed="true">${t('agbMonthly')}</button>
      <button id="coYearly" aria-pressed="false">${t('agbYearly')}</button>
    </div>
    <p id="coPrice" style="font-size:15px;margin:0 0 8px"></p>
    <input id="coCoupon" placeholder="${t('agbCouponPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);font-size:14px;outline:none;margin:0 0 10px">
    <button class="btn" id="coCreate" style="width:100%">${t('agbReview')}</button>
    <p class="form-msg" id="coMsg"></p>
    <div id="coOrder" hidden>
      <p style="font-size:13px;margin:8px 0" id="coSummary"></p>
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 8px">💳 ${esc(payStatus.message || t('agbPayOff'))}</p>
      <button class="btn" id="coPay" hidden style="width:100%">${t('agbPayBtn')}</button>
      <p class="form-msg" id="coPayMsg"></p>
    </div>`;
  sheetOverlay.hidden = false;
  let period = 'monthly';
  const priceEl = document.getElementById('coPrice');
  const drawPrice = () => {
    const v = period === 'yearly' ? plan.priceYearlyPaisa : plan.priceMonthlyPaisa;
    if (priceEl) priceEl.textContent = v == null ? t('agbPriceNotSet') : '৳' + (v / 100).toLocaleString() + (period === 'yearly' ? '/yr' : '/mo');
    const m = document.getElementById('coMonthly'); const y = document.getElementById('coYearly');
    if (m) m.setAttribute('aria-pressed', String(period === 'monthly'));
    if (y) y.setAttribute('aria-pressed', String(period === 'yearly'));
  };
  drawPrice();
  const mb = document.getElementById('coMonthly'); if (mb) mb.onclick = () => { period = 'monthly'; drawPrice(); };
  const yb = document.getElementById('coYearly'); if (yb) yb.onclick = () => { period = 'yearly'; drawPrice(); };
  const createBtn = document.getElementById('coCreate');
  if (createBtn) createBtn.onclick = async () => {
    const msg = document.getElementById('coMsg');
    createBtn.disabled = true;
    const key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'co-' + Date.now();
    const { ok, data } = await apiSend('/api/agents/checkout', 'POST', {
      planId, period, idempotencyKey: key,
      couponCode: (document.getElementById('coCoupon').value || '').trim() || undefined,
    });
    createBtn.disabled = false;
    if (!ok) { if (msg) formMsg(msg, (data && (data.message || data.error)) || t('wentWrong')); return; }
    const o = data.order;
    const box = document.getElementById('coOrder');
    const sum = document.getElementById('coSummary');
    if (box) box.hidden = false;
    if (sum) sum.innerHTML = `🧾 ${esc(o.invoiceNumber || '')} — ${esc(o.planId)} (${esc(o.period)})<br>${t('agbFinal')}: <b>৳${(o.amountPaisa / 100).toLocaleString()}</b>${o.discountPaisa ? ` (${t('agbDiscount')}: ৳${(o.discountPaisa / 100).toLocaleString()})` : ''} • ${esc(o.status)}${o.isSandbox ? ' • sandbox' : ''}`;
    const payBtn = document.getElementById('coPay');
    if (payBtn && payStatus.mode !== 'disabled') {
      payBtn.hidden = false;
      payBtn.onclick = async () => {
        const pm = document.getElementById('coPayMsg');
        payBtn.disabled = true;
        const r = await apiSend(`/api/agents/checkout/${o.id}/pay`, 'POST', {});
        payBtn.disabled = false;
        if (r.ok && r.data.gatewayUrl) { window.open(r.data.gatewayUrl, '_blank'); return; }
        if (pm) formMsg(pm, (r.data && (r.data.message || r.data.error)) || t('wentWrong'));
      };
    }
    loadAgentOrders();
  };
}

/** Saved prompts sheet: insert a saved prompt into the composer, or
 *  save the current composer text under a title. */
async function openPromptsSheet() {
  document.getElementById('sheetTitle').textContent = '📌 ' + t('savedPrompts');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  body.innerHTML = `<div class="skel" style="height:64px"></div>`;
  sheetOverlay.hidden = false;
  const r = await apiGet('/api/me/prompts');
  const prompts = (r.ok && r.data.prompts) || [];
  const current = (document.getElementById('chatInput') || {}).value || '';
  body.innerHTML = `
    ${prompts.length ? prompts.map((p) => `
      <div class="conv-row" style="cursor:default">
        <span class="grow"><h4>${esc(p.title)}</h4><p>${esc(p.text.slice(0, 90))}</p></span>
        <button class="chip" data-pinsert="${p.id}" style="cursor:pointer">${t('insertBtn')}</button>
        <button class="chip" data-pdel="${p.id}" style="cursor:pointer">🗑</button>
      </div>`).join('') : `<p style="color:var(--muted);font-size:13px">${t('noSavedPrompts')}</p>`}
    <div style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px">
      <input id="promptTitle" placeholder="${t('promptTitlePh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);font-size:14px;outline:none;margin-bottom:8px">
      <textarea id="promptText" rows="3" placeholder="${t('promptTextPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);font-size:14px;outline:none">${esc(current)}</textarea>
      <button class="btn" id="promptSave" style="width:100%;margin-top:8px">${t('saveBtn')}</button>
      <p class="form-msg" id="promptMsg"></p>
    </div>`;
  body.querySelectorAll('[data-pinsert]').forEach((b) => b.addEventListener('click', () => {
    const p = prompts.find((x) => x.id === Number(b.getAttribute('data-pinsert')));
    closeSheet();
    const inp = document.getElementById('chatInput');
    if (inp && p) { inp.value = p.text; inp.focus(); }
  }));
  body.querySelectorAll('[data-pdel]').forEach((b) => b.addEventListener('click', async () => {
    await apiSend(`/api/me/prompts/${b.getAttribute('data-pdel')}`, 'DELETE');
    openPromptsSheet();
  }));
  const save = document.getElementById('promptSave');
  if (save) save.onclick = async () => {
    const title = document.getElementById('promptTitle').value.trim();
    const text = document.getElementById('promptText').value.trim();
    const msg = document.getElementById('promptMsg');
    if (!title || !text) { if (msg) formMsg(msg, t('promptTitlePh')); return; }
    const res = await apiSend('/api/me/prompts', 'POST', { title, text });
    if (res.ok) openPromptsSheet();
    else if (msg) formMsg(msg, t('wentWrong'));
  };
}

/** Conversation settings sheet (§8): temperature, max output tokens,
 *  per-conversation system instruction + today's usage. Every control
 *  here is wired through the engine to the provider — nothing fake. */
async function openChatSettings() {
  document.getElementById('sheetTitle').textContent = '⚙️ ' + t('chatSettings');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  body.innerHTML = `<div class="skel" style="height:64px"></div>`;
  sheetOverlay.hidden = false;
  const cid = state.chatConversationId;
  const r = await apiGet('/api/chat/conversations');
  const conv = ((r.ok && r.data.conversations) || []).find((c) => c.id === cid) || {};
  const usage = await apiGet('/api/me/usage').catch(() => null);
  const q = usage && usage.ok && usage.data.usage ? usage.data.usage.quota : null;
  body.innerHTML = `
    <label style="display:block;font-size:13px;margin-bottom:4px">${t('tempLbl')} — <b id="tempVal">${conv.temperature == null ? t('autoWord') : conv.temperature}</b></label>
    <input type="range" id="setTemp" min="0" max="1" step="0.1" value="${conv.temperature == null ? 0.7 : conv.temperature}" style="width:100%">
    <label style="display:flex;gap:6px;align-items:center;font-size:13px;margin:6px 0 12px"><input type="checkbox" id="setTempAuto" ${conv.temperature == null ? 'checked' : ''} style="width:auto"> ${t('useDefault')}</label>
    <label style="display:block;font-size:13px;margin-bottom:4px">${t('maxTokLbl')}</label>
    <select id="setMaxTok" style="width:100%;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);margin-bottom:12px">
      <option value="">${t('useDefault')}</option>
      ${[512, 1024, 2048, 4096, 8192].map((n) => `<option value="${n}" ${conv.maxTokens === n ? 'selected' : ''}>${n}</option>`).join('')}
    </select>
    <label style="display:block;font-size:13px;margin-bottom:4px">${t('sysInstrLbl')}</label>
    <textarea id="setSysInstr" rows="3" placeholder="${t('sysInstrPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);font-size:14px;outline:none">${esc(conv.systemInstruction || '')}</textarea>
    ${q ? `<p style="color:var(--muted);font-size:12.5px;margin:10px 0 0">${t('usageToday')}: ${q.used} / ${q.cap}</p>` : ''}
    <button class="btn" id="setSave" style="width:100%;margin-top:12px">${t('saveBtn')}</button>
    <p class="form-msg" id="setMsg"></p>`;
  const temp = document.getElementById('setTemp');
  const tempVal = document.getElementById('tempVal');
  const tempAuto = document.getElementById('setTempAuto');
  if (temp) temp.addEventListener('input', () => { if (tempVal) tempVal.textContent = temp.value; if (tempAuto) tempAuto.checked = false; });
  const save = document.getElementById('setSave');
  if (save) save.onclick = async () => {
    const payload = {
      temperature: tempAuto && tempAuto.checked ? null : Number(temp.value),
      maxTokens: document.getElementById('setMaxTok').value ? Number(document.getElementById('setMaxTok').value) : null,
      systemInstruction: document.getElementById('setSysInstr').value.trim() || null,
    };
    const res = await apiSend(`/api/chat/conversations/${cid}/settings`, 'PUT', payload);
    const msg = document.getElementById('setMsg');
    if (res.ok) { closeSheet(); }
    else if (msg) formMsg(msg, (res.data && res.data.error) || t('wentWrong'));
  };
}

/** Desktop right panel (§3): this conversation's files + generated
 *  artifacts, collapsible, preference remembered. Hidden on mobile
 *  (the drawer covers the same ground there). */
function chatSideHtml(msgs) {
  const open = (() => { try { return localStorage.getItem('onno-chat-side') !== 'closed'; } catch { return true; } })();
  if (!open) return '';
  const files = (msgs || []).filter((m) => m.fileId);
  return `<aside class="chat-side">
    <div class="drawer-sec" style="margin-top:0">${t('panelFiles')}</div>
    ${files.length ? files.map((m) => `<button class="conv-row" data-side-file="${m.fileId}" style="width:100%;text-align:left"><span class="grow"><h4>${m.fileKind === 'image' || m.fileKind === 'generated' ? '🖼️' : '📄'} ${esc((m.content || '').slice(0, 40) || t('panelFiles'))}</h4><p>${esc(fmtDate(m.createdAt || ''))}</p></span></button>`).join('') : `<p style="color:var(--muted);font-size:12.5px">${t('panelEmpty')}</p>`}
    <div class="drawer-sec">${t('panelLinks')}</div>
    <button class="row-card" id="sideFiles" style="width:100%"><span class="tile t-books">📁</span><span><h3>${t('myFiles')}</h3></span><span class="chev">›</span></button>
    <button class="row-card" id="sideTools" style="width:100%"><span class="tile t-agents">🧰</span><span><h3>${t('toolsTitle')}</h3></span><span class="chev">›</span></button>
  </aside>`;
}

/* Meta social view (Stage 2 step 6): the owner's Facebook Page +
 * Instagram — profile, posts, inbox; publishing a post and
 * replying in a conversation are confirmed here before sending. */
function showSocial(credId, label, tab) {
  state.view = 'social';
  state.socialTab = tab || state.socialTab || 'page';
  navRegister('social:' + credId, () => showSocial(credId, label, state.socialTab));
  $app.innerHTML = `
    <button class="link-btn" id="socialBack">← ${t('back')}</button>
    <div class="section-title"><h2>📣 ${esc(label || t('socialTitle'))}</h2></div>
    <div class="chip-row" style="margin-bottom:12px">
      <button class="chip ${state.socialTab === 'page' ? 'chip-on' : ''}" data-sotab="page">${t('socialPageTab')}</button>
      <button class="chip ${state.socialTab === 'posts' ? 'chip-on' : ''}" data-sotab="posts">${t('socialPostsTab')}</button>
      <button class="chip ${state.socialTab === 'inbox' ? 'chip-on' : ''}" data-sotab="inbox">${t('socialInboxTab')}</button>
      <button class="chip ${state.socialTab === 'ig' ? 'chip-on' : ''}" data-sotab="ig">${t('socialIgTab')}</button>
    </div>
    <div id="socialBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('socialBack').onclick = () => { if (!navBack()) showView('account'); };
  $app.querySelectorAll('[data-sotab]').forEach((b) => b.addEventListener('click', () => showSocial(credId, label, b.getAttribute('data-sotab'))));
  const body = document.getElementById('socialBody');
  const fail = (r) => { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; };
  const paint = async () => {
    if (state.socialTab === 'page') {
      const r = await apiGet(`/api/stores/meta/${credId}/page`);
      if (state.view !== 'social' || !document.getElementById('socialBody')) return;
      if (!r.ok) return fail(r);
      const p = r.data.page;
      body.innerHTML = `
        <div class="item" style="margin-bottom:12px"><span class="k"><b>${esc(p.name)}</b><br><small style="color:var(--muted)">${p.followers ?? '—'} ${t('socialFollowers')} · ♥ ${p.likes ?? '—'}${p.about ? '<br>' + esc(p.about) : ''}</small></span></div>
        <div class="field" style="margin-top:0"><label>${t('socialPublishBtn')}</label><textarea id="postText" rows="3" placeholder="${t('socialPublishPh')}"></textarea></div>
        <p class="form-msg" id="socialMsg"></p>
        <button class="btn" id="publishBtn" style="width:100%">${t('socialPublishBtn')}</button>`;
      document.getElementById('publishBtn').onclick = () => {
        const text = document.getElementById('postText').value.trim();
        const msg = document.getElementById('socialMsg');
        if (!text) { formMsg(msg, t('socialPublishPh')); return; }
        openConfirm({ title: t('socialPublishBtn'), text, okLabel: t('socialPublishBtn'), onOk: async () => {
          const rr = await apiSend(`/api/stores/meta/${credId}/page/posts`, 'POST', { message: text });
          const m2 = document.getElementById('socialMsg');
          if (!rr.ok) { if (m2) formMsg(m2, et(rr.data.error) || t('storeLoadFailed')); return; }
          if (m2) formMsg(m2, t('socialPublished'), true);
          const ta = document.getElementById('postText'); if (ta) ta.value = '';
        } });
      };
    } else if (state.socialTab === 'posts') {
      const r = await apiGet(`/api/stores/meta/${credId}/page/posts`);
      if (state.view !== 'social' || !document.getElementById('socialBody')) return;
      if (!r.ok) return fail(r);
      const ps = r.data.posts || [];
      body.innerHTML = ps.length ? `<div class="list">${ps.map((p) => `<div class="item"><span class="k">${esc(p.message.slice(0, 140))}<br><small style="color:var(--muted)">${esc(String(p.createdTime).slice(0, 10))} · ♥ ${p.likes} · 💬 ${p.comments} · ↗ ${p.shares}</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('socialNoPosts')}</p>`;
    } else if (state.socialTab === 'inbox') {
      const r = await apiGet(`/api/stores/meta/${credId}/page/conversations`);
      if (state.view !== 'social' || !document.getElementById('socialBody')) return;
      if (!r.ok) return fail(r);
      const cs = r.data.conversations || [];
      body.innerHTML = (cs.length ? `<div class="list">${cs.map((c) => `<div class="item" style="display:block"><span class="k"><b>${esc(c.participants.join(' · ') || '—')}</b>${c.unreadCount ? ` <span class="chip">${c.unreadCount} ${t('socialUnread')}</span>` : ''}<br><small style="color:var(--muted)">${esc(c.snippet)}</small></span><div style="display:flex;gap:8px;margin-top:8px"><input id="reply_${c.id}" placeholder="${t('socialReplyPh')}" style="flex:1;padding:9px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><button class="btn" data-reply="${c.id}" style="margin:0;padding:9px 14px">${t('socialSendBtn')}</button></div></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('socialNoConvs')}</p>`) + `<p class="form-msg" id="socialMsg"></p>`;
      body.querySelectorAll('[data-reply]').forEach((b) => b.addEventListener('click', () => {
        const cid = b.getAttribute('data-reply');
        const input = document.getElementById('reply_' + cid);
        const text = input ? input.value.trim() : '';
        const msg = document.getElementById('socialMsg');
        if (!text) { formMsg(msg, t('socialReplyPh')); return; }
        openConfirm({ title: t('socialSendBtn'), text, okLabel: t('socialSendBtn'), onOk: async () => {
          const rr = await apiSend(`/api/stores/meta/${credId}/page/conversations/${encodeURIComponent(cid)}/reply`, 'POST', { message: text });
          const m2 = document.getElementById('socialMsg');
          if (!rr.ok) { if (m2) formMsg(m2, et(rr.data.error) || t('storeLoadFailed')); return; }
          if (m2) formMsg(m2, t('socialReplySent'), true);
          if (input) input.value = '';
        } });
      }));
    } else {
      const [ig, media] = await Promise.all([apiGet(`/api/stores/meta/${credId}/instagram`), apiGet(`/api/stores/meta/${credId}/instagram/media`)]);
      if (state.view !== 'social' || !document.getElementById('socialBody')) return;
      if (!ig.ok) return fail(ig);
      const g = ig.data.instagram;
      const ms = media.ok ? (media.data.media || []) : [];
      body.innerHTML = `<div class="item" style="margin-bottom:12px"><span class="k"><b>@${esc(g.username)}</b><br><small style="color:var(--muted)">${g.followers ?? '—'} ${t('socialFollowers')} · ${g.mediaCount ?? '—'} ${t('socialPostsTab')}</small></span></div>`
        + (ms.length ? `<div class="list">${ms.map((m) => `<div class="item"><span class="k">${esc((m.caption || '').slice(0, 120))}<br><small style="color:var(--muted)">${esc(m.mediaType)} · ${esc(String(m.timestamp).slice(0, 10))} · ♥ ${m.likes} · 💬 ${m.comments}</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('socialNoMedia')}</p>`);
    }
  };
  paint();
}

/* Shopify store view (Stage 2 step 7): the owner's own store —
 * products + orders read live; the one write (order tags/note)
 * is confirmed here before it is sent. */
function showShopify(credId, label, tab) {
  state.view = 'shopify';
  state.shopTab = tab || state.shopTab || 'products';
  navRegister('shopify:' + credId, () => showShopify(credId, label, state.shopTab));
  $app.innerHTML = `
    <button class="link-btn" id="shopBack">← ${t('back')}</button>
    <div class="section-title"><h2>🛍️ ${esc(label || 'Shopify')}</h2></div>
    <div class="chip-row" style="margin-bottom:12px">
      <button class="chip ${state.shopTab === 'products' ? 'chip-on' : ''}" data-shtab="products">${t('storeProductsTab')}</button>
      <button class="chip ${state.shopTab === 'orders' ? 'chip-on' : ''}" data-shtab="orders">${t('storeOrdersTab')}</button>
      <button class="chip ${state.shopTab === 'promotions' ? 'chip-on' : ''}" data-shtab="promotions">${t('promoTab')}</button>
    </div>
    <div id="shopBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('shopBack').onclick = () => { if (!navBack()) showView('account'); };
  $app.querySelectorAll('[data-shtab]').forEach((b) => b.addEventListener('click', () => showShopify(credId, label, b.getAttribute('data-shtab'))));
  const body = document.getElementById('shopBody');
  const paint = async () => {
    if (state.shopTab === 'products') {
      body.innerHTML = `<div class="field" style="margin-top:0"><input id="shopQ" placeholder="${t('storeSearchPh')}"></div><div id="shopList"><p class="sub" style="text-align:left">…</p></div>`;
      const listEl = document.getElementById('shopList');
      const load = async (q) => {
        const r = await apiGet(`/api/stores/shopify/${credId}/products${q ? '?search=' + encodeURIComponent(q) : ''}`);
        if (state.view !== 'shopify' || !document.getElementById('shopList')) return;
        if (!r.ok) { listEl.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
        const ps = r.data.products || [];
        listEl.innerHTML = ps.length ? `<div class="list">${ps.map((p) => `<div class="item"><span class="k">${esc(p.title)}<br><small style="color:var(--muted)">${p.compareAtPrice ? `<s>${esc(p.compareAtPrice)}</s> ` : ''}${esc(p.price)} · ${esc(p.status)}${p.inventory != null ? ' · ' + p.inventory : ''}${p.vendor ? ' · ' + esc(p.vendor) : ''}</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('storeNoProducts')}</p>`;
      };
      let deb = null;
      document.getElementById('shopQ').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => load(e.target.value.trim()), 400); });
      load('');
    } else if (state.shopTab === 'promotions') {
      const r = await apiGet(`/api/stores/shopify/${credId}/discounts`);
      if (state.view !== 'shopify' || !document.getElementById('shopBody')) return;
      if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
      const rs = r.data.priceRules || [];
      const val = (x) => x.valueType === 'percentage' ? `${Math.abs(Number(x.value))}%` : `${Math.abs(Number(x.value))}`;
      body.innerHTML = (rs.length ? `<div class="list" style="margin-bottom:12px">${rs.map((x) => `<div class="item"><span class="k"><b>${esc(x.title)}</b><br><small style="color:var(--muted)">${val(x)} · ${esc(String(x.startsAt).slice(0, 10))}${x.endsAt ? ' → ' + esc(String(x.endsAt).slice(0, 10)) : ''}</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('promoNone')}</p>`) + `
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="discCode" type="text" placeholder="${t('couponCodePh')}" style="flex:2;min-width:130px;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <select id="discType" style="padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><option value="percentage">%</option><option value="fixed_amount">${t('couponFixed')}</option></select>
          <input id="discValue" type="number" min="0" step="any" placeholder="${t('couponAmountPh')}" style="flex:1;min-width:80px;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <input id="discEnds" type="date" style="padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <button class="btn" id="discCreate" style="width:auto;padding:0 16px">${t('couponCreateBtn')}</button>
        </div><p class="form-msg" id="discMsg"></p>`;
      document.getElementById('discCreate').onclick = () => {
        const payload = { code: document.getElementById('discCode').value.trim(), valueType: document.getElementById('discType').value, value: Number(document.getElementById('discValue').value), endsAt: document.getElementById('discEnds').value || undefined };
        openConfirm({ title: t('couponCreateBtn'), text: payload.code, okLabel: t('couponCreateBtn'), onOk: async () => {
          const rr = await apiSend(`/api/stores/shopify/${credId}/discounts`, 'POST', payload);
          const msg = document.getElementById('discMsg');
          if (!rr.ok) { if (msg) formMsg(msg, et(rr.data.error) || t('storeLoadFailed')); return; }
          showShopify(credId, label, 'promotions');
        } });
      };
    } else {
      const r = await apiGet(`/api/stores/shopify/${credId}/orders`);
      if (state.view !== 'shopify' || !document.getElementById('shopBody')) return;
      if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
      const os = r.data.orders || [];
      body.innerHTML = (os.length ? `<div class="list">${os.map((o) => `<div class="item" style="display:block"><span class="k"><b>${esc(o.name)}</b> — ${esc(o.customerName)}<br><small style="color:var(--muted)">${esc(String(o.createdAt).slice(0, 10))} · ${o.itemCount} ${t('storeOrderItems')} · ${esc(o.currency)} ${esc(o.total)} · ${esc(o.financialStatus)}/${esc(o.fulfillmentStatus)}</small></span><div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><input id="tags_${o.id}" value="${esc(o.tags)}" placeholder="${t('shopTagsPh')}" style="flex:1;min-width:120px;padding:9px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><input id="note_${o.id}" value="${esc(o.note)}" placeholder="${t('shopNotePh')}" style="flex:1;min-width:120px;padding:9px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><button class="btn" data-shop-save="${o.id}" style="margin:0;padding:9px 14px">${t('shopSaveDetailsBtn')}</button></div></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('storeNoOrders')}</p>`) + `<p class="form-msg" id="shopMsg"></p>`;
      body.querySelectorAll('[data-shop-save]').forEach((b) => b.addEventListener('click', () => {
        const oid = Number(b.getAttribute('data-shop-save'));
        const tags = document.getElementById('tags_' + oid).value;
        const note = document.getElementById('note_' + oid).value;
        const ord = os.find((x) => x.id === oid);
        openConfirm({ title: t('shopSaveDetailsBtn'), text: `${ord ? ord.name : '#' + oid}`, okLabel: t('shopSaveDetailsBtn'), onOk: async () => {
          const rr = await apiSend(`/api/stores/shopify/${credId}/orders/${oid}/details`, 'PUT', { tags, note });
          const msg = document.getElementById('shopMsg');
          if (!rr.ok) { if (msg) formMsg(msg, et(rr.data.error) || t('storeLoadFailed')); return; }
          if (msg) formMsg(msg, t('shopDetailsSaved'), true);
        } });
      }));
    }
  };
  paint();
}

/* Business analytics (Product Delivery #1): real sales from the
 * owner's connected stores + their expense log = per-currency
 * profit. Stores that fail to read show their error, not zeros. */
function showBusiness(days = 30) {
  state.view = 'business';
  navRegister('business', () => showBusiness(days));
  $app.innerHTML = `
    <button class="link-btn" id="bizBack">← ${t('back')}</button>
    <div class="section-title"><h2>${t('bizTitle')}</h2></div>
    <div style="display:flex;gap:8px;margin-bottom:12px">${[7, 30, 90].map((d) => `<button class="btn" data-biz-days="${d}" style="flex:1;${d === days ? '' : 'background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)'}">${d} ${t('bizDays')}</button>`).join('')}</div>
    <div id="bizBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('bizBack').onclick = () => { if (!navBack()) showView('account'); };
  $app.querySelectorAll('[data-biz-days]').forEach((b) => b.addEventListener('click', () => showBusiness(Number(b.getAttribute('data-biz-days')))));
  const body = document.getElementById('bizBody');
  const money = (n, cur) => `${cur ? esc(cur) + ' ' : ''}${Number(n).toLocaleString()}`;
  apiGet(`/api/business/analytics?days=${days}`).then((r) => {
    if (state.view !== 'business' || !document.getElementById('bizBody')) return;
    if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
    const d = r.data;
    const totals = (d.totalsByCurrency || []).map((x) => `<div class="item"><span class="k"><b>${esc(x.currency)}</b><br><small style="color:var(--muted)">${t('bizRevenue')}: ${money(x.revenue)} · ${t('bizExpenses')}: ${money(x.expenses)}</small></span><span class="v"><b>${money(x.profit)}</b><br><small style="color:var(--muted)">${t('bizProfit')}</small></span></div>`).join('');
    const stores = (d.stores || []).map((s) => s.error
      ? `<div class="item"><span class="k">${esc(s.label)}<br><small style="color:#ff8fa3">${esc(s.error)}</small></span></div>`
      : `<div class="item"><span class="k"><b>${esc(s.label)}</b><br><small style="color:var(--muted)">${s.orders} ${t('ordersWord')} · ${t('bizAov')} ${money(s.aov, s.currency)}${s.truncated ? ' · ' + t('bizTruncated') : ''}<br>${(s.topProducts || []).map((p) => `${esc(p.name)} ×${p.quantity}`).join(' · ')}</small></span><span class="v"><b>${money(s.revenue, s.currency)}</b></span></div>`).join('');
    const expenses = (d.expenses || []).map((e) => `<div class="item"><span class="k">${esc(e.title)}<br><small style="color:var(--muted)">${esc(e.spentAt)} · ${esc(e.category)}</small></span><span class="v">${money(e.amount, e.currency)} <button class="link-btn" data-exp-del="${e.id}" style="color:#ff8fa3">✕</button></span></div>`).join('');
    body.innerHTML = `
      ${totals ? `<div class="list" style="margin-bottom:12px">${totals}</div>` : ''}
      ${stores ? `<div class="list" style="margin-bottom:12px">${stores}</div>` : `<p class="sub" style="text-align:left">${t('bizNoStores')}</p>`}
      <div class="section-title"><h2>${t('bizExpenses')}</h2></div>
      ${expenses ? `<div class="list" style="margin-bottom:12px">${expenses}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="expTitle" type="text" placeholder="${t('bizExpTitlePh')}" style="flex:2;min-width:140px;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input id="expAmount" type="number" min="0" step="any" placeholder="${t('bizExpAmountPh')}" style="flex:1;min-width:90px;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input id="expCurrency" type="text" value="BDT" maxlength="5" style="width:70px;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <button class="btn" id="expAdd" style="width:auto;padding:0 16px">${t('bizExpAdd')}</button>
      </div>
      <p class="form-msg" id="expMsg"></p>`;
    body.querySelectorAll('[data-exp-del]').forEach((b) => b.addEventListener('click', async () => {
      await apiSend(`/api/business/expenses/${b.getAttribute('data-exp-del')}`, 'DELETE');
      showBusiness(days);
    }));
    const add = document.getElementById('expAdd');
    if (add) add.onclick = async () => {
      const title = document.getElementById('expTitle').value.trim();
      const amount = Number(document.getElementById('expAmount').value);
      const currency = document.getElementById('expCurrency').value.trim() || 'BDT';
      const rr = await apiSend('/api/business/expenses', 'POST', { title, amount, currency });
      if (rr.ok) showBusiness(days);
      else { const m = document.getElementById('expMsg'); if (m) m.textContent = et(rr.data.error) || t('storeLoadFailed'); }
    };
  });
}

/* CRM view (Product Delivery #3): the owner's customers from
 * their stores (grouped by the name the store reports — the UI
 * says so) + inbox contacts, which open the actual thread. */
function showCustomers() {
  state.view = 'customers';
  navRegister('customers', () => showCustomers());
  $app.innerHTML = `
    <button class="link-btn" id="crmBack">← ${t('back')}</button>
    <div class="section-title"><h2>${t('crmTitle')}</h2></div>
    <div class="field" style="margin-top:0"><input id="crmQ" placeholder="${t('crmSearchPh')}"></div>
    <div id="crmBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('crmBack').onclick = () => { if (!navBack()) showView('account'); };
  const body = document.getElementById('crmBody');
  apiGet('/api/business/customers').then((r) => {
    if (state.view !== 'customers' || !document.getElementById('crmBody')) return;
    if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
    const d = r.data;
    const money = (t2) => t2.map((x) => `${esc(x.currency)} ${Number(x.amount).toLocaleString()}`).join(' · ');
    const render = (q) => {
      const cs = (d.customers || []).filter((c) => !q || c.name.toLowerCase().includes(q));
      const ks = (d.contacts || []).filter((c) => !q || c.name.toLowerCase().includes(q));
      body.innerHTML = `
        ${(d.storeErrors || []).map((e) => `<p class="sub" style="text-align:left;color:#ff8fa3">${esc(e.label)}: ${esc(e.error)}</p>`).join('')}
        ${cs.length ? `<div class="list" style="margin-bottom:12px">${cs.map((c) => `<div class="item"><span class="k"><b>${esc(c.name)}</b><br><small style="color:var(--muted)">${c.orders} ${t('ordersWord')} · ${esc(c.stores.join(', '))}${c.lastOrderAt ? ' · ' + esc(String(c.lastOrderAt).slice(0, 10)) : ''}</small></span><span class="v">${money(c.totals)}</span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('crmNoCustomers')}</p>`}
        <p class="sub" style="text-align:left">${t('crmNameNote')}</p>
        <div class="section-title"><h2>${t('crmContacts')}</h2></div>
        ${ks.length ? `<div class="list">${ks.map((c) => `<div class="item" data-crm-contact="${c.conversationId}" style="cursor:pointer"><span class="k">${c.channel === 'whatsapp' ? '💚' : c.channel === 'instagram' || c.channel === 'ig_comment' ? '📸' : c.channel.includes('comment') ? '📝' : '💬'} <b>${esc(c.name)}</b>${c.followUp ? ' ⭐' : ''}${c.unreadCount ? ` <span style="background:var(--accent,#4f8cff);color:#fff;border-radius:9px;padding:0 6px;font-size:11px">${c.unreadCount}</span>` : ''}<br><small style="color:var(--muted)">${c.channel === 'whatsapp' && c.peerId ? '+' + esc(c.peerId) + ' · ' : ''}${esc((c.lastMessage || '').slice(0, 80))}</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('crmNoContacts')}</p>`}`;
      body.querySelectorAll('[data-crm-contact]').forEach((el) => el.addEventListener('click', () => showInboxThread(Number(el.getAttribute('data-crm-contact')))));
    };
    render('');
    document.getElementById('crmQ').addEventListener('input', (e) => render(e.target.value.trim().toLowerCase()));
  });
}

/* ---------- Goal Planner + Create Things (2026-12-03) ----------
 * The user's own goals/tasks/milestones (Planner) and
 * productivity items (Create Things), backed by /api/planner.
 * AI only proposes — applying a plan is the user's tap. */
const PL_INP = 'width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border);margin-top:8px';
const PL_BAR = (pct) => `<div style="height:8px;border-radius:6px;background:var(--surface2);overflow:hidden;margin-top:6px"><div style="height:100%;width:${pct}%;background:var(--accent,#4f8cff)"></div></div>`;

function plannerView() {
  state.view = 'planner';
  navRegister('planner', () => plannerView());
  $app.innerHTML = `
    <button class="link-btn" id="plBack">← ${t('back')}</button>
    <div class="section-title"><h2>🎯 ${t('plTitle')}</h2></div>
    <div id="plDash"><p class="sub" style="text-align:left">…</p></div>
    <p class="sub" style="text-align:left">🔔 ${t('plNotifHint')}</p>
    <div class="section-title"><h2>${t('plNewGoal')}</h2></div>
    <input id="plGoalTitle" type="text" placeholder="${t('plGoalTitlePh')}" style="${PL_INP}">
    <input id="plGoalDate" type="date" style="${PL_INP}">
    <button class="btn" id="plGoalAdd" style="width:100%;margin-top:10px">${t('plAddGoal')}</button>
    <p class="form-msg" id="plMsg"></p>
    <div class="section-title"><h2>${t('plMyGoals')}</h2></div>
    <div id="plGoals"></div>
    <div class="section-title"><h2>${t('plUpcoming')}</h2></div>
    <div id="plUpcoming"></div>
    <div class="section-title"><h2>${t('plCalendar')}</h2></div>
    <div style="display:flex;gap:8px">
      <input id="plCalMonth" type="month" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
      <button class="btn" id="plCalBtn" style="width:auto;padding:0 16px">${t('plView')}</button>
    </div>
    <div id="plCalBody" style="margin-top:8px"></div>`;
  document.getElementById('plBack').onclick = () => { if (!navBack()) showView('home'); };
  const paint = async () => {
    const r = await apiGet('/api/planner/dashboard');
    if (!r.ok || state.view !== 'planner') return;
    const d = r.data.dashboard;
    const dash = document.getElementById('plDash');
    if (dash) dash.innerHTML = `<div class="list">
      <div class="item"><span class="k">${t('plAvgProgress')}</span><span class="v">${d.goals.avgProgress}%</span></div>
      <div class="item"><span class="k">${t('plDoneToday')} / ${t('plDoneWeek')} / ${t('plDoneMonth')}</span><span class="v">${d.tasks.doneDay} / ${d.tasks.doneWeek} / ${d.tasks.doneMonth}</span></div>
      <div class="item"><span class="k">${t('plOverdue')}</span><span class="v">${d.tasks.overdue}</span></div>
    </div>`;
    const gl = document.getElementById('plGoals');
    if (gl) gl.innerHTML = r.data.goals.length ? `<div class="list">${r.data.goals.map((g) => `
      <div class="item" data-pl-goal="${g.id}" style="cursor:pointer"><span class="k" style="flex:1"><b>${esc(g.title)}</b>
      ${PL_BAR(g.progress)}<br><small style="color:var(--muted)">${g.progress}% · ${g.taskDone}/${g.taskTotal} ${t('plTasks')}${g.targetDate ? ' · 🎯 ' + esc(g.targetDate) : ''}</small></span></div>`).join('')}</div>`
      : `<p class="sub" style="text-align:left">${t('plNoGoals')}</p>`;
    gl.querySelectorAll('[data-pl-goal]').forEach((el) => el.addEventListener('click', () => goalView(Number(el.getAttribute('data-pl-goal')))));
    const up = document.getElementById('plUpcoming');
    if (up) up.innerHTML = d.upcoming.length ? `<div class="list">${d.upcoming.map((x) => `<div class="item"><span class="k">📅 ${esc(x.dueDate)} — ${esc(x.title)}<br><small style="color:var(--muted)">${esc(x.goalTitle)}</small></span></div>`).join('')}</div>`
      : `<p class="sub" style="text-align:left">${t('plNoUpcoming')}</p>`;
  };
  document.getElementById('plGoalAdd').onclick = async () => {
    const title = document.getElementById('plGoalTitle').value.trim();
    const targetDate = document.getElementById('plGoalDate').value || null;
    const msg = document.getElementById('plMsg');
    if (!title) { formMsg(msg, t('plGoalTitlePh')); return; }
    const r = await apiSend('/api/planner/goals', 'POST', { title, targetDate });
    if (!r.ok) { formMsg(msg, et(r.data.error) || t('storeLoadFailed')); return; }
    goalView(r.data.goal.id);
  };
  document.getElementById('plCalBtn').onclick = async () => {
    const month = document.getElementById('plCalMonth').value;
    const body = document.getElementById('plCalBody');
    if (!month || !body) return;
    const r = await apiGet(`/api/planner/calendar?month=${encodeURIComponent(month)}`);
    if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
    const rows = [
      ...r.data.tasks.map((x) => ({ date: x.dueDate, label: `📝 ${x.title}`, sub: x.goalTitle })),
      ...r.data.milestones.map((x) => ({ date: x.targetDate, label: `🏁 ${x.title}`, sub: x.goalTitle })),
    ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    body.innerHTML = rows.length ? `<div class="list">${rows.map((x) => `<div class="item"><span class="k">${esc(x.date)} — ${esc(x.label)}<br><small style="color:var(--muted)">${esc(x.sub)}</small></span></div>`).join('')}</div>`
      : `<p class="sub" style="text-align:left">${t('plCalEmpty')}</p>`;
  };
  paint();
}

function goalView(goalId) {
  state.view = 'goal';
  navRegister('goal:' + goalId, () => goalView(goalId));
  $app.innerHTML = `
    <button class="link-btn" id="gBack">← ${t('back')}</button>
    <div id="gBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('gBack').onclick = () => { if (!navBack()) plannerView(); };
  const paint = async () => {
    const r = await apiGet(`/api/planner/goals/${goalId}`);
    const body = document.getElementById('gBody');
    if (!r.ok || !body || state.view !== 'goal') return;
    const g = r.data.goal;
    const STATUS_ICON = { todo: '⬜', doing: '🔵', done: '✅' };
    const NEXT_STATUS = { todo: 'doing', doing: 'done', done: 'todo' };
    body.innerHTML = `
      <div class="section-title"><h2>🎯 ${esc(g.title)}</h2></div>
      ${g.description ? `<p class="sub" style="text-align:left">${esc(g.description)}</p>` : ''}
      ${PL_BAR(g.progress)}
      <p class="sub" style="text-align:left">${g.progress}% · ${g.taskDone}/${g.taskTotal} ${t('plTasks')}${g.targetDate ? ' · 🎯 ' + esc(g.targetDate) : ''}</p>
      <div class="section-title"><h2>🏁 ${t('plMilestones')}</h2></div>
      <div class="list">${r.data.milestones.map((m) => `<div class="item"><span class="k" style="cursor:pointer" data-g-ms="${m.id}" data-g-msdone="${m.done ? 1 : 0}">${m.done ? '✅' : '⬜'} ${esc(m.title)}${m.targetDate ? `<br><small style="color:var(--muted)">${esc(m.targetDate)}</small>` : ''}</span><span class="v"><button class="link-btn" data-g-msdel="${m.id}" style="color:#ff8fa3">✕</button></span></div>`).join('') || `<p class="sub" style="text-align:left">${t('plNoMilestones')}</p>`}</div>
      <div style="display:flex;gap:8px">
        <input id="gMsTitle" type="text" placeholder="${t('plMsTitlePh')}" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input id="gMsDate" type="date" style="padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <button class="btn" id="gMsAdd" style="width:auto;padding:0 16px">＋</button>
      </div>
      <div class="section-title"><h2>📝 ${t('plTasks')}</h2></div>
      <div class="list">${r.data.tasks.map((x) => `<div class="item"><span class="k" style="cursor:pointer;flex:1" data-g-task="${x.id}" data-g-next="${NEXT_STATUS[x.status]}">${STATUS_ICON[x.status]} ${esc(x.title)}<br><small style="color:var(--muted)">${x.priority === 'high' ? '🔴' : x.priority === 'low' ? '⚪' : '🟡'} ${esc(x.priority)}${x.dueDate ? ' · 📅 ' + esc(x.dueDate) : ''}${x.remindAt ? ' · ⏰' : ''}</small></span><span class="v"><button class="link-btn" data-g-taskdel="${x.id}" style="color:#ff8fa3">✕</button></span></div>`).join('') || `<p class="sub" style="text-align:left">${t('plNoTasks')}</p>`}</div>
      <input id="gTaskTitle" type="text" placeholder="${t('plTaskTitlePh')}" style="${PL_INP}">
      <div style="display:flex;gap:8px;margin-top:8px">
        <input id="gTaskDue" type="date" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <select id="gTaskPri" style="padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <option value="low">${t('plPriLow')}</option><option value="medium" selected>${t('plPriMed')}</option><option value="high">${t('plPriHigh')}</option>
        </select>
      </div>
      <input id="gTaskRemind" type="datetime-local" style="${PL_INP}">
      <button class="btn" id="gTaskAdd" style="width:100%;margin-top:10px">${t('plAddTask')}</button>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn" id="gAiPlan" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">✨ ${t('plAiPlan')}</button>
        <button class="btn" id="gAiNext" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">➡️ ${t('plAiNext')}</button>
      </div>
      <div id="gAiBox" style="margin-top:10px"></div>
      <p class="form-msg" id="gMsg"></p>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn" id="gArchive" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('plArchive')}</button>
        <button class="btn" id="gDelete" style="flex:1;background:var(--surface2);color:#ff8fa3;box-shadow:none;border:1px solid var(--border)">${t('plDelete')}</button>
      </div>`;
    body.querySelectorAll('[data-g-task]').forEach((el) => el.addEventListener('click', async () => {
      await apiSend(`/api/planner/tasks/${el.getAttribute('data-g-task')}`, 'PATCH', { status: el.getAttribute('data-g-next') });
      paint();
    }));
    body.querySelectorAll('[data-g-taskdel]').forEach((el) => el.addEventListener('click', async () => {
      await apiSend(`/api/planner/tasks/${el.getAttribute('data-g-taskdel')}`, 'DELETE');
      paint();
    }));
    body.querySelectorAll('[data-g-ms]').forEach((el) => el.addEventListener('click', async () => {
      await apiSend(`/api/planner/milestones/${el.getAttribute('data-g-ms')}`, 'PATCH', { done: el.getAttribute('data-g-msdone') !== '1' });
      paint();
    }));
    body.querySelectorAll('[data-g-msdel]').forEach((el) => el.addEventListener('click', async () => {
      await apiSend(`/api/planner/milestones/${el.getAttribute('data-g-msdel')}`, 'DELETE');
      paint();
    }));
    document.getElementById('gMsAdd').onclick = async () => {
      const title = document.getElementById('gMsTitle').value.trim();
      if (!title) return;
      await apiSend(`/api/planner/goals/${goalId}/milestones`, 'POST', { title, targetDate: document.getElementById('gMsDate').value || null });
      paint();
    };
    document.getElementById('gTaskAdd').onclick = async () => {
      const title = document.getElementById('gTaskTitle').value.trim();
      const msg = document.getElementById('gMsg');
      if (!title) { formMsg(msg, t('plTaskTitlePh')); return; }
      const remindRaw = document.getElementById('gTaskRemind').value;
      const r = await apiSend(`/api/planner/goals/${goalId}/tasks`, 'POST', {
        title,
        dueDate: document.getElementById('gTaskDue').value || null,
        priority: document.getElementById('gTaskPri').value,
        remindAt: remindRaw ? new Date(remindRaw).toISOString() : null,
      });
      if (!r.ok) { formMsg(msg, et(r.data.error) || t('storeLoadFailed')); return; }
      paint();
    };
    document.getElementById('gAiPlan').onclick = async () => {
      const box = document.getElementById('gAiBox');
      box.innerHTML = `<p class="sub" style="text-align:left">✨ …</p>`;
      const r = await apiSend(`/api/planner/goals/${goalId}/ai-plan`, 'POST', {});
      if (!r.ok) { box.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
      const proposedSteps = r.data.steps;
      box.innerHTML = `<div class="list">${proposedSteps.map((s) => `<div class="item"><span class="k">• ${esc(s.title)}<br><small style="color:var(--muted)">${esc(s.priority)}${s.dueDays !== null ? ' · ' + s.dueDays + 'd' : ''}</small></span></div>`).join('')}</div>
        <button class="btn" id="gAiApply" style="width:100%;margin-top:8px">${t('plAiApply')}</button>`;
      document.getElementById('gAiApply').onclick = async () => {
        // Apply sends back the EXACT steps shown — the server
        // creates those, never a regenerated plan.
        const rr = await apiSend(`/api/planner/goals/${goalId}/ai-plan`, 'POST', { apply: true, steps: proposedSteps });
        if (rr.ok) paint();
      };
    };
    document.getElementById('gAiNext').onclick = async () => {
      const box = document.getElementById('gAiBox');
      box.innerHTML = `<p class="sub" style="text-align:left">➡️ …</p>`;
      const r = await apiSend(`/api/planner/goals/${goalId}/ai-next`, 'POST', {});
      box.innerHTML = `<p class="sub" style="text-align:left">${esc(r.ok ? r.data.suggestion : (et(r.data.error) || t('storeLoadFailed')))}</p>`;
    };
    document.getElementById('gArchive').onclick = async () => {
      await apiSend(`/api/planner/goals/${goalId}`, 'PATCH', { status: 'archived' });
      plannerView();
    };
    document.getElementById('gDelete').onclick = () => {
      openConfirm({ title: t('plDelete'), text: g.title, okLabel: t('plDelete'), onOk: async () => {
        await apiSend(`/api/planner/goals/${goalId}`, 'DELETE');
        plannerView();
      } });
    };
  };
  paint();
}

const CREATE_TYPES = [
  { id: 'presentation', icon: '📊', key: 'ctPresentation' },
  { id: 'document', icon: '📄', key: 'ctDocument' },
  { id: 'project', icon: '🗂️', key: 'ctProject' },
  { id: 'task_tracker', icon: '✅', key: 'ctTaskTracker' },
  { id: 'budget', icon: '💰', key: 'ctBudget' },
  { id: 'goal_tracker', icon: '🎯', key: 'ctGoalTracker' },
  { id: 'business_dashboard', icon: '📈', key: 'ctDashboard' },
  { id: 'learning_plan', icon: '📚', key: 'ctLearning' },
  { id: 'custom', icon: '✨', key: 'ctCustom' },
];
const CREATE_EXPORTS = { presentation: ['pptx', 'pdf'], document: ['docx', 'pdf'], custom: ['docx', 'pdf'], project: ['xlsx', 'docx', 'pdf'], task_tracker: ['xlsx', 'docx', 'pdf'], goal_tracker: ['xlsx', 'docx', 'pdf'], budget: ['xlsx', 'docx', 'pdf'], business_dashboard: ['pdf', 'docx'], learning_plan: ['xlsx', 'docx', 'pdf'] };

function createView() {
  state.view = 'create';
  navRegister('create', () => createView());
  $app.innerHTML = `
    <button class="link-btn" id="ctBack">← ${t('back')}</button>
    <div class="section-title"><h2>🧰 ${t('ctTitle')}</h2></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      ${CREATE_TYPES.map((x) => `<button class="btn" data-ct-type="${x.id}" style="background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${x.icon} ${t(x.key)}</button>`).join('')}
    </div>
    <div id="ctForm"></div>
    <div class="section-title"><h2>${t('ctMyItems')}</h2></div>
    <div id="ctItems"></div>`;
  document.getElementById('ctBack').onclick = () => { if (!navBack()) showView('home'); };
  const paintItems = async () => {
    const r = await apiGet('/api/planner/items');
    const box = document.getElementById('ctItems');
    if (!r.ok || !box) return;
    box.innerHTML = r.data.items.length ? `<div class="list">${r.data.items.map((it) => {
      const ty = CREATE_TYPES.find((x) => x.id === it.type);
      return `<div class="item" data-ct-item="${it.id}" style="cursor:pointer"><span class="k">${ty ? ty.icon : '📄'} <b>${esc(it.title)}</b><br><small style="color:var(--muted)">${esc(String(it.updatedAt).slice(0, 10))}</small></span></div>`;
    }).join('')}</div>` : `<p class="sub" style="text-align:left">${t('ctNoItems')}</p>`;
    box.querySelectorAll('[data-ct-item]').forEach((el) => el.addEventListener('click', () => itemView(Number(el.getAttribute('data-ct-item')))));
  };
  $app.querySelectorAll('[data-ct-type]').forEach((b) => b.addEventListener('click', () => {
    const type = b.getAttribute('data-ct-type');
    const ty = CREATE_TYPES.find((x) => x.id === type);
    const form = document.getElementById('ctForm');
    form.innerHTML = `
      <div class="section-title"><h2>${ty.icon} ${t(ty.key)}</h2></div>
      <input id="ctTitle" type="text" placeholder="${t('ctTitlePh')}" style="${PL_INP}">
      <textarea id="ctPrompt" rows="3" placeholder="${t('ctPromptPh')}" style="${PL_INP}"></textarea>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn" id="ctAiCreate" style="flex:1">✨ ${t('ctAiCreate')}</button>
        <button class="btn" id="ctBlank" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('ctBlank')}</button>
      </div>
      <p class="form-msg" id="ctMsg"></p>`;
    document.getElementById('ctBlank').onclick = async () => {
      const title = document.getElementById('ctTitle').value.trim() || t(ty.key);
      const r = await apiSend('/api/planner/items', 'POST', { type, title });
      if (r.ok) itemView(r.data.item.id);
    };
    document.getElementById('ctAiCreate').onclick = async () => {
      const prompt = document.getElementById('ctPrompt').value.trim();
      const msg = document.getElementById('ctMsg');
      if (!prompt) { formMsg(msg, t('ctPromptPh')); return; }
      formMsg(msg, '✨ …');
      const r = await apiSend('/api/planner/items/ai-create', 'POST', { type, prompt });
      if (!r.ok) { formMsg(msg, et(r.data.error) || t('storeLoadFailed')); return; }
      itemView(r.data.item.id);
    };
  }));
  paintItems();
}

/* Item editor: type-shaped fields, saved as one data object.
 * Rows/sections/slides are edited as simple inputs — what you
 * see is exactly what the exports are built from. */
function itemView(itemId) {
  state.view = 'item';
  navRegister('item:' + itemId, () => itemView(itemId));
  $app.innerHTML = `
    <button class="link-btn" id="itBack">← ${t('back')}</button>
    <div id="itBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('itBack').onclick = () => { if (!navBack()) createView(); };
  const paint = async () => {
    const r = await apiGet(`/api/planner/items/${itemId}`);
    const body = document.getElementById('itBody');
    if (!r.ok || !body || state.view !== 'item') return;
    const item = r.data.item;
    const d = item.data || {};
    const TA = 'width:100%;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border);margin-top:6px';
    let editor = '';
    if (item.type === 'presentation') {
      editor = `<label class="sub">${t('ctSubtitle')}</label><input id="itSubtitle" type="text" value="${esc(d.subtitle || '')}" style="${PL_INP}">
      ${(d.slides || []).map((s, i) => `<div class="section-title"><h2>${t('ctSlide')} ${i + 1}</h2></div>
        <input type="text" data-it-slide-title="${i}" value="${esc(s.title || '')}" style="${PL_INP}">
        <textarea rows="4" data-it-slide-bullets="${i}" style="${TA}">${esc((s.bullets || []).join('\n'))}</textarea>`).join('')}
      <button class="btn" id="itAddSlide" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">＋ ${t('ctSlide')}</button>`;
    } else if (item.type === 'document' || item.type === 'custom') {
      editor = (d.sections || []).map((s, i) => `<div class="section-title"><h2>${t('ctSection')} ${i + 1}</h2></div>
        <input type="text" data-it-sec-h="${i}" value="${esc(s.heading || '')}" style="${PL_INP}">
        <textarea rows="5" data-it-sec-b="${i}" style="${TA}">${esc(s.body || '')}</textarea>`).join('') +
      `<button class="btn" id="itAddSec" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">＋ ${t('ctSection')}</button>`;
    } else if (item.type === 'task_tracker' || item.type === 'goal_tracker') {
      editor = (d.rows || []).map((row, i) => `<div style="display:flex;gap:6px;margin-top:6px">
        <input type="text" data-it-row-task="${i}" value="${esc(row.task || '')}" placeholder="${t('plTaskTitlePh')}" style="flex:2;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input type="text" data-it-row-status="${i}" value="${esc(row.status || 'todo')}" style="flex:1;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input type="date" data-it-row-due="${i}" value="${esc(row.due || '')}" style="flex:1;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
      </div>`).join('') + `<button class="btn" id="itAddRow" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">＋ ${t('ctRow')}</button>`;
    } else if (item.type === 'budget') {
      editor = `<label class="sub">${t('ctCurrency')}</label><input id="itCurrency" type="text" value="${esc(d.currency || 'BDT')}" style="${PL_INP}">` +
      (d.rows || []).map((row, i) => `<div style="display:flex;gap:6px;margin-top:6px">
        <input type="text" data-it-b-item="${i}" value="${esc(row.item || '')}" style="flex:2;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input type="text" data-it-b-cat="${i}" value="${esc(row.category || '')}" style="flex:1;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input type="number" step="any" data-it-b-amt="${i}" value="${Number(row.amount) || 0}" style="flex:1;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
      </div>`).join('') + `<button class="btn" id="itAddRow" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">＋ ${t('ctRow')}</button>`;
    } else if (item.type === 'business_dashboard') {
      editor = (d.metrics || []).map((m, i) => `<div style="display:flex;gap:6px;margin-top:6px">
        <input type="text" data-it-m-label="${i}" value="${esc(m.label || '')}" style="flex:1;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <input type="text" data-it-m-value="${i}" value="${esc(m.value || '')}" style="flex:1;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
      </div>`).join('') + `<button class="btn" id="itAddRow" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">＋ ${t('ctMetric')}</button>
      <textarea id="itNotes" rows="4" placeholder="${t('ctNotes')}" style="${TA}">${esc(d.notes || '')}</textarea>`;
    } else if (item.type === 'project') {
      editor = (d.phases || []).map((ph, i) => `<div class="section-title"><h2>${t('ctPhase')} ${i + 1}</h2></div>
        <input type="text" data-it-ph-name="${i}" value="${esc(ph.name || '')}" style="${PL_INP}">
        <textarea rows="4" data-it-ph-tasks="${i}" placeholder="${t('ctPhaseTasksPh')}" style="${TA}">${esc((ph.tasks || []).map((x) => `${x.title || ''}${x.due ? ' | ' + x.due : ''}`).join('\n'))}</textarea>`).join('') +
      `<button class="btn" id="itAddPhase" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">＋ ${t('ctPhase')}</button>`;
    } else if (item.type === 'learning_plan') {
      editor = (d.weeks || []).map((w, i) => `<div class="section-title"><h2>${t('ctWeek')} ${i + 1}</h2></div>
        <input type="text" data-it-wk-topic="${i}" value="${esc(w.topic || '')}" style="${PL_INP}">
        <textarea rows="3" data-it-wk-tasks="${i}" style="${TA}">${esc((w.tasks || []).join('\n'))}</textarea>`).join('') +
      `<button class="btn" id="itAddWeek" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">＋ ${t('ctWeek')}</button>`;
    }
    body.innerHTML = `
      <div class="section-title"><h2>${esc(item.title)}</h2></div>
      <input id="itTitle" type="text" value="${esc(item.title)}" style="${PL_INP}">
      ${editor}
      <button class="btn" id="itSave" style="width:100%;margin-top:12px">${t('ctSave')}</button>
      <div class="section-title"><h2>${t('ctExport')}</h2></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${(CREATE_EXPORTS[item.type] || []).map((f) => `<button class="btn" data-it-export="${f}" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⬇ ${f.toUpperCase()}</button>`).join('')}
      </div>
      <p class="form-msg" id="itMsg"></p>
      <button class="btn" id="itDelete" style="width:100%;background:var(--surface2);color:#ff8fa3;box-shadow:none;border:1px solid var(--border);margin-top:8px">${t('plDelete')}</button>`;
    const collect = () => {
      const data = { ...d, title: document.getElementById('itTitle').value.trim() || item.title };
      const q = (sel) => body.querySelectorAll(sel);
      if (item.type === 'presentation') {
        data.subtitle = document.getElementById('itSubtitle').value;
        data.slides = [...q('[data-it-slide-title]')].map((el, i) => ({
          title: el.value,
          bullets: body.querySelector(`[data-it-slide-bullets="${i}"]`).value.split('\n').map((x) => x.trim()).filter(Boolean),
        }));
      } else if (item.type === 'document' || item.type === 'custom') {
        data.sections = [...q('[data-it-sec-h]')].map((el, i) => ({ heading: el.value, body: body.querySelector(`[data-it-sec-b="${i}"]`).value }));
      } else if (item.type === 'task_tracker' || item.type === 'goal_tracker') {
        data.rows = [...q('[data-it-row-task]')].map((el, i) => ({ task: el.value, status: body.querySelector(`[data-it-row-status="${i}"]`).value || 'todo', due: body.querySelector(`[data-it-row-due="${i}"]`).value }));
      } else if (item.type === 'budget') {
        data.currency = document.getElementById('itCurrency').value || 'BDT';
        data.rows = [...q('[data-it-b-item]')].map((el, i) => ({ item: el.value, category: body.querySelector(`[data-it-b-cat="${i}"]`).value, amount: Number(body.querySelector(`[data-it-b-amt="${i}"]`).value) || 0 }));
      } else if (item.type === 'business_dashboard') {
        data.metrics = [...q('[data-it-m-label]')].map((el, i) => ({ label: el.value, value: body.querySelector(`[data-it-m-value="${i}"]`).value }));
        data.notes = document.getElementById('itNotes').value;
      } else if (item.type === 'project') {
        data.phases = [...q('[data-it-ph-name]')].map((el, i) => ({
          name: el.value,
          tasks: body.querySelector(`[data-it-ph-tasks="${i}"]`).value.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => {
            const [tt, due] = line.split('|').map((x) => x.trim());
            return { title: tt || '', due: due || '' };
          }),
        }));
      } else if (item.type === 'learning_plan') {
        data.weeks = [...q('[data-it-wk-topic]')].map((el, i) => ({
          week: i + 1, topic: el.value,
          tasks: body.querySelector(`[data-it-wk-tasks="${i}"]`).value.split('\n').map((x) => x.trim()).filter(Boolean),
        }));
      }
      return data;
    };
    const addRow = (fn) => { const b = document.getElementById('itAddRow') || document.getElementById('itAddSlide') || document.getElementById('itAddSec') || document.getElementById('itAddPhase') || document.getElementById('itAddWeek'); if (b) b.onclick = fn; };
    addRow(async () => {
      const data = collect();
      if (item.type === 'presentation') data.slides.push({ title: '', bullets: [] });
      else if (item.type === 'document' || item.type === 'custom') data.sections.push({ heading: '', body: '' });
      else if (item.type === 'task_tracker' || item.type === 'goal_tracker') data.rows.push({ task: '', status: 'todo', due: '' });
      else if (item.type === 'budget') data.rows.push({ item: '', category: '', amount: 0 });
      else if (item.type === 'business_dashboard') data.metrics.push({ label: '', value: '' });
      else if (item.type === 'project') data.phases.push({ name: '', tasks: [] });
      else if (item.type === 'learning_plan') data.weeks.push({ week: data.weeks.length + 1, topic: '', tasks: [] });
      await apiSend(`/api/planner/items/${itemId}`, 'PATCH', { data });
      paint();
    });
    document.getElementById('itSave').onclick = async () => {
      const data = collect();
      const r = await apiSend(`/api/planner/items/${itemId}`, 'PATCH', { title: data.title, data });
      const msg = document.getElementById('itMsg');
      if (msg) formMsg(msg, r.ok ? '✅' : (et(r.data.error) || t('storeLoadFailed')), r.ok);
      if (r.ok) paint();
    };
    body.querySelectorAll('[data-it-export]').forEach((b) => b.addEventListener('click', async () => {
      const format = b.getAttribute('data-it-export');
      const msg = document.getElementById('itMsg');
      // Save first so the export reflects what's on screen.
      await apiSend(`/api/planner/items/${itemId}`, 'PATCH', { title: collect().title, data: collect() });
      const r = await apiSend(`/api/planner/items/${itemId}/export`, 'POST', { format });
      if (!r.ok) { if (msg) formMsg(msg, et(r.data.error) || t('storeLoadFailed')); return; }
      if (msg) formMsg(msg, '✅ ' + r.data.file.name, true);
      downloadUserFile(r.data.file.id, r.data.file.name);
    }));
    document.getElementById('itDelete').onclick = () => {
      openConfirm({ title: t('plDelete'), text: item.title, okLabel: t('plDelete'), onOk: async () => {
        await apiSend(`/api/planner/items/${itemId}`, 'DELETE');
        createView();
      } });
    };
  };
  paint();
}

/* Steadfast Courier (Product Delivery #4): merchant balance,
 * consignment status lookup, and booking a parcel — creation
 * sits behind the confirm dialog because it books a real
 * pickup with the courier. */
function showCourier(credId, label) {
  state.view = 'courier';
  navRegister('courier:' + credId, () => showCourier(credId, label));
  const INP = 'width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border);margin-top:8px';
  $app.innerHTML = `
    <button class="link-btn" id="sfBack">← ${t('back')}</button>
    <div class="section-title"><h2>🚚 ${esc(label || 'Steadfast')}</h2></div>
    <div class="list" style="margin-bottom:12px"><div class="item"><span class="k">${t('courierBalance')}</span><span class="v" id="sfBalance">…</span></div></div>
    <div class="section-title"><h2>${t('courierStatusTitle')}</h2></div>
    <div style="display:flex;gap:8px">
      <input id="sfStatusQ" type="text" placeholder="${t('courierStatusPh')}" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
      <button class="btn" id="sfStatusBtn" style="width:auto;padding:0 16px">${t('courierStatusBtn')}</button>
    </div>
    <p class="form-msg" id="sfStatusMsg"></p>
    <div class="section-title"><h2>${t('courierCreateTitle')}</h2></div>
    <input id="sfInvoice" type="text" placeholder="${t('courierInvoicePh')}" style="${INP}">
    <input id="sfName" type="text" placeholder="${t('courierNamePh')}" style="${INP}">
    <input id="sfPhone" type="tel" placeholder="${t('courierPhonePh')}" style="${INP}">
    <input id="sfAddress" type="text" placeholder="${t('courierAddressPh')}" style="${INP}">
    <input id="sfCod" type="number" min="0" step="any" placeholder="${t('courierCodPh')}" style="${INP}">
    <input id="sfNote" type="text" placeholder="${t('courierNotePh')}" style="${INP}">
    <button class="btn" id="sfCreate" style="width:100%;margin-top:12px">${t('courierCreateBtn')}</button>
    <p class="form-msg" id="sfMsg"></p>`;
  document.getElementById('sfBack').onclick = () => { if (!navBack()) showView('account'); };
  apiGet(`/api/courier/steadfast/${credId}/balance`).then((r) => {
    const el = document.getElementById('sfBalance');
    if (!el) return;
    el.textContent = r.ok ? `${r.data.balance.balance} ${r.data.balance.currency}` : (et(r.data.error) || '—');
  });
  document.getElementById('sfStatusBtn').onclick = async () => {
    const q = document.getElementById('sfStatusQ').value.trim();
    const msg = document.getElementById('sfStatusMsg');
    if (!q) return;
    const param = /^\d+$/.test(q) ? `cid=${encodeURIComponent(q)}` : `invoice=${encodeURIComponent(q)}`;
    const r = await apiGet(`/api/courier/steadfast/${credId}/status?${param}`);
    if (!r.ok) { formMsg(msg, et(r.data.error) || t('storeLoadFailed')); return; }
    const c = r.data.consignment;
    formMsg(msg, `${c.invoice || q} — ${c.status}${c.trackingCode ? ' · ' + t('courierTracking') + ': ' + c.trackingCode : ''}`, true);
  };
  document.getElementById('sfCreate').onclick = () => {
    const payload = {
      invoice: document.getElementById('sfInvoice').value.trim(),
      recipientName: document.getElementById('sfName').value.trim(),
      recipientPhone: document.getElementById('sfPhone').value.trim(),
      recipientAddress: document.getElementById('sfAddress').value.trim(),
      codAmount: Number(document.getElementById('sfCod').value || 0),
      note: document.getElementById('sfNote').value.trim() || undefined,
    };
    openConfirm({ title: t('courierCreateBtn'), text: `${payload.invoice} — ${payload.recipientName}`, okLabel: t('courierCreateBtn'), onOk: async () => {
      const rr = await apiSend(`/api/courier/steadfast/${credId}/orders`, 'POST', payload);
      const msg = document.getElementById('sfMsg');
      if (!rr.ok) { if (msg) formMsg(msg, et(rr.data.error) || t('storeLoadFailed')); return; }
      const c = rr.data.consignment;
      if (msg) formMsg(msg, `✅ ${c.invoice} · ${t('courierTracking')}: ${c.trackingCode} · ${c.status}`, true);
    } });
  };
}

/* WhatsApp Business view (WhatsApp program Phase B): the
 * connection's real state from the Cloud API — business name,
 * number, quality, status — plus its message templates with
 * approval status, and the Embedded Signup state (official
 * one-click connect when the platform Meta app exists; an
 * honest note + the working token path until then). */
function showWhatsApp(credId, label) {
  state.view = 'whatsapp';
  navRegister('whatsapp:' + credId, () => showWhatsApp(credId, label));
  $app.innerHTML = `
    <button class="link-btn" id="waBack">← ${t('back')}</button>
    <div class="section-title"><h2>💚 ${esc(label || 'WhatsApp Business')}</h2></div>
    <div id="waBody"><p class="sub" style="text-align:left">…</p></div>
    <div class="section-title"><h2>${t('waTemplatesTitle')}</h2></div>
    <div id="waTplBody"><p class="sub" style="text-align:left">…</p></div>
    <div id="waSignupBox" style="margin-top:12px"></div>`;
  document.getElementById('waBack').onclick = () => { if (!navBack()) showView('account'); };
  apiGet(`/api/whatsapp/${credId}/info`).then((r) => {
    const body = document.getElementById('waBody');
    if (!body) return;
    if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
    const c = r.data.connection;
    body.innerHTML = `<div class="list">
      <div class="item"><span class="k">${t('waBizName')}</span><span class="v">${esc(c.verifiedName || '—')}</span></div>
      <div class="item"><span class="k">${t('waNumber')}</span><span class="v">${esc(c.displayPhone || '—')}</span></div>
      <div class="item"><span class="k">${t('waStatus')}</span><span class="v">${esc(c.status || '—')}${c.qualityRating ? ' · ' + esc(c.qualityRating) : ''}</span></div>
    </div>`;
  });
  apiGet(`/api/whatsapp/${credId}/templates`).then((r) => {
    const body = document.getElementById('waTplBody');
    if (!body) return;
    if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('waTplNone'))}</p>`; return; }
    const ts = r.data.templates || [];
    body.innerHTML = ts.length ? `<div class="list">${ts.map((x) => `<div class="item"><span class="k"><b>${esc(x.name)}</b><br><small style="color:var(--muted)">${esc(x.category)} · ${esc(x.language)}</small></span><span class="v">${x.status === 'APPROVED' ? '✅' : '⏳'} ${esc(x.status)}</span></div>`).join('')}</div>`
      : `<p class="sub" style="text-align:left">${t('waTplNone')}</p>`;
  });
  apiGet('/api/whatsapp/embedded/status').then((r) => {
    const box = document.getElementById('waSignupBox');
    if (!box) return;
    box.innerHTML = `<p class="sub" style="text-align:left">${r.ok && r.data.configured ? t('waSignupReady') : t('waSignupNotReady')}</p>`;
  });
}

/* Unified Inbox (Social Commerce Phase C): every stored
 * customer conversation — Messenger, Instagram, FB/IG comments —
 * in one list, with human takeover and hand-back to the AI. */
const INBOX_ICONS = { messenger: '💬', instagram: '📸', fb_comment: '📝', ig_comment: '📷', whatsapp: '💚' };
function showInbox() {
  state.view = 'inbox';
  navRegister('inbox', () => showInbox());
  $app.innerHTML = `
    <button class="link-btn" id="inboxBack">← ${t('back')}</button>
    <div class="section-title"><h2>${t('inboxTitle')}</h2></div>
    <div id="inboxBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('inboxBack').onclick = () => { if (!navBack()) showView('account'); };
  const body = document.getElementById('inboxBody');
  apiGet('/api/inbox/conversations').then((r) => {
    if (state.view !== 'inbox' || !document.getElementById('inboxBody')) return;
    if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
    const cs = r.data.conversations || [];
    body.innerHTML = cs.length ? `<div class="list">${cs.map((c) => `<div class="item" data-inbox-conv="${c.id}" style="cursor:pointer"><span class="k">${INBOX_ICONS[c.channel] || '💬'} <b>${esc(c.peerName || c.peerId || '')}</b> ${c.mode === 'human' ? '🙋' : '🤖'}${c.followUp ? ' ⭐' : ''}${c.unreadCount ? ` <span style="background:var(--accent,#4f8cff);color:#fff;border-radius:9px;padding:0 6px;font-size:11px">${c.unreadCount}</span>` : ''}<br><small style="color:var(--muted)">${esc((c.lastMessage || '').slice(0, 90))}${c.agentName ? '<br>🤖 ' + esc(c.agentName) : ''}</small></span></div>`).join('')}</div>`
      : `<p class="sub" style="text-align:left">${t('inboxEmpty')}</p>`;
    body.querySelectorAll('[data-inbox-conv]').forEach((el) => el.addEventListener('click', () => showInboxThread(Number(el.getAttribute('data-inbox-conv')))));
  });
}

function showInboxThread(convId) {
  state.view = 'inbox-thread';
  navRegister('inbox-thread:' + convId, () => showInboxThread(convId));
  $app.innerHTML = `
    <button class="link-btn" id="inboxThBack">← ${t('back')}</button>
    <div class="section-title"><h2 id="inboxThTitle">…</h2><span id="inboxThMode"></span></div>
    <div id="inboxThBody"><p class="sub" style="text-align:left">…</p></div>
    <div style="display:flex;gap:8px;margin-top:10px">
      <input id="inboxReply" type="text" placeholder="${t('inboxReplyPh')}" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
      <button class="btn" id="inboxSend" style="width:auto;padding:0 18px">${t('inboxSendBtn')}</button>
    </div>
    <button class="btn" id="inboxModeBtn" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:10px"></button>
    <button class="btn" id="inboxFollowBtn" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px"></button>
    <div id="inboxWaBox"></div>
    <p class="form-msg" id="inboxMsg"></p>`;
  document.getElementById('inboxThBack').onclick = () => { if (!navBack()) showInbox(); };
  const paint = async () => {
    const r = await apiGet(`/api/inbox/conversations/${convId}/messages`);
    if (state.view !== 'inbox-thread' || !document.getElementById('inboxThBody')) return;
    if (!r.ok) { document.getElementById('inboxThBody').innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
    const c = r.data.conversation;
    document.getElementById('inboxThTitle').textContent = `${INBOX_ICONS[c.channel] || '💬'} ${c.peerName || c.peerId || ''}`;
    document.getElementById('inboxThMode').innerHTML = `<small style="color:var(--muted)">${c.mode === 'human' ? t('inboxHumanBadge') : t('inboxAiBadge')}</small>`;
    const modeBtn = document.getElementById('inboxModeBtn');
    modeBtn.textContent = c.mode === 'human' ? t('inboxToAi') : t('inboxToHuman');
    modeBtn.onclick = async () => {
      const rr = await apiSend(`/api/inbox/conversations/${convId}/mode`, 'POST', { mode: c.mode === 'human' ? 'ai' : 'human' });
      if (rr.ok) paint();
    };
    const followBtn = document.getElementById('inboxFollowBtn');
    followBtn.textContent = (c.followUp ? '⭐ ' : '☆ ') + t('inboxFollowUp');
    followBtn.onclick = async () => {
      const rr = await apiSend(`/api/inbox/conversations/${convId}/follow-up`, 'POST', { followUp: !c.followUp });
      if (rr.ok) paint();
    };
    document.getElementById('inboxThBody').innerHTML = `<div style="display:flex;flex-direction:column;gap:8px">${(r.data.messages || []).map((m) => m.direction === 'in'
      ? `<div style="align-self:flex-start;max-width:85%;background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:9px 12px">${esc(m.body)}</div>`
      : `<div style="align-self:flex-end;max-width:85%;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:9px 12px">${esc(m.body)}<br><small style="color:var(--muted)">${m.origin === 'ai' ? '🤖 AI' : '🙋 ' + t('inboxYou')}${m.status === 'failed' ? ' · ⚠️ ' + t('inboxFailed') : m.status === 'read' ? ' · ✓✓ ' + t('waRead') : m.status === 'delivered' ? ' · ✓✓' : ''}</small></div>`).join('')}</div>`;
    // WhatsApp extras: number, 24h window state, opt-out state,
    // and the approved-template sender (the only way to write
    // first or after the window closes).
    const waBox = document.getElementById('inboxWaBox');
    if (waBox) {
      if (c.channel !== 'whatsapp') { waBox.innerHTML = ''; }
      else {
        const lastIn = c.lastInboundAt ? Date.parse(c.lastInboundAt) : 0;
        const open = lastIn && (Date.now() - lastIn < 24 * 3600 * 1000);
        waBox.innerHTML = `<p class="sub" style="text-align:left;margin-top:10px">💚 +${esc(c.peerId)} · ${c.optedOut ? '🚫 ' + t('waOptedOut') : open ? '🟢 ' + t('waWindowOpen') : '🔴 ' + t('waWindowClosed')}</p>
          <div style="display:flex;gap:8px">
            <select id="waTplSel" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><option value="">${t('waTplLoading')}</option></select>
            <button class="btn" id="waTplSend" style="width:auto;padding:0 16px">${t('waTplSend')}</button>
          </div>`;
        apiGet(`/api/whatsapp/${c.credentialId}/templates`).then((tr) => {
          const sel = document.getElementById('waTplSel');
          if (!sel) return;
          const approved = tr.ok ? (tr.data.templates || []).filter((x) => x.status === 'APPROVED') : [];
          sel.innerHTML = approved.length
            ? approved.map((x) => `<option value="${esc(x.name)}|${esc(x.language)}">${esc(x.name)} (${esc(x.language)})</option>`).join('')
            : `<option value="">${t('waTplNone')}</option>`;
        });
        const sendBtn = document.getElementById('waTplSend');
        if (sendBtn) sendBtn.onclick = async () => {
          const sel = document.getElementById('waTplSel');
          const [name, language] = (sel.value || '').split('|');
          const msg = document.getElementById('inboxMsg');
          if (!name) { if (msg) msg.textContent = t('waTplNone'); return; }
          const rr = await apiSend(`/api/inbox/conversations/${convId}/template`, 'POST', { name, language });
          if (!rr.ok) { if (msg) msg.textContent = et(rr.data.error) || t('storeLoadFailed'); return; }
          paint();
        };
      }
    }
  };
  document.getElementById('inboxSend').onclick = async () => {
    const input = document.getElementById('inboxReply');
    const text = input.value.trim();
    if (!text) return;
    const r = await apiSend(`/api/inbox/conversations/${convId}/reply`, 'POST', { text });
    const msg = document.getElementById('inboxMsg');
    if (!r.ok) { if (msg) msg.textContent = et(r.data.error) || t('storeLoadFailed'); return; }
    input.value = '';
    paint();
  };
  paint();
}

/* TikTok view (Stage 2 step 8): the owner's own account —
 * profile + videos, read-only (Display API). Posting is not
 * offered: it needs TikTok's app audit, which has not been sought. */
function showTikTok(credId, label) {
  state.view = 'tiktok';
  navRegister('tiktok:' + credId, () => showTikTok(credId, label));
  $app.innerHTML = `
    <button class="link-btn" id="ttBack">← ${t('back')}</button>
    <div class="section-title"><h2>🎵 ${esc(label || 'TikTok')}</h2></div>
    <div id="ttBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('ttBack').onclick = () => { if (!navBack()) showView('account'); };
  const body = document.getElementById('ttBody');
  const paint = async () => {
    const [pr, vr] = await Promise.all([apiGet(`/api/stores/tiktok/${credId}/profile`), apiGet(`/api/stores/tiktok/${credId}/videos`)]);
    if (state.view !== 'tiktok' || !document.getElementById('ttBody')) return;
    if (!pr.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(pr.data.error) || t('storeLoadFailed'))}</p>`; return; }
    const p = pr.data.profile;
    const vs = vr.ok ? (vr.data.videos || []) : [];
    body.innerHTML = `<div class="item" style="margin-bottom:12px"><span class="k"><b>${esc(p.displayName)}</b>${p.verified ? ' ✓' : ''}<br><small style="color:var(--muted)">${p.followers ?? '—'} ${t('socialFollowers')} · ${p.following ?? '—'} ${t('ttFollowing')} · ♥ ${p.likes ?? '—'} · ${p.videoCount ?? '—'} ${t('ttVideos')}${p.bio ? '<br>' + esc(p.bio) : ''}</small></span></div>`
      + (vs.length ? `<div class="list">${vs.map((v) => `<div class="item"><span class="k">${esc((v.title || v.description || '').slice(0, 120))}<br><small style="color:var(--muted)">▶ ${v.views} ${t('ttViews')} · ♥ ${v.likes} · 💬 ${v.comments} · ↗ ${v.shares} · ${v.duration}s</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('ttNoVideos')}</p>`);
  };
  paint();
}

/* WooCommerce store view (Stage 2 step 5): the owner's own store —
 * products + orders read live through the vault connection; the one
 * write (order status) is confirmed here before it is sent. */
function showStore(credId, label, tab) {
  state.view = 'store';
  state.storeCredId = credId; state.storeLabel = label; state.storeTab = tab || state.storeTab || 'products';
  navRegister('store:' + credId, () => showStore(credId, label, state.storeTab));
  const STATUSES = ['pending', 'processing', 'on-hold', 'completed', 'cancelled', 'refunded', 'failed'];
  $app.innerHTML = `
    <button class="link-btn" id="storeBack">← ${t('back')}</button>
    <div class="section-title"><h2>🛒 ${esc(label || t('storeTitle'))}</h2></div>
    <div class="chip-row" style="margin-bottom:12px">
      <button class="chip ${state.storeTab === 'products' ? 'chip-on' : ''}" data-stab="products">${t('storeProductsTab')}</button>
      <button class="chip ${state.storeTab === 'orders' ? 'chip-on' : ''}" data-stab="orders">${t('storeOrdersTab')}</button>
      <button class="chip ${state.storeTab === 'promotions' ? 'chip-on' : ''}" data-stab="promotions">${t('promoTab')}</button>
    </div>
    <div id="storeBody"><p class="sub" style="text-align:left">…</p></div>`;
  document.getElementById('storeBack').onclick = () => { if (!navBack()) showView('account'); };
  $app.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => showStore(credId, label, b.getAttribute('data-stab'))));
  const body = document.getElementById('storeBody');
  const paint = async () => {
    if (state.storeTab === 'products') {
      body.innerHTML = `<div class="field" style="margin-top:0"><input id="storeQ" placeholder="${t('storeSearchPh')}"></div><div id="storeList"><p class="sub" style="text-align:left">…</p></div>`;
      const listEl = document.getElementById('storeList');
      const load = async (q) => {
        const r = await apiGet(`/api/stores/woocommerce/${credId}/products${q ? '?search=' + encodeURIComponent(q) : ''}`);
        if (state.view !== 'store' || !document.getElementById('storeList')) return;
        if (!r.ok) { listEl.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
        const ps = r.data.products || [];
        listEl.innerHTML = ps.length ? `<div class="list">${ps.map((p) => `<div class="item"><span class="k">${esc(p.name)}<br><small style="color:var(--muted)">${p.salePrice ? `<s>${esc(p.regularPrice)}</s> ` : ''}${esc(p.price)} · ${esc(p.stockStatus)}${p.stockQuantity != null ? ' · ' + p.stockQuantity : ''}${p.sku ? ' · ' + esc(p.sku) : ''}</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('storeNoProducts')}</p>`;
      };
      let deb = null;
      document.getElementById('storeQ').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => load(e.target.value.trim()), 400); });
      load('');
    } else if (state.storeTab === 'promotions') {
      const r = await apiGet(`/api/stores/woocommerce/${credId}/coupons`);
      if (state.view !== 'store' || !document.getElementById('storeBody')) return;
      if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
      const cs = r.data.coupons || [];
      const val = (c) => c.discountType === 'percent' ? `${c.amount}%` : `${c.amount}`;
      body.innerHTML = (cs.length ? `<div class="list" style="margin-bottom:12px">${cs.map((c) => `<div class="item"><span class="k"><b>${esc(c.code)}</b><br><small style="color:var(--muted)">${val(c)} · ${t('couponUsed')} ${c.usageCount}${c.usageLimit ? '/' + c.usageLimit : ''}${c.dateExpires ? ' · → ' + esc(String(c.dateExpires).slice(0, 10)) : ''}${c.description ? ' · ' + esc(c.description) : ''}</small></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('promoNone')}</p>`) + `
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="cpnCode" type="text" placeholder="${t('couponCodePh')}" style="flex:2;min-width:130px;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <select id="cpnType" style="padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><option value="percent">%</option><option value="fixed_cart">${t('couponFixed')}</option><option value="fixed_product">${t('couponFixed')}</option></select>
          <input id="cpnAmount" type="number" min="0" step="any" placeholder="${t('couponAmountPh')}" style="flex:1;min-width:80px;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <input id="cpnExpires" type="date" style="padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <button class="btn" id="cpnCreate" style="width:auto;padding:0 16px">${t('couponCreateBtn')}</button>
        </div><p class="form-msg" id="cpnMsg"></p>`;
      document.getElementById('cpnCreate').onclick = () => {
        const payload = { code: document.getElementById('cpnCode').value.trim(), discountType: document.getElementById('cpnType').value, amount: Number(document.getElementById('cpnAmount').value), dateExpires: document.getElementById('cpnExpires').value || undefined };
        openConfirm({ title: t('couponCreateBtn'), text: payload.code, okLabel: t('couponCreateBtn'), onOk: async () => {
          const rr = await apiSend(`/api/stores/woocommerce/${credId}/coupons`, 'POST', payload);
          const msg = document.getElementById('cpnMsg');
          if (!rr.ok) { if (msg) formMsg(msg, et(rr.data.error) || t('storeLoadFailed')); return; }
          showStore(credId, label, 'promotions');
        } });
      };
    } else {
      const r = await apiGet(`/api/stores/woocommerce/${credId}/orders`);
      if (state.view !== 'store' || !document.getElementById('storeBody')) return;
      if (!r.ok) { body.innerHTML = `<p class="sub" style="text-align:left">${esc(et(r.data.error) || t('storeLoadFailed'))}</p>`; return; }
      const os = r.data.orders || [];
      body.innerHTML = (os.length ? `<div class="list">${os.map((o) => `<div class="item"><span class="k">#${esc(o.number)} — ${esc(o.customerName)}<br><small style="color:var(--muted)">${esc(String(o.dateCreated).slice(0, 10))} · ${o.itemCount} ${t('storeOrderItems')} · ${esc(o.currency)} ${esc(o.total)}</small></span><span class="v"><span class="chip">${esc(o.status)}</span><br><select data-ostatus="${o.id}" style="margin-top:6px;padding:6px;border-radius:8px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${STATUSES.map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('storeNoOrders')}</p>`) + `<p class="form-msg" id="storeMsg"></p>`;
      body.querySelectorAll('[data-ostatus]').forEach((sel) => sel.addEventListener('change', () => {
        const oid = Number(sel.getAttribute('data-ostatus')); const next = sel.value;
        const ord = os.find((x) => x.id === oid);
        if (!ord || next === ord.status) return;
        openConfirm({ title: t('storeChangeStatus'), text: `#${ord.number}: ${ord.status} → ${next}`, okLabel: t('storeChangeStatus'), onOk: async () => {
          const msg = document.getElementById('storeMsg');
          const rr = await apiSend(`/api/stores/woocommerce/${credId}/orders/${oid}/status`, 'PUT', { status: next });
          if (!rr.ok) { if (msg) formMsg(msg, et(rr.data.error) || t('storeLoadFailed')); showStore(credId, label, 'orders'); return; }
          if (msg) formMsg(msg, t('storeStatusUpdated'), true);
          showStore(credId, label, 'orders');
        }, onCancel: () => { sel.value = ord.status; } });
      }));
    }
  };
  paint();
}

function agentsView() {
  navRegister('agents', () => agentsView());
  const meta = state.config.sections.find((x) => x.id === 'agents');
  const tab = state.agentTab;
  let body = '';
  if (tab === 'explore') {
    const all = state.agents || [];
    const cats = ['All', ...new Set(all.map((a) => a.category))];
    const q = (state.agentQuery || '').trim().toLowerCase();
    const items = all.filter((a) => (state.agentCategory || 'All') === 'All' || a.category === state.agentCategory)
      .filter((a) => !q || (a.name + ' ' + a.description + ' ' + a.category).toLowerCase().includes(q));
    body = `
      <label class="search">${ICONS.search}<input id="aq" type="search" placeholder="${t('searchAgents')}" value="${esc(state.agentQuery || '')}" aria-label="${t('searchAgents')}"></label>
      <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px">${cats.map((c) => `<button data-acat="${esc(c)}" class="chip" style="cursor:pointer;${(state.agentCategory || 'All') === c ? 'background:var(--grad);color:#fff;border-color:transparent' : ''}">${esc(c === 'All' ? t('all') : c)}</button>`).join('')}</div>
      ${items.length ? `<div class="grid">${items.map((a) => `
        <button class="card" data-agent="${a.id}" style="text-align:left">
          <span class="agent-icon" style="width:52px;height:52px;font-size:27px;border-radius:14px">${esc(a.icon)}</span>
          <h3 style="margin-top:10px">${esc(a.name)}</h3><p>${esc(a.description.slice(0, 70))}${a.description.length > 70 ? '…' : ''}</p>
          <span class="badge">${esc(a.category).toUpperCase()}</span></button>`).join('')}</div>`
        : emptyState(t('noAgentsTitle'), t('noAgentsText'))}`;
  } else {
    const mine = state.myAgents || [];
    const statusLabel = (a) => a.visibility === 'private' ? t('statusPrivate')
      : a.approval === 'pending' ? t('statusPending') : a.approval === 'rejected' ? t('statusRejected') : t('statusPublic');
    body = `
      <div style="display:flex;gap:9px;margin-bottom:14px">
        <button class="btn" id="createAgentBtn" style="flex:1">＋ ${t('createAgentBtn')}</button>
        <button class="btn" id="templatesBtn" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('templatesBtn')}</button>
      </div>
      ${mine.length ? mine.map((a) => `
      <div class="prod" style="cursor:default">
        <span class="agent-icon" style="width:52px;height:52px;font-size:27px;border-radius:14px">${esc(a.icon)}</span>
        <div class="info"><h3>${esc(a.name)}</h3><p>${esc(a.description || '')}</p>
          <p style="margin-top:5px"><span class="badge">${statusLabel(a)}</span> <span class="badge">${esc(a.category).toUpperCase()}</span></p>
          <div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:10px">
            <button class="chip" data-mchat="${a.id}" style="cursor:pointer">${t('chatBtn')}</button>
            <button class="chip" data-medit="${a.id}" style="cursor:pointer">${t('editBtn')}</button>
            <button class="chip" data-mdup="${a.id}" style="cursor:pointer">${t('duplicateBtn')}</button>
            ${a.visibility === 'private' || a.approval === 'rejected'
              ? `<button class="chip" data-msubmit="${a.id}" style="cursor:pointer">${t('submitPublicBtn')}</button>`
              : `<button class="chip" data-mwithdraw="${a.id}" style="cursor:pointer">${t('withdrawBtn')}</button>`}
            <button class="chip" data-mdelete="${a.id}" style="cursor:pointer;color:#ff8fa3">${t('deleteBtn')}</button>
          </div>
          <p class="form-msg" id="mm${a.id}"></p>
        </div>
      </div>`).join('')
      : emptyState(t('myAgents'), t('noMyAgentsText'))}`;
  }
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>${esc(meta.title)}</h2><span>${(state.agents || []).length}</span></div>
    <div id="agentBillingCard"></div>
    <div class="seg" role="group" style="margin-bottom:14px">
      <button data-atab="explore" aria-pressed="${tab === 'explore'}">${t('exploreAgents')}</button>
      <button data-atab="mine" aria-pressed="${tab === 'mine'}">${t('myAgents')}</button>
    </div>
    ${body}`;
  loadAgentBillingCard();
  $app.querySelectorAll('[data-atab]').forEach((b) => b.addEventListener('click', () => { state.agentTab = b.dataset.atab; haptic('select'); agentsView(); }));
  $app.querySelectorAll('[data-acat]').forEach((b) => b.addEventListener('click', () => { state.agentCategory = b.dataset.acat; haptic('select'); agentsView(); }));
  const input = document.getElementById('aq');
  if (input) input.addEventListener('input', () => { state.agentQuery = input.value; const pos = input.selectionStart; agentsView(); const n = document.getElementById('aq'); n.focus(); n.setSelectionRange(pos, pos); });
  $app.querySelectorAll('[data-agent]').forEach((el) => el.addEventListener('click', () => { haptic(); agentDetail(Number(el.dataset.agent)); }));
  const cab = document.getElementById('createAgentBtn');
  if (cab) cab.onclick = () => { haptic(); builderView(null, null); };
  const tb = document.getElementById('templatesBtn');
  if (tb) tb.onclick = () => { haptic(); templatesView(); };
  const mine = state.myAgents || [];
  const refreshMine = async () => { await openAgents(); state.agentTab = 'mine'; agentsView(); };
  $app.querySelectorAll('[data-mchat]').forEach((b) => b.addEventListener('click', () => { const a = mine.find((x) => x.id === Number(b.dataset.mchat)); if (a) { haptic(); agentChat(a); } }));
  $app.querySelectorAll('[data-medit]').forEach((b) => b.addEventListener('click', () => { const a = mine.find((x) => x.id === Number(b.dataset.medit)); if (a) { haptic(); builderView(a, null); } }));
  $app.querySelectorAll('[data-mdup]').forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.dataset.mdup);
    const { ok, data } = await apiSend(`/api/me/agents/${id}/duplicate`, 'POST', {});
    const m = document.getElementById('mm' + id);
    if (ok) { haptic('success'); if (m) formMsg(m, t('duplicatedMsg'), true); await refreshMine(); }
    else if (m) formMsg(m, et(data.error) || t('couldNotSaveAgent'));
  }));
  $app.querySelectorAll('[data-msubmit]').forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.dataset.msubmit);
    const { ok, data } = await apiSend(`/api/me/agents/${id}/submit`, 'POST', {});
    const m = document.getElementById('mm' + id);
    if (ok) { if (m) formMsg(m, t('submittedMsg'), true); await refreshMine(); }
    else if (m) formMsg(m, et(data.error) || t('couldNotSaveAgent'));
  }));
  $app.querySelectorAll('[data-mwithdraw]').forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.dataset.mwithdraw);
    const { ok } = await apiSend(`/api/me/agents/${id}/withdraw`, 'POST', {});
    if (ok) await refreshMine();
  }));
  $app.querySelectorAll('[data-mdelete]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = t('tapAgain'); return; }
    const { ok } = await apiSend(`/api/me/agents/${Number(b.dataset.mdelete)}`, 'DELETE', {});
    if (ok) await refreshMine();
  }));
}

/* ---------- Agent Builder + Templates (Phase 3) ---------- */
function builderView(existing, prefill) {
  navRegister('builder', () => builderView(existing, prefill));
  state.view = 'builder';
  const v = existing || prefill || {};
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>${existing ? t('editAgentTitle') : t('createAgentTitle')}</h2></div>
    <p class="sub" style="margin:0 2px 14px">${t('builderIntro')}</p>
    <div class="field"><label for="bName">${t('fieldName')} *</label><input id="bName" maxlength="80" value="${esc(v.name || '')}"></div>
    <div class="row2">
      <div class="field"><label for="bIcon">${t('fieldIcon')}</label><input id="bIcon" maxlength="8" value="${esc(v.icon || '🤖')}"></div>
      <div class="field"><label for="bCategory">${t('fieldCategory')}</label><input id="bCategory" maxlength="40" value="${esc(v.category || '')}"></div>
    </div>
    <div class="field"><label for="bDesc">${t('fieldDesc')}</label><textarea id="bDesc" maxlength="500" rows="2">${esc(v.description || '')}</textarea></div>
    <div class="field"><label for="bPrompt">${t('fieldPrompt')} *</label><textarea id="bPrompt" maxlength="8000" rows="7">${esc(v.systemPrompt || v.system_prompt || '')}</textarea>
    <p class="sub" style="margin:6px 2px 0">${t('promptHint')}</p></div>
    <div class="field"><label for="bTier">${t('tierLabel')}</label>
      <select id="bTier" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <option value="starter" ${(!v.tier || v.tier === 'starter') ? 'selected' : ''}>Starter — ${t('tierStarterBlurb')}</option>
        <option value="professional" ${v.tier === 'professional' ? 'selected' : ''}>Professional — ${t('tierProBlurb')}</option>
        <option value="expert" ${v.tier === 'expert' ? 'selected' : ''}>Expert — ${t('tierExpertBlurb')}</option>
      </select></div>
    <div class="field"><label>${t('toolsLabel')}</label><div id="bTools" style="display:flex;flex-direction:column;gap:6px"><p class="sub">${t('thinking')}</p></div>
    <p class="sub" style="margin:6px 2px 0">${t('toolsHint')}</p></div>
    <div class="field"><label for="bModel">${t('modelLabel')}</label>
      <select id="bModel" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
        <option value="">${t('modelAutoOption')}</option>
      </select></div>
    <div class="field"><label>${t('kbAgentLabel')}</label><div id="bKb" style="display:flex;flex-direction:column;gap:6px"><p class="sub">${t('thinking')}</p></div>
    <p class="sub" style="margin:6px 2px 0">${t('kbAgentHint')}</p></div>
    <div class="field"><label>${t('socialCfgTitle')}</label>
      <select id="bSocialCred" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><option value="">—</option></select>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="bSocialMsg"> <span>${t('socialAutoMsg')}</span></label>
      <label style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" id="bSocialCmt"> <span>${t('socialAutoCmt')}</span></label>
      <label style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" id="bSocialSpam"> <span>${t('socialHideSpam')}</span></label>
      <div style="display:flex;gap:8px;margin-top:8px">
        <select id="bSocialTone" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <option value="friendly">${t('toneFriendly')}</option><option value="formal">${t('toneFormal')}</option><option value="casual">${t('toneCasual')}</option>
        </select>
        <select id="bSocialLang" style="flex:1;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <option value="auto">${t('langAuto')}</option><option value="bn">${t('langBn')}</option><option value="en">${t('langEn')}</option>
        </select>
      </div>
      <input id="bSocialKw" type="text" placeholder="${t('socialKwPh')}" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border);margin-top:8px">
      <button class="btn" id="bSocialSave" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:8px">${t('socialSaveBtn')}</button>
      <p class="sub" style="margin:6px 2px 0">${t('socialCfgHint')}</p>
      <p class="form-msg" id="bSocialMsgEl"></p></div>
    <button class="btn" id="bSave" style="width:100%">${t('saveAgentBtn')}</button>
    <p class="form-msg" id="bMsg"></p>
    <button class="btn" id="bBack" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:10px">${t('backToAgents')}</button>`;
  document.getElementById('bBack').onclick = () => { if (!navBack()) { state.view = 'agents'; state.agentTab = 'mine'; agentsView(); } };
  // Phase 6: tools catalog + tier defaults (template tiers pre-check their tools).
  const renderTools = async (preChecked) => {
    if (!state.toolCatalog) { const r = await apiGet('/api/tools'); state.toolCatalog = r.ok ? r.data.tools : []; }
    const box = document.getElementById('bTools');
    if (!box) return;
    box.innerHTML = state.toolCatalog.map((tool) => `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-tool="${tool.id}" ${preChecked.includes(tool.id) ? 'checked' : ''}> <span>${esc(tool.name)} — <span class="sub">${esc(tool.description)}</span></span></label>`).join('') || `<p class="sub">${t('loadError')}</p>`;
  };
  renderTools(v.tools || []);
  // Model Picker (Stage 2 step 3): options come from GET /api/models —
  // the same registry-eligible list the chat model picker uses.
  const renderModels = async () => {
    if (!state.modelsCache) { const r = await apiGet('/api/models'); state.modelsCache = r.ok ? (r.data.models || []) : []; }
    const sel = document.getElementById('bModel');
    if (!sel) return;
    sel.innerHTML = `<option value="">${t('modelAutoOption')}</option>` + state.modelsCache.map((m) => `<option value="${esc(m.id)}" ${v.model === m.id ? 'selected' : ''}>${esc(m.displayName)} · ${esc(m.provider)}</option>`).join('');
    if (v.model && !state.modelsCache.some((m) => m.id === v.model)) sel.value = '';
  };
  renderModels();
  // Per-Agent Knowledge Base (Stage 2 step 3): checkboxes of the
  // user's own KB documents; for an existing agent the attached set
  // comes from the agent's KB endpoint.
  const renderKb = async () => {
    const box = document.getElementById('bKb');
    if (!box) return;
    let docs = [], attachedIds = [];
    if (existing) {
      const r = await apiGet(`/api/me/agents/${existing.id}/kb`);
      if (r.ok) { docs = r.data.available || []; attachedIds = (r.data.attached || []).map((d) => d.id); }
    } else {
      const r = await apiGet('/api/kb/documents');
      if (r.ok) docs = r.data.documents || [];
    }
    if (!document.getElementById('bKb')) return;
    box.innerHTML = docs.length
      ? docs.map((d) => `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-kbdoc="${d.id}" ${attachedIds.includes(d.id) ? 'checked' : ''}> <span>${esc(d.title)} <span class="sub">(${d.chunks})</span></span></label>`).join('')
      : `<p class="sub">${t('kbNoDocs')}</p>`;
  };
  renderKb();
  // Social auto-reply configuration (Social Commerce Phase B/C):
  // binds THIS agent to one of the owner's Meta connections.
  const renderSocial = async () => {
    const sel = document.getElementById('bSocialCred');
    if (!sel) return;
    const r = await apiGet('/api/vault/credentials');
    const metas = r.ok ? (r.data.credentials || []).filter((c) => c.provider === 'meta' || c.provider === 'whatsapp') : [];
    sel.innerHTML = `<option value="">—</option>` + metas.map((c) => `<option value="${c.id}">${esc(c.label || c.providerName)}</option>`).join('');
    if (existing) {
      const cr = await apiGet(`/api/me/agents/${existing.id}/social`);
      if (cr.ok && cr.data.config) {
        const cfg = cr.data.config;
        sel.value = String(cfg.credentialId);
        const m = document.getElementById('bSocialMsg'); if (m) m.checked = !!cfg.autoMessages;
        const cm = document.getElementById('bSocialCmt'); if (cm) cm.checked = !!cfg.autoComments;
        const sp = document.getElementById('bSocialSpam'); if (sp) sp.checked = !!cfg.hideSpam;
        const kw = document.getElementById('bSocialKw'); if (kw) kw.value = cfg.handoverKeywords || '';
        const tn = document.getElementById('bSocialTone'); if (tn) tn.value = cfg.tone || 'friendly';
        const lg = document.getElementById('bSocialLang'); if (lg) lg.value = cfg.language || 'auto';
      }
    }
    const saveBtn = document.getElementById('bSocialSave');
    if (saveBtn) saveBtn.onclick = async () => {
      const msg = document.getElementById('bSocialMsgEl');
      if (!existing) { if (msg) msg.textContent = t('socialNeedAgent'); return; }
      const credId = Number(sel.value);
      if (!credId) { if (msg) msg.textContent = t('socialNeedAccount'); return; }
      const rr = await apiSend(`/api/me/agents/${existing.id}/social`, 'PUT', {
        credentialId: credId,
        autoMessages: document.getElementById('bSocialMsg').checked,
        autoComments: document.getElementById('bSocialCmt').checked,
        hideSpam: document.getElementById('bSocialSpam').checked,
        handoverKeywords: document.getElementById('bSocialKw').value,
        tone: document.getElementById('bSocialTone').value,
        language: document.getElementById('bSocialLang').value,
      });
      if (msg) msg.textContent = rr.ok ? t('socialSavedMsg') : (et(rr.data.error) || t('loadError'));
    };
  };
  renderSocial();
  const tierSel = document.getElementById('bTier');
  tierSel.onchange = () => {
    if (v.tiers && v.tiers[tierSel.value]) renderTools(v.tiers[tierSel.value].tools || []);
  };
  document.getElementById('bSave').onclick = async () => {
    const tools = [...document.querySelectorAll('[data-tool]:checked')].map((c) => c.dataset.tool);
    const promptVal = document.getElementById('bPrompt').value;
    const modelVal = (document.getElementById('bModel') || {}).value || '';
    let body = { name: document.getElementById('bName').value, icon: document.getElementById('bIcon').value,
      category: document.getElementById('bCategory').value, description: document.getElementById('bDesc').value,
      systemPrompt: promptVal, tier: tierSel.value, tools, model: modelVal };
    // From a template with an UNEDITED prompt: let the server compose the
    // tier's prompt + tools authoritatively. (model rides along — the
    // server's template branch spreads the body before overriding.)
    if (!existing && v.templateId && promptVal.trim() === (v.systemPrompt || '').trim()) {
      body = { templateId: v.templateId, tier: tierSel.value, name: body.name, model: modelVal };
    }
    const m = document.getElementById('bMsg');
    const { ok, data } = existing
      ? await apiSend(`/api/me/agents/${existing.id}`, 'PUT', body)
      : await apiSend('/api/me/agents', 'POST', body);
    if (!ok) { formMsg(m, et(data.error) || t('couldNotSaveAgent')); return; }
    // Per-Agent KB selection saves with the agent; a failure here is
    // reported honestly instead of silently dropping the selection.
    const agentId = existing ? existing.id : data.agent.id;
    const kbIds = [...document.querySelectorAll('[data-kbdoc]:checked')].map((c) => Number(c.dataset.kbdoc));
    const kbRes = await apiSend(`/api/me/agents/${agentId}/kb`, 'PUT', { documentIds: kbIds });
    if (!kbRes.ok) { formMsg(m, et(kbRes.data.error) || t('kbSaveFailed')); return; }
    haptic('success');
    state.builderDraft = null;
    await openAgents(); state.agentTab = 'mine'; agentsView();
  };
  /* Builder draft preservation (fresh-create only): half-typed
   * agent setups survive leaving and returning; template prefill
   * and editing an existing agent always win over the draft. */
  if (!existing && !prefill) {
    const ids = ['bName', 'bIcon', 'bCategory', 'bDesc', 'bPrompt'];
    const d = state.builderDraft;
    if (d) ids.forEach((id) => { const el = document.getElementById(id); if (el && d[id] !== undefined) el.value = d[id]; });
    ids.forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener('input', () => { const cur = state.builderDraft || (state.builderDraft = {}); cur[id] = el.value; }); });
  }
  window.scrollTo({ top: 0 });
}
async function templatesView() {
  navRegister('templates', () => templatesView());
  state.view = 'templates';
  $app.innerHTML = `<div class="skel" style="height:200px"></div>`;
  let templates = [];
  try { const r = await fetch('/api/agent-templates'); if (r.ok) templates = (await r.json()).templates || []; } catch {}
  if (state.view !== 'templates') return;
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>${t('templatesTitle')}</h2><span>${templates.length}</span></div>
    <p class="sub" style="margin:0 2px 14px">${t('templatesIntro')}</p>
    <div class="grid">${templates.map((tp, i) => `
      <button class="card" data-tpl="${i}" style="text-align:left">
        <span class="agent-icon" style="width:52px;height:52px;font-size:27px;border-radius:14px">${esc(tp.icon)}</span>
        <h3 style="margin-top:10px">${esc(LANG === 'bn' && tp.nameBn ? tp.nameBn : tp.name)}</h3><p>${esc(LANG === 'bn' && tp.descriptionBn ? tp.descriptionBn : tp.description)}</p>
        <span class="badge">${esc(tp.category).toUpperCase()}</span></button>`).join('')}</div>`;
  $app.querySelectorAll('[data-tpl]').forEach((el) => el.addEventListener('click', () => {
    const tp = templates[Number(el.dataset.tpl)];
    haptic();
    builderView(null, { name: LANG === 'bn' && tp.nameBn ? tp.nameBn : tp.name, icon: tp.icon, category: tp.category, description: LANG === 'bn' && tp.descriptionBn ? tp.descriptionBn : tp.description, systemPrompt: tp.systemPrompt, templateId: tp.id, tiers: tp.tiers, tools: [] });
  }));
  window.scrollTo({ top: 0 });
}
async function agentDetail(id) {
  navRegister('agent:' + id, () => agentDetail(id));
  let a = [...(state.agents || []), ...(state.myAgents || [])].find((x) => x.id === id);
  if (!a) { try { const r = await fetch('/api/agents/' + id, { headers: tg ? { 'x-init-data': tg.initData } : {} }); if (r.ok) { const d = await r.json(); a = d.agent; state.aiConfigured = !!d.aiConfigured; } } catch {} }
  if (!a) return errorView(t('couldNotLoadAgents'));
  state.view = 'agentDetail';
  $app.innerHTML = `
    <div class="detail-hero"><span class="agent-icon" style="margin:0 auto">${esc(a.icon)}</span>
      <h1 style="margin-top:10px">${esc(a.name)}</h1><span class="badge">${esc(a.category).toUpperCase()}</span>
      ${a.model ? `<p class="muted" style="margin-top:6px">🧠 ${t('modelLabel')}: ${esc(a.model)}</p>` : ''}
      <p>${esc(a.description || '')}</p></div>
    ${state.aiConfigured
      ? `<button class="btn" id="startChatBtn" style="width:100%">${t('startChat')}</button>`
      : `<div class="state" style="padding:18px"><h3>${t('aiNotConnectedTitle')}</h3><p>${t('aiNotConnectedText')}</p></div>`}
    <div id="agentAnalytics"></div>
    <div id="agentReviews"></div>
    <button class="btn" id="backAgents" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:12px">${t('backToAgents')}</button>`;
  apiGet('/api/agents/' + a.id + '/analytics').then((r) => {
    const box = document.getElementById('agentAnalytics');
    if (!box || !r.ok) return;
    const d = r.data;
    box.innerHTML = `<div class="card" style="margin-top:12px"><h4 style="margin:0 0 6px">📊 ${t('analyticsTitle')} · ${esc(d.tier)}</h4>
      <p class="muted" style="margin:0">${t('analyticsRequests')}: <b>${d.totals.requests}</b> (${d.totals.ok} ✅ / ${d.totals.errors} ❌) · ${t('analyticsConversations')}: <b>${d.conversations}</b></p>
      <p class="muted" style="margin:4px 0 0">${t('analyticsTokens')}: ${d.totals.prompt_tokens} + ${d.totals.completion_tokens}</p>
      ${d.toolRuns.length ? `<p class="muted" style="margin:4px 0 0">${t('analyticsTools')}: ${d.toolRuns.map((x) => `${esc(x.tool)} ×${x.n}`).join(' · ')}</p>` : ''}</div>`;
  }).catch(() => {});
  const arBox = document.getElementById('agentReviews'); if (arBox) { arBox.innerHTML = reviewBlock('agent', a.id); loadReviews('agent', a.id); }
  const sc = document.getElementById('startChatBtn');
  if (sc) sc.onclick = () => { haptic(); agentChat(a); };
  document.getElementById('backAgents').onclick = () => { haptic(); if (!navBack()) { state.view = 'agents'; agentsView(); } };
  window.scrollTo({ top: 0 });
}
function chatBase() { return state.chatMode === 'onno' ? '/api/chat' : '/api/agents/' + state.chatAgent.id; }

/* Composer hub helpers. Redesign v2 wired the ＋ button, the hero
 * web chip and the KB context chip to these three functions but
 * never defined them — every tap threw a ReferenceError and the
 * whole hub (Web Search included) was dead on every surface. The
 * browser reproduction of 2026-12-02 caught it; the definitions
 * below restore the exact v43 toggle semantics. */
async function toggleWebSearch() {
  if (state.chatWeb) { state.chatWeb = false; chatView(); return; }
  const r = await apiGet('/api/search/status');
  if (r.ok && r.data && r.data.configured) { state.chatWeb = true; chatView(); }
  else {
    const msg = document.getElementById('chatMsg');
    if (msg) formMsg(msg, t('wsNotConfigured'));
  }
}
async function toggleKb() {
  state.chatKb = !state.chatKb;
  try { await apiSend('/api/me/settings', 'PUT', { kbChatEnabled: state.chatKb }); } catch {}
  if (state.view === 'chat') chatView();
}
function openPlusSheet() {
  document.getElementById('sheetTitle').textContent = t('plusTitle');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  const toolsCount = (window.ONNO_TOOLS || []).length;
  const item = (id, icon, label, badge, on) => `
    <button class="hub-item" data-plus="${id}">
      <span class="hub-icon">${icon}</span>
      <span class="hub-label">${esc(label)}</span>
      ${badge ? `<span class="hub-badge${on ? ' on' : ''}">${esc(badge)}</span>` : ''}
    </button>`;
  body.innerHTML = `<div class="hub-grid">
    ${item('attach', '📎', t('attachBtn'), '')}
    ${item('tools', '🧰', t('toolsTitle'), String(toolsCount))}
    ${item('web', '🌐', t('wsToggle'), state.chatWeb ? t('turnOff') : t('turnOn'), state.chatWeb)}
    ${item('kb', '📚', t('kbTitle'), state.chatKb ? t('turnOff') : t('turnOn'), state.chatKb)}
    ${item('prompts', '📌', t('savedPrompts'), '')}
    ${item('image', '🎨', t('genImageTitle'), '')}
    ${item('settings', '⚙️', t('chatSettings'), '')}
  </div>`;
  sheetOverlay.hidden = false;
  body.querySelectorAll('[data-plus]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.getAttribute('data-plus');
    haptic('select');
    if (id === 'attach') { closeSheet(); const fi = document.getElementById('chatFileInput'); if (fi) fi.click(); }
    else if (id === 'tools') { closeSheet(); openToolsCatalog('all', 'all'); }
    else if (id === 'web') { closeSheet(); await toggleWebSearch(); }
    else if (id === 'kb') { await toggleKb(); openPlusSheet(); }
    else if (id === 'prompts') { openPromptsSheet(); }
    else if (id === 'image') { closeSheet(); openToolSheet('text2img'); }
    else if (id === 'settings') { openChatSettings(); }
  }));
}
function newClientMsgId() { return 'cm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }

/* ---------- Onno Chat (Phase 1 general AI) ---------- */
async function openOnnoChat() {
  state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home';
  state.view = 'chat'; state.chatMode = 'onno';
  state.chatAgent = { id: 0, name: 'Onno AI', icon: '✦', category: t('onnoChat') };
  state.chatMessages = null; state.chatModel = null; state.chatModelName = '';
  syncHeaderContext();
  $app.innerHTML = `<div class="skel" style="height:60px;margin-bottom:12px"></div><div class="skel" style="height:200px"></div>`;
  const list = await apiGet('/api/chat/conversations');
  if (state.view !== 'chat' || state.chatMode !== 'onno') return;
  if (!list.ok) return gatedFail(t('couldNotLoadChat'));
  state.aiConfigured = !!list.data.aiConfigured;
  state.chatConversationId = list.data.activeConversationId;
  const active = (list.data.conversations || []).find((c) => c.id === state.chatConversationId);
  state.chatModel = active ? (active.model || null) : null;
  const msgs = await apiGet(`/api/chat/conversations/${state.chatConversationId}/messages`);
  if (state.view !== 'chat' || state.chatMode !== 'onno') return;
  if (!msgs.ok) return gatedFail(t('couldNotLoadChat'));
  state.chatMessages = msgs.data.messages;
  chatView();
  loadModels();
  // Phase 4: reflect the saved KB-chat switch on the 📚 chip.
  apiGet('/api/me/summary').then((r) => {
    if (r.ok && state.view === 'chat') { state.chatKb = !!r.data.settings.kbChatEnabled; chatView(); }
  }).catch(() => {});
}
async function loadModels() {
  try {
    const { ok, data } = await apiGet('/api/models');
    if (!ok) return;
    state.chatModels = data.models || [];
    state.effectiveModel = data.effectiveModel || null;
    const cur = state.chatModel || state.effectiveModel;
    const found = state.chatModels.find((m) => m.id === cur);
    state.chatModelName = found ? found.displayName : (cur || '');
    const chip = document.getElementById('modelChip');
    if (chip) chip.textContent = t('modelLabel') + ': ' + state.chatModelName;
  } catch {}
}
function openModelSheet() {
  document.getElementById('sheetTitle').textContent = t('modelLabel');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  const models = state.chatModels || [];
  sheetOverlay.hidden = false;
  if (!models.length) { body.innerHTML = emptyState(t('modelLabel'), t('loadError')); loadModels().then(() => { if (!sheetOverlay.hidden) openModelSheet(); }); return; }
  const cur = state.chatModel;
  const autoRow = `
    <button class="conv-row" data-model="auto">
      <span class="grow"><h4>${t('modelAuto')}</h4>
      <p>${t('modelAutoSub')}${!state.chatModel ? ' • ✓' : ''}</p></span>
      <span class="chev">›</span>
    </button>`;
  body.innerHTML = autoRow + models.map((m) => `
    <button class="conv-row" data-model="${esc(m.id)}">
      <span class="grow"><h4>${esc(m.displayName)}</h4>
      <p>${esc(m.provider)}${cur === m.id ? ' • ✓' : ''}</p></span>
      <span class="chev">›</span>
    </button>`).join('');
  body.querySelectorAll('[data-model]').forEach((b) => b.addEventListener('click', async () => {
    const mid = b.dataset.model;
    closeSheet(); haptic('select');
    const { ok } = await apiSend(`/api/chat/conversations/${state.chatConversationId}/model`, 'PUT', { model: mid });
    if (ok) {
      if (mid === 'auto') {
        state.chatModel = null;
        state.chatModelName = t('modelAuto');
      } else {
        state.chatModel = mid;
        const f = (state.chatModels || []).find((m) => m.id === mid);
        state.chatModelName = f ? f.displayName : mid;
      }
      const chip = document.getElementById('modelChip');
      if (chip) chip.textContent = t('modelLabel') + ': ' + state.chatModelName;
    }
  }));
}
function bubbleHtml(m) {
  let inner = '';
  if (m.sources && m.sources.length) {
    inner += `<div class="msg-sources">${t('sourcesLabel')}: ${m.sources.map((x, i) => x.url
      ? `[${i + 1}] <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>`
      : `[${i + 1}] ${esc(x.title)}`).join(' · ')}</div>`;
  }
  if (m.fileId && (m.fileKind === 'image' || m.fileKind === 'generated')) {
    inner += `<img data-file-img="${m.fileId}" alt="" style="max-width:100%;border-radius:10px;display:block;margin-bottom:6px;min-height:60px;background:var(--surface2)">`;
  } else if (m.fileId && m.fileKind === 'document') {
    inner += `<div style="font-size:12.5px;opacity:.85;margin-bottom:4px">📄 ${t('docAttached')}</div>`;
  }
  if (m.role === 'assistant' && window.ONNO_MD) {
    // Assistant replies render as Markdown (headings, lists, tables,
    // highlighted code with Copy/Download). User text stays plain.
    inner += window.ONNO_MD.render(m.content || '').html;
  } else {
    inner += esc(m.content);
  }
  return inner;
}

/* Code-block Copy/Download (event delegation; raw code lives in the
 * ONNO_MD registry, never in HTML attributes). */
document.addEventListener('click', async (e) => {
  const copyBtn = e.target.closest ? e.target.closest('[data-code-copy]') : null;
  const dlBtn = e.target.closest ? e.target.closest('[data-code-dl]') : null;
  const btn = copyBtn || dlBtn;
  if (!btn) return;
  const idx = Number(btn.getAttribute('data-code-copy') ?? btn.getAttribute('data-code-dl'));
  const code = (window.__onnoCodeBlocks || [])[idx];
  if (code == null) return;
  if (copyBtn) {
    try { await navigator.clipboard.writeText(code); const old = btn.textContent; btn.textContent = '✓'; setTimeout(() => { btn.textContent = old; }, 1400); } catch {}
  } else {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'onno-code.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
});
function hydrateFileImages() {
  document.querySelectorAll('[data-file-img]').forEach(async (img) => {
    try {
      const headers = {};
      if (tg) headers['x-init-data'] = tg.initData;
      if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
      const r = await fetch('/api/files/' + img.dataset.fileImg, { headers });
      if (r.ok) img.src = URL.createObjectURL(await r.blob());
    } catch {}
  });
}
async function openImageGenSheet() {
  document.getElementById('sheetTitle').textContent = t('genImageTitle');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  sheetOverlay.hidden = false;
  // Honesty rule: check the real availability BEFORE showing a form —
  // an unverified feature is never presented as ready.
  const st = await apiGet('/api/images/status');
  if (!st.ok || !st.data.available) {
    body.innerHTML = `<p class="muted" style="margin:6px 2px">${t('genImageSoon')}</p>`;
    return;
  }
  body.innerHTML = `
    <div class="field"><label>${t('genImageTitle')}</label>
    <input id="genPrompt" type="text" placeholder="${t('genImagePlaceholder')}" maxlength="300"></div>
    <p class="form-msg" id="genMsg"></p>
    <button class="btn" id="genGo" style="width:100%">${t('genImageBtn')}</button>`;
  document.getElementById('genGo').onclick = async () => {
    const prompt = document.getElementById('genPrompt').value.trim();
    const msg = document.getElementById('genMsg');
    if (!prompt) return;
    msg.textContent = t('thinking'); msg.className = 'form-msg';
    const { ok, data } = await apiSend('/api/images/generate', 'POST', { prompt });
    if (!ok) {
      msg.textContent = data.code === 'IMAGE_GEN_NOT_VERIFIED' ? t('genImageSoon') : data.code === 'IMAGE_GEN_QUOTA' ? t('genImageQuota') : (et(data.error) || t('loadError'));
      msg.className = 'form-msg err';
      return;
    }
    closeSheet(); haptic('success');
    state.chatMessages.push({ role: 'assistant', content: prompt, fileId: data.file.id, fileKind: 'generated' });
    chatView();
  };
}
function updateStreamingBubble() {
  const el = document.getElementById('streamBubble');
  const b = (state.chatMessages || []).find((m) => m.streaming);
  if (el && b) {
    el.textContent = b.content || t('writingReply');
    if (state.chatNearBottom !== false) scrollChatBottom();
  }
}
async function sendOnno(text) {
  const cid = state.chatConversationId;
  if (!cid) return;
  const reuseId = state.pendingSend && state.pendingSend.text === text ? state.pendingSend.id : newClientMsgId();
  state.pendingSend = null;
  const fileId = state.chatFile ? state.chatFile.id : null;
  const fileKind = state.chatFile ? state.chatFile.kind : null;
  state.chatMessages.push({ role: 'user', content: text, fileId, fileKind });
  const bubble = { role: 'assistant', content: '', streaming: true };
  state.chatMessages.push(bubble);
  state.chatStreaming = true;
  chatView();
  const ac = new AbortController();
  state.chatAbort = ac;
  let doneData = null, errorData = null, httpError = null;
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
    const resp = await fetch(`/api/chat/conversations/${cid}/messages`, {
      method: 'POST', headers, signal: ac.signal,
      body: JSON.stringify({ initData: tg ? tg.initData : '', message: text, clientMessageId: reuseId, stream: true, fileId, webSearch: state.chatWeb === true }),
    });
    const ctype = resp.headers.get('content-type') || '';
    if (!resp.ok || !ctype.includes('text/event-stream')) {
      const d = await resp.json().catch(() => ({}));
      httpError = { status: resp.status, data: d };
    } else {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const raw = buf.slice(0, idx); buf = buf.slice(idx + 2);
          let ev = 'message', data = {};
          for (const line of raw.split('\n')) {
            if (line.startsWith('event:')) ev = line.slice(6).trim();
            else if (line.startsWith('data:')) { try { data = JSON.parse(line.slice(5).trim()); } catch {} }
          }
          if (ev === 'delta') { bubble.content += data.text || ''; updateStreamingBubble(); }
          else if (ev === 'done') doneData = data;
          else if (ev === 'error') errorData = data;
        }
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') {
      // Stop pressed: the server aborts the generation and finalizes the
      // request as cancelled — nothing is stored, the text returns.
      state.chatStreaming = false; state.chatAbort = null;
      state.chatMessages = state.chatMessages.filter((m) => m !== bubble);
      state.chatMessages.pop();
      state.chatNotice = { text: t('stoppedMsg'), kind: 'ok' };
      chatView();
      const inp = document.getElementById('chatInput');
      if (inp) inp.value = text;
      return;
    }
    httpError = { status: 0, data: {} };
  }
  state.chatStreaming = false; state.chatAbort = null;
  state.chatMessages = state.chatMessages.filter((m) => m !== bubble);
  if (doneData) {
    state.chatFile = null;
    state.chatMessages.push({ role: 'assistant', content: doneData.reply || bubble.content, sources: doneData.sources || [] });
    chatView();
    return;
  }
  // Failure: nothing was stored — drop the optimistic user bubble, keep
  // the SAME clientMessageId for the retry so the server maps it to the
  // same request and a retry can never duplicate the answer (§B8).
  state.chatMessages.pop();
  state.pendingSend = { text, id: reuseId };
  chatView();
  const msg = document.getElementById('chatMsg');
  const code = (errorData && errorData.code) || (httpError && httpError.data && httpError.data.code);
  if (msg) formMsg(msg, code === 'DAILY_LIMIT_REACHED' ? t('limitReachedMsg')
    : code === 'REQUEST_IN_PROGRESS' ? t('inProgressMsg')
    : code === 'AI_NOT_CONNECTED' ? t('aiNotConnectedText')
    : code === 'AI_TEMPORARILY_UNAVAILABLE' ? t('aiBusyText')
    : (errorData && errorData.error) || (httpError && httpError.data && httpError.data.error ? et(httpError.data.error) : '') || t('couldNotSend'));
  const inp = document.getElementById('chatInput');
  if (inp && code !== 'REQUEST_IN_PROGRESS') inp.value = text;
}

async function agentChat(a) {
  state.view = 'chat'; state.chatMode = 'agent'; state.chatAgent = a; state.chatMessages = null;
  syncHeaderContext();
  $app.innerHTML = `<div class="skel" style="height:60px;margin-bottom:12px"></div><div class="skel" style="height:200px"></div>`;
  const { ok, data } = await apiGet(`/api/agents/${a.id}/messages`);
  if (state.view !== 'chat') return;
  if (!ok) return gatedFail(t('couldNotLoadChat'));
  state.chatMessages = data.messages; state.aiConfigured = !!data.aiConfigured;
  state.chatConversationId = data.conversationId || null;
  chatView();
}
function chatView() {
  navRegister('chat:' + (state.chatMode === 'agent' ? 'a' + (state.chatAgent ? state.chatAgent.id : '') : 'onno'), () => chatView());
  syncHeaderContext();
  const a = state.chatAgent;
  const msgs = state.chatMessages || [];
  $app.innerHTML = `
    <div class="chat-layout">
    <div class="chat-wrap">
      <div class="chat-head" style="display:flex;align-items:center;gap:12px;margin:10px 0 4px">
        ${state.chatMode === 'onno' ? `<button class="chip" id="drawerBtn" style="cursor:pointer" title="${t('workspaceTitle')}">☰</button>` : ''}
        <span class="agent-icon" style="width:42px;height:42px;font-size:22px;border-radius:12px">${esc(a.icon)}</span>
        <div style="flex:1;min-width:0"><h2 style="margin:0;font-size:16.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.name)}</h2><p style="margin:0;color:var(--muted);font-size:12px">${esc(a.category)}</p></div>
        ${state.chatMode === 'onno' ? `<button class="chip side-toggle" id="sideToggle" style="cursor:pointer" title="${t('panelBtn')}">🗂</button>` : ''}
      </div>
      <div class="chat-scroll" id="chatScroll">
        ${msgs.length
          ? `<div class="chat-list">${msgs.map((m) => `<div class="bubble ${m.role === 'user' ? 'me' : 'them'}"${m.streaming ? ' id="streamBubble"' : ''}>${bubbleHtml(m)}</div>`).join('')}</div>`
          : `<div class="chat-hero">
              <div class="hero-ring">${esc(a.icon)}</div>
              <h3>${t('chatEmptyTitle')}</h3>
              <p>${t('chatEmptyText')}</p>
              ${state.chatMode === 'onno' ? `<div class="hero-chips">
                <button class="chip" data-sugg="write" style="cursor:pointer">✍️ ${t('suggWrite')}</button>
                <button class="chip" data-sugg="explain" style="cursor:pointer">💡 ${t('suggExplain')}</button>
                <button class="chip" data-sugg="web" style="cursor:pointer">🌐 ${t('suggWeb')}</button>
                <button class="chip" data-sugg="build" style="cursor:pointer">🛠️ ${t('suggBuild')}</button>
              </div>` : ''}
            </div>`}
      </div>
      <div class="chat-dock">
        ${state.aiConfigured
          ? `${state.chatMode === 'onno' ? `<div id="routeHint" class="route-hint" hidden></div>` : ''}
             ${(state.chatFile || (state.chatMode === 'onno' && (state.chatWeb || state.chatKb))) ? `<div class="ctx-chips">
               ${state.chatFile ? `<span class="chip ctx-on">${state.chatFile.kind === 'image' ? '🖼️' : state.chatFile.kind === 'audio' ? '🎙️' : '📄'} ${esc(state.chatFile.name)} <button id="attachClear" style="background:none;border:none;color:inherit;cursor:pointer;font-size:14px">✕</button></span>` : ''}
               ${state.chatMode === 'onno' && state.chatWeb ? `<span class="chip ctx-on">🌐 ${t('wsToggle')} <button id="ctxWebOff" style="background:none;border:none;color:inherit;cursor:pointer;font-size:14px">✕</button></span>` : ''}
               ${state.chatMode === 'onno' && state.chatKb ? `<span class="chip ctx-on">📚 ${t('kbTitle')} <button id="ctxKbOff" style="background:none;border:none;color:inherit;cursor:pointer;font-size:14px">✕</button></span>` : ''}
             </div>` : ''}
             <div class="chat-bar">${state.chatMode === 'onno' ? `<button class="btn cbtn" id="plusBtn" title="${t('plusTitle')}">＋</button>` : `<button class="btn cbtn" id="attachBtn" title="${t('attachBtn')}">📎</button>`}<input id="chatFileInput" type="file" accept="image/*,.pdf,.txt,.md,.csv,.json,audio/*" hidden><input id="chatInput" type="text" placeholder="${t('typeMessage')}" autocomplete="off">${state.chatStreaming ? `<button class="btn csend send-circle" id="chatStop" style="background:#b91c1c" title="${t('stopGenerating')}">■</button>` : `<button class="btn csend send-circle" id="chatSend" title="${t('sendBtn')}">↑</button>`}</div>
             ${state.chatMode === 'onno' ? `<div class="model-line"><button id="modelChip" title="${t('modelLabel')}">⚡ ${esc(state.chatModelName || '…')} <span style="opacity:.6">▾</span></button></div>` : ''}
             <p class="form-msg" id="chatMsg"></p>`
          : `<div class="state" style="padding:16px"><h3>${t('aiNotConnectedTitle')}</h3><p>${t('aiNotConnectedText')}</p></div>`}
      </div>
    </div>
    ${state.chatMode === 'onno' ? chatSideHtml(msgs) : ''}
    </div>
    ${state.chatMode === 'onno' && state.chatDrawer ? drawerHtml() : ''}`;
  state.chatNearBottom = true;
  scrollChatBottom();
  const scEl = document.getElementById('chatScroll');
  if (scEl) scEl.addEventListener('scroll', () => {
    state.chatNearBottom = scEl.scrollHeight - scEl.scrollTop - scEl.clientHeight < 140;
    markScrolling();
  }, { passive: true });
  if (state.chatNotice) {
    const n = document.getElementById('chatMsg');
    if (n) { n.textContent = state.chatNotice.text; n.className = 'form-msg ' + (state.chatNotice.kind || ''); }
    state.chatNotice = null;
  }
  /* Composer draft preservation: typed-but-unsent text survives
   * leaving and returning to this conversation (a back-pop
   * re-renders the view from scratch). Keyed per conversation so a
   * draft never leaks into another chat. */
  const draftKey = 'chat:' + (state.chatMode === 'agent' ? 'a' + (state.chatAgent ? state.chatAgent.id : '') : 'onno') + ':' + (state.chatConversationId || 'new');
  const chatInp = document.getElementById('chatInput');
  if (chatInp) {
    if (state.chatDraft && state.chatDraftKey === draftKey && !chatInp.value) chatInp.value = state.chatDraft;
    chatInp.addEventListener('input', () => { state.chatDraft = chatInp.value; state.chatDraftKey = draftKey; });
  }
  const send = async () => {
    const input = document.getElementById('chatInput');
    let text = input.value.trim();
    if (state.chatStreaming) return;
    if (!text && state.chatFile) {
      text = state.chatFile.kind === 'image' ? t('attachImagePrompt') : state.chatFile.kind === 'document' ? t('attachDocPrompt') : t('attachAudioPrompt');
    }
    if (!text) return;
    input.value = '';
    state.chatDraft = '';
    if (state.chatMode === 'onno') { sendOnno(text); return; }
    const fileId = state.chatFile ? state.chatFile.id : null;
    const fileKind = state.chatFile ? state.chatFile.kind : null;
    state.chatMessages.push({ role: 'user', content: text, fileId, fileKind });
    state.chatMessages.push({ role: 'assistant', content: t('thinking'), thinking: true });
    chatView();
    const { ok, data } = await apiSend(`/api/agents/${a.id}/chat`, 'POST', { message: text, conversationId: state.chatConversationId, clientMessageId: newClientMsgId(), fileId });
    state.chatMessages = state.chatMessages.filter((m) => !m.thinking);
    if (!ok) {
      state.chatMessages.pop(); // remove the optimistic user bubble — nothing was stored
      chatView();
      const msg = document.getElementById('chatMsg');
      if (msg) formMsg(msg, data.code === 'AI_NOT_CONNECTED' ? t('aiNotConnectedText') : data.code === 'AI_TEMPORARILY_UNAVAILABLE' ? t('aiBusyText') : (et(data.error) || t('couldNotSend')));
      return;
    }
    state.chatFile = null;
    state.chatMessages.push({ role: 'assistant', content: data.reply });
    chatView();
  };
  const sendBtn = document.getElementById('chatSend');
  if (sendBtn) sendBtn.onclick = send;
  const stopBtn = document.getElementById('chatStop');
  if (stopBtn) stopBtn.onclick = () => { if (state.chatAbort) state.chatAbort.abort(); };
  const chip = document.getElementById('modelChip');
  if (chip) chip.onclick = () => { haptic('select'); openModelSheet(); };
  /* Universal Workspace: drawer + tool catalog entries (Onno mode). */
  const drawerBtn = document.getElementById('drawerBtn');
  if (drawerBtn) drawerBtn.onclick = () => { haptic('select'); if (state.chatDrawer) closeChatDrawer(); else openChatDrawer(); };
  if (state.chatMode === 'onno' && state.chatDrawer) wireDrawer();
  const attachBtn = document.getElementById('attachBtn');
  const fileInput = document.getElementById('chatFileInput');
  // One upload path for picked files AND voice recordings: POST
  // /api/files, then the file rides the normal send() as an attachment
  // (audio reaches the model through the Phase 3 provider pipeline).
  const uploadChatFile = async (file) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (tg) fd.append('initData', tg.initData);
      const headers = {};
      if (tg) headers['x-init-data'] = tg.initData;
      if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
      const r = await fetch('/api/files', { method: 'POST', headers, body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'upload failed');
      state.chatFile = d.file;
      return true;
    } catch (e) {
      state.chatNotice = { text: t('attachFailed'), kind: 'err' };
      return false;
    }
  };
  if (attachBtn && fileInput) {
    attachBtn.onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      await uploadChatFile(f);
      chatView();
    };
  }
  const attachClear = document.getElementById('attachClear');
  if (attachClear) attachClear.onclick = () => { state.chatFile = null; chatView(); };
  hydrateFileImages();
  const sideToggle = document.getElementById('sideToggle');
  if (sideToggle) sideToggle.onclick = () => {
    try { const cur = localStorage.getItem('onno-chat-side'); localStorage.setItem('onno-chat-side', cur === 'closed' ? 'open' : 'closed'); } catch {}
    chatView();
  };
  document.querySelectorAll('[data-side-file]').forEach((b) => b.addEventListener('click', () => {
    const id = Number(b.getAttribute('data-side-file'));
    const m = (state.chatMessages || []).find((x) => x.fileId === id);
    downloadUserFile(id, (m && m.fileName) || 'onno-file');
  }));
  const sf = document.getElementById('sideFiles'); if (sf) sf.onclick = () => openFilesSheet();
  const st2 = document.getElementById('sideTools'); if (st2) st2.onclick = () => openToolsCatalog();
  /* Assistant message actions: Copy everywhere, Regenerate on the
   * latest reply (spec §7). Bound post-render against state.chatMessages
   * (bubbles map 1:1 to messages). */
  {
    const bubbles = document.querySelectorAll('#chatScroll .bubble');
    let lastAssistant = -1;
    msgs.forEach((m, i) => { if (m.role === 'assistant' && !m.thinking && !m.streaming) lastAssistant = i; });
    bubbles.forEach((b, i) => {
      const m = msgs[i];
      if (!m || m.role !== 'assistant' || m.thinking || m.streaming) return;
      const row = document.createElement('div');
      row.className = 'msg-actions';
      const copyBtn = document.createElement('button');
      copyBtn.textContent = '📋'; copyBtn.title = t('copyBtn');
      copyBtn.onclick = async () => {
        try { await navigator.clipboard.writeText(m.content || ''); copyBtn.textContent = '✓ ' + t('copiedMsg'); setTimeout(() => { copyBtn.textContent = '📋'; copyBtn.title = t('copyBtn'); }, 1600); } catch {}
      };
      row.appendChild(copyBtn);
      if (i === lastAssistant && !state.chatStreaming) {
        const regenBtn = document.createElement('button');
        regenBtn.textContent = '↻'; regenBtn.title = t('regenerateBtn');
        regenBtn.onclick = () => {
          const lastUser = [...msgs].reverse().find((x) => x.role === 'user');
          if (!lastUser) return;
          const inp = document.getElementById('chatInput');
          if (inp) { inp.value = lastUser.content || ''; state.chatFile = null; send(); }
        };
        row.appendChild(regenBtn);
      }
      b.appendChild(row);
    });
  }
  /* User message actions: Edit & retry (deletes this message and
   * everything after it server-side, then resends the edited text). */
  {
    const bubbles = document.querySelectorAll('#chatScroll .bubble');
    bubbles.forEach((b, i) => {
      const m = msgs[i];
      if (!m || m.role !== 'user' || !m.id) return;
      const row = document.createElement('div');
      row.className = 'msg-actions';
      const editBtn = document.createElement('button');
      editBtn.textContent = '✏️'; editBtn.title = t('editBtn');
      editBtn.onclick = async () => {
        if (state.chatStreaming) return;
        const cid = state.chatConversationId;
        const url = state.chatMode === 'agent' && state.chatAgent
          ? `/api/agents/${state.chatAgent.id}/conversations/${cid}/messages-from/${m.id}`
          : `/api/chat/conversations/${cid}/messages-from/${m.id}`;
        const del = await apiSend(url, 'DELETE');
        if (!del.ok) return;
        state.chatMessages = msgs.slice(0, i);
        const inp = document.getElementById('chatInput');
        chatView();
        const inp2 = document.getElementById('chatInput');
        if (inp2) { inp2.value = m.content || ''; inp2.focus(); }
        void inp;
      };
      row.appendChild(editBtn);
      b.appendChild(row);
    });
  }
  /* Composer hub wiring: + sheet, context-chip removals, hero
   * suggestion chips. The toggles themselves live in top-level
   * helpers (toggleWebSearch / toggleKb) shared with the + sheet. */
  const plusBtn = document.getElementById('plusBtn');
  if (plusBtn) plusBtn.onclick = () => { haptic('select'); openPlusSheet(); };
  const ctxWebOff = document.getElementById('ctxWebOff');
  if (ctxWebOff) ctxWebOff.onclick = () => { state.chatWeb = false; chatView(); };
  const ctxKbOff = document.getElementById('ctxKbOff');
  if (ctxKbOff) ctxKbOff.onclick = () => toggleKb();
  document.querySelectorAll('[data-sugg]').forEach((b) => b.addEventListener('click', () => {
    const kind = b.getAttribute('data-sugg');
    const inp = document.getElementById('chatInput');
    if (kind === 'web') { toggleWebSearch(); return; }
    if (kind === 'build') { openToolSheet('builder'); return; }
    if (inp) {
      inp.value = kind === 'write' ? t('suggWriteText') : t('suggExplainText');
      inp.focus();
    }
  }));
  const input = document.getElementById('chatInput');
  if (input) {
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    input.addEventListener('focus', () => setTimeout(scrollChatBottom, 80));
    /* Voice transcription lands here (spec §7): text is placed in the
     * composer for review/editing — nothing is auto-sent. */
    if (state.pendingInput) {
      input.value = state.pendingInput;
      state.pendingInput = null;
      setTimeout(() => { try { input.focus(); } catch {} }, 60);
    }
    /* Smart routing hint (Onno mode): suggest a matching tool while
     * typing; purely advisory, sending normally always works. */
    if (state.chatMode === 'onno') {
      input.addEventListener('input', () => {
        clearTimeout(state._routeT);
        state._routeT = setTimeout(() => {
          const hint = document.getElementById('routeHint');
          if (!hint) return;
          const tool = matchToolForText(input.value);
          if (!tool || tool.engine === 'chat') { hint.hidden = true; hint.innerHTML = ''; return; }
          hint.hidden = false;
          hint.innerHTML = `💡 ${t('routeHintWord')}: <b>${esc(tool.icon + ' ' + toolName(tool))}</b> — ${t('openBtn')} ›`;
          hint.onclick = () => { haptic('select'); openToolSheet(tool.id); };
        }, 300);
      });
    }
  }
}

function accountView() {
  state.view = 'account';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.nav === 'account'));
  if (!state.user && !state.sessionToken) {
    $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>${t('myAccount')}</h2></div>` +
      emptyState(t('openFromTelegramTitle'), t('openFromTelegramText')) +
      `<button class="btn" id="toLogin" style="width:100%">${t('loginWithEmail')}</button>`;
    document.getElementById('toLogin').onclick = () => loginView();
    return;
  }
  $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>${t('myAccount')}</h2></div>
    <div class="skel" style="height:110px;margin-bottom:12px"></div><div class="skel" style="height:170px"></div>`;
  (async () => {
    const { ok, data } = await apiGet('/api/me/summary');
    if (state.view !== 'account') return;
    if (!ok) { $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>${t('myAccount')}</h2></div>` + emptyState(t('couldNotLoadAccount'), t('checkConnection')) + `<button class="btn" id="accRetry" style="width:100%">${t('retry')}</button>`; document.getElementById('accRetry').onclick = accountView; return; }
    // The account's saved language is the source of truth once signed in.
    if (data.settings && data.settings.language && data.settings.language !== LANG && I18N.meta[data.settings.language]) {
      LANG = data.settings.language; localStorage.setItem('onno-lang', LANG); applyLang();
    }
    renderAccount(data);
  })();
}

function renderAccount(s) {
  state.avatarUrl = s.profile.avatarUrl || null;
  const p = s.profile, acc = s.account, st = s.settings;
  const tierLabel = s.membership.tier === 'Premium' ? t('tierPremium') : t('tierFree');
  const statusLabel = s.membership.status === 'Active' ? t('statusActive') : esc(s.membership.status);
  const verifiedBadge = acc ? (acc.emailVerified ? ` <span class="badge" style="color:#34d399;border-color:rgba(52,211,153,.5);background:rgba(52,211,153,.08)">✓ ${t('verifiedWord')}</span>` : ` <span class="badge">${t('notVerifiedWord')}</span>`) : '';
  const purchases = s.purchases.length ? s.purchases.map((o) => `
      <div class="item"><span class="k">${esc(o.productTitle)}<br><small>${esc(String(o.createdAt).slice(0, 10))} • ${o.status === 'paid' ? t('paidWord') : esc(o.status)}</small></span>
      <span class="v">৳${o.amountTaka}${o.downloadAvailable ? `<br><a class="link-btn" href="/api/products/${o.productId}/download" style="font-size:13px">${t('downloadWord')}</a>` : ''}</span></div>`).join('')
    : `<div class="item"><span class="k">${t('noPurchases')}</span><span class="v">—</span></div>
       <div class="item"><span class="k" style="font-weight:400">${t('noPurchasesNote')}</span><span class="v"></span></div>`;
  const sessionRows = acc ? (s.sessions.list.length ? s.sessions.list.map((x) => `
      <div class="item"><span class="k">${t('webLogin')}</span><span class="v" style="font-weight:500;font-size:12.5px">${t('signedInWord')} ${esc(String(x.createdAt).slice(0, 10))}<br>${t('expiresWord')} ${esc(String(x.expiresAt).slice(0, 10))}</span></div>`).join('')
    : `<div class="item"><span class="k">${t('webSessionsLabel')}</span><span class="v">${t('webSessionsNone')}</span></div>`) : '';
  $app.innerHTML = `
    <section class="hero"><div class="profile">${avatarHtml()}
      <div><h1>${esc(p.name)}</h1>
      <p class="sub">${p.username ? '@' + esc(p.username) : t('guestChip')}${acc ? '<br>' + esc(acc.email) : ''}</p>
      <span class="chip"><span class="dot"></span>${esc(p.role)} • ${t('memberSince')} ${esc(p.memberSince)}</span></div></div></section>

    <div class="section-title"><h2>${t('membershipTitle')}</h2></div>
    <div class="list">
      <div class="item"><span class="k">${t('currentPlan')}</span><span class="v">${tierLabel}${s.membership.tier === 'Premium' ? ' ⭐' : ''}</span></div>
      <div class="item"><span class="k">${t('statusWord')}</span><span class="v">${statusLabel}</span></div>
      <div class="item"><span class="k">${t('planExpires')}</span><span class="v">${s.membership.expiresAt ? esc(String(s.membership.expiresAt).slice(0, 10)) : t('neverFree')}</span></div>
      <div class="item"><span class="k">${t('freeIncludes')}</span><span class="v" style="font-weight:500">${t('freeIncludesVal')}</span></div>
      <div class="item"><span class="k">${t('premiumWord')}</span><span class="v" style="font-weight:500">${s.membership.tier === 'Premium' ? t('premiumActive') : (s.referral.campaignEnabled ? t('premiumEarn', { r: s.referral.required, d: s.referral.premiumDays }) : t('premiumNotActive'))}</span></div>
    </div>

    <div class="section-title"><h2>${t('referTitle')}</h2><span>${s.referral.campaignEnabled ? t('campaignLive') : t('notActiveYet')}</span></div>
    <div class="form-card" style="margin-top:0;max-width:none">
      <p class="sub" style="text-align:left;margin-top:0">${s.referral.campaignEnabled
        ? t('referDescOn', { r: s.referral.required, d: s.referral.premiumDays })
        : t('referDescOff')}</p>
      <div class="field"><label>${t('yourRefLink')}</label><input id="refLink" readonly value="${esc(s.referral.link)}"></div>
      <button class="btn" id="refCopy" style="width:100%;margin-top:10px">${t('copyLink')}</button>
      <p class="form-msg" id="refMsg"></p>
      <div style="margin-top:8px">
        <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted)"><span>${t('progressNext')}</span><span>${s.referral.progressInCycle} / ${s.referral.required}</span></div>
        <div style="height:9px;border-radius:99px;background:var(--surface2);border:1px solid var(--border);margin-top:6px;overflow:hidden"><div style="height:100%;width:${Math.round((s.referral.progressInCycle / Math.max(1, s.referral.required)) * 100)}%;background:var(--grad);border-radius:99px"></div></div>
      </div>
      <div class="list" style="margin-top:14px;box-shadow:none">
        <div class="item"><span class="k">${t('verifiedRefs')}</span><span class="v">${s.referral.verifiedCount}</span></div>
        <div class="item"><span class="k">${t('pendingRefs')}</span><span class="v">${s.referral.pendingCount}</span></div>
      </div>
      <div class="section-title" style="margin:16px 0 8px"><h2 style="font-size:14.5px">${t('rewardHistory')}</h2></div>
      ${s.referral.grants.length ? s.referral.grants.map((g) => `<div class="list" style="box-shadow:none;margin-bottom:8px"><div class="item"><span class="k">${t('premiumDaysReward', { d: g.days })}</span><span class="v" style="font-weight:500">${g.active ? t('activeUntil') + ' ' + esc(String(g.expiresAt).slice(0, 10)) : t('expiredWord') + ' ' + esc(String(g.expiresAt).slice(0, 10))}</span></div></div>`).join('') : `<p class="sub" style="text-align:left">${t('noRewards')}</p>`}
    </div>

    <div class="section-title"><h2>${t('usageTitle')}</h2></div>
    <div class="list" id="usageBox"><div class="item"><span class="k">${t('usageTodayLine', { n: '…' })}</span><span class="v"></span></div></div>

    <div class="section-title"><h2>${t('vaultTitle')}</h2></div>
    <p class="sub" style="text-align:left;margin:0 2px 10px">${t('vaultIntro')}</p>
    <div id="oauthBox" style="margin-bottom:10px"></div>
    <button class="btn" id="bizBtn" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-bottom:10px">${t('bizTitle')}</button>
    <button class="btn" id="crmBtn" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-bottom:10px">${t('crmTitle')}</button>
    <div id="vaultBox"><p class="sub" style="text-align:left">…</p></div>

    <div class="section-title"><h2>${t('purchasesTitle')}</h2><span>${s.purchases.length} ${s.purchases.length === 1 ? t('orderWord') : t('ordersWord')}</span></div>
    <div class="list">${purchases}</div>

    <div class="section-title"><h2>${t('accountSettings')}</h2></div>
    <div class="form-card" style="margin-top:0;max-width:none">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:6px">
        ${avatarHtml()}
        <div>
          <button class="btn" id="photoBtn" style="padding:9px 16px">${t('changePhoto')}</button>
          ${p.hasCustomAvatar ? `<button class="link-btn" id="photoRemove" style="display:block;margin-top:7px;color:#ff8fa3">${t('removePhoto')}</button>` : ''}
          <input type="file" id="photoInput" accept="image/jpeg,image/png,image/webp" style="display:none">
        </div>
      </div>
      <p class="sub" style="text-align:left;margin:0 0 4px">${t('photoHint')}</p>
      <p class="form-msg" id="photoMsg"></p>
      <div class="field" style="margin-top:0"><label for="pFirst">${t('firstName')}</label><input id="pFirst" value="${esc(p.firstName)}"></div>
      <div class="field"><label for="pLast">${t('lastName')}</label><input id="pLast" value="${esc(p.lastName)}"></div>
      <p class="form-msg" id="pMsg"></p>
      <button class="btn" id="pSave" style="width:100%">${t('saveProfile')}</button>
      <div class="field"><label>${t('emailAddress')}</label><input value="${acc ? esc(acc.email) : t('notLinkedYet')}" disabled></div>
      <p class="sub" style="text-align:left;margin:8px 0 0">${t('emailStatus')}: ${acc ? (acc.emailVerified ? t('verifiedWord') : t('notVerifiedWord')) + verifiedBadge : t('createAccountToLink')}</p>
      ${acc && !acc.emailVerified ? `<button class="btn" id="resendBtn" style="width:100%;margin-top:10px">${t('resendCodeBtn')}</button><p class="form-msg" id="rMsg"></p>` : ''}
      ${acc ? `<p class="sub" style="text-align:left;margin:8px 0 0">${t('changeEmailNote')}</p>` : ''}
    </div>
    ${acc ? `
    <div class="form-card" style="margin-top:14px;max-width:none">
      <div class="field" style="margin-top:0"><label for="cCur">${t('currentPassword')}</label><input id="cCur" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="cNew">${t('newPasswordLabel')}</label><input id="cNew" type="password" autocomplete="new-password"></div>
      <p class="form-msg" id="cMsg"></p>
      <button class="btn" id="cSave" style="width:100%">${t('changePasswordBtn')}</button>
    </div>` : `<button class="btn" id="toRegister" style="width:100%;margin-top:16px">${t('createAccountBtn')}</button>`}

    <div class="section-title"><h2>${t('preferences')}</h2></div>
    <div class="list">
      <div class="switch-row"><span>${t('themeWord')}<small>${t('themeSavedNote')}</small></span>
        <span class="seg" style="border:0;background:none;padding:0" id="themeSeg">
          ${[['auto', 'themeAuto'], ['dark', 'themeDark'], ['light', 'themeLight']].map(([m, k]) => `<button data-theme-mode="${m}" aria-pressed="${settings.theme === m}" style="padding:7px 10px">${t(k)}</button>`).join('')}
        </span></div>
      <div class="switch-row"><span>${t('notifLabel')}<small>${t('notifSub')}</small></span>
        <button class="switch" id="notifSwitch" role="switch" aria-checked="${st.notifications}" aria-label="Product update notifications"></button></div>
      <div class="switch-row"><span>${t('languageWord')}<small id="langNote">${t('interfaceLanguage')}</small></span>
        <span class="seg" style="border:0;background:none;padding:0" id="langSeg">
          ${Object.keys(I18N.meta).map((l) => `<button data-lang="${l}" aria-pressed="${st.language === l}" style="padding:7px 10px">${I18N.meta[l].name}</button>`).join('')}
        </span></div>
    </div>

    <div class="section-title"><h2>${t('securityTitle')}</h2></div>
    <div class="list">
      <div class="item"><span class="k">${t('telegramIdentity')}</span><span class="v">${esc(p.name)}${p.username ? ' (@' + esc(p.username) + ')' : ''}<br><small style="color:var(--muted)">ID ${p.telegramId} • ${t('connectedWord')}</small></span></div>
      ${sessionRows}
    </div>
    ${acc ? `<button class="btn" id="logoutAllBtn" style="width:100%;margin-top:12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('logoutAllBtn')}</button><p class="form-msg" id="sMsg"></p>` : ''}
    <div class="list" style="margin-top:14px">
      ${s.deletionRequest
        ? `<div class="item"><span class="k">${t('accountDeletion')}</span><span class="v" style="font-weight:500">${t('deletionPending', { d: esc(String(s.deletionRequest.createdAt).slice(0, 10)) })}</span></div>`
        : `<div class="item"><span class="k">${t('deleteMyAccount')}</span><span class="v"><button class="link-btn" id="delReqBtn" style="color:#ff8fa3">${t('requestDeletion')}</button></span></div>`}
    </div>
    <p class="form-msg" id="dMsg"></p>

    <div class="section-title"><h2>${t('supportTitle')}</h2></div>
    <div class="quick" style="margin-top:0">
      <button data-goto="help">${ICONS.help} ${t('helpCenter')}</button>
      <button id="contactBtn">${ICONS.info} ${t('contactSupport')}</button>
    </div>
    <div class="form-card" style="margin-top:14px;max-width:none">
      <div class="field" style="margin-top:0"><label for="repText">${t('reportLabel')}</label><input id="repText" placeholder="${t('reportPlaceholder')}"></div>
      <p class="form-msg" id="repMsg"></p>
      <button class="btn" id="repBtn" style="width:100%">${t('sendReport')}</button>
    </div>
    <button class="btn" id="logoutBtn" style="width:100%;margin-top:22px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('logOut')}</button>`;
  bindGoto($app);
  (async () => {
    const box = document.getElementById('usageBox');
    if (!box) return;
    const { ok, data } = await apiGet('/api/me/usage');
    if (!ok || state.view !== 'account') return;
    const q = data.usage.quota;
    box.innerHTML = `<div class="item"><span class="k">${t('usageTodayLine', { n: fmtNum(data.usage.today.requests) })}</span><span class="v"></span></div>`
      + (q.cap > 0
        ? `<div class="item"><span class="k">${t('usageQuotaLine', { used: fmtNum(q.used), cap: fmtNum(q.cap), left: fmtNum(q.remaining ?? 0) })}</span><span class="v"></span></div>`
        : `<div class="item"><span class="k">${t('usageUnlimited')}</span><span class="v"></span></div>`)
      + `<div class="item"><span class="k">${t('creditsLine', { n: fmtNum(data.credits?.balance ?? 0) })}</span><span class="v"></span></div>`;
  })();

  /* Secure Credential Vault card: metadata only — a saved secret is
   * never shown again; the server returns provider, label and a
   * last-4 hint. Disconnect deletes the encrypted record. */
  const VAULT_ICONS = { woocommerce: '🛒', meta: '📘', shopify: '🛍️', tiktok: '🎵', steadfast: '🚚', whatsapp: '💚' };
  const VAULT_SECRET_FIELDS = new Set(['consumerKey', 'consumerSecret', 'accessToken', 'refreshToken', 'apiKey', 'secretKey']);
  const renderVaultBox = async () => {
    const bizBtn = document.getElementById('bizBtn');
    if (bizBtn) bizBtn.onclick = () => showBusiness();
    const crmBtn = document.getElementById('crmBtn');
    if (crmBtn) crmBtn.onclick = () => showCustomers();
    // Meta OAuth connect (official flow): shown only in its real
    // state — a working button when the platform Meta app is
    // configured, an honest note when it is not.
    const oauthBox = document.getElementById('oauthBox');
    if (oauthBox) {
      apiGet('/api/meta/oauth/status').then((r) => {
        if (!document.getElementById('oauthBox')) return;
        if (r.ok && r.data.configured) {
          oauthBox.innerHTML = `<button class="btn" id="oauthBtn" style="width:100%">${t('oauthConnectBtn')}</button>`;
          document.getElementById('oauthBtn').onclick = async () => {
            const s = await apiSend('/api/meta/oauth/start-url', 'POST', {});
            if (s.ok && s.data.url) {
              if (window.Telegram?.WebApp?.openLink) window.Telegram.WebApp.openLink(s.data.url);
              else window.open(s.data.url, '_blank');
            }
          };
        } else {
          oauthBox.innerHTML = `<p class="sub" style="text-align:left">${t('oauthNotReady')}</p>`;
        }
      });
    }
    const box = document.getElementById('vaultBox');
    if (!box) return;
    const [st, lr] = await Promise.all([apiGet('/api/vault/status'), apiGet('/api/vault/credentials')]);
    if (state.view !== 'account' || !document.getElementById('vaultBox')) return;
    if (!st.ok) { box.innerHTML = `<p class="sub" style="text-align:left">${t('loadError')}</p>`; return; }
    const creds = lr.ok ? lr.data.credentials : [];
    const providers = st.data.providers || [];
    box.innerHTML = `
      ${creds.length ? `<div class="list">${creds.map((c) => `<div class="item"><span class="k">${VAULT_ICONS[c.provider] || '🔐'} ${esc(c.providerName)}${c.label ? ' — ' + esc(c.label) : ''}<br><small style="color:var(--muted)">${esc(c.secretHint)} · ${esc(String(c.createdAt).slice(0, 10))}</small>${c.provider === 'woocommerce' ? `<br><button class="link-btn" data-store-test="${c.id}">${t('storeTestBtn')}</button> · <button class="link-btn" data-store-open="${c.id}" data-store-label="${esc(c.label || c.providerName)}">${t('storeOpenBtn')}</button> <small data-store-test-msg="${c.id}" style="color:var(--muted)"></small>` : ''}${c.provider === 'meta' ? `<br><button class="link-btn" data-social-test="${c.id}">${t('storeTestBtn')}</button> · <button class="link-btn" data-social-open="${c.id}" data-social-label="${esc(c.label || c.providerName)}">${t('socialOpenBtn')}</button> · <button class="link-btn" data-inbox-open="1">${t('inboxBtn')}</button> <small data-social-test-msg="${c.id}" style="color:var(--muted)"></small>` : ''}${c.provider === 'shopify' ? `<br><button class="link-btn" data-shop-test="${c.id}">${t('storeTestBtn')}</button> · <button class="link-btn" data-shop-open="${c.id}" data-shop-label="${esc(c.label || c.providerName)}">${t('storeOpenBtn')}</button> <small data-shop-test-msg="${c.id}" style="color:var(--muted)"></small>` : ''}${c.provider === 'tiktok' ? `<br><button class="link-btn" data-tt-test="${c.id}">${t('storeTestBtn')}</button> · <button class="link-btn" data-tt-open="${c.id}" data-tt-label="${esc(c.label || c.providerName)}">${t('socialOpenBtn')}</button> <small data-tt-test-msg="${c.id}" style="color:var(--muted)"></small>` : ''}${c.provider === 'steadfast' ? `<br><button class="link-btn" data-sf-test="${c.id}">${t('storeTestBtn')}</button> · <button class="link-btn" data-sf-open="${c.id}" data-sf-label="${esc(c.label || c.providerName)}">${t('storeOpenBtn')}</button> <small data-sf-test-msg="${c.id}" style="color:var(--muted)"></small>` : ''}${c.provider === 'whatsapp' ? `<br><button class="link-btn" data-wa-test="${c.id}">${t('storeTestBtn')}</button> · <button class="link-btn" data-wa-open="${c.id}" data-wa-label="${esc(c.label || c.providerName)}">${t('storeOpenBtn')}</button> · <button class="link-btn" data-inbox-open="1">${t('inboxBtn')}</button> <small data-wa-test-msg="${c.id}" style="color:var(--muted)"></small>` : ''}</span><span class="v"><button class="link-btn" data-vault-del="${c.id}" style="color:#ff8fa3">${t('vaultDisconnect')}</button></span></div>`).join('')}</div>` : `<p class="sub" style="text-align:left">${t('vaultEmpty')}</p>`}
      ${st.data.configured ? `
      <div class="form-card" style="margin-top:12px;max-width:none">
        <div class="field" style="margin-top:0"><label>${t('vaultProvider')}</label>
          <select id="vaultProvider" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${providers.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
        <div class="field"><label>${t('vaultLabel')}</label><input id="vaultLabel" maxlength="80" placeholder="${t('vaultLabelPh')}"></div>
        <div id="vaultFields"></div>
        <div id="vaultGuide"></div>
        <p class="form-msg" id="vaultMsg"></p>
        <button class="btn" id="vaultSave" style="width:100%">${t('vaultConnect')}</button>
      </div>` : `<p class="sub" style="text-align:left;margin-top:10px">${t('vaultNotConfigured')}</p>`}`;
    box.querySelectorAll('[data-vault-del]').forEach((b) => b.addEventListener('click', () => {
      const id = Number(b.getAttribute('data-vault-del'));
      const c = creds.find((x) => x.id === id);
      openConfirm({ title: t('vaultDisconnect'), text: t('vaultDisconnectConfirm', { name: c ? c.providerName : '' }), okLabel: t('vaultDisconnect'), onOk: async () => { await apiSend('/api/vault/credentials/' + id, 'DELETE', {}); renderVaultBox(); } });
    }));
    box.querySelectorAll('[data-store-test]').forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.getAttribute('data-store-test'));
      const msg = box.querySelector(`[data-store-test-msg="${id}"]`);
      if (msg) msg.textContent = t('storeTesting');
      const r = await apiSend(`/api/stores/woocommerce/${id}/test`, 'POST', {});
      if (msg) msg.textContent = r.ok ? t('storeConnectedOk', { v: (r.data.connection && r.data.connection.wooVersion) || '' }) : (et(r.data.error) || t('storeLoadFailed'));
    }));
    box.querySelectorAll('[data-store-open]').forEach((b) => b.addEventListener('click', () => {
      showStore(Number(b.getAttribute('data-store-open')), b.getAttribute('data-store-label') || 'WooCommerce', 'products');
    }));
    box.querySelectorAll('[data-social-test]').forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.getAttribute('data-social-test'));
      const msg = box.querySelector(`[data-social-test-msg="${id}"]`);
      if (msg) msg.textContent = t('storeTesting');
      const r = await apiSend(`/api/stores/meta/${id}/test`, 'POST', {});
      if (msg) msg.textContent = r.ok ? t('socialConnectedOk') + (r.data.connection && r.data.connection.page ? ' — ' + r.data.connection.page.name : '') : (et(r.data.error) || t('storeLoadFailed'));
    }));
    box.querySelectorAll('[data-inbox-open]').forEach((b) => b.addEventListener('click', () => { showInbox(); }));
    box.querySelectorAll('[data-social-open]').forEach((b) => b.addEventListener('click', () => {
      showSocial(Number(b.getAttribute('data-social-open')), b.getAttribute('data-social-label') || 'Meta', 'page');
    }));
    box.querySelectorAll('[data-shop-test]').forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.getAttribute('data-shop-test'));
      const msg = box.querySelector(`[data-shop-test-msg="${id}"]`);
      if (msg) msg.textContent = t('storeTesting');
      const r = await apiSend(`/api/stores/shopify/${id}/test`, 'POST', {});
      if (msg) msg.textContent = r.ok ? t('socialConnectedOk') + (r.data.shop ? ' — ' + r.data.shop.name : '') : (et(r.data.error) || t('storeLoadFailed'));
    }));
    box.querySelectorAll('[data-shop-open]').forEach((b) => b.addEventListener('click', () => {
      showShopify(Number(b.getAttribute('data-shop-open')), b.getAttribute('data-shop-label') || 'Shopify', 'products');
    }));
    box.querySelectorAll('[data-tt-test]').forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.getAttribute('data-tt-test'));
      const msg = box.querySelector(`[data-tt-test-msg="${id}"]`);
      if (msg) msg.textContent = t('storeTesting');
      const r = await apiSend(`/api/stores/tiktok/${id}/test`, 'POST', {});
      if (msg) msg.textContent = r.ok ? t('socialConnectedOk') + (r.data.profile ? ' — ' + r.data.profile.displayName : '') : (et(r.data.error) || t('storeLoadFailed'));
    }));
    box.querySelectorAll('[data-tt-open]').forEach((b) => b.addEventListener('click', () => {
      showTikTok(Number(b.getAttribute('data-tt-open')), b.getAttribute('data-tt-label') || 'TikTok');
    }));
    box.querySelectorAll('[data-sf-test]').forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.getAttribute('data-sf-test'));
      const msg = box.querySelector(`[data-sf-test-msg="${id}"]`);
      if (msg) msg.textContent = t('storeTesting');
      const r = await apiSend(`/api/courier/steadfast/${id}/test`, 'POST', {});
      if (msg) msg.textContent = r.ok ? `${t('courierBalance')}: ${r.data.balance.balance} ${r.data.balance.currency}` : (et(r.data.error) || t('storeLoadFailed'));
    }));
    box.querySelectorAll('[data-sf-open]').forEach((b) => b.addEventListener('click', () => {
      showCourier(Number(b.getAttribute('data-sf-open')), b.getAttribute('data-sf-label') || 'Steadfast');
    }));
    box.querySelectorAll('[data-wa-test]').forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.getAttribute('data-wa-test'));
      const msg = box.querySelector(`[data-wa-test-msg="${id}"]`);
      if (msg) msg.textContent = t('storeTesting');
      const r = await apiSend(`/api/whatsapp/${id}/test`, 'POST', {});
      if (msg) msg.textContent = r.ok ? `${t('socialConnectedOk')} — ${esc(r.data.connection.verifiedName || '')} ${esc(r.data.connection.displayPhone || '')}` : (et(r.data.error) || t('storeLoadFailed'));
    }));
    box.querySelectorAll('[data-wa-open]').forEach((b) => b.addEventListener('click', () => {
      showWhatsApp(Number(b.getAttribute('data-wa-open')), b.getAttribute('data-wa-label') || 'WhatsApp');
    }));
    const provSel = document.getElementById('vaultProvider');
    if (provSel) {
      const paintFields = () => {
        const p = providers.find((x) => x.id === provSel.value);
        const wrap = document.getElementById('vaultFields');
        if (!p || !wrap) return;
        wrap.innerHTML = p.fields.map((f) => `<div class="field"><label>${t('vaultF_' + f.key)}</label><input id="vaultF_${f.key}" type="${VAULT_SECRET_FIELDS.has(f.key) ? 'password' : 'text'}" autocomplete="off"></div>`).join('');
        // Per-provider "how to get these credentials" guide — quiet
        // muted lines under the fields, follows the selected provider.
        const guide = document.getElementById('vaultGuide');
        if (guide) {
          const steps = String(t('vaultGuide_' + p.id) || '').split('\n').map((s) => s.trim()).filter(Boolean);
          guide.innerHTML = steps.length ? `<div style="margin-top:10px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:var(--surface)"><p style="margin:0 0 6px;font-size:12.5px;font-weight:600;color:var(--muted)">${t('vaultGuideTitle')}</p>${steps.map((s) => `<p style="margin:0 0 4px;font-size:12.5px;line-height:1.5;color:var(--muted)">${esc(s)}</p>`).join('')}</div>` : '';
        }
      };
      provSel.onchange = paintFields;
      // Arriving from Flow → Integrations → "Manage connections":
      // preselect THAT card's provider and bring the form into view,
      // instead of landing at the top of My Account with the default
      // provider (audit finding, 2026-12-07).
      const focusProvider = state.vaultFocusProvider || '';
      state.vaultFocusProvider = '';
      if (focusProvider && providers.some((x) => x.id === focusProvider)) provSel.value = focusProvider;
      paintFields();
      if (focusProvider) setTimeout(() => { const vb = document.getElementById('vaultBox'); if (vb) vb.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
      document.getElementById('vaultSave').onclick = async () => {
        const msg = document.getElementById('vaultMsg');
        const p = providers.find((x) => x.id === provSel.value);
        const missingReq = p.fields.find((f) => f.required && !((document.getElementById('vaultF_' + f.key)?.value || '').trim()));
        if (missingReq) { formMsg(msg, t('vaultMissingField', { field: t('vaultF_' + missingReq.key) })); return; }
        const fields = {};
        p.fields.forEach((f) => { const el = document.getElementById('vaultF_' + f.key); const v = el ? el.value.trim() : ''; if (v) fields[f.key] = v; });
        const r = await apiSend('/api/vault/credentials', 'POST', { provider: p.id, label: document.getElementById('vaultLabel').value.trim(), fields });
        if (!r.ok) { formMsg(msg, et(r.data.error) || t('loadError')); return; }
        haptic('success');
        renderVaultBox();
      };
    }
  };
  renderVaultBox();

  const saveSettingsMsg = async (body) => { await apiSend('/api/me/settings', 'PUT', body); };
  const refCopy = document.getElementById('refCopy');
  if (refCopy) refCopy.onclick = async () => {
    const msg = document.getElementById('refMsg');
    const link = document.getElementById('refLink').value;
    try { await navigator.clipboard.writeText(link); formMsg(msg, t('linkCopied'), true); }
    catch { document.getElementById('refLink').select(); formMsg(msg, t('linkSelected'), true); }
    haptic('success');
  };
  const photoInput = document.getElementById('photoInput');
  document.getElementById('photoBtn').onclick = () => photoInput.click();
  photoInput.onchange = async () => {
    const msg = document.getElementById('photoMsg');
    const file = photoInput.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return formMsg(msg, t('photoTooLarge'));
    const fd = new FormData();
    fd.append('avatar', file);
    if (tg) fd.append('initData', tg.initData);
    const headers = {};
    if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
    formMsg(msg, t('uploading'), true);
    try {
      const r = await fetch('/api/me/avatar', { method: 'POST', headers, body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return formMsg(msg, et(d.error) || t('uploadFailed'));
      state.avatarUrl = d.avatarUrl;
      formMsg(msg, t('photoUpdated'), true); haptic('success');
      setTimeout(accountView, 700);
    } catch { formMsg(msg, t('uploadFailedConn')); }
  };
  const photoRemove = document.getElementById('photoRemove');
  if (photoRemove) photoRemove.onclick = async () => {
    const msg = document.getElementById('photoMsg');
    const { ok, data } = await apiSend('/api/me/avatar', 'DELETE', {});
    if (!ok) return formMsg(msg, et(data.error) || t('couldNotRemovePhoto'));
    state.avatarUrl = null;
    formMsg(msg, t('photoRemoved'), true);
    setTimeout(accountView, 700);
  };
  document.getElementById('pSave').onclick = async () => {
    const msg = document.getElementById('pMsg');
    const { ok, data } = await apiSend('/api/auth/profile', 'PUT', { firstName: document.getElementById('pFirst').value, lastName: document.getElementById('pLast').value });
    if (!ok) return formMsg(msg, et(data.error) || t('couldNotSaveProfile'));
    if (data.user) state.user = data.user;
    formMsg(msg, t('profileSaved'), true); haptic('success');
  };
  const resendBtn = document.getElementById('resendBtn');
  if (resendBtn) resendBtn.onclick = async () => {
    const msg = document.getElementById('rMsg');
    const { ok, data } = await apiPost('/api/auth/resend', { initData: tg ? tg.initData : '' });
    formMsg(msg, ok ? (data.emailSent ? t('freshCodeSent') : t('resendFailShort')) : (et(data.error) || t('couldNotResend')), ok && data.emailSent);
    if (ok && data.emailSent) verifyView(acc.email, t('enterFreshCode'));
  };
  const cSave = document.getElementById('cSave');
  if (cSave) cSave.onclick = async () => {
    const msg = document.getElementById('cMsg');
    const { ok, data } = await apiPost('/api/auth/change-password', { initData: tg ? tg.initData : '', currentPassword: document.getElementById('cCur').value, newPassword: document.getElementById('cNew').value });
    if (!ok) return formMsg(msg, et(data.error) || t('couldNotChangePw'));
    localStorage.removeItem('onno-session'); state.sessionToken = null;
    formMsg(msg, t('passwordChanged'), true); haptic('success');
  };
  const toRegister = document.getElementById('toRegister');
  if (toRegister) toRegister.onclick = () => registerView();
  document.querySelectorAll('#themeSeg [data-theme-mode]').forEach((b) => b.onclick = async () => {
    settings.theme = b.dataset.themeMode; saveSettings(); applyTheme();
    document.querySelectorAll('#themeSeg [data-theme-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    saveSettingsMsg({ theme: settings.theme }); haptic();
  });
  document.getElementById('notifSwitch').onclick = async (e) => {
    const el = e.currentTarget; const next = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(next)); saveSettingsMsg({ notifications: next }); haptic();
  };
  document.querySelectorAll('#langSeg [data-lang]').forEach((b) => b.onclick = () => { haptic('select'); setLang(b.dataset.lang, true); });
  const logoutAllBtn = document.getElementById('logoutAllBtn');
  if (logoutAllBtn) logoutAllBtn.onclick = async () => {
    const msg = document.getElementById('sMsg');
    const { ok, data } = await apiSend('/api/me/logout-all', 'POST', {});
    if (!ok) return formMsg(msg, et(data.error) || t('couldNotLogoutSessions'));
    if (state.sessionToken) { localStorage.removeItem('onno-session'); state.sessionToken = null; }
    formMsg(msg, t('signedOutSessions', { n: data.sessionsRemoved }), true);
    setTimeout(accountView, 900);
  };
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) logoutBtn.onclick = async () => {
    if (state.sessionToken) {
      await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + state.sessionToken } }).catch(() => {});
      localStorage.removeItem('onno-session'); state.sessionToken = null;
      state.account = null; state.user = null; state.avatarUrl = null;
      loginView(t('loggedOut'));
    } else {
      // Telegram identity signs back in automatically on the next open (by
      // design) — this signs out of the app screens for this session.
      state.account = null; state.user = null; state.avatarUrl = null;
      loginView(t('loggedOutTelegram'));
    }
    haptic();
  };
  const delBtn = document.getElementById('delReqBtn');
  if (delBtn) delBtn.onclick = async () => {
    const msg = document.getElementById('dMsg');
    if (delBtn.dataset.armed !== '1') { delBtn.dataset.armed = '1'; delBtn.textContent = t('tapAgain'); formMsg(msg, t('deletionExplain')); return; }
    const { ok, data } = await apiSend('/api/me/delete-request', 'POST', {});
    if (!ok) return formMsg(msg, et(data.error) || t('couldNotDeleteReq'));
    formMsg(msg, t('deletionSent'), true);
    setTimeout(accountView, 900);
  };
  document.getElementById('contactBtn').onclick = () => {
    const url = 'https://t.me/OnnoAI_bot';
    if (tg && tg.openTelegramLink) tg.openTelegramLink(url); else window.open(url, '_blank');
  };
  document.getElementById('repBtn').onclick = async () => {
    const msg = document.getElementById('repMsg');
    const text = document.getElementById('repText').value;
    const { ok, data } = await apiSend('/api/me/report', 'POST', { message: text });
    if (!ok) return formMsg(msg, et(data.error) || t('couldNotReport'));
    document.getElementById('repText').value = '';
    formMsg(msg, t('reportSent'), true); haptic('success');
  };
}

function settingsView() {
  const th = settings.theme;
  const seg = (v, label) => `<button data-theme="${v}" aria-pressed="${th === v}">${label}</button>`;
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>${t('settingsTitle')}</h2></div>
    <p style="color:var(--muted);font-size:13px;margin:0 2px 8px">${t('appearance')}</p>
    <div class="seg" role="group" aria-label="Theme">${seg('auto', t('themeAuto'))}${seg('dark', t('themeDark'))}${seg('light', t('themeLight'))}</div>
    <p style="color:var(--muted);font-size:13px;margin:18px 2px 8px">${t('languageWord')}</p>
    <div class="seg" role="group" aria-label="Language" id="setLangSeg">${Object.keys(I18N.meta).map((l) => `<button data-lang="${l}" aria-pressed="${LANG === l}">${I18N.meta[l].name}</button>`).join('')}</div>
    <p style="color:var(--muted);font-size:13px;margin:18px 2px 8px">${t('respLangLabel')}</p>
    <div class="seg" role="group" aria-label="AI reply language" id="respLangSeg">${[['auto', t('respLangAuto')], ['bn', I18N.meta.bn.name], ['en', I18N.meta.en.name]].map(([v, label]) => `<button data-resp="${v}" aria-pressed="${(state.responseLanguage || 'auto') === v}">${label}</button>`).join('')}</div>
    <p style="color:var(--muted);font-size:12px;margin:6px 2px 0">${t('respLangSub')}</p>
    <p style="color:var(--muted);font-size:13px;margin:18px 2px 8px">${t('experience')}</p>
    <div class="list">
      <div class="switch-row"><span>${t('haptics')}<small>${t('hapticsSub')}</small></span>
        <button class="switch" id="swHaptics" role="switch" aria-checked="${settings.haptics}" aria-label="Haptic feedback"></button></div>
      <div class="switch-row"><span>${t('reduceMotion')}<small>${t('reduceMotionSub')}</small></span>
        <button class="switch" id="swMotion" role="switch" aria-checked="${settings.reduceMotion}" aria-label="Reduce animations"></button></div>
    </div>
    <p style="color:var(--muted);font-size:13px;margin:18px 2px 8px">${t('supportWord')}</p>
    <div class="quick" style="margin-top:0">
      <button data-goto="help">${ICONS.help} ${t('helpFaq')}</button>
      <button data-goto="about">${ICONS.info} ${t('aboutOnno')}</button>
    </div>
    <p style="text-align:center;color:var(--muted);font-size:12px;margin-top:22px">Onno AI • ${t('versionWord')} ${esc(state.config.appVersion || '')} • ${t('versionFoundation')}</p>`;
  $app.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => { settings.theme = b.dataset.theme; saveSettings(); applyTheme(); settingsView(); haptic('select'); }));
  $app.querySelectorAll('#setLangSeg [data-lang]').forEach((b) => b.addEventListener('click', () => { haptic('select'); setLang(b.dataset.lang, !!state.user); }));
  $app.querySelectorAll('#respLangSeg [data-resp]').forEach((b) => b.addEventListener('click', async () => {
    haptic('select');
    state.responseLanguage = b.dataset.resp;
    $app.querySelectorAll('#respLangSeg [data-resp]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    if (state.user || state.sessionToken) { try { await apiSend('/api/me/settings', 'PUT', { responseLanguage: state.responseLanguage }); } catch {} }
  }));
  if (state.user || state.sessionToken) {
    apiGet('/api/me/summary').then(({ ok, data }) => {
      if (ok && data.settings && state.view === 'settings') {
        state.responseLanguage = data.settings.responseLanguage || 'auto';
        document.querySelectorAll('#respLangSeg [data-resp]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.resp === state.responseLanguage)));
      }
    }).catch(() => {});
  }
  const bindSwitch = (id, key) => { const el = document.getElementById(id); el.addEventListener('click', () => { settings[key] = !settings[key]; saveSettings(); el.setAttribute('aria-checked', settings[key]); applyTheme(); haptic('select'); }); };
  bindSwitch('swHaptics', 'haptics'); bindSwitch('swMotion', 'reduceMotion');
  bindGoto($app);
}
function helpView() {
  const faq = I18N[LANG].faq || I18N.en.faq;
  $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>${t('helpTitle')}</h2></div>` +
    faq.map(([q, a]) => `<details class="faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');
}
function aboutView() {
  $app.innerHTML = `
    <div class="detail-hero"><span class="tile" style="background:var(--grad)">${ICONS.info}</span>
      <h1>${t('aboutTitle')}</h1>
      <p>${t('aboutText')}</p></div>
    <div class="section-title"><h2>${t('whatIsComing')}</h2></div>
    <ul class="feat">${state.config.sections.map((s) => `<li>${ICONS.check}<span><b>${esc(s.title)}</b> — ${esc(secL(s).tagline)}</span></li>`).join('')}</ul>
    <p style="text-align:center;color:var(--muted);font-size:12px;margin-top:16px">${t('versionWord')} ${esc(state.config.appVersion || '')} • ${t('foundationRelease')}</p>`;
}
function detailView(id) {
  navRegister('section:' + id, () => detailView(id));
  const s = state.config.sections.find((x) => x.id === id);
  if (!s) return navigate(state.prevView);
  $app.innerHTML = `
    <div class="detail-hero"><span class="tile ${TILE[s.id]}">${ICONS[s.id]}</span>
      <h1>${esc(s.title)}</h1><span class="badge">${s.status === 'live' ? t('badgeLive') : t('comingSoon')}</span>
      <p>${esc(secL(s).description)}</p></div>
    <div class="section-title"><h2>${t('whatItWillInclude')}</h2></div>
    <ul class="feat">${secL(s).features.map((f) => `<li>${ICONS.check}<span>${esc(f)}</span></li>`).join('')}</ul>
    <button class="btn" id="backBtn" style="width:100%">${t('back')}</button>`;
  document.getElementById('backBtn').onclick = () => { haptic(); navigate(state.prevView); };
}
function bindGoto(root) {
  root.querySelectorAll('[data-goto]').forEach((el) => el.addEventListener('click', () => { haptic(); state.prevView = state.view; navigate(el.dataset.goto); }));
}

/* ---------- navigation ---------- */
/* ================= Phase 4 views: Knowledge Base / Memory / Research ============ */
async function kbView() {
  navRegister('kb', () => kbView());
  $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>📚 ${t('kbTitle')}</h2></div><p class="muted">${t('thinking')}</p>`;
  const [docs, files] = await Promise.all([apiGet('/api/kb/documents'), apiGet('/api/files')]);
  const kbDocs = docs.ok ? docs.data.documents : [];
  const inKb = new Set(kbDocs.map((d) => d.fileId));
  const addable = files.ok ? files.data.files.filter((f) => f.kind === 'document' && f.hasText && !inKb.has(f.id)) : [];
  state.kbHits = state.kbHits || null;
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>📚 ${t('kbTitle')}</h2><span>${kbDocs.length}</span></div>
    <p class="muted" style="margin:0 2px 12px">${t('kbIntro')}</p>
    ${kbDocs.length ? kbDocs.map((d) => `<div class="row-card" style="cursor:default"><span class="tile t-books">📄</span><span><h3>${esc(d.title)}</h3><p>${d.chunks} ${t('kbChunks')}</p></span><button class="btn" data-kb-del="${d.id}" style="margin:0 0 0 auto;padding:8px 14px;background:#b91c1c">${t('removeBtn')}</button></div>`).join('') : emptyState(t('kbEmptyTitle'), t('kbEmptyText'))}
    <div class="section-title"><h2>${t('kbAddTitle')}</h2></div>
    ${addable.length ? addable.map((f) => `<button class="row-card" data-kb-add="${f.id}"><span class="tile t-books">📄</span><span><h3>${esc(f.name)}</h3><p>${t('kbAdd')}</p></span></button>`).join('') : `<p class="muted" style="margin:0 2px">${t('kbNoFiles')}</p>`}
    <input id="kbFileInput" type="file" accept=".pdf,.txt,.md,.csv,.json" hidden>
    <button class="btn" id="kbUpload" style="width:100%;margin-top:10px">${t('kbUploadBtn')}</button>
    <div class="section-title"><h2>${t('kbSearchTitle')}</h2></div>
    <div class="chat-bar"><input id="kbQuery" type="text" placeholder="${t('kbSearchPlaceholder')}"><button class="btn" id="kbSearchBtn" style="padding:12px 18px">${t('searchBtn')}</button></div>
    <div id="kbResults">${state.kbHits ? state.kbHits.map((h) => `<div class="card" style="margin-top:10px"><h4 style="margin:0 0 4px">${esc(h.title)} · ${t('kbPart')} ${h.chunkIndex + 1}</h4><p style="margin:0;white-space:pre-wrap">${esc(h.text.slice(0, 400))}</p></div>`).join('') : ''}</div>`;
  $app.querySelectorAll('[data-kb-del]').forEach((b) => b.onclick = async () => { await apiSend('/api/kb/documents/' + b.dataset.kbDel, 'DELETE', {}); kbView(); });
  $app.querySelectorAll('[data-kb-add]').forEach((b) => b.onclick = async () => { const r = await apiSend('/api/kb/documents', 'POST', { fileId: Number(b.dataset.kbAdd) }); if (!r.ok) alert(et(r.data.error) || t('loadError')); kbView(); });
  const kbInput = document.getElementById('kbFileInput');
  document.getElementById('kbUpload').onclick = () => kbInput.click();
  kbInput.onchange = async () => {
    const f = kbInput.files && kbInput.files[0]; if (!f) return;
    try {
      const fd = new FormData(); fd.append('file', f); if (tg) fd.append('initData', tg.initData);
      const headers = {}; if (tg) headers['x-init-data'] = tg.initData; if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
      const r = await fetch('/api/files', { method: 'POST', headers, body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'upload failed');
      const add = await apiSend('/api/kb/documents', 'POST', { fileId: d.file.id });
      if (!add.ok) alert(et(add.data.error) || t('loadError'));
    } catch (e) { alert(t('attachFailed')); }
    kbView();
  };
  document.getElementById('kbSearchBtn').onclick = async () => {
    const q = document.getElementById('kbQuery').value.trim(); if (!q) return;
    const r = await apiSend('/api/kb/search', 'POST', { query: q });
    state.kbHits = r.ok ? r.data.hits : [];
    kbView();
  };
}

async function memoryView() {
  navRegister('memory', () => memoryView());
  $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>🧠 ${t('memoryTitle')}</h2></div><p class="muted">${t('thinking')}</p>`;
  const [mem, sum] = await Promise.all([apiGet('/api/memories'), apiGet('/api/me/summary')]);
  const memories = mem.ok ? mem.data.memories : [];
  const enabled = sum.ok ? !!sum.data.settings.memoryEnabled : true;
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>🧠 ${t('memoryTitle')}</h2><span>${memories.length}</span></div>
    <p class="muted" style="margin:0 2px 12px">${t('memoryIntro')}</p>
    <div class="row-card" style="cursor:default"><span><h3>${t('memoryToggle')}</h3><p>${enabled ? t('onWord') : t('offWord')}</p></span><button class="btn" id="memToggle" style="margin:0 0 0 auto;padding:8px 16px">${enabled ? t('turnOff') : t('turnOn')}</button></div>
    ${memories.length ? memories.map((m) => `<div class="row-card" style="cursor:default"><span><h3 style="font-weight:500">${esc(m.content)}</h3><p>${esc(String(m.created_at).slice(0, 10))}</p></span><button class="btn" data-mem-del="${m.id}" style="margin:0 0 0 auto;padding:8px 14px;background:#b91c1c">${t('removeBtn')}</button></div>`).join('') : emptyState(t('memoryEmptyTitle'), t('memoryEmptyText'))}
    <div class="section-title"><h2>${t('memoryAddTitle')}</h2></div>
    <div class="chat-bar"><input id="memInput" type="text" maxlength="500" placeholder="${t('memoryPlaceholder')}"><button class="btn" id="memAdd" style="padding:12px 18px">${t('saveBtn')}</button></div>
    <p class="form-msg" id="memMsg"></p>`;
  document.getElementById('memToggle').onclick = async () => { await apiSend('/api/me/settings', 'PUT', { memoryEnabled: !enabled }); memoryView(); };
  $app.querySelectorAll('[data-mem-del]').forEach((b) => b.onclick = async () => { await apiSend('/api/memories/' + b.dataset.memDel, 'DELETE', {}); memoryView(); });
  document.getElementById('memAdd').onclick = async () => {
    const v = document.getElementById('memInput').value.trim(); if (!v) return;
    const r = await apiSend('/api/memories', 'POST', { content: v });
    if (!r.ok) { const m = document.getElementById('memMsg'); m.textContent = et(r.data.error) || t('loadError'); m.className = 'form-msg err'; return; }
    memoryView();
  };
}

async function researchView() {
  navRegister('research', () => researchView());
  const [jobs, st] = await Promise.all([apiGet('/api/research'), apiGet('/api/search/status')]);
  const list = jobs.ok ? jobs.data.jobs : [];
  const webReady = st.ok && st.data.configured;
  state.researchMode = state.researchMode || 'kb';
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>🔬 ${t('researchTitle')}</h2></div>
    <p class="muted" style="margin:0 2px 12px">${t('researchIntro')}</p>
    <div style="display:flex;gap:8px;margin-bottom:10px">
      <button class="chip" id="rsModeKb" style="cursor:pointer;${state.researchMode === 'kb' ? 'background:var(--accent);color:#fff' : ''}">📚 ${t('researchKbMode')}</button>
      <button class="chip" id="rsModeWeb" style="cursor:pointer;${state.researchMode === 'web' ? 'background:var(--accent);color:#fff' : ''}">🌐 ${t('researchWebMode')}</button>
    </div>
    ${state.researchMode === 'web' && !webReady ? `<p class="form-msg err" style="margin:0 2px 10px">${t('researchWebSoon')}</p>` : ''}
    ${state.researchMode === 'web' ? `
    <div class="card" style="margin-bottom:12px">
      <h4 style="margin:0 0 6px">🧰 ${t('webToolsTitle')}</h4>
      <p class="muted" style="margin:0 0 8px;font-size:12.5px">${t('webToolsHint')}</p>
      <input id="wtUrl" type="url" placeholder="${t('urlPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);font-size:14px;outline:none">
      <div style="display:flex;gap:7px;margin-top:8px;flex-wrap:wrap">
        <button class="chip" id="wtExtract" style="cursor:pointer">📄 ${t('extractBtn')}</button>
        <button class="chip" id="wtMap" style="cursor:pointer">🗺️ ${t('mapBtn')}</button>
        <button class="chip" id="wtCrawl" style="cursor:pointer">🕷️ ${t('crawlBtn')}</button>
      </div>
      <p class="form-msg" id="wtMsg"></p>
      <div id="wtResult" style="font-size:13.5px"></div>
    </div>` : ''}
    <div class="field"><label>${t('researchQuestion')}</label><input id="rsQuestion" type="text" maxlength="500" placeholder="${t('researchPlaceholder')}"></div>
    <button class="btn" id="rsGo" style="width:100%">${t('researchGo')}</button>
    <p class="form-msg" id="rsMsg"></p>
    <div class="section-title"><h2>${t('researchHistory')}</h2></div>
    ${list.length ? list.map((j) => `<div class="card" style="margin-top:10px">
      <h4 style="margin:0 0 4px">${esc(j.question)}</h4>
      <p class="muted" style="margin:0 0 6px">${j.mode === 'web' ? '🌐' : '📚'} · ${j.status === 'done' ? '✅' : j.status === 'error' ? '❌' : '⏳'} ${esc(String(j.createdAt).slice(0, 16).replace('T', ' '))}</p>
      ${j.status === 'error' ? `<p class="form-msg err" style="margin:0">${esc(j.error || '')}</p>` : ''}
      ${j.status === 'done' && j.report ? `<div style="white-space:pre-wrap">${esc(j.report)}</div>${j.sources && j.sources.length ? `<p class="muted" style="margin:8px 0 0">${t('sourcesLabel')}: ${j.sources.map((x, i) => `[${i + 1}] ${esc(x.title)}`).join(' · ')}</p>` : ''}` : ''}
      ${(j.status === 'queued' || j.status === 'running') ? `<p class="muted" style="margin:0">${t('researchRunning')}</p>` : ''}
    </div>`).join('') : emptyState(t('researchEmptyTitle'), t('researchEmptyText'))}`;
  const wtRun = async (kind) => {
    const url = (document.getElementById('wtUrl') || {}).value || '';
    const msg = document.getElementById('wtMsg');
    const box = document.getElementById('wtResult');
    if (!/^https?:\/\//i.test(url.trim())) { if (msg) formMsg(msg, t('urlPh')); return; }
    if (msg) msg.textContent = '…';
    const r = await apiSend('/api/web/' + kind, 'POST', kind === 'extract' ? { urls: [url.trim()] } : { url: url.trim() });
    if (!r.ok) { if (msg) formMsg(msg, (r.data && r.data.error) || t('wentWrong')); return; }
    if (msg) msg.textContent = '';
    if (!box) return;
    if (kind === 'extract') {
      const p = (r.data.pages || [])[0];
      box.innerHTML = p ? (window.ONNO_MD ? window.ONNO_MD.render(p.content.slice(0, 12000)).html : esc(p.content.slice(0, 12000))) : esc(t('wentWrong'));
    } else if (kind === 'map') {
      box.innerHTML = (r.data.urls || []).map((u) => `<p style="margin:0 0 4px"><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a></p>`).join('') || esc(t('wentWrong'));
    } else {
      box.innerHTML = (r.data.pages || []).map((p) => `<h4 style="margin:10px 0 4px">${esc(p.url)}</h4>` + (window.ONNO_MD ? window.ONNO_MD.render(p.content.slice(0, 4000)).html : esc(p.content.slice(0, 4000)))).join('') || esc(t('wentWrong'));
    }
  };
  const wx = document.getElementById('wtExtract'); if (wx) wx.onclick = () => wtRun('extract');
  const wm = document.getElementById('wtMap'); if (wm) wm.onclick = () => wtRun('map');
  const wc = document.getElementById('wtCrawl'); if (wc) wc.onclick = () => wtRun('crawl');
  document.getElementById('rsModeKb').onclick = () => { state.researchMode = 'kb'; researchView(); };
  document.getElementById('rsModeWeb').onclick = () => { state.researchMode = 'web'; researchView(); };
  document.getElementById('rsGo').onclick = async () => {
    const q = document.getElementById('rsQuestion').value.trim();
    const msg = document.getElementById('rsMsg');
    if (q.length < 3) return;
    const r = await apiSend('/api/research', 'POST', { question: q, mode: state.researchMode });
    if (!r.ok) { msg.textContent = et(r.data.error) || t('loadError'); msg.className = 'form-msg err'; return; }
    researchView();
  };
  if (list.some((j) => j.status === 'queued' || j.status === 'running')) {
    clearTimeout(state.researchTimer);
    state.researchTimer = setTimeout(() => { if (state.view === 'research') researchView(); }, 4000);
  }
}

/* ================= Phase 5 views: Onno Code workspace ================= */
async function codeView() {
  navRegister('code', () => codeView());
  const r = await apiGet('/api/code/projects');
  const projects = r.ok ? r.data.projects : [];
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>💻 ${t('codeTitle')}</h2><span>${projects.length}</span></div>
    <p class="muted" style="margin:0 2px 12px">${t('codeIntro')}</p>
    ${projects.length ? projects.map((pr) => `<button class="row-card" data-project="${pr.id}"><span class="tile t-flow">📁</span><span><h3>${esc(pr.name)}</h3><p>${esc(String(pr.updated_at).slice(0, 10))}</p></span></button>`).join('') : emptyState(t('codeEmptyTitle'), t('codeEmptyText'))}
    <div class="section-title"><h2>${t('codeNewTitle')}</h2></div>
    <div class="chat-bar"><input id="codeName" type="text" maxlength="80" placeholder="${t('codeNamePlaceholder')}"><button class="btn" id="codeCreate" style="padding:12px 18px">${t('createBtn')}</button></div>
    <p class="form-msg" id="codeMsg"></p>`;
  $app.querySelectorAll('[data-project]').forEach((b) => b.onclick = () => { state.codeProjectId = Number(b.dataset.project); navigate('codeEditor'); });
  document.getElementById('codeCreate').onclick = async () => {
    const name = document.getElementById('codeName').value.trim();
    const msg = document.getElementById('codeMsg');
    if (!name) return;
    const res = await apiSend('/api/code/projects', 'POST', { name });
    if (!res.ok) { msg.textContent = et(res.data.error) || t('loadError'); msg.className = 'form-msg err'; return; }
    state.codeProjectId = res.data.project.id;
    navigate('codeEditor');
  };
}

async function codeEditorView() {
  const pid = state.codeProjectId;
  if (!pid) { navigate('code'); return; }
  const r = await apiGet('/api/code/projects/' + pid + '/files');
  if (!r.ok) return gatedFail(t('loadError'));
  const project = r.data.project;
  const files = r.data.files;
  if (!state.codePath || !files.some((f) => f.path === state.codePath)) state.codePath = files.length ? files[0].path : null;
  const current = files.find((f) => f.path === state.codePath) || null;
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>📁 ${esc(project.name)}</h2></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
      ${files.map((f) => `<button class="chip" data-open-file="${esc(f.path)}" style="cursor:pointer;${f.path === state.codePath ? 'background:var(--accent);color:#fff' : ''}">${esc(f.path)}</button>`).join('')}
    </div>
    <div class="chat-bar" style="margin-bottom:10px"><input id="newFilePath" type="text" placeholder="${t('codeFilePlaceholder')}"><button class="btn" id="addFileBtn" style="padding:12px 16px">${t('addBtn')}</button></div>
    ${current ? `
      <textarea id="codeEditor" rows="14" style="width:100%;box-sizing:border-box;font-family:monospace;font-size:13px;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:12px;padding:12px">${esc(current.content)}</textarea>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn" id="saveFileBtn">${t('saveBtn')}</button>
        <button class="btn" id="checkBtn" style="background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('codeCheckBtn')}</button>
        <button class="btn" id="runBtn" style="background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('codeRunBtn')}</button>
        <button class="btn" id="delFileBtn" style="background:#b91c1c">${t('removeBtn')}</button>
      </div>
      <p class="form-msg" id="fileMsg"></p>
      <div id="checkResults"></div>
      <div class="section-title"><h2>🤖 ${t('codeAssistTitle')}</h2></div>
      <div class="field"><input id="assistInput" type="text" maxlength="2000" placeholder="${t('codeAssistPlaceholder')}"></div>
      <button class="btn" id="assistBtn" style="width:100%">${t('codeAssistBtn')}</button>
      <div id="assistResult"></div>`
    : `<p class="muted">${t('codeNoFile')}</p>`}
    <button class="btn" id="delProjectBtn" style="width:100%;margin-top:18px;background:#b91c1c">${t('codeDeleteProject')}</button>`;
  $app.querySelectorAll('[data-open-file]').forEach((b) => b.onclick = () => { state.codePath = b.dataset.openFile; codeEditorView(); });
  document.getElementById('addFileBtn').onclick = async () => {
    const path = document.getElementById('newFilePath').value.trim();
    if (!path) return;
    const res = await apiSend('/api/code/projects/' + pid + '/files', 'PUT', { path, content: '' });
    if (res.ok) { state.codePath = path; codeEditorView(); }
  };
  document.getElementById('delProjectBtn').onclick = async () => {
    await apiSend('/api/code/projects/' + pid, 'DELETE', {});
    state.codeProjectId = null; state.codePath = null;
    navigate('code');
  };
  if (!current) return;
  const msg = (text, ok) => { const m = document.getElementById('fileMsg'); m.textContent = text; m.className = 'form-msg' + (ok ? ' ok' : ' err'); };
  document.getElementById('saveFileBtn').onclick = async () => {
    const content = document.getElementById('codeEditor').value;
    const res = await apiSend('/api/code/projects/' + pid + '/files', 'PUT', { path: current.path, content });
    msg(res.ok ? t('savedMsg') : (et(res.data.error) || t('loadError')), res.ok);
  };
  document.getElementById('delFileBtn').onclick = async () => {
    await apiSend('/api/code/projects/' + pid + '/files/' + current.id, 'DELETE', {});
    state.codePath = null; codeEditorView();
  };
  document.getElementById('checkBtn').onclick = async () => {
    const box = document.getElementById('checkResults');
    box.innerHTML = `<p class="muted">${t('thinking')}</p>`;
    const res = await apiSend('/api/code/projects/' + pid + '/check', 'POST', { path: current.path });
    if (!res.ok) { box.innerHTML = ''; msg(et(res.data.error) || t('loadError'), false); return; }
    const r0 = res.data.results[0];
    box.innerHTML = `<div class="card" style="margin-top:10px"><h4 style="margin:0 0 4px">${r0.ok ? '✅' : '❌'} ${esc(r0.path)} (${esc(r0.language)})</h4>
      ${r0.errors.length ? r0.errors.map((e) => `<p class="form-msg err" style="margin:2px 0">${esc(e)}</p>`).join('') : `<p class="muted" style="margin:0">${t('codeCheckOk')}</p>`}
      ${r0.note ? `<p class="muted" style="margin:4px 0 0">${esc(r0.note)}</p>` : ''}</div>`;
  };
  document.getElementById('runBtn').onclick = async () => {
    const res = await apiSend('/api/code/projects/' + pid + '/run', 'POST', {});
    msg(res.data.error || t('codeRunSoon'), false);
  };
  document.getElementById('assistBtn').onclick = async () => {
    const instruction = document.getElementById('assistInput').value.trim();
    const box = document.getElementById('assistResult');
    if (!instruction) return;
    box.innerHTML = `<p class="muted">${t('thinking')}</p>`;
    const res = await apiSend('/api/code/projects/' + pid + '/assist', 'POST', { instruction, path: current.path });
    if (!res.ok) { box.innerHTML = ''; msg(et(res.data.error) || t('loadError'), false); return; }
    const pr = res.data.proposal;
    state.codeProposal = pr;
    box.innerHTML = `<div class="card" style="margin-top:10px"><p style="margin:0;white-space:pre-wrap">${esc(pr.explanation)}</p>
      ${pr.content != null ? `<p class="muted" style="margin:8px 0 4px">${t('codeProposalFor')} <b>${esc(pr.file || current.path)}</b></p><pre style="white-space:pre-wrap;font-size:12px;max-height:220px;overflow:auto">${esc(pr.content.slice(0, 3000))}</pre><button class="btn" id="applyProposal" style="width:100%">${t('codeApplyBtn')}</button>` : ''}</div>`;
    const apply = document.getElementById('applyProposal');
    if (apply) apply.onclick = async () => {
      const target = pr.file || current.path;
      const rr = await apiSend('/api/code/projects/' + pid + '/files', 'PUT', { path: target, content: pr.content });
      if (rr.ok) { state.codePath = target; codeEditorView(); }
    };
  };
}

/* ================= Phase 6 view: Agent Team ================= */
async function teamView() {
  const [mine, pub] = await Promise.all([apiGet('/api/me/agents'), apiGet('/api/agents')]);
  const pool = [...(mine.ok ? mine.data.agents : []), ...(pub.ok ? pub.data.agents : [])];
  const seen = new Set(); const agents = pool.filter((a) => !seen.has(a.id) && seen.add(a.id));
  state.teamPick = state.teamPick || [];
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>👥 ${t('teamTitle')}</h2></div>
    <p class="muted" style="margin:0 2px 12px">${t('teamIntro')}</p>
    ${agents.length ? agents.map((a) => `<label class="row-card" style="cursor:pointer"><span class="tile t-agents">${esc(a.icon)}</span><span><h3>${esc(a.name)}</h3><p>${esc(a.category)} · ${esc(a.tier || 'starter')}</p></span><input type="checkbox" data-team-pick="${a.id}" ${state.teamPick.includes(a.id) ? 'checked' : ''} style="margin:0 0 0 auto;width:20px;height:20px"></label>`).join('') : emptyState(t('teamEmptyTitle'), t('teamEmptyText'))}
    <div class="field" style="margin-top:12px"><label>${t('teamTaskLabel')}</label><input id="teamTask" type="text" maxlength="2000" placeholder="${t('teamTaskPlaceholder')}"></div>
    <button class="btn" id="teamGo" style="width:100%">${t('teamGo')}</button>
    <p class="form-msg" id="teamMsg"></p>
    <div id="teamResults"></div>`;
  $app.querySelectorAll('[data-team-pick]').forEach((c) => c.onchange = () => {
    const id = Number(c.dataset.teamPick);
    state.teamPick = c.checked ? [...state.teamPick, id].slice(0, 3) : state.teamPick.filter((x) => x !== id);
    if (c.checked && state.teamPick.length >= 3) teamView();
  });
  document.getElementById('teamGo').onclick = async () => {
    const task = document.getElementById('teamTask').value.trim();
    const msg = document.getElementById('teamMsg');
    const box = document.getElementById('teamResults');
    if (state.teamPick.length < 2) { msg.textContent = t('teamPickTwo'); msg.className = 'form-msg err'; return; }
    if (!task) return;
    box.innerHTML = `<p class="muted">${t('thinking')}</p>`;
    const r = await apiSend('/api/agents/team', 'POST', { agentIds: state.teamPick, task });
    if (!r.ok) { box.innerHTML = ''; msg.textContent = et(r.data.error) || t('loadError'); msg.className = 'form-msg err'; return; }
    box.innerHTML = r.data.answers.map((x) => `<div class="card" style="margin-top:10px"><h4 style="margin:0 0 4px">${esc(x.icon)} ${esc(x.name)}</h4><div style="white-space:pre-wrap">${esc(x.text)}</div></div>`).join('') +
      `<div class="card" style="margin-top:10px;border:1px solid var(--accent)"><h4 style="margin:0 0 4px">🧩 ${t('teamSynthesis')}</h4><div style="white-space:pre-wrap">${esc(r.data.synthesis)}</div></div>`;
  };
}

/* ================= Phase 7 view: Onno Flow (Step D tabbed dashboard) =================
 * Tabs: My Flows / Create (+Edit) / AI Builder / History / Integrations /
 * Settings. ALL form state lives in state.flowUi (never only in the DOM),
 * so adding/removing/reordering steps or switching fields can re-render
 * freely without wiping the workflow name, trigger or step drafts — the
 * pre-Step-D form rebuilt the page from the DOM and lost them. */
const FLOW_TOOLS = ['calculator', 'current_time', 'kb_search', 'web_search', 'extract_url', 'code_check', 'store_lookup', 'social_lookup', 'social_lookup_tiktok'];
const FLOW_TIMEZONES = ['Asia/Dhaka', 'Asia/Kolkata', 'Asia/Karachi', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Jakarta', 'Asia/Bangkok', 'Asia/Tokyo', 'Asia/Shanghai', 'Europe/London', 'Europe/Berlin', 'Europe/Moscow', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'];
const FLOW_RUN_STATUSES = ['done', 'running', 'waiting_approval', 'waiting_delay', 'error', 'rejected', 'cancelled', 'expired', 'interrupted'];
const FLOW_SEL = 'width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)';
const FLOW_TA = 'width:100%;padding:12px;border-radius:12px;background:var(--surface2);color:var(--text);border:1px solid var(--border);font:inherit;font-size:14px;resize:vertical';

function flowUi() {
  if (!state.flowUi) state.flowUi = {
    tab: 'flows', query: '', filter: 'all', sort: 'newest',
    form: null, step: null, editStep: null, msg: null,
    aiPrompt: '', aiBusy: false, draft: null,
    hist: { workflowId: '', status: '', items: [], total: 0, loaded: false, openId: null, openSteps: null },
    revealed: {}, runInputs: {},
    canvasMode: 'list', canvas: null,
  };
  return state.flowUi;
}
function flowBlankForm() {
  return { mode: 'create', id: null, name: '', triggerType: 'manual', intervalMinutes: '60', scheduleKind: 'interval', time: '09:00', timezone: 'Asia/Dhaka', weekday: '1', dayOfMonth: '1', webhookSecret: '', hasWebhookSecret: false, steps: [] };
}
function flowBlankStep() {
  return { type: 'ai', prompt: '', tool: 'calculator', aExpression: '', aQuery: '', aUrl: '', aPath: 'main.js', aContent: '', aStoreType: 'products', aSocialType: 'posts', aOrderId: '', aNewsFresh: false, aDomains: '', aDedupe: false, text: '', inStep: '', onFalse: 'stop', minutes: '30', timeoutHours: '', to: '', subject: '', body: '', method: 'GET', url: '', headersText: '', bodyText: '', retries: '', timeoutSec: '', target: 'main' };
}
function flowWeekdayName(wd) {
  try { return new Intl.DateTimeFormat(LANG, { weekday: 'long' }).format(new Date(2024, 0, 7 + (Number(wd) || 0))); } catch { return String(wd); }
}
function flowTriggerSummary(w) {
  const cfg = w.triggerConfig || {};
  if (w.trigger_type === 'manual') return t('triggerManual');
  if (w.trigger_type === 'webhook') return t('triggerWebhook');
  const kind = w.scheduleKind || cfg.scheduleKind || 'interval';
  const time = w.time || cfg.time || '';
  if (kind === 'daily') return t('flowTrigDaily', { time });
  if (kind === 'weekly') return t('flowTrigWeekly', { day: flowWeekdayName(cfg.weekday ?? 1), time });
  if (kind === 'monthly') return t('flowTrigMonthly', { d: cfg.dayOfMonth ?? 1, time });
  return t('flowTrigEvery', { n: cfg.intervalMinutes || 60 });
}
function flowStepLabel(st) {
  const icon = { ai: '🤖', tool: '🛠️', condition: '🔀', notify: '🔔', approval: '✋', delay: '⏱️', email: '✉️', http: '🌐' }[st.type] || '•';
  let detail = '';
  if (st.type === 'ai') detail = String(st.prompt || '').slice(0, 60);
  else if (st.type === 'tool') detail = t('flowTool_' + st.tool);
  else if (st.type === 'condition') detail = '"' + String(st.text || '') + '"';
  else if (st.type === 'notify') detail = String(st.text || '').slice(0, 60);
  else if (st.type === 'approval') detail = t('flowTypeApproval') + (st.timeoutHours ? ' · ' + st.timeoutHours + 'h' : '');
  else if (st.type === 'delay') detail = t('flowTypeDelay') + ' · ' + st.minutes + ' min';
  else if (st.type === 'email') detail = String(st.subject || '').slice(0, 60);
  else if (st.type === 'http') detail = (st.method || 'GET') + ' ' + String(st.url || '').slice(0, 50);
  return icon + ' ' + esc(detail);
}
function flowParseTs(s) {
  if (!s) return null;
  const v = String(s).trim();
  // Server timestamps arrive in two shapes: SQLite 'YYYY-MM-DD HH:MM:SS'
  // (UTC) and ISO strings from the engine. Parse both; an unparseable
  // value yields null so the UI omits the duration instead of "NaNm NaNs".
  const d = new Date(v.includes('T') ? v : v.replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? null : d;
}
function flowRunDuration(r) {
  const a = flowParseTs(r.started_at); const b = flowParseTs(r.finished_at);
  if (!a || !b) return '';
  const sec = Math.max(0, Math.round((b - a) / 1000));
  return sec < 60 ? sec + 's' : Math.floor(sec / 60) + 'm ' + (sec % 60) + 's';
}
function flowStatusIcon(s) {
  return s === 'done' ? '✅' : s === 'waiting_approval' ? '✋' : s === 'error' || s === 'rejected' ? '❌' : s === 'cancelled' ? '🚫' : s === 'expired' ? '⌛' : s === 'interrupted' ? '⚠️' : s === 'waiting_delay' ? '⏸️' : '⏳';
}
function flowStatusLabel(s) { const k = 'flowStatus_' + s; const v = t(k); return v === k ? String(s) : v; }

/* ---- step composer: draft <-> step object ---- */
function flowToolArgs(d) {
  switch (d.tool) {
    case 'calculator': return { expression: d.aExpression.trim() };
    case 'current_time': return {};
    case 'kb_search': return { query: d.aQuery.trim() };
    case 'web_search': {
      const a = { query: d.aQuery.trim() };
      if (d.aNewsFresh) a.newsFresh = true;
      const doms = String(d.aDomains || '').split('\n').map((s) => s.trim()).filter(Boolean);
      if (doms.length) a.domains = doms;
      if (d.aDedupe) a.dedupe = true;
      return a;
    }
    case 'extract_url': return { url: d.aUrl.trim() };
    case 'code_check': return { path: d.aPath.trim() || 'main.js', content: d.aContent };
    case 'store_lookup': {
      const a = { type: d.aStoreType };
      if (d.aStoreType === 'order') a.orderId = Number(d.aOrderId);
      else if (d.aQuery.trim()) a.query = d.aQuery.trim();
      return a;
    }
    case 'social_lookup': return { type: d.aSocialType };
    case 'social_lookup_tiktok': return {};
    default: return {};
  }
}
function flowParseHeaders(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim(); const v = line.slice(i + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}
function flowStepErrorKey(d) {
  if (d.type === 'ai') return d.prompt.trim() ? null : 'flowStepTextRequired';
  if (d.type === 'condition' || d.type === 'notify') return d.text.trim() ? null : 'flowStepTextRequired';
  if (d.type === 'tool') {
    if (d.tool === 'calculator' && !d.aExpression.trim()) return 'flowStepFieldRequired';
    if ((d.tool === 'kb_search' || d.tool === 'web_search') && !d.aQuery.trim()) return 'flowStepFieldRequired';
    if (d.tool === 'extract_url' && !d.aUrl.trim()) return 'flowStepFieldRequired';
    if (d.tool === 'code_check' && !d.aContent.trim()) return 'flowStepFieldRequired';
    if (d.tool === 'store_lookup' && d.aStoreType === 'order' && !(Number(d.aOrderId) > 0)) return 'flowStepFieldRequired';
    return null;
  }
  if (d.type === 'email') return d.subject.trim() ? null : 'flowStepFieldRequired';
  if (d.type === 'http') return d.url.trim() ? null : 'flowStepFieldRequired';
  if (d.type === 'delay') { const m = Number(d.minutes); return Number.isInteger(m) && m >= 1 && m <= 10080 ? null : 'flowStepFieldRequired'; }
  return null;
}
function flowBuildStep(d) {
  const retries = Number(d.retries); const timeoutSec = Number(d.timeoutSec);
  const tune = (s) => { if (Number.isInteger(retries) && retries >= 0 && retries <= 3 && d.retries !== '') s.retries = retries; if (Number.isFinite(timeoutSec) && timeoutSec >= 1 && d.timeoutSec !== '') s.timeoutMs = Math.round(timeoutSec * 1000); return s; };
  switch (d.type) {
    case 'ai': return tune({ type: 'ai', prompt: d.prompt.trim() });
    case 'tool': return tune({ type: 'tool', tool: d.tool, args: flowToolArgs(d) });
    case 'condition': { const s = { type: 'condition', text: d.text.trim(), onFalse: d.onFalse === 'continue' ? 'continue' : 'stop' }; if (Number(d.inStep) > 0) s.inStep = Number(d.inStep); return s; }
    case 'notify': return { type: 'notify', text: d.text.trim() };
    case 'approval': { const s = { type: 'approval' }; if (Number(d.timeoutHours) > 0) s.timeoutHours = Number(d.timeoutHours); return s; }
    case 'delay': return { type: 'delay', minutes: Number(d.minutes) };
    case 'email': { const s = { type: 'email', subject: d.subject.trim(), body: d.body }; if (d.to.trim()) s.to = d.to.trim(); return s; }
    case 'http': { const s = { type: 'http', method: d.method, url: d.url.trim() }; const h = flowParseHeaders(d.headersText); if (Object.keys(h).length) s.headers = h; if (d.bodyText) s.body = d.bodyText; return s; }
    default: return { type: 'notify', text: d.text.trim() };
  }
}
function flowStepToDraft(st) {
  const d = flowBlankStep();
  d.type = st.type;
  const tune = () => { if (st.retries !== undefined) d.retries = String(st.retries); if (st.timeoutMs) d.timeoutSec = String(Math.round(st.timeoutMs / 1000)); };
  if (st.type === 'ai') { d.prompt = st.prompt || ''; tune(); }
  else if (st.type === 'tool') {
    d.tool = st.tool; const a = st.args || {};
    d.aExpression = a.expression ?? ''; d.aQuery = a.query ?? ''; d.aUrl = a.url ?? ''; d.aPath = a.path ?? 'main.js'; d.aContent = a.content ?? '';
    if (st.tool === 'store_lookup') { d.aStoreType = a.type || 'products'; d.aOrderId = a.orderId ?? ''; }
    if (st.tool === 'social_lookup') d.aSocialType = a.type || 'posts';
    if (st.tool === 'web_search') { d.aNewsFresh = a.newsFresh === true; d.aDomains = Array.isArray(a.domains) ? a.domains.join('\n') : ''; d.aDedupe = a.dedupe === true; }
    tune();
  }
  else if (st.type === 'condition') { d.text = st.text || ''; d.inStep = st.inStep ?? ''; d.onFalse = st.onFalse || 'stop'; }
  else if (st.type === 'notify') d.text = st.text || '';
  else if (st.type === 'approval') d.timeoutHours = st.timeoutHours ?? '';
  else if (st.type === 'delay') d.minutes = String(st.minutes || 30);
  else if (st.type === 'email') { d.to = st.to || ''; d.subject = st.subject || ''; d.body = st.body || ''; }
  else if (st.type === 'http') { d.method = st.method || 'GET'; d.url = st.url || ''; d.bodyText = st.body || ''; d.headersText = st.headers ? Object.entries(st.headers).map(([k, v]) => k + ': ' + v).join('\n') : ''; }
  return d;
}
function flowFormFromWorkflow(w) {
  const cfg = w.triggerConfig || {};
  return { mode: 'edit', id: w.id, name: w.name, triggerType: w.trigger_type, intervalMinutes: String(cfg.intervalMinutes || 60), scheduleKind: w.scheduleKind || cfg.scheduleKind || 'interval', time: w.time || cfg.time || '09:00', timezone: w.timezone || cfg.timezone || 'Asia/Dhaka', weekday: String(cfg.weekday ?? 1), dayOfMonth: String(cfg.dayOfMonth ?? 1), webhookSecret: '', hasWebhookSecret: !!w.hasWebhookSecret, steps: JSON.parse(JSON.stringify(w.steps || [])) };
}
async function flowLoadHistory(F, append) {
  const h = F.hist;
  const limit = 20;
  const offset = append ? h.items.length : 0;
  const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (h.workflowId) qs.set('workflowId', h.workflowId);
  if (h.status) qs.set('status', h.status);
  const r = await apiGet('/api/flow/runs?' + qs.toString());
  if (r.ok) {
    h.items = append ? h.items.concat(r.data.runs) : r.data.runs;
    h.total = r.data.total;
  }
  h.loaded = true;
}

/* ---- Step E: visual node builder (canvas over the same step model) ----
 * The canvas is a projection of F.form.steps — the list form's source of
 * truth. Nodes come from FlowCanvas.stepsToNodes (public/miniapp/
 * flowCanvas.js); every canvas mutation writes F.form.steps back via
 * FlowCanvas.nodesToSteps, and saving still goes through the existing
 * wfSave handler (POST/PUT /api/workflows), so server validation and
 * the quota gate can never be bypassed. Positions are auto-layout —
 * dragging a node changes its ORDER and BRANCH, never free coordinates.
 * Autosave: after every canvas content change the form is serialized
 * to localStorage under FlowCanvas.draftKey(workflow id); opening the
 * canvas restores it behind a visible "Draft restored" banner.
 * Mobile: the Create tab is tabbed List / Canvas — the canvas is the
 * same builder in a scrollable viewport, the list composer is the
 * fallback, and the configure panel below the canvas is the shared
 * composer (same fields, same validation as the list form). */
function flowCanvasState(F) {
  if (!F.canvas) F.canvas = null;
  return F.canvas;
}
function flowCanvasOpen(F) {
  const C = window.FlowCanvas;
  if (!C) return; // flowCanvas.js failed to load — the List tab still works
  const id = F.form.id ?? 'new';
  if (F.canvas && F.canvas.forId === id) return;
  const pristine = JSON.parse(JSON.stringify(F.form));
  let restored = false;
  try {
    const raw = localStorage.getItem(C.draftKey(id));
    const draft = raw ? C.parseDraft(raw) : null;
    if (draft && (JSON.stringify(draft.steps) !== JSON.stringify(F.form.steps) || draft.name !== F.form.name)) {
      F.form.name = draft.name;
      F.form.triggerType = draft.triggerType;
      F.form.intervalMinutes = draft.intervalMinutes;
      F.form.scheduleKind = draft.scheduleKind;
      F.form.time = draft.time;
      F.form.timezone = draft.timezone;
      F.form.weekday = draft.weekday;
      F.form.dayOfMonth = draft.dayOfMonth;
      F.form.steps = draft.steps;
      restored = true;
    }
  } catch { /* storage unavailable (private mode) — canvas works, no autosave */ }
  F.step.target = 'main';
  F.canvas = {
    forId: id, nodes: C.stepsToNodes(F.form.steps), sel: null, selStep: null,
    zoom: 1, panX: 0, panY: 0, hist: C.createHistory(F.form.steps),
    lastStepsJson: JSON.stringify(F.form.steps), restored, pristine,
    importOpen: false, importText: '', pendingSel: null,
  };
}
function flowCanvasAutosave(F) {
  const C = window.FlowCanvas;
  if (!C || !F.canvas) return;
  try { localStorage.setItem(C.draftKey(F.form.id ?? 'new'), C.serializeDraft(F.form)); } catch { /* no storage — ignore */ }
}
function flowCanvasClearDraft(id) {
  const C = window.FlowCanvas;
  if (!C) return;
  try { localStorage.removeItem(C.draftKey(id)); } catch { /* ignore */ }
}
/** Write the canvas nodes back into the form steps, push one history
 *  entry and autosave. Every canvas mutation funnels through here. */
function flowCanvasSync(F) {
  const C = window.FlowCanvas;
  if (!C || !F.canvas) return;
  F.form.steps = C.nodesToSteps(F.canvas.nodes);
  F.canvas.hist = C.historyPush(F.canvas.hist, F.form.steps);
  F.canvas.lastStepsJson = JSON.stringify(F.form.steps);
  flowCanvasAutosave(F);
}
/** Rebuild nodes from the form steps (after a composer/import change)
 *  and try to keep the same node selected, by step content. */
function flowCanvasRebuild(F) {
  const C = window.FlowCanvas;
  if (!C || !F.canvas) return;
  F.canvas.nodes = C.stepsToNodes(F.form.steps);
  F.canvas.lastStepsJson = JSON.stringify(F.form.steps);
  const want = F.canvas.pendingSel || F.canvas.selStep;
  F.canvas.pendingSel = null;
  F.canvas.sel = null; F.canvas.selStep = null;
  if (want) {
    const node = F.canvas.nodes.find((n) => JSON.stringify(n.step) === want);
    if (node) flowCanvasSelect(F, node.id, true);
  }
}
function flowCanvasSelect(F, id, skipRender) {
  const C = window.FlowCanvas;
  if (!C || !F.canvas) return;
  const node = C.findNode(F.canvas.nodes, id);
  F.canvas.sel = node ? id : null;
  F.canvas.selStep = node ? JSON.stringify(node.step) : null;
  if (node) {
    const p = C.nodePath(F.canvas.nodes, id);
    if (p) { F.editStep = p; F.step = flowStepToDraft(node.step); }
    else { F.editStep = null; F.step = flowBlankStep(); }
  } else {
    F.editStep = null; F.step = flowBlankStep();
  }
  if (!skipRender) flowView({ keepScroll: true });
}
function flowCanvasNodeSub(st) {
  const typeKey = { ai: 'flowTypeAi', tool: 'flowTypeTool', condition: 'flowTypeCondition', notify: 'flowTypeNotify', approval: 'flowTypeApproval', delay: 'flowTypeDelay', email: 'flowTypeEmail', http: 'flowTypeHttp' }[st.type];
  let sub = typeKey ? t(typeKey) : st.type;
  if (st.type === 'tool') sub += ' · ' + t('flowTool_' + st.tool);
  if (st.type === 'condition') sub += ' · ' + t('flowCanvasElse');
  return sub;
}
function flowCanvasEdgePath(a, b, kind) {
  const C = window.FlowCanvas;
  const x1 = a.x + C.COL_W / 2; const y1 = a.y + C.NODE_H;
  const x2 = b.x + C.COL_W / 2; const y2 = b.y;
  const my = Math.max(24, (y2 - y1) / 2);
  return `M ${x1} ${y1} C ${x1} ${y1 + my}, ${x2} ${y2 - my}, ${x2} ${y2}`;
}
/** Drop target for a dragged node at canvas coords (cx, cy): the else
 *  column of a condition whose else span contains the point, else the
 *  main chain. The index counts the list WITHOUT the dragged node. */
function flowCanvasDropTarget(F, cx, cy) {
  const C = window.FlowCanvas;
  const nodes = F.canvas.nodes;
  const dragId = F.canvas.dragId;
  const conds = nodes.filter((n) => n.step.type === 'condition' && nodes.some((m) => m.branch === 'else:' + n.id));
  for (const c of conds) {
    const kids = nodes.filter((m) => m.branch === 'else:' + c.id).sort((a, b) => a.y - b.y);
    if (!kids.length) continue;
    const top = c.y + C.ROW_H / 2;
    const bottom = kids[kids.length - 1].y + C.NODE_H + 20;
    if (cx > c.x + 200 && cy >= top && cy <= bottom) {
      const others = kids.filter((k) => k.id !== dragId);
      const idx = others.filter((k) => k.y + C.NODE_H / 2 < cy).length;
      return { branch: 'else:' + c.id, index: idx };
    }
  }
  const main = nodes.filter((n) => n.branch === 'main' && n.id !== dragId).sort((a, b) => a.y - b.y);
  return { branch: 'main', index: main.filter((n) => n.y + C.NODE_H / 2 < cy).length };
}
function flowCanvasHtml(F) {
  const C = window.FlowCanvas;
  if (!C || !F.canvas) return `<p class="muted">${t('loadError')}</p>`;
  const cv = F.canvas;
  const size = C.canvasSize(cv.nodes);
  const edges = C.edgesFor(cv.nodes);
  const byId = new Map(cv.nodes.map((n) => [n.id, n]));
  const edgeSvg = edges.map((e) => {
    const a = byId.get(e.from); const b = byId.get(e.to);
    if (!a || !b) return '';
    return `<path class="flow-canvas-edge ${e.kind}" d="${flowCanvasEdgePath(a, b, e.kind)}" />`;
  }).join('');
  const nodesHtml = cv.nodes.map((n) => {
    const sel = cv.sel === n.id;
    const isElse = n.branch !== 'main';
    return `<div class="flow-node${sel ? ' is-selected' : ''}${isElse ? ' is-else' : ''}" data-node="${n.id}" style="left:${n.x}px;top:${n.y}px;width:${C.COL_W}px">
      <div class="flow-node-head"><span class="flow-node-grip">⠿</span><span class="lbl">${flowStepLabel(n.step)}</span>${isElse ? `<span class="flow-node-branch">${t('flowCanvasElse')}</span>` : ''}</div>
      <div class="flow-node-sub">${esc(flowCanvasNodeSub(n.step))}</div>
      <span class="flow-port" data-port="out" data-node="${n.id}" title="${t('flowCanvasThen')}"></span>
      ${n.step.type === 'condition' ? `<span class="flow-port else" data-port="else" data-node="${n.id}" title="${t('flowCanvasElse')}"></span>` : ''}
    </div>`;
  }).join('');
  return `
    ${cv.restored ? `<div class="flow-canvas-banner"><span>💾 ${t('flowCanvasDraftRestored')}</span><button class="link-btn" data-discard-draft>${t('flowCanvasDiscardDraft')}</button></div>` : ''}
    <div class="flow-canvas-bar">
      <button class="btn ghosty" data-cv-undo ${C.canUndo(cv.hist) ? '' : 'disabled'}>↩ ${t('flowCanvasUndo')}</button>
      <button class="btn ghosty" data-cv-redo ${C.canRedo(cv.hist) ? '' : 'disabled'}>↪ ${t('flowCanvasRedo')}</button>
      <span class="flow-canvas-zoom"><button data-cv-zout aria-label="${t('flowCanvasZoomOut')}">−</button><b>${Math.round(cv.zoom * 100)}%</b><button data-cv-zin aria-label="${t('flowCanvasZoomIn')}">+</button></span>
      <button class="btn ghosty" data-cv-zreset>${t('flowCanvasZoomReset')}</button>
      <button class="btn ghosty" data-cv-export>⤓ ${t('flowCanvasExport')}</button>
      <button class="btn ghosty" data-cv-import>⤒ ${t('flowCanvasImport')}</button>
    </div>
    <div class="flow-canvas-view" id="flowCanvasView">
      <div class="flow-canvas-inner" id="flowCanvasInner" style="width:${size.width}px;height:${size.height}px;transform:translate(${cv.panX}px,${cv.panY}px) scale(${cv.zoom})">
        <svg class="flow-canvas-edges" width="${size.width}" height="${size.height}">${edgeSvg}<path id="flowCanvasTemp" class="flow-canvas-edge temp" d="" /></svg>
        ${nodesHtml}
        ${!cv.nodes.length ? `<p class="muted" style="padding:16px">${t('flowCanvasEmpty')}</p>` : ''}
      </div>
    </div>
    <p class="muted" style="margin:8px 2px 0">${t('flowCanvasAddHint')}</p>
    ${cv.importOpen ? `<div class="card" style="cursor:default;margin-top:10px">
      <div class="field"><label>${t('flowCanvasImport')}</label><textarea id="flowCanvasImportText" rows="4" style="${FLOW_TA}" placeholder="${t('flowCanvasImportPh')}">${esc(cv.importText)}</textarea></div>
      <button class="btn" data-cv-import-go style="width:100%">${t('flowCanvasImport')}</button>
    </div>` : ''}`;
}
function flowCanvasBind(F) {
  const view = document.getElementById('flowCanvasView');
  const inner = document.getElementById('flowCanvasInner');
  const C = window.FlowCanvas;
  if (!view || !inner || !C || !F.canvas) return;
  const cv = F.canvas;
  const toCanvas = (e) => {
    const r = inner.getBoundingClientRect();
    return { x: (e.clientX - r.left) / cv.zoom, y: (e.clientY - r.top) / cv.zoom };
  };
  let drag = null;
  const tempPath = () => document.getElementById('flowCanvasTemp');
  const portPoint = (node, port) => {
    if (port === 'else') return { x: node.x + C.COL_W, y: node.y + C.NODE_H / 2 };
    return { x: node.x + C.COL_W / 2, y: node.y + C.NODE_H };
  };
  view.addEventListener('pointerdown', (e) => {
    const portEl = e.target.closest('.flow-port');
    const nodeEl = e.target.closest('.flow-node');
    if (portEl) {
      const node = C.findNode(cv.nodes, portEl.dataset.node);
      if (!node) return;
      drag = { kind: 'port', id: node.id, port: portEl.dataset.port, startX: e.clientX, startY: e.clientY, moved: false };
    } else if (nodeEl) {
      drag = { kind: 'node', id: nodeEl.dataset.node, el: nodeEl, startX: e.clientX, startY: e.clientY, moved: false, dx: 0, dy: 0 };
    } else {
      drag = { kind: 'pan', startX: e.clientX, startY: e.clientY, panX: cv.panX, panY: cv.panY, moved: false };
    }
    try { view.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    e.preventDefault();
  });
  view.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.startX; const dy = e.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
    if (drag.kind === 'node' && drag.el) {
      drag.dx = dx / cv.zoom; drag.dy = dy / cv.zoom;
      drag.el.style.transform = `translate(${drag.dx}px, ${drag.dy}px)`;
    } else if (drag.kind === 'port') {
      const node = C.findNode(cv.nodes, drag.id);
      const p = tempPath();
      if (node && p) {
        const from = portPoint(node, drag.port);
        const to = toCanvas(e);
        p.setAttribute('d', `M ${from.x} ${from.y} C ${from.x} ${from.y + 40}, ${to.x} ${to.y - 40}, ${to.x} ${to.y}`);
      }
    } else if (drag.kind === 'pan') {
      cv.panX = drag.panX + dx; cv.panY = drag.panY + dy;
      inner.style.transform = `translate(${cv.panX}px, ${cv.panY}px) scale(${cv.zoom})`;
    }
  });
  view.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    const p = tempPath(); if (p) p.setAttribute('d', '');
    if (d.kind === 'node') {
      if (d.el) d.el.style.transform = '';
      if (!d.moved) { flowCanvasSelect(F, d.id); return; }
      const to = toCanvas(e);
      cv.dragId = d.id;
      const target = flowCanvasDropTarget(F, to.x, to.y);
      delete cv.dragId;
      const before = JSON.stringify(F.form.steps);
      cv.nodes = C.moveNode(cv.nodes, d.id, target);
      flowCanvasSync(F);
      if (JSON.stringify(F.form.steps) !== before) flowView({ keepScroll: true });
    } else if (d.kind === 'port') {
      if (!d.moved) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const targetEl = under && under.closest ? under.closest('.flow-node') : null;
      if (!targetEl || targetEl.dataset.node === d.id) return;
      const target = C.findNode(cv.nodes, targetEl.dataset.node);
      if (!target) return;
      const before = JSON.stringify(F.form.steps);
      if (d.port === 'else' && target.step.type === 'condition') {
        const kids = cv.nodes.filter((n) => n.branch === 'else:' + target.id).length;
        cv.nodes = C.moveNode(cv.nodes, d.id, { branch: 'else:' + target.id, index: kids });
      } else {
        const list = cv.nodes.filter((n) => n.branch === target.branch && n.id !== d.id).sort((a, b) => a.y - b.y);
        const idx = list.findIndex((n) => n.id === target.id) + 1;
        cv.nodes = C.moveNode(cv.nodes, d.id, { branch: target.branch, index: idx });
      }
      flowCanvasSync(F);
      if (JSON.stringify(F.form.steps) !== before) flowView({ keepScroll: true });
    }
    // pan: the live transform already applied; state holds it.
  });
  view.addEventListener('pointercancel', () => {
    if (drag && drag.kind === 'node' && drag.el) drag.el.style.transform = '';
    drag = null;
    const p = tempPath(); if (p) p.setAttribute('d', '');
  });
}

/* ---- tab bodies ---- */
function flowRunActionsHtml(r) {
  if (r.status === 'waiting_approval') return `<div style="display:flex;gap:8px;margin-top:8px"><button class="btn" data-approve="${r.id}" style="flex:1;margin-top:0">${t('approveBtn')}</button><button class="btn danger" data-reject="${r.id}" style="flex:1;margin-top:0">${t('rejectBtn')}</button></div>`;
  if (r.status === 'error') return `<button class="btn ghosty" data-retry="${r.id}" style="width:100%;margin-top:8px">${t('retryBtn')}</button>`;
  if (r.status === 'running' || r.status === 'waiting_approval' || r.status === 'waiting_delay') return `<button class="btn ghosty" data-cancel-run="${r.id}" style="width:100%;margin-top:8px">${t('flowCancelRunBtn')}</button>`;
  return '';
}
function flowFlowsTabHtml(F, workflows, stats, waitingRuns) {
  const q = F.query.trim().toLowerCase();
  let list = workflows.filter((w) => (F.filter === 'all' || (F.filter === 'enabled') === !!w.enabled) && (!q || w.name.toLowerCase().includes(q)));
  if (F.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  else if (F.sort === 'runs') list = [...list].sort((a, b) => (b.run_count || 0) - (a.run_count || 0));
  const statsHtml = stats ? `<div class="flow-stats">
    <div class="flow-stat"><b>${stats.total}</b><span>${t('myWorkflows')}</span></div>
    <div class="flow-stat"><b>${stats.enabled}</b><span>${t('flowStatEnabled')}</span></div>
    <div class="flow-stat"><b>${stats.runsLast7d}</b><span>${t('flowStatRuns7d')}</span></div>
    <div class="flow-stat"><b>${stats.successRate === null ? '—' : stats.successRate + '%'}</b><span>${t('flowStatSuccess')}</span></div>
  </div>` : '';
  const approvalsHtml = waitingRuns.length ? `<div class="section-title"><h2>✋ ${t('flowApprovalsTitle')}</h2><span>${waitingRuns.length}</span></div>` +
    waitingRuns.map((r) => `<div class="flow-run"><p style="margin:0"><b>#${r.id}</b> ✋ ${esc(flowStatusLabel(r.status))} <span class="muted">· ${esc(r.trigger)} · ${esc(String(r.started_at).slice(0, 16))}</span></p>${flowRunActionsHtml(r)}</div>`).join('') : '';
  const cards = list.length ? list.map((w) => {
    const cfg = w.triggerConfig || {};
    const token = w.trigger_type === 'webhook' ? String(cfg.token || '') : '';
    const hookUrl = token ? location.origin + '/api/hooks/' + token : '';
    const masked = token ? '/api/hooks/' + token.slice(0, 4) + '••••••' + token.slice(-4) : '';
    const revealed = !!F.revealed[w.id];
    return `<div class="card" style="margin-bottom:10px;cursor:default">
      <div class="flow-wf-head"><h4 style="margin:0">${esc(w.name)}</h4>
      <button class="switch" role="switch" aria-checked="${!!w.enabled}" aria-label="${esc(w.name)}" data-toggle-wf="${w.id}"></button></div>
      <p class="muted" style="margin:4px 0 0">${esc(flowTriggerSummary(w))}${w.next_run_at ? ' · ' + esc(t('flowTrigNext', { when: esc(String(w.next_run_at).slice(0, 16).replace('T', ' ')) })) : ''}${w.enabled ? '' : ' · ' + esc(t('flowDisabledWord'))}</p>
      <p class="muted" style="margin:4px 0 0">${(w.steps || []).map(flowStepLabel).join(' → ')}</p>
      <p class="muted" style="margin:4px 0 0">${esc(t('flowRunsCount', { n: w.run_count || 0 }))}</p>
      ${token ? `<p class="muted" style="margin:8px 0 0">${t('flowHookLabel')}</p>
      <div class="flow-hook"><code>${esc(revealed ? hookUrl : masked)}</code>
      <button class="link-btn" data-hook-toggle="${w.id}">${revealed ? t('flowHideBtn') : t('flowShowBtn')}</button>
      <button class="link-btn" data-hook-copy="${w.id}" data-hook-url="${esc(hookUrl)}">${t('copyBtn')}</button></div>` : ''}
      <div class="chat-bar"><input id="runInput-${w.id}" data-run-input="${w.id}" type="text" placeholder="${t('flowRunInput')}" value="${esc(F.runInputs[w.id] || '')}"><button class="btn" data-run-wf="${w.id}" style="padding:12px 16px">▶ ${t('flowRunBtn')}</button></div>
      <div class="flow-wf-actions"><button class="btn ghosty" data-edit-wf="${w.id}">${t('editBtn')}</button>
      <button class="btn ghosty" data-canvas-wf="${w.id}">🎨 ${t('flowCanvasBtn')}</button>
      <button class="btn danger" data-del-wf="${w.id}">${t('deleteBtn')}</button></div>
    </div>`;
  }).join('') : (workflows.length ? emptyState(t('flowNoMatchTitle'), t('flowNoMatchText')) : emptyState(t('flowEmptyTitle'), t('flowEmptyText')));
  return `${statsHtml}${approvalsHtml}
    <label class="search">${ICONS.search}<input id="flowSearch" type="search" placeholder="${t('flowSearchPh')}" value="${esc(F.query)}" aria-label="${t('flowSearchPh')}"></label>
    <div class="row2" style="margin-bottom:12px">
      <select id="flowFilterSel" style="${FLOW_SEL}"><option value="all" ${F.filter === 'all' ? 'selected' : ''}>${t('all')}</option><option value="enabled" ${F.filter === 'enabled' ? 'selected' : ''}>${t('flowFilterEnabled')}</option><option value="disabled" ${F.filter === 'disabled' ? 'selected' : ''}>${t('flowFilterDisabled')}</option></select>
      <select id="flowSortSel" style="${FLOW_SEL}"><option value="newest" ${F.sort === 'newest' ? 'selected' : ''}>${t('flowSortNewest')}</option><option value="name" ${F.sort === 'name' ? 'selected' : ''}>${t('flowSortName')}</option><option value="runs" ${F.sort === 'runs' ? 'selected' : ''}>${t('flowSortRuns')}</option></select>
    </div>
    <div class="section-title"><h2>${t('myWorkflows')}</h2><span>${list.length}</span></div>
    ${cards}`;
}
function flowStepFieldsHtml(d) {
  const num = (key, label, ph) => `<div class="field"><label>${label}</label><input data-sbind="${key}" type="number" value="${esc(d[key])}" ${ph ? `placeholder="${ph}"` : ''}></div>`;
  const txt = (key, label, max) => `<div class="field"><label>${label}</label><input data-sbind="${key}" type="text" maxlength="${max || 1000}" value="${esc(d[key])}"></div>`;
  const area = (key, label, rows) => `<div class="field"><label>${label}</label><textarea data-sbind="${key}" rows="${rows || 3}" style="${FLOW_TA}">${esc(d[key])}</textarea></div>`;
  const tune = `<div class="row2">${num('retries', t('flowFieldRetries'))}${num('timeoutSec', t('flowFieldTimeoutSec'))}</div>`;
  if (d.type === 'ai') return area('prompt', t('flowFieldPrompt'), 3) + tune;
  if (d.type === 'tool') {
    let f = '';
    if (d.tool === 'calculator') f = txt('aExpression', t('flowFieldExpression'));
    else if (d.tool === 'kb_search') f = txt('aQuery', t('flowFieldQuery'));
    else if (d.tool === 'web_search') f = txt('aQuery', t('flowFieldQuery')) +
      `<label style="display:flex;gap:8px;align-items:center;margin:10px 0 0"><input type="checkbox" data-scheck="aNewsFresh" ${d.aNewsFresh ? 'checked' : ''} style="width:auto"> <span>${t('flowNewsFresh')}</span></label>` +
      area('aDomains', t('flowNewsDomains'), 3) +
      `<label style="display:flex;gap:8px;align-items:center;margin:10px 0 0"><input type="checkbox" data-scheck="aDedupe" ${d.aDedupe ? 'checked' : ''} style="width:auto"> <span>${t('flowNewsDedupe')}</span></label>`;
    else if (d.tool === 'extract_url') f = txt('aUrl', t('flowFieldUrl'));
    else if (d.tool === 'code_check') f = txt('aPath', t('flowFieldPath')) + area('aContent', t('flowFieldContent'), 4);
    else if (d.tool === 'store_lookup') f = `<div class="field"><label>${t('flowFieldLookupType')}</label><select data-sbind="aStoreType" data-srerender="1" style="${FLOW_SEL}">
      <option value="products" ${d.aStoreType === 'products' ? 'selected' : ''}>${t('flowLookupProducts')}</option><option value="orders" ${d.aStoreType === 'orders' ? 'selected' : ''}>${t('flowLookupOrders')}</option><option value="order" ${d.aStoreType === 'order' ? 'selected' : ''}>${t('flowLookupOrder')}</option></select></div>` +
      (d.aStoreType === 'order' ? num('aOrderId', t('flowFieldOrderId')) : txt('aQuery', t('flowFieldQuery')));
    else if (d.tool === 'social_lookup') f = `<div class="field"><label>${t('flowFieldLookupType')}</label><select data-sbind="aSocialType" style="${FLOW_SEL}">
      <option value="page" ${d.aSocialType === 'page' ? 'selected' : ''}>${t('flowSocialPage')}</option><option value="posts" ${d.aSocialType === 'posts' ? 'selected' : ''}>${t('flowSocialPosts')}</option><option value="instagram" ${d.aSocialType === 'instagram' ? 'selected' : ''}>${t('flowSocialInstagram')}</option><option value="media" ${d.aSocialType === 'media' ? 'selected' : ''}>${t('flowSocialMedia')}</option></select></div>`;
    else f = `<p class="muted" style="margin:8px 0 0">${t('flowNoArgs')}</p>`;
    return f + tune;
  }
  if (d.type === 'condition') return txt('text', t('flowFieldText'), 200) + `<div class="row2">${num('inStep', t('flowFieldInStep'))}
    <div class="field"><label>${t('flowFieldOnFalse')}</label><select data-sbind="onFalse" style="${FLOW_SEL}"><option value="stop" ${d.onFalse === 'stop' ? 'selected' : ''}>${t('flowOnFalseStop')}</option><option value="continue" ${d.onFalse === 'continue' ? 'selected' : ''}>${t('flowOnFalseContinue')}</option></select></div></div>`;
  if (d.type === 'notify') return area('text', t('flowFieldText'), 3);
  if (d.type === 'approval') return num('timeoutHours', t('flowFieldTimeoutHours'));
  if (d.type === 'delay') return num('minutes', t('flowFieldMinutes'));
  if (d.type === 'email') return txt('to', t('flowFieldTo'), 254) + txt('subject', t('flowFieldSubject'), 300) + area('body', t('flowFieldBody'), 4);
  if (d.type === 'http') return `<div class="row2"><div class="field"><label>${t('flowFieldMethod')}</label><select data-sbind="method" style="${FLOW_SEL}">${['GET', 'POST', 'PUT', 'DELETE'].map((m) => `<option value="${m}" ${d.method === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>${txt('url', t('flowFieldUrl'), 2000)}</div>` + area('headersText', t('flowFieldHeaders'), 2) + area('bodyText', t('flowFieldBody'), 3);
  return '';
}
function flowStepsListHtml(F) {
  const steps = F.form.steps;
  const row = (st, listKey, idx, num) => `<div class="flow-step ${F.editStep && F.editStep.list === listKey && F.editStep.idx === idx ? 'is-editing' : ''}">
    <div class="flow-step-head"><span class="lbl">${num}. ${flowStepLabel(st)}</span>
    <button data-step-move="-1" data-list="${listKey}" data-idx="${idx}" aria-label="up">↑</button>
    <button data-step-move="1" data-list="${listKey}" data-idx="${idx}" aria-label="down">↓</button>
    <button data-step-edit data-list="${listKey}" data-idx="${idx}" aria-label="edit">✎</button>
    <button data-step-del data-list="${listKey}" data-idx="${idx}" aria-label="remove">✕</button></div>
    ${st.type === 'condition' && Array.isArray(st.elseSteps) && listKey === 'main' ? `<div class="flow-else"><p class="flow-else-title">${t('flowElseTitle')}</p>${st.elseSteps.map((es, ei) => row(es, 'else-' + idx, ei, num + '.' + (ei + 1))).join('')}</div>` : ''}
    ${st.type === 'condition' && Array.isArray(st.elseSteps) && listKey !== 'main' && st.elseSteps.length ? `<div class="flow-else"><p class="flow-else-title">${t('flowElseTitle')}</p>${st.elseSteps.map((es) => `<p class="muted" style="margin:2px 0">${flowStepLabel(es)}</p>`).join('')}</div>` : ''}
  </div>`;
  if (!steps.length) return `<p class="muted" style="margin:0 0 6px">${t('flowNeedSteps')}</p>`;
  return steps.map((st, i) => row(st, 'main', i, i + 1)).join('');
}
function flowCreateTabHtml(F) {
  const form = F.form; const d = F.step;
  const tzList = FLOW_TIMEZONES.includes(form.timezone) ? FLOW_TIMEZONES : [form.timezone, ...FLOW_TIMEZONES];
  const condIdx = form.steps.map((s, i) => (s.type === 'condition' ? i : -1)).filter((i) => i >= 0);
  const triggerFields =
    form.triggerType === 'schedule' ? `<div class="field"><label>${t('flowSchedKindLabel')}</label>
      <select data-fbind="scheduleKind" data-frerender="1" style="${FLOW_SEL}">
        <option value="interval" ${form.scheduleKind === 'interval' ? 'selected' : ''}>${t('flowSchedInterval')}</option>
        <option value="daily" ${form.scheduleKind === 'daily' ? 'selected' : ''}>${t('flowSchedDaily')}</option>
        <option value="weekly" ${form.scheduleKind === 'weekly' ? 'selected' : ''}>${t('flowSchedWeekly')}</option>
        <option value="monthly" ${form.scheduleKind === 'monthly' ? 'selected' : ''}>${t('flowSchedMonthly')}</option></select></div>
      ${form.scheduleKind === 'interval' ? `<div class="field"><label>${t('flowIntervalLabel')}</label><input data-fbind="intervalMinutes" type="number" min="5" max="1440" value="${esc(form.intervalMinutes)}"></div>` : `
      <div class="row2"><div class="field"><label>${t('flowTimeLabel')}</label><input data-fbind="time" type="time" value="${esc(form.time)}"></div>
      <div class="field"><label>${t('flowTimezoneLabel')}</label><select data-fbind="timezone" style="${FLOW_SEL}">${tzList.map((tz) => `<option value="${tz}" ${form.timezone === tz ? 'selected' : ''}>${tz}</option>`).join('')}</select></div></div>
      ${form.scheduleKind === 'weekly' ? `<div class="field"><label>${t('flowWeekdayLabel')}</label><select data-fbind="weekday" style="${FLOW_SEL}">${[0, 1, 2, 3, 4, 5, 6].map((wd) => `<option value="${wd}" ${String(wd) === String(form.weekday) ? 'selected' : ''}>${flowWeekdayName(wd)}</option>`).join('')}</select></div>` : ''}
      ${form.scheduleKind === 'monthly' ? `<div class="field"><label>${t('flowDayOfMonthLabel')}</label><input data-fbind="dayOfMonth" type="number" min="1" max="31" value="${esc(form.dayOfMonth)}"></div>` : ''}`}` :
    form.triggerType === 'webhook' ? `<div class="field"><label>${t('flowWebhookSecretLabel')}</label><input data-fbind="webhookSecret" type="password" autocomplete="off" value="${esc(form.webhookSecret)}" placeholder="${t('flowWebhookSecretPh')}">${form.hasWebhookSecret ? `<p class="muted" style="margin:4px 0 0">${t('flowWebhookSecretKeep')}</p>` : ''}</div>` : '';
  return `
    ${form.mode === 'edit' ? `<div class="flow-run" style="display:flex;align-items:center;gap:10px"><span style="flex:1">${t('flowEditingNote')}</span><button class="link-btn" id="flowCancelEdit">${t('flowCancelEdit')}</button></div>` : ''}
    <div class="section-title"><h2>${form.mode === 'edit' ? t('flowEditTitle') : t('flowNewTitle')}</h2></div>
    <div class="field"><label>${t('flowNameLabel')}</label><input data-fbind="name" type="text" maxlength="80" value="${esc(form.name)}"></div>
    <div class="field"><label>${t('flowTriggerLabel')}</label>
      <select data-fbind="triggerType" data-frerender="1" style="${FLOW_SEL}">
        <option value="manual" ${form.triggerType === 'manual' ? 'selected' : ''}>${t('triggerManual')}</option>
        <option value="schedule" ${form.triggerType === 'schedule' ? 'selected' : ''}>${t('triggerSchedule')}</option>
        <option value="webhook" ${form.triggerType === 'webhook' ? 'selected' : ''}>${t('triggerWebhook')}</option>
      </select></div>
    ${triggerFields}
    <div class="flow-subtabs" role="group">
      <button data-cview="list" aria-pressed="${F.canvasMode === 'list'}">☰ ${t('flowListTab')}</button>
      <button data-cview="canvas" aria-pressed="${F.canvasMode === 'canvas'}">🎨 ${t('flowCanvasTab')}</button>
    </div>
    ${F.canvasMode === 'canvas' ? flowCanvasHtml(F) + flowComposerHtml(F, d, condIdx)
    : `<div class="section-title"><h2>${t('flowStepsTitle')}</h2><span>${form.steps.length}</span></div>
    <div id="wfStepsList">${flowStepsListHtml(F)}</div>` + flowComposerHtml(F, d, condIdx)}
    <button class="btn" id="wfCreateBtn" style="width:100%">${form.mode === 'edit' ? t('saveBtn') : t('createBtn')}</button>`;
}
/* The step composer card, shared by the List tab and the Canvas tab
 * (Step E configure panel): same fields, same validation, same
 * add/update handler. In canvas mode the "add to else" target is
 * hidden — new steps always append to the main chain; a step joins
 * an else branch by being dragged onto a condition's Else port. */
function flowComposerHtml(F, d, condIdx) {
  const isCanvas = F.canvasMode === 'canvas';
  return `<div class="card" style="cursor:default;margin-top:12px">
      ${F.editStep ? `<p class="muted" style="margin:0 0 6px">${t('flowEditingStep', { n: F.editStep.idx + 1 })}</p>` : ''}
      ${!isCanvas && condIdx.length && !F.editStep ? `<div class="field"><label>${t('flowAddToLabel')}</label>
        <select data-sbind="target" data-srerender="1" style="${FLOW_SEL}">
          <option value="main" ${d.target === 'main' ? 'selected' : ''}>${t('flowAddToMain')}</option>
          ${condIdx.map((i) => `<option value="${i}" ${String(d.target) === String(i) ? 'selected' : ''}>${t('flowAddToElse', { n: i + 1 })}</option>`).join('')}
        </select></div>` : ''}
      ${!isCanvas && String(d.target) !== 'main' && !F.editStep ? `<p class="muted" style="margin:0 0 6px">${t('flowElseNoNested')}</p>` : ''}
      <div class="row2">
        <div class="field"><label>${t('flowStepType')}</label>
          <select data-sbind="type" data-srerender="1" style="${FLOW_SEL}">
            ${[['ai', '🤖 ' + t('flowTypeAi')], ['tool', '🛠️ ' + t('flowTypeTool')], ['condition', '🔀 ' + t('flowTypeCondition')], ['notify', '🔔 ' + t('flowTypeNotify')], ['approval', '✋ ' + t('flowTypeApproval')], ['delay', '⏱️ ' + t('flowTypeDelay')], ['email', '✉️ ' + t('flowTypeEmail')], ['http', '🌐 ' + t('flowTypeHttp')]].map(([v, l]) => `<option value="${v}" ${d.type === v ? 'selected' : ''} ${String(d.target) !== 'main' && v === 'condition' ? 'disabled' : ''}>${l}</option>`).join('')}
          </select></div>
        ${d.type === 'tool' ? `<div class="field"><label>${t('flowStepTool')}</label>
          <select data-sbind="tool" data-srerender="1" style="${FLOW_SEL}">${FLOW_TOOLS.map((tl) => `<option value="${tl}" ${d.tool === tl ? 'selected' : ''}>${t('flowTool_' + tl)}</option>`).join('')}</select></div>` : ''}
      </div>
      <div id="flowStepFields">${flowStepFieldsHtml(d)}</div>
      <p class="muted" style="margin:8px 0 0">${t('flowVarsHint')}</p>
      <button class="btn ghosty" id="addStepBtn" style="width:100%">${F.editStep ? t('flowUpdateStep') : t('flowAddStep')}</button>
      ${F.editStep ? `<button class="link-btn" id="flowCancelStepEdit" style="margin-top:6px">${t('flowCancelEdit')}</button>` : ''}
    </div>`;
}
function flowDraftStepFieldsHtml(st, i) {
  const inp = (field, val, type, label) => `<div class="field"><label>${label}</label><input data-didx="${i}" data-dfield="${field}" type="${type || 'text'}" value="${esc(val ?? '')}"></div>`;
  const area = (field, val, label) => `<div class="field"><label>${label}</label><textarea data-didx="${i}" data-dfield="${field}" rows="3" style="${FLOW_TA}">${esc(val ?? '')}</textarea></div>`;
  if (st.type === 'ai') return area('prompt', st.prompt, t('flowFieldPrompt')) + inp('retries', st.retries, 'number', t('flowFieldRetries'));
  if (st.type === 'tool') return `<p class="muted" style="margin:4px 0 0">🛠️ ${esc(t('flowTool_' + st.tool))} · <code>${esc(JSON.stringify(st.args || {}))}</code></p>`;
  if (st.type === 'condition') return inp('text', st.text, 'text', t('flowFieldText')) + (Array.isArray(st.elseSteps) && st.elseSteps.length ? `<div class="flow-else"><p class="flow-else-title">${t('flowElseTitle')}</p>${st.elseSteps.map((es) => `<p class="muted" style="margin:2px 0">${flowStepLabel(es)}</p>`).join('')}</div>` : '');
  if (st.type === 'notify') return inp('text', st.text, 'text', t('flowFieldText'));
  if (st.type === 'approval') return inp('timeoutHours', st.timeoutHours, 'number', t('flowFieldTimeoutHours'));
  if (st.type === 'delay') return inp('minutes', st.minutes, 'number', t('flowFieldMinutes'));
  if (st.type === 'email') return inp('to', st.to, 'text', t('flowFieldTo')) + inp('subject', st.subject, 'text', t('flowFieldSubject')) + area('body', st.body, t('flowFieldBody'));
  if (st.type === 'http') return inp('url', st.url, 'text', t('flowFieldUrl')) + area('body', st.body, t('flowFieldBody'));
  return '';
}
function flowAiTabHtml(F) {
  const dr = F.draft;
  const draftHtml = dr ? `
    <div class="section-title"><h2>${t('flowAiDraftTitle')}</h2></div>
    ${dr.warnings && dr.warnings.length ? `<div class="card" style="cursor:default;margin-bottom:10px"><h4 style="margin:0 0 6px">⚠️ ${t('flowAiWarningsTitle')}</h4>${dr.warnings.map((w) => `<p class="muted" style="margin:4px 0">${esc(w)}</p>`).join('')}</div>` : ''}
    <div class="field"><label>${t('flowNameLabel')}</label><input data-dname="1" type="text" maxlength="80" value="${esc(dr.draft.name || '')}"></div>
    <p class="muted" style="margin:0 0 8px">${esc(flowTriggerSummary({ trigger_type: dr.draft.triggerType, triggerConfig: dr.draft, scheduleKind: dr.draft.scheduleKind, time: dr.draft.time, timezone: dr.draft.timezone }))}</p>
    <p class="muted" style="margin:0 0 8px">${t('flowAiFieldNote')}</p>
    ${dr.draft.steps.map((st, i) => `<div class="flow-step"><div class="flow-step-head"><span class="lbl">${i + 1}. ${flowStepLabel(st)}</span><button data-draft-del="${i}" aria-label="remove">✕</button></div>${flowDraftStepFieldsHtml(st, i)}</div>`).join('')}
    <button class="btn" id="flowAiSave" style="width:100%">${t('flowAiSaveBtn')}</button>
    <button class="btn ghosty" id="flowAiDiscard" style="width:100%;margin-top:8px">${t('flowAiDiscardBtn')}</button>` : '';
  return `
    <div class="section-title"><h2>🤖 ${t('flowAiTitle')}</h2></div>
    <p class="muted" style="margin:0 2px 10px">${t('flowAiIntro')}</p>
    <div class="field"><textarea id="flowAiPrompt" rows="3" style="${FLOW_TA}" placeholder="${t('flowAiPromptPh')}">${esc(F.aiPrompt)}</textarea></div>
    <button class="btn" id="flowAiBuild" style="width:100%" ${F.aiBusy ? 'disabled' : ''}>${F.aiBusy ? t('flowAiBuilding') : t('flowAiBuildBtn')}</button>
    ${draftHtml}`;
}
function flowHistoryTabHtml(F, workflows) {
  const h = F.hist;
  const items = h.items.map((r) => {
    const ctx = (() => { try { return JSON.parse(r.context_json); } catch { return {}; } })();
    const open = h.openId === r.id;
    const detail = open ? (h.openSteps ? `<div class="flow-run-detail"><p class="muted" style="margin:0 0 4px">${t('flowHistStepsTitle')}</p>${h.openSteps.length ? h.openSteps.map((s) => `<div class="flow-run-step"><b>${esc(s.step_path)}</b> ${flowStatusIcon(s.status)} ${esc(flowStatusLabel(s.status))} · ${esc(s.step_type)}${s.attempts > 1 ? ' · ' + esc(t('flowHistAttempts', { n: s.attempts })) : ''}${s.output ? `<pre>${esc(String(s.output).slice(0, 500))}</pre>` : ''}${s.error ? `<pre style="color:#ff8fa3">${esc(String(s.error).slice(0, 500))}</pre>` : ''}</div>`).join('') : `<p class="muted" style="margin:0">${t('flowHistEmpty')}</p>`}</div>` : `<p class="muted" style="margin:6px 0 0">${t('thinking')}</p>`) : '';
    return `<div class="flow-run"><p style="margin:0"><b>#${r.id}</b> ${flowStatusIcon(r.status)} ${esc(flowStatusLabel(r.status))} <span class="muted">· ${esc(r.workflow_name || ('#' + r.workflow_id))} · ${esc(r.trigger)} · ${esc(String(r.started_at).slice(0, 16))}${flowRunDuration(r) ? ' · ' + flowRunDuration(r) : ''}</span></p>
    ${ctx.note ? `<p class="muted" style="margin:4px 0 0">${esc(ctx.note)}</p>` : ''}
    ${r.error ? `<p class="form-msg err" style="margin:4px 0 0;text-align:left">${esc(r.error)}</p>` : ''}
    ${flowRunActionsHtml(r)}
    <button class="link-btn" data-hopen="${r.id}" style="margin-top:6px">${t('flowHistStepsTitle')} ${open ? '▴' : '▾'}</button>${detail}</div>`;
  }).join('');
  return `
    <div class="row2" style="margin-bottom:12px">
      <select id="flowHistWf" style="${FLOW_SEL}"><option value="">${t('flowHistAllWorkflows')}</option>${workflows.map((w) => `<option value="${w.id}" ${String(h.workflowId) === String(w.id) ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select>
      <select id="flowHistStatus" style="${FLOW_SEL}"><option value="">${t('flowHistAllStatuses')}</option>${FLOW_RUN_STATUSES.map((s) => `<option value="${s}" ${h.status === s ? 'selected' : ''}>${esc(flowStatusLabel(s))}</option>`).join('')}</select>
    </div>
    ${h.items.length ? items : `<p class="muted">${t('flowHistEmpty')}</p>`}
    ${h.items.length < h.total ? `<button class="btn ghosty" id="flowHistMore" style="width:100%">${t('flowHistLoadMore')} (${h.items.length}/${h.total})</button>` : ''}`;
}
function flowIntegrationsTabHtml(F, data) {
  if (!data) return `<p class="muted">${t('loadError')}</p>`;
  const chip = (it) => it.kind === 'action'
    ? (it.connected ? `<span class="tool-badge ok">${t('flowAvailable')}</span>` : `<span class="tool-badge pend">${t('flowNotConnected')}</span>`)
    : (it.connected ? `<span class="tool-badge ok">${t('flowConnected')}</span>` : `<span class="tool-badge pend">${t('flowNotConnected')}</span>`);
  return `
    <p class="muted" style="margin:0 2px 12px">${t('flowIntIntro')}</p>
    ${!data.vaultConfigured ? `<div class="card" style="cursor:default;margin-bottom:10px"><p class="muted" style="margin:0">${t('flowVaultOff')}</p></div>` : ''}
    ${data.integrations.map((it) => `<div class="card" style="cursor:default;margin-bottom:10px">
      <div class="flow-wf-head"><h4 style="margin:0">${esc(it.name)}</h4><span>${chip(it)}${it.flowUsable ? '' : ` <span class="tool-badge pend">${t('flowNotUsable')}</span>`}</span></div>
      <p class="muted" style="margin:6px 0 0">${esc(it.detail)}</p>
      ${it.connections && it.connections.length ? it.connections.map((c) => `<p class="muted" style="margin:4px 0 0">🔐 ${esc(c.label || it.name)} ····${esc(c.secretHint)}${c.lastUsedAt ? ' · ' + esc(String(c.lastUsedAt).slice(0, 10)) : ''}</p>`).join('') : ''}
      ${it.kind === 'connector' && !it.connected ? `<button class="btn ghosty" data-flow-manage="${it.id}" style="width:100%;margin-top:10px">${t('flowManageBtn')}</button>` : ''}
    </div>`).join('')}`;
}
function flowSettingsTabHtml(F, notes, unread, reminders, settings) {
  return `
    ${settings ? `<div class="list" style="margin-bottom:14px"><div class="switch-row"><span>${t('flowNotifPref')}<small>${t('flowNotifPrefSub')}</small></span>
    <button class="switch" id="flowNotifSwitch" role="switch" aria-checked="${!!settings.notifications}" aria-label="${t('flowNotifPref')}"></button></div></div>` : ''}
    ${unread ? `<div class="card" style="cursor:default;margin-bottom:12px"><h4 style="margin:0 0 6px">🔔 ${t('notificationsTitle')} (${unread})</h4>${notes.slice(0, 5).map((n) => `<p style="margin:4px 0"><b>${esc(n.title)}</b><br><span class="muted">${esc(n.body)}</span></p>`).join('')}<button class="btn" id="markReadBtn" style="width:100%;margin-top:6px">${t('markReadBtn')}</button></div>` : ''}
    <div class="section-title"><h2>⏰ ${t('remindersTitle')}</h2></div>
    ${reminders.length ? reminders.map((r) => `<div class="row-card"><span class="tile t-flow">⏰</span><span><h3>${esc(r.text)}</h3><p>${esc(String(r.due_at).slice(0, 16).replace('T', ' '))}${r.done_at ? ' · ✅' : ''}</p></span>${!r.done_at ? `<button class="btn" data-rem-done="${r.id}" style="margin:0 0 0 auto;padding:8px 14px">${t('doneBtn')}</button>` : ''}</div>`).join('') : `<p class="muted">${t('remindersEmpty')}</p>`}
    <div class="chat-bar" style="margin-top:10px"><input id="remText" type="text" maxlength="500" placeholder="${t('reminderTextPh')}"><input id="remWhen" type="datetime-local" style="max-width:190px"><button class="btn" id="remAddBtn" style="padding:12px 16px">${t('addBtn')}</button></div>`;
}

async function flowView(opts) {
  const keepScroll = !!(opts && opts.keepScroll);
  const prevY = window.scrollY;
  navRegister('flow', () => flowView());
  state.view = 'flow';
  const F = flowUi();
  if (!F.form) { F.form = flowBlankForm(); F.step = flowBlankStep(); }
  const tok = (state.flowTok = (state.flowTok || 0) + 1);
  const [wf, nt, rm] = await Promise.all([apiGet('/api/workflows'), apiGet('/api/notifications'), apiGet('/api/reminders')]);
  if (state.view !== 'flow' || tok !== state.flowTok) return;
  const workflows = wf.ok ? wf.data.workflows : [];
  const recentRuns = wf.ok ? wf.data.runs : [];
  const notes = nt.ok ? nt.data.notifications : [];
  const unread = nt.ok ? nt.data.unread : 0;
  const reminders = rm.ok ? rm.data.reminders : [];
  let stats = null; let integrations = null; let settings = null;
  if (F.tab === 'flows') { const r = await apiGet('/api/flow/stats'); if (r.ok) stats = r.data; }
  if (F.tab === 'integrations') { const r = await apiGet('/api/flow/integrations'); if (r.ok) integrations = r.data; }
  if (F.tab === 'settings') { const r = await apiGet('/api/me/summary'); if (r.ok) settings = r.data.settings; }
  if (F.tab === 'history' && !F.hist.loaded) await flowLoadHistory(F, false);
  if (state.view !== 'flow' || tok !== state.flowTok) return;
  const waitingRuns = recentRuns.filter((r) => r.status === 'waiting_approval');
  if (F.tab === 'create') {
    // Keep the composer's "add to" target honest: it must point at a
    // condition step that still exists (deleting/reordering steps can
    // stale it), and a condition cannot be ADDED into an else list
    // from this form — the type silently becomes Notify instead of
    // the step being dropped (nested conditions remain available to
    // edits of existing steps and to the AI Builder).
    const tgt = String(F.step.target);
    if (tgt !== 'main') {
      const cond = F.form.steps[Number(tgt)];
      if (!cond || cond.type !== 'condition') F.step.target = 'main';
      else if (F.step.type === 'condition' && !F.editStep) F.step.type = 'notify';
    }
  }
  if (F.tab === 'create' && F.canvasMode === 'canvas') {
    // Step E: open (or restore) the canvas for this workflow, then
    // notice steps that changed outside the canvas ops — the shared
    // composer add/update and Import both land here — and fold them
    // into the canvas with one history entry + autosave.
    // New steps in canvas mode always append to the main chain
    // (the "add to else" target is a list-tab control).
    if (!F.editStep) F.step.target = 'main';
    flowCanvasOpen(F);
    const C = F.canvas;
    if (C) {
      const now = JSON.stringify(F.form.steps);
      if (now !== C.lastStepsJson) {
        C.hist = FlowCanvas.historyPush(C.hist, F.form.steps);
        flowCanvasRebuild(F);
        flowCanvasAutosave(F);
      }
    }
  }
  const tabs = [['flows', t('myWorkflows')], ['create', F.form.mode === 'edit' ? t('flowEditTitle') : t('flowTabCreate')], ['ai', t('flowTabAi')], ['history', t('flowTabHistory')], ['integrations', t('flowTabIntegrations')], ['settings', t('flowTabSettings') + (unread ? ' (' + unread + ')' : '')]];
  const body = F.tab === 'flows' ? flowFlowsTabHtml(F, workflows, stats, waitingRuns)
    : F.tab === 'create' ? flowCreateTabHtml(F)
    : F.tab === 'ai' ? flowAiTabHtml(F)
    : F.tab === 'history' ? flowHistoryTabHtml(F, workflows)
    : F.tab === 'integrations' ? flowIntegrationsTabHtml(F, integrations)
    : flowSettingsTabHtml(F, notes, unread, reminders, settings);
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>⚡ ${t('flowTitle')}</h2><span>${workflows.length}</span></div>
    <p class="muted" style="margin:0 2px 12px">${t('flowIntro')}</p>
    <div class="flow-tabs" role="group">${tabs.map(([k, label]) => `<button data-ftab="${k}" aria-pressed="${F.tab === k}">${esc(label)}</button>`).join('')}</div>
    <p class="form-msg${F.msg ? (F.msg.ok ? ' ok' : ' err') : ''}" id="flowMsg">${F.msg ? esc(F.msg.text) : ''}</p>
    ${body}`;
  const msg = (text, ok) => { F.msg = text ? { text, ok: !!ok } : null; const m = document.getElementById('flowMsg'); if (m) { m.textContent = text || ''; m.className = 'form-msg' + (text ? (ok ? ' ok' : ' err') : ''); } };
  const invalidateHist = () => { F.hist.loaded = false; F.hist.items = []; F.hist.openId = null; F.hist.openSteps = null; };
  $app.querySelectorAll('[data-ftab]').forEach((b) => b.onclick = () => { F.tab = b.dataset.ftab; F.msg = null; haptic('select'); flowView(); });
  /* ---- run actions (shared by My Flows approvals + History) ---- */
  $app.querySelectorAll('[data-approve]').forEach((b) => b.onclick = async () => { await apiSend('/api/workflows/runs/' + b.dataset.approve + '/approve', 'POST', {}); invalidateHist(); flowView({ keepScroll: true }); });
  $app.querySelectorAll('[data-reject]').forEach((b) => b.onclick = async () => { await apiSend('/api/workflows/runs/' + b.dataset.reject + '/reject', 'POST', {}); invalidateHist(); flowView({ keepScroll: true }); });
  $app.querySelectorAll('[data-retry]').forEach((b) => b.onclick = async () => { await apiSend('/api/workflows/runs/' + b.dataset.retry + '/retry', 'POST', {}); invalidateHist(); flowView({ keepScroll: true }); });
  $app.querySelectorAll('[data-cancel-run]').forEach((b) => b.onclick = async () => { await apiSend('/api/workflows/runs/' + b.dataset.cancelRun + '/cancel', 'POST', {}); invalidateHist(); flowView({ keepScroll: true }); });
  /* ---- My Flows tab ---- */
  const si = document.getElementById('flowSearch');
  if (si) si.addEventListener('input', () => { F.query = si.value; const pos = si.selectionStart; flowView({ keepScroll: true }).then(() => { const n = document.getElementById('flowSearch'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* noop */ } } }); });
  const fSel = document.getElementById('flowFilterSel'); if (fSel) fSel.onchange = () => { F.filter = fSel.value; flowView({ keepScroll: true }); };
  const sSel = document.getElementById('flowSortSel'); if (sSel) sSel.onchange = () => { F.sort = sSel.value; flowView({ keepScroll: true }); };
  $app.querySelectorAll('[data-run-input]').forEach((el) => el.addEventListener('input', () => { F.runInputs[el.dataset.runInput] = el.value; }));
  $app.querySelectorAll('[data-run-wf]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.runWf;
    const input = (document.getElementById('runInput-' + id) || {}).value || '';
    const r = await apiSend('/api/workflows/' + id + '/run', 'POST', { input });
    if (!r.ok) msg(et(r.data.error) || t('loadError'), false); else msg(null);
    invalidateHist();
    flowView({ keepScroll: true });
  });
  $app.querySelectorAll('[data-toggle-wf]').forEach((b) => b.onclick = async () => {
    const w = workflows.find((x) => String(x.id) === b.dataset.toggleWf);
    if (!w) return;
    const next = !w.enabled;
    const r = await apiSend('/api/workflows/' + w.id, 'PUT', { enabled: next });
    if (!r.ok) { msg(et(r.data.error) || t('loadError'), false); return; }
    msg(null);
    flowView({ keepScroll: true });
  });
  $app.querySelectorAll('[data-edit-wf]').forEach((b) => b.onclick = () => {
    const w = workflows.find((x) => String(x.id) === b.dataset.editWf);
    if (!w) return;
    F.form = flowFormFromWorkflow(w); F.step = flowBlankStep(); F.editStep = null; F.msg = null; F.tab = 'create';
    F.canvas = null; F.canvasMode = 'list';
    haptic('select');
    flowView();
  });
  $app.querySelectorAll('[data-canvas-wf]').forEach((b) => b.onclick = () => {
    const w = workflows.find((x) => String(x.id) === b.dataset.canvasWf);
    if (!w) return;
    F.form = flowFormFromWorkflow(w); F.step = flowBlankStep(); F.editStep = null; F.msg = null; F.tab = 'create';
    F.canvas = null; F.canvasMode = 'canvas';
    haptic('select');
    flowView();
  });
  $app.querySelectorAll('[data-del-wf]').forEach((b) => b.onclick = () => {
    const w = workflows.find((x) => String(x.id) === b.dataset.delWf);
    if (!w) return;
    openConfirm({ title: t('deleteBtn'), text: t('flowDeleteConfirm', { name: w.name }), okLabel: t('deleteBtn'), onOk: async () => { const r = await apiSend('/api/workflows/' + w.id, 'DELETE', {}); if (!r.ok) return false; invalidateHist(); flowView({ keepScroll: true }); return true; } });
  });
  $app.querySelectorAll('[data-hook-toggle]').forEach((b) => b.onclick = () => { const id = b.dataset.hookToggle; F.revealed[id] = !F.revealed[id]; flowView({ keepScroll: true }); });
  $app.querySelectorAll('[data-hook-copy]').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.hookUrl); const old = b.textContent; b.textContent = '✓ ' + t('copiedMsg'); setTimeout(() => { b.textContent = old; }, 1600); } catch { /* clipboard unavailable */ } });
  /* ---- Create / Edit tab ---- */
  $app.querySelectorAll('[data-fbind]').forEach((el) => {
    el.addEventListener('input', () => { F.form[el.dataset.fbind] = el.value; });
    el.addEventListener('change', () => { F.form[el.dataset.fbind] = el.value; if (el.dataset.frerender) flowView({ keepScroll: true }); });
  });
  $app.querySelectorAll('[data-sbind]').forEach((el) => {
    el.addEventListener('input', () => { F.step[el.dataset.sbind] = el.value; });
    el.addEventListener('change', () => { F.step[el.dataset.sbind] = el.value; if (el.dataset.srerender) flowView({ keepScroll: true }); });
  });
  $app.querySelectorAll('[data-scheck]').forEach((el) => {
    el.addEventListener('change', () => { F.step[el.dataset.scheck] = el.checked; });
  });
  const flowListOf = (listKey) => {
    if (listKey === 'main') return F.form.steps;
    // Step E: list keys walk nested else branches — 'else-1' is
    // steps[1].elseSteps, 'else-1-0' is steps[1].elseSteps[0].elseSteps.
    // A missing link (stale key) yields null, never a crash.
    if (typeof listKey !== 'string' || !listKey.startsWith('else-')) return null;
    const parts = listKey.slice(5).split('-').map((n) => Number(n));
    if (parts.some((n) => !Number.isInteger(n) || n < 0)) return null;
    let list = F.form.steps;
    for (let k = 0; k < parts.length; k++) {
      const step = list[parts[k]];
      if (!step || step.type !== 'condition' || !Array.isArray(step.elseSteps)) return null;
      list = step.elseSteps;
    }
    return list;
  };
  $app.querySelectorAll('[data-step-move]').forEach((b) => b.onclick = () => {
    const list = flowListOf(b.dataset.list); if (!list) return;
    const i = Number(b.dataset.idx); const j = i + Number(b.dataset.stepMove);
    if (j < 0 || j >= list.length) return;
    const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    if (F.editStep && F.editStep.list === b.dataset.list) { if (F.editStep.idx === i) F.editStep.idx = j; else if (F.editStep.idx === j) F.editStep.idx = i; }
    else if (F.editStep && b.dataset.list === 'main') { F.editStep = null; F.step = flowBlankStep(); }
    flowView({ keepScroll: true });
  });
  $app.querySelectorAll('[data-step-edit]').forEach((b) => b.onclick = () => {
    const list = flowListOf(b.dataset.list); const st = list && list[Number(b.dataset.idx)];
    if (!st) return;
    F.step = flowStepToDraft(st);
    F.editStep = { list: b.dataset.list, idx: Number(b.dataset.idx) };
    flowView({ keepScroll: true });
  });
  $app.querySelectorAll('[data-step-del]').forEach((b) => b.onclick = () => {
    const list = flowListOf(b.dataset.list); if (!list) return;
    const idx = Number(b.dataset.idx);
    list.splice(idx, 1);
    if (F.editStep && F.editStep.list === b.dataset.list) {
      if (F.editStep.idx === idx) { F.editStep = null; F.step = flowBlankStep(); }
      else if (F.editStep.idx > idx) F.editStep.idx -= 1;
    } else if (F.editStep && b.dataset.list === 'main') { F.editStep = null; F.step = flowBlankStep(); }
    flowView({ keepScroll: true });
  });
  const cancelStepEdit = document.getElementById('flowCancelStepEdit');
  if (cancelStepEdit) cancelStepEdit.onclick = () => { F.editStep = null; F.step = flowBlankStep(); if (F.canvas) { F.canvas.sel = null; F.canvas.selStep = null; } flowView({ keepScroll: true }); };
  const addStepBtn = document.getElementById('addStepBtn');
  if (addStepBtn) addStepBtn.onclick = () => {
    const d = F.step;
    const errKey = flowStepErrorKey(d);
    if (errKey === 'flowStepTextRequired') { msg(t('flowStepTextRequired'), false); return; }
    if (errKey) { msg(t(errKey), false); return; }
    const built = flowBuildStep(d);
    // Step E: in canvas mode remember the built step so the node
    // rebuild after this render can keep it selected.
    if (F.canvasMode === 'canvas' && F.canvas) F.canvas.pendingSel = JSON.stringify(built);
    if (F.editStep) {
      const list = flowListOf(F.editStep.list);
      if (!list) { F.editStep = null; return; }
      if (built.type === 'condition' && list[F.editStep.idx] && Array.isArray(list[F.editStep.idx].elseSteps)) built.elseSteps = list[F.editStep.idx].elseSteps;
      list[F.editStep.idx] = built;
      F.editStep = null;
    } else if (String(d.target) === 'main') {
      F.form.steps.push(built);
    } else {
      const cond = F.form.steps[Number(d.target)];
      if (cond && cond.type === 'condition') { if (!Array.isArray(cond.elseSteps)) cond.elseSteps = []; cond.elseSteps.push(built); }
      else F.form.steps.push(built); // stale target — never drop the step
    }
    F.step = flowBlankStep();
    msg(null);
    flowView({ keepScroll: true });
  };
  const cancelEdit = document.getElementById('flowCancelEdit');
  if (cancelEdit) cancelEdit.onclick = () => { F.form = flowBlankForm(); F.step = flowBlankStep(); F.editStep = null; F.tab = 'flows'; F.canvas = null; F.canvasMode = 'list'; flowView(); };
  const wfSave = document.getElementById('wfCreateBtn');
  if (wfSave) wfSave.onclick = async () => {
    const form = F.form;
    const name = form.name.trim();
    if (!name || !form.steps.length) { msg(t('flowNeedSteps'), false); return; }
    const body = { name, steps: form.steps, triggerType: form.triggerType };
    if (form.triggerType === 'schedule') {
      body.scheduleKind = form.scheduleKind;
      if (form.scheduleKind === 'interval') body.intervalMinutes = Number(form.intervalMinutes || 60);
      else {
        body.time = form.time || '09:00'; body.timezone = form.timezone;
        if (form.scheduleKind === 'weekly') body.weekday = Number(form.weekday);
        if (form.scheduleKind === 'monthly') body.dayOfMonth = Number(form.dayOfMonth);
      }
    }
    if (form.triggerType === 'webhook' && form.webhookSecret) body.webhookSecret = form.webhookSecret;
    const r = form.mode === 'edit' ? await apiSend('/api/workflows/' + form.id, 'PUT', body) : await apiSend('/api/workflows', 'POST', body);
    if (!r.ok) { msg(et(r.data.error) || t('loadError'), false); return; }
    // Step E: a saved workflow has no pending draft — clear the
    // autosave for the saved id, the id it was edited as, and 'new'.
    flowCanvasClearDraft(form.id ?? 'new');
    if (r.data && r.data.workflow) flowCanvasClearDraft(r.data.workflow.id);
    F.canvas = null; F.canvasMode = 'list';
    F.form = flowBlankForm(); F.step = flowBlankStep(); F.editStep = null; F.tab = 'flows';
    F.msg = { text: t('flowSavedOk'), ok: true };
    flowView();
  };
  /* ---- Step E: canvas toolbar + sub-tabs ---- */
  $app.querySelectorAll('[data-cview]').forEach((b) => b.onclick = () => { F.canvasMode = b.dataset.cview; F.msg = null; haptic('select'); flowView({ keepScroll: true }); });
  const cvUndo = document.querySelector('[data-cv-undo]');
  if (cvUndo) cvUndo.onclick = () => {
    const C = window.FlowCanvas; if (!C || !F.canvas) return;
    const r = C.historyUndo(F.canvas.hist);
    if (!r.steps) return;
    F.canvas.hist = r.history; F.form.steps = r.steps;
    flowCanvasRebuild(F); flowCanvasAutosave(F);
    flowView({ keepScroll: true });
  };
  const cvRedo = document.querySelector('[data-cv-redo]');
  if (cvRedo) cvRedo.onclick = () => {
    const C = window.FlowCanvas; if (!C || !F.canvas) return;
    const r = C.historyRedo(F.canvas.hist);
    if (!r.steps) return;
    F.canvas.hist = r.history; F.form.steps = r.steps;
    flowCanvasRebuild(F); flowCanvasAutosave(F);
    flowView({ keepScroll: true });
  };
  const cvZin = document.querySelector('[data-cv-zin]');
  if (cvZin) cvZin.onclick = () => { if (!F.canvas) return; F.canvas.zoom = Math.min(1.5, Math.round((F.canvas.zoom + 0.1) * 10) / 10); flowView({ keepScroll: true }); };
  const cvZout = document.querySelector('[data-cv-zout]');
  if (cvZout) cvZout.onclick = () => { if (!F.canvas) return; F.canvas.zoom = Math.max(0.5, Math.round((F.canvas.zoom - 0.1) * 10) / 10); flowView({ keepScroll: true }); };
  const cvZreset = document.querySelector('[data-cv-zreset]');
  if (cvZreset) cvZreset.onclick = () => { if (!F.canvas) return; F.canvas.zoom = 1; F.canvas.panX = 0; F.canvas.panY = 0; flowView({ keepScroll: true }); };
  const cvExport = document.querySelector('[data-cv-export]');
  if (cvExport) cvExport.onclick = async () => {
    const C = window.FlowCanvas; if (!C) return;
    try {
      await navigator.clipboard.writeText(C.exportWorkflow(F.form));
      msg(t('flowCanvasExported'), true);
    } catch { msg(t('flowCanvasCopyFailed'), false); }
  };
  const cvImport = document.querySelector('[data-cv-import]');
  if (cvImport) cvImport.onclick = () => { if (!F.canvas) return; F.canvas.importOpen = !F.canvas.importOpen; flowView({ keepScroll: true }); };
  const cvImportText = document.getElementById('flowCanvasImportText');
  if (cvImportText) cvImportText.addEventListener('input', () => { if (F.canvas) F.canvas.importText = cvImportText.value; });
  const cvImportGo = document.querySelector('[data-cv-import-go]');
  if (cvImportGo) cvImportGo.onclick = () => {
    const C = window.FlowCanvas; if (!C || !F.canvas) return;
    const parsed = C.parseImport(F.canvas.importText || '');
    if (!parsed.ok) { msg(t('flowCanvasImportBad', { err: parsed.error }), false); return; }
    const d = parsed.data;
    F.form.name = d.name; F.form.triggerType = d.triggerType;
    F.form.scheduleKind = d.scheduleKind || 'interval';
    F.form.intervalMinutes = String(d.intervalMinutes ?? 60);
    F.form.time = d.time || '09:00'; F.form.timezone = d.timezone || 'Asia/Dhaka';
    F.form.weekday = String(d.weekday ?? 1); F.form.dayOfMonth = String(d.dayOfMonth ?? 1);
    F.form.steps = d.steps;
    F.editStep = null; F.step = flowBlankStep();
    F.canvas.importOpen = false; F.canvas.importText = '';
    F.canvas.sel = null; F.canvas.selStep = null;
    msg(t('flowCanvasImportOk'), true);
    flowView({ keepScroll: true });
  };
  const cvDiscard = document.querySelector('[data-discard-draft]');
  if (cvDiscard) cvDiscard.onclick = () => {
    if (!F.canvas) return;
    flowCanvasClearDraft(F.form.id ?? 'new');
    F.form = JSON.parse(JSON.stringify(F.canvas.pristine));
    F.step = flowBlankStep(); F.editStep = null;
    F.canvas = null;
    msg(t('flowCanvasDraftDiscarded'), true);
    flowView({ keepScroll: true });
  };
  if (F.tab === 'create' && F.canvasMode === 'canvas') flowCanvasBind(F);
  /* ---- AI Builder tab ---- */
  const aiPrompt = document.getElementById('flowAiPrompt');
  if (aiPrompt) aiPrompt.addEventListener('input', () => { F.aiPrompt = aiPrompt.value; });
  const aiBuild = document.getElementById('flowAiBuild');
  if (aiBuild) aiBuild.onclick = async () => {
    if (!F.aiPrompt.trim() || F.aiBusy) return;
    F.aiBusy = true;
    flowView({ keepScroll: true });
    const r = await apiSend('/api/flow/ai-build', 'POST', { prompt: F.aiPrompt.trim() });
    F.aiBusy = false;
    if (r.ok) { F.draft = r.data; F.msg = null; }
    else { F.draft = null; msg(et(r.data.error) || t('loadError'), false); }
    flowView({ keepScroll: true });
  };
  const dName = $app.querySelector('[data-dname]');
  if (dName) dName.addEventListener('input', () => { if (F.draft) F.draft.draft.name = dName.value; });
  $app.querySelectorAll('[data-didx]').forEach((el) => el.addEventListener('input', () => {
    if (!F.draft) return;
    const st = F.draft.draft.steps[Number(el.dataset.didx)];
    if (!st) return;
    const field = el.dataset.dfield;
    if (['minutes', 'timeoutHours', 'retries'].includes(field)) { const n = Number(el.value); if (el.value === '' || !Number.isFinite(n)) delete st[field]; else st[field] = n; }
    else st[field] = el.value;
  }));
  $app.querySelectorAll('[data-draft-del]').forEach((b) => b.onclick = () => { if (!F.draft) return; F.draft.draft.steps.splice(Number(b.dataset.draftDel), 1); flowView({ keepScroll: true }); });
  const aiSave = document.getElementById('flowAiSave');
  if (aiSave) aiSave.onclick = async () => {
    if (!F.draft) return;
    if (!F.draft.draft.steps.length || !String(F.draft.draft.name || '').trim()) { msg(t('flowNeedSteps'), false); return; }
    const r = await apiSend('/api/workflows', 'POST', F.draft.draft);
    if (!r.ok) { msg(et(r.data.error) || t('loadError'), false); return; }
    F.draft = null; F.aiPrompt = ''; F.tab = 'flows';
    F.msg = { text: t('flowAiSavedOk'), ok: true };
    flowView();
  };
  const aiDiscard = document.getElementById('flowAiDiscard');
  if (aiDiscard) aiDiscard.onclick = () => { F.draft = null; F.msg = null; flowView({ keepScroll: true }); };
  /* ---- History tab ---- */
  const hWf = document.getElementById('flowHistWf'); if (hWf) hWf.onchange = () => { F.hist.workflowId = hWf.value; invalidateHist(); flowView({ keepScroll: true }); };
  const hSt = document.getElementById('flowHistStatus'); if (hSt) hSt.onchange = () => { F.hist.status = hSt.value; invalidateHist(); flowView({ keepScroll: true }); };
  const hMore = document.getElementById('flowHistMore'); if (hMore) hMore.onclick = async () => { await flowLoadHistory(F, true); flowView({ keepScroll: true }); };
  $app.querySelectorAll('[data-hopen]').forEach((b) => b.onclick = async () => {
    const id = Number(b.dataset.hopen);
    if (F.hist.openId === id) { F.hist.openId = null; F.hist.openSteps = null; flowView({ keepScroll: true }); return; }
    F.hist.openId = id; F.hist.openSteps = null;
    flowView({ keepScroll: true });
    const r = await apiGet('/api/workflows/runs/' + id);
    if (state.view === 'flow' && F.hist.openId === id) { F.hist.openSteps = r.ok ? r.data.steps : []; flowView({ keepScroll: true }); }
  });
  /* ---- Integrations tab ---- */
  $app.querySelectorAll('[data-flow-manage]').forEach((b) => b.onclick = () => { state.vaultFocusProvider = b.getAttribute('data-flow-manage') || ''; navigate('account'); });
  /* ---- Settings tab ---- */
  const mr = document.getElementById('markReadBtn');
  if (mr) mr.onclick = async () => { await apiSend('/api/notifications/read', 'POST', {}); flowView({ keepScroll: true }); };
  const nsw = document.getElementById('flowNotifSwitch');
  if (nsw) nsw.onclick = async () => { const next = nsw.getAttribute('aria-checked') !== 'true'; nsw.setAttribute('aria-checked', String(next)); await apiSend('/api/me/settings', 'PUT', { notifications: next }); haptic(); };
  $app.querySelectorAll('[data-rem-done]').forEach((b) => b.onclick = async () => { await apiSend('/api/reminders/' + b.dataset.remDone + '/done', 'POST', {}); flowView({ keepScroll: true }); });
  const remAdd = document.getElementById('remAddBtn');
  if (remAdd) remAdd.onclick = async () => {
    const text = document.getElementById('remText').value.trim();
    const when = document.getElementById('remWhen').value;
    if (!text || !when) { msg(t('reminderNeedTextTime'), false); return; }
    const r = await apiSend('/api/reminders', 'POST', { text, dueAt: new Date(when).toISOString() });
    if (r.ok) flowView({ keepScroll: true }); else msg(et(r.data.error) || t('loadError'), false);
  };
  window.scrollTo({ top: keepScroll ? prevY : 0 });
}

/* ================= Phase 8 views: Academy + Studio ================= */
function reviewBlock(targetType, targetId) {
  return `<div class="card" style="margin-top:12px"><h4 style="margin:0 0 6px">⭐ ${t('reviewsTitle')}</h4>
    <p class="muted" style="margin:0" id="revSummary-${targetType}-${targetId}">${t('thinking')}</p>
    <div style="display:flex;gap:6px;margin:8px 0" id="revStars-${targetType}-${targetId}">${[1, 2, 3, 4, 5].map((n) => `<button class="btn" data-star="${n}" style="padding:8px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">☆ ${n}</button>`).join('')}</div>
    <div class="chat-bar"><input id="revComment-${targetType}-${targetId}" type="text" maxlength="1000" placeholder="${t('reviewPh')}"><button class="btn" id="revSend-${targetType}-${targetId}" style="padding:12px 16px">${t('reviewSend')}</button></div>
    <div id="revList-${targetType}-${targetId}"></div></div>`;
}
async function loadReviews(targetType, targetId) {
  const r = await apiGet(`/api/reviews?targetType=${targetType}&targetId=${targetId}`);
  const sum = document.getElementById(`revSummary-${targetType}-${targetId}`);
  const list = document.getElementById(`revList-${targetType}-${targetId}`);
  if (!r.ok || !sum) return;
  sum.textContent = r.data.count ? `★ ${r.data.average} · ${r.data.count}` : t('reviewsNone');
  if (list) list.innerHTML = r.data.reviews.map((x) => `<p style="margin:6px 0"><b>${'★'.repeat(x.rating)}</b> ${esc(x.comment || '')} <span class="muted">— ${esc(x.author || '')}</span></p>`).join('');
  let picked = 5;
  document.querySelectorAll(`#revStars-${targetType}-${targetId} [data-star]`).forEach((b) => b.onclick = () => { picked = Number(b.dataset.star); });
  const send = document.getElementById(`revSend-${targetType}-${targetId}`);
  if (send) send.onclick = async () => {
    const comment = document.getElementById(`revComment-${targetType}-${targetId}`).value;
    const res = await apiSend('/api/reviews', 'POST', { targetType, targetId, rating: picked, comment });
    if (res.ok) loadReviews(targetType, targetId);
  };
}

/* Owner-supplied referral promo copy — rendered verbatim in every locale
 * (never translated, never routed through i18n). */
const REFERRAL_PROMO_LINE = '🎁 ১০ দিনের মধ্যে ১০ জনকে রেফার করলেই পুরো কোর্স সম্পূর্ণ ফ্রি!';

async function academyView() {
  navRegister('academy', () => academyView());
  state.view = 'academy';
  const r = await apiGet('/api/courses');
  if (state.view !== 'academy') return;
  const courses = r.ok ? r.data.courses : [];
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>🎓 Onno Academy</h2><span>${courses.length}</span></div>
    <p class="muted" style="margin:0 2px 12px">${t('academyIntro')}</p>
    ${courses.length ? courses.map((c) => {
      const firstLine = (c.description || '').split('\n').map((s) => s.trim()).find((s) => s) || '';
      const excerpt = firstLine.length > 90 ? firstLine.slice(0, 90) + '…' : firstLine;
      const body = `<span class="tile t-academy">🎓</span><span><h3>${esc(c.title)}</h3><p>${c.lessons} ${t('lessonsWord')} · ${c.price_taka ? '৳' + c.price_taka : t('free')}${c.progress ? ' · ' + c.progress.percent + '%' : ''}${c.rating && c.rating.count ? ' · ★ ' + c.rating.average : ''}</p>${c.referralTracked && c.price_taka > 0 ? `<p style="color:var(--accent);font-weight:700">${esc(REFERRAL_PROMO_LINE)}</p><p class="muted" style="margin-top:2px">${t('unlockPayLineShort', { price: c.price_taka })}</p>` : ''}${excerpt ? `<p>${esc(excerpt)}</p>` : ''}</span>`;
      return c.coverUrl
        ? `<button class="row-card" data-course="${c.id}" style="display:block;padding:0;overflow:hidden"><img src="${esc(c.coverUrl)}" alt="" loading="lazy" decoding="async" style="width:100%;height:130px;object-fit:cover;display:block"><span style="display:flex;gap:13px;align-items:center;padding:15px">${body}</span></button>`
        : `<button class="row-card" data-course="${c.id}">${body}</button>`;
    }).join('') : emptyState(t('academyEmptyTitle'), t('academyEmptyText'))}`;
  $app.querySelectorAll('[data-course]').forEach((b) => b.onclick = () => courseView(Number(b.dataset.course)));
  window.scrollTo({ top: 0 });
}

async function courseView(id) {
  navRegister('course:' + id, () => courseView(id));
  state.view = 'course';
  const r = await apiGet('/api/courses/' + id);
  if (!r.ok) return gatedFail(t('loadError'));
  const c = r.data.course;
  const lessons = r.data.lessons;
  let unlockHtml = '';
  const ru = r.data.referralUnlock;
  if (ru && !r.data.enrolled) {
    unlockHtml = ru.unlocked
      ? `<div class="card" style="margin-bottom:10px"><h4 style="margin:0 0 4px">${t('refUnlockTitle')}</h4><p style="margin:0">${t('refUnlockDone')}</p></div>`
      : `<div class="card" style="margin-bottom:10px"><h4 style="margin:0 0 4px">${t('refUnlockTitle')}</h4>
        <p class="muted" style="margin:0 0 8px">${t('refUnlockProgress', { n: ru.verifiedInWindow, total: ru.required })} · ${ru.windowEndsAt ? t('refUnlockDaysLeft', { d: ru.daysLeft }) : t('refUnlockNoWindow')}</p>
        <div class="field" style="margin:0"><label>${t('refUnlockLinkLbl')}</label><input readonly value="${esc(ru.link)}"></div></div>`;
  }
  // The two unlock paths, presented together (owner's decision): paying
  // ৳299 manually OR the referral challenge. The promo line is the owner's
  // exact wording for the referral path; the detailed referral card follows
  // below and the manual-payment card further down — this block is the
  // at-a-glance pairing of both options.
  const promoHtml = (ru && !r.data.enrolled)
    ? `<div class="card" style="border:1px solid var(--accent);margin-bottom:10px"><h4 style="margin:0 0 6px">${t('unlockWaysTitle')}</h4><p style="margin:0 0 4px">${t('unlockPayLine', { price: c.price_taka })}</p><p style="margin:0;color:var(--accent);font-weight:700">${esc(REFERRAL_PROMO_LINE)}</p></div>`
    : '';
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>🎓 ${esc(c.title)}</h2></div>
    ${c.coverUrl ? `<img src="${esc(c.coverUrl)}" alt="" decoding="async" style="width:100%;height:210px;object-fit:cover;border-radius:20px;border:1px solid var(--border);margin-bottom:12px">` : ''}
    ${c.description ? `<p class="muted" style="margin:0 2px 10px;white-space:pre-wrap">${esc(c.description)}</p>` : ''}
    <p class="muted" id="courseProgressLine" style="margin:0 2px 12px">${c.price_taka ? '৳' + c.price_taka : t('free')} · ${r.data.progress ? r.data.progress.done + '/' + r.data.progress.total + ' · ' + r.data.progress.percent + '%' : ''}</p>
    ${Array.isArray(c.highlights) && c.highlights.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:0 2px 12px">${c.highlights.map((h) => `<span class="chip" style="margin-top:0">${esc(h)}</span>`).join('')}</div>` : ''}
    ${r.data.certificate ? `<a class="btn" href="/certificates/${encodeURIComponent(r.data.certificate.code)}" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none;margin:0 2px 12px">${t('certView')}</a>` : `<div class="card" style="border:1px dashed var(--border);margin:0 2px 12px"><p style="margin:0">${r.data.progress && r.data.progress.total > 0 && r.data.progress.done > 0 && r.data.progress.done < r.data.progress.total ? t('certLockedProgress', { n: r.data.progress.total - r.data.progress.done }) : t('certLockedStart')}</p></div>`}
    ${r.data.enrolled ? '' : `<button class="btn" id="enrollBtn" style="width:100%">${t('enrollBtn')}</button><p class="form-msg" id="courseMsg"></p>`}
    ${promoHtml}
    ${unlockHtml}
    <div id="mfsCourseBox"></div>
    ${lessons.map((l) => `<div class="card" id="lesson-card-${l.id}" style="margin-bottom:8px"><h4 style="margin:0 0 4px"><span class="lesson-state-icon">${l.done ? '✅' : '📖'}</span> ${esc(l.title)}</h4>
      ${l.content != null ? `<div style="white-space:pre-wrap">${linkify(esc(l.content))}</div>${l.done ? '' : `<button class="btn" data-lesson-done="${l.id}" style="width:100%;margin-top:8px">${t('markDoneBtn')}</button>`}` : `<p class="muted" style="margin:0">${t('lessonLocked')}</p>`}</div>`).join('')}
    <div id="certBox"></div>
    ${reviewBlock('course', id)}`;
  const eb = document.getElementById('enrollBtn');
  if (eb) eb.onclick = async () => {
    const res = await apiSend('/api/courses/' + id + '/enroll', 'POST', {});
    const m = document.getElementById('courseMsg');
    if (!res.ok) { if (m) { m.textContent = et(res.data.error) || t('loadError'); m.className = 'form-msg err'; } return; }
    courseView(id);
  };
  $app.querySelectorAll('[data-lesson-done]').forEach((b) => b.onclick = async () => {
    const lessonId = b.dataset.lessonDone;
    b.disabled = true;
    const res = await apiSend(`/api/courses/${id}/lessons/${lessonId}/done`, 'POST', {});
    if (!res.ok) { b.disabled = false; return; }
    // Update IN PLACE — re-rendering the whole view (the old behavior) reset
    // the scroll position to the top and lost the student's place.
    const card = document.getElementById('lesson-card-' + lessonId);
    if (card) {
      const icon = card.querySelector('.lesson-state-icon');
      if (icon) icon.textContent = '✅';
    }
    b.remove();
    const p = res.data.progress;
    const line = document.getElementById('courseProgressLine');
    if (line && p) line.textContent = `${c.price_taka ? '৳' + c.price_taka : t('free')} · ${p.done}/${p.total} · ${p.percent}%`;
    if (res.data.certificate) {
      const box = document.getElementById('certBox');
      if (box) box.innerHTML = `<div class="card" style="border:1px solid var(--accent)"><h4 style="margin:0 0 4px">🏆 ${t('certTitle')}</h4><p style="margin:0 0 8px">${t('certCode')}: <b>${esc(res.data.certificate.code)}</b></p><a href="/certificates/${encodeURIComponent(res.data.certificate.code)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:700">${t('certView')}</a></div>`;
    }
  });
  if (c.price_taka && c.price_taka > 0 && !r.data.enrolled) loadMfsCourse(id, c.price_taka);
  loadReviews('course', id);
  window.scrollTo({ top: 0 });
}

/* Manual MFS payment card for a priced course (bKash/Nagad/...). Honest by
 * construction: numbers come only from the owner's configured methods —
 * when none are configured the card says so and invents nothing. A claim
 * unlocks the course only after verification (SMS match or owner review). */
async function loadMfsCourse(courseId, priceTaka) {
  const box = document.getElementById('mfsCourseBox');
  if (!box) return;
  const [m, cl] = await Promise.all([apiGet('/api/payments/mfs/methods'), apiGet('/api/payments/mfs/claims')]);
  if (!document.getElementById('mfsCourseBox')) return;
  const claims = cl.ok ? (cl.data.claims || []).filter((x) => x.purpose === 'course' && Number(x.course_id) === courseId) : [];
  const mine = claims.find((x) => ['PENDING_VERIFICATION', 'UNDER_REVIEW', 'AUTO_VERIFIED', 'MANUALLY_APPROVED'].includes(x.status)) || claims[0];
  const statusText = (s) => s === 'UNDER_REVIEW' ? t('mfsCourseReview')
    : (s === 'AUTO_VERIFIED' || s === 'MANUALLY_APPROVED') ? t('mfsCourseApproved')
    : s === 'REJECTED' ? t('mfsCourseRejected') : t('mfsCoursePending');
  if (mine && ['PENDING_VERIFICATION', 'UNDER_REVIEW', 'AUTO_VERIFIED', 'MANUALLY_APPROVED'].includes(mine.status)) {
    box.innerHTML = `<div class="card" style="margin-bottom:10px"><h4 style="margin:0 0 4px">${t('mfsCourseTitle')}</h4><p style="margin:0">${statusText(mine.status)}</p></div>`;
    return;
  }
  const methods = m.ok ? (m.data.methods || []) : [];
  if (!methods.length) {
    box.innerHTML = `<div class="card" style="margin-bottom:10px"><h4 style="margin:0 0 4px">${t('mfsCourseTitle')}</h4><p class="muted" style="margin:0">${t('mfsCourseNoMethods')}</p></div>`;
    return;
  }
  box.innerHTML = `<div class="card" style="margin-bottom:10px"><h4 style="margin:0 0 6px">${t('mfsCourseTitle')}</h4>
    ${mine && mine.status === 'REJECTED' ? `<p class="form-msg err" style="margin:0 0 8px">${t('mfsCourseRejected')}</p>` : ''}
    <p style="margin:0 0 8px"><b>${t('mfsCourseAmount', { n: priceTaka })}</b></p>
    <div class="field"><label>${t('mfsCourseMethod')}</label>
      ${methods.map((x, i) => `<label style="display:block;margin:4px 0"><input type="radio" name="mfsMethod" value="${esc(x.method)}" ${i === 0 ? 'checked' : ''}> <b>${esc(x.displayName)}</b> — ${t('mfsCourseSendTo', { number: x.number })}${x.instructions ? `<br><span class="muted">${esc(x.instructions)}</span>` : ''}</label>`).join('')}
    </div>
    <div class="field"><label>${t('mfsCourseSenderPh')}</label><input id="mfsSender" type="tel" maxlength="13" placeholder="01XXXXXXXXX"></div>
    <div class="field"><label>${t('mfsCourseTrxPh')}</label><input id="mfsTrx" type="text" maxlength="20"></div>
    <button class="btn" id="mfsSubmit" style="width:100%">${t('mfsCourseSubmit')}</button>
    <p class="form-msg" id="mfsMsg"></p></div>`;
  const sb = document.getElementById('mfsSubmit');
  if (sb) sb.onclick = async () => {
    const method = (box.querySelector('input[name="mfsMethod"]:checked') || {}).value || methods[0].method;
    const senderNumber = document.getElementById('mfsSender').value.trim();
    const providerTrxId = document.getElementById('mfsTrx').value.trim();
    const res = await apiSend('/api/payments/mfs/claim', 'POST', { method, senderNumber, providerTrxId, amountPaisa: priceTaka * 100, purpose: 'course', courseId });
    const msg = document.getElementById('mfsMsg');
    if (!res.ok) { if (msg) { msg.textContent = et(res.data.error) || res.data.error || t('loadError'); msg.className = 'form-msg err'; } return; }
    loadMfsCourse(courseId, priceTaka);
  };
}

async function studioView() {
  navRegister('studio', () => studioView());
  state.view = 'studio';
  const r = await apiGet('/api/studio/projects');
  if (state.view !== 'studio') return;
  if (!r.ok) return gatedFail(t('loadError'));
  const __flash = window.__studioFlash || null; window.__studioFlash = null;
  const projects = r.data.projects;
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>🛠️ Onno Studio</h2><span>${projects.length}</span></div>
    ${__flash ? `<p class="form-msg err" style="margin:0 2px 10px">${esc(__flash)}</p>` : ''}
    <p class="muted" style="margin:0 2px 12px">${t('studioIntro')}</p>
    <div class="field"><label for="studioName">${t('projectName')}</label><input id="studioName" type="text" maxlength="100" placeholder="${t('projectNamePh')}"></div>
    <div class="field"><label for="studioPrompt">${t('studioPromptLabel')}</label><textarea id="studioPrompt" rows="8" placeholder="${t('studioPromptPh')}" style="min-height:180px;line-height:1.55"></textarea>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;gap:8px">
        <span class="muted" id="studioCharCount" style="font-size:12px"></span>
        <span style="display:flex;gap:6px">
          <button class="btn" id="studioClearDraft" style="padding:6px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border);display:none">${t('clearDraft')}</button>
          <button class="btn" id="studioFsBtn" style="padding:6px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('ideaFullscreen')}</button>
        </span>
      </div>
    </div>
    <div class="field"><label for="studioKind">${t('projectType')}</label>
      <select id="studioKind" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><option value="website">${t('typeWebsite')}</option><option value="webapp">${t('typeWebApp')}</option><option value="mobile">${t('typeMobileApp')}</option><option value="other">${t('typeOther')}</option></select></div>
    <button class="btn" id="studioGenBtn" style="width:100%">${t('studioGenerate')}</button>
    <p class="form-msg" id="studioMsg"></p>
    <div id="studioJobBox"></div>
    <div class="card" style="margin:10px 0">
      <h4 style="margin:0 0 4px">${t('zipImportTitle')}</h4>
      <p class="muted" style="margin:0 0 8px">${t('zipImportNote')}</p>
      <label class="btn" style="display:block;text-align:center;padding:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('proImport')}<input id="studioImport" type="file" accept=".zip" style="display:none"></label>
    </div>
    <div id="studioFsOverlay" style="display:none;position:fixed;inset:0;z-index:60;background:var(--bg);padding:14px;flex-direction:column">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b>${t('studioPromptLabel')}</b><button class="btn" id="studioFsDone" style="padding:8px 14px">${t('doneBtn')}</button></div>
      <textarea id="studioPromptFs" style="flex:1;width:100%;line-height:1.6;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)" placeholder="${t('studioPromptPh')}"></textarea>
      <span class="muted" id="studioCharCountFs" style="font-size:12px;margin-top:6px"></span>
    </div>
    <div class="section-title"><h2>${t('studioProjects')}</h2></div>
    ${projects.length ? `<div class="field"><input id="studioSearch" type="search" placeholder="${t('wsSearchPh')}"></div>` : ''}
    ${projects.length ? projects.map((p) => `<div class="row-card" data-project-card data-name="${esc(p.name.toLowerCase())}"><span class="tile t-studio">${p.kind === 'app' ? '📱' : '🌐'}</span><span><h3>${esc(p.name)}</h3><p>${esc(String(p.updated_at).slice(0, 10))}</p></span><span style="margin:0 0 0 auto;display:flex;gap:6px"><button class="btn" data-studio-open="${p.id}" style="padding:8px 14px">${t('studioPreview')}</button><button class="btn" data-studio-del="${p.id}" style="padding:8px 14px;background:#b91c1c">✕</button></span></div>`).join('') : emptyState(t('studioEmptyTitle'), t('studioEmptyText'))}
    <div id="studioBillingBox"></div>`;
  const msg = (text, ok) => { const m = document.getElementById('studioMsg'); if (m) { m.textContent = text; m.className = 'form-msg' + (ok ? ' ok' : ' err'); } };
  /* --- Idea Box: draft preservation, counter, auto-expand, full-screen --- */
  const STUDIO_MAX = 50000;
  const draftKey = 'onno-studio-draft:' + ((tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) || 'web');
  const ta = document.getElementById('studioPrompt');
  const taFs = document.getElementById('studioPromptFs');
  const nameInput = document.getElementById('studioName');
  const clearBtn = document.getElementById('studioClearDraft');
  const counterText = (n) => n.toLocaleString() + ' / ' + STUDIO_MAX.toLocaleString() + ' ' + t('charsWord');
  const paintCounters = () => {
    const n = ta.value.length;
    const c1 = document.getElementById('studioCharCount'); if (c1) { c1.textContent = counterText(n); c1.style.color = n > STUDIO_MAX * 0.9 ? '#b91c1c' : ''; }
    const c2 = document.getElementById('studioCharCountFs'); if (c2) c2.textContent = counterText(taFs.value.length);
    if (clearBtn) clearBtn.style.display = (ta.value || nameInput.value) ? '' : 'none';
  };
  const kindInput = document.getElementById('studioKind');
  const saveDraft = () => { try { localStorage.setItem(draftKey, JSON.stringify({ prompt: ta.value, name: nameInput.value, kind: kindInput ? kindInput.value : undefined })); } catch (e) {} };
  if (kindInput) kindInput.addEventListener('change', saveDraft);
  const autoGrow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(Math.max(ta.scrollHeight, 180), 520) + 'px'; };
  const syncFrom = (src) => { const other = src === ta ? taFs : ta; other.value = src.value; paintCounters(); saveDraft(); if (src === ta) autoGrow(); };
  ta.addEventListener('input', () => syncFrom(ta));
  taFs.addEventListener('input', () => syncFrom(taFs));
  nameInput.addEventListener('input', () => { saveDraft(); paintCounters(); });
  try {
    const d = JSON.parse(localStorage.getItem(draftKey) || 'null');
    if (d && (d.prompt || d.name)) { ta.value = d.prompt || ''; taFs.value = ta.value; nameInput.value = d.name || ''; if (d.kind && kindInput) kindInput.value = d.kind; msg(t('draftRestored'), true); }
  } catch (e) {}
  paintCounters(); autoGrow();
  document.getElementById('studioFsBtn').onclick = () => { taFs.value = ta.value; document.getElementById('studioFsOverlay').style.display = 'flex'; paintCounters(); taFs.focus(); };
  document.getElementById('studioFsDone').onclick = () => { ta.value = taFs.value; document.getElementById('studioFsOverlay').style.display = 'none'; syncFrom(ta); ta.focus(); };
  clearBtn.onclick = () => {
    if (!confirm(t('clearDraft') + '?')) return;
    ta.value = ''; taFs.value = ''; nameInput.value = '';
    try { localStorage.removeItem(draftKey); } catch (e) {}
    paintCounters(); autoGrow();
  };
  /* Job watch: renders one generation job's progress into
   * #studioJobBox (elapsed time included, so a working job never
   * looks frozen at "0 ✓") and settles the view when it ends. Used
   * by Generate AND by the resume-on-entry path at the bottom of
   * this view — jobs are persisted server-side, and leaving the
   * page must not strand a running one invisibly (owner report
   * 2026-12-02: generation seemed stuck and Back felt like starting
   * over). The loop stops itself when the box leaves the DOM. */
  const showStudioJobFailed = (jobId, j) => {
    const box = document.getElementById('studioJobBox');
    if (!box) return;
    box.innerHTML = `<div class="card" style="margin:10px 0"><p class="form-msg err" style="margin:0 0 8px">${esc(et(j.error) || t('loadError'))}</p><button class="btn" id="studioJobRetry" style="width:100%">${t('retryBtn')}</button></div>`;
    document.getElementById('studioJobRetry').onclick = async () => {
      const r = await apiSend('/api/studio/jobs/' + jobId + '/retry', 'POST', {});
      if (r.ok && r.data.jobId) watchStudioJob(r.data.jobId);
      else { const m = box.querySelector('.form-msg'); if (m) m.textContent = et(r.data.error) || t('loadError'); }
    };
  };
  const watchStudioJob = (jobId, startedAt) => {
    const box = document.getElementById('studioJobBox');
    if (!box) return;
    const started = startedAt || Date.now();
    box.innerHTML = `<div class="card" style="margin:10px 0"><p class="form-msg ok" id="studioJobMsg" style="margin:0 0 8px">${t('genPlanning')}</p><button class="btn" id="studioJobCancel" style="width:100%">${t('cancelBtn')}</button></div>`;
    const jm = document.getElementById('studioJobMsg');
    let cancelling = false;
    document.getElementById('studioJobCancel').onclick = async () => {
      if (cancelling) return; cancelling = true;
      const b = document.getElementById('studioJobCancel'); if (b) { b.disabled = true; b.textContent = t('genCancelling'); }
      await apiSend('/api/studio/jobs/' + jobId + '/cancel', 'POST', {});
    };
    (async () => {
      for (;;) {
        await new Promise((r) => setTimeout(r, 2500));
        if (!box.isConnected) return; // user left — the job keeps running server-side; resume-on-entry picks it up again
        const jr = await apiGet('/api/studio/generate-pro/jobs/' + jobId);
        if (!jr.ok) { jm.textContent = t('loadError'); return; }
        const j = jr.data.job;
        const secs = Math.floor((Date.now() - started) / 1000);
        const el = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
        if (j.status === 'planning') jm.textContent = t('genPlanning') + ' · ' + el;
        else if (j.status === 'generating') jm.textContent = t('genBuilding') + ': ' + (j.doneFiles || []).length + ' ✓ · ' + (j.pendingFiles || []).length + ' … · ' + el;
        else if (j.status === 'done') {
          try { localStorage.removeItem(draftKey); } catch (e) {}
          if (j.missing && j.missing.length) window.__studioFlash = t('genIncomplete') + ' ' + j.missing.join(', ');
          studioView();
          return;
        } else if (j.status === 'cancelled') { jm.textContent = t('genCancelled'); const b = document.getElementById('studioJobCancel'); if (b) b.remove(); return; }
        else if (j.status === 'failed') { showStudioJobFailed(jobId, j); return; }
        if (Date.now() - started > 12 * 60 * 1000) {
          // Not an error: the job continues server-side and the
          // resume path will re-attach when the user returns.
          jm.textContent = t('genStillRunning');
          const b = document.getElementById('studioJobCancel'); if (b) b.remove();
          return;
        }
      }
    })();
  };
  document.getElementById('studioGenBtn').onclick = async () => {
    const prompt = ta.value.trim();
    if (!prompt) { msg(t('promptRequired'), false); ta.focus(); return; }
    if (prompt.length > STUDIO_MAX) { msg(prompt.length.toLocaleString() + ' / ' + STUDIO_MAX.toLocaleString() + ' ' + t('charsWord'), false); return; }
    const kindSel = document.getElementById('studioKind');
    const kind = kindSel.value === 'website' ? 'website' : 'app';
    const projectType = kindSel.options[kindSel.selectedIndex].text;
    const btn = document.getElementById('studioGenBtn');
    btn.disabled = true;
    msg(t('thinking'), true);
    try {
      const res = await apiSend('/api/studio/generate-pro', 'POST', { prompt, name: nameInput.value, kind, projectType });
      if (!res.ok) { msg(et(res.data.error) || t('loadError'), false); return; }
      if (res.data.mode === 'multi' && res.data.jobId) {
        watchStudioJob(res.data.jobId);
        return;
      }
      try { localStorage.removeItem(draftKey); } catch (e) {}
      studioView();
    } finally { btn.disabled = false; }
  };
  document.getElementById('studioImport').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    if (file.size > 9000000) { msg(t('zipImportNote'), false); return; }
    msg(t('thinking'), true);
    const buf = await file.arrayBuffer();
    let bin = ''; const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    const res = await apiSend('/api/studio/import', 'POST', { name: file.name.replace(/\.zip$/i, ''), zipBase64: btoa(bin) });
    if (!res.ok) { msg(et(res.data.error) || t('loadError'), false); return; }
    studioView();
  };
  $app.querySelectorAll('[data-studio-del]').forEach((b) => b.onclick = async () => { await apiSend('/api/studio/projects/' + b.dataset.studioDel, 'DELETE', {}); studioView(); });
  $app.querySelectorAll('[data-studio-open]').forEach((b) => b.onclick = () => studioWorkspace(Number(b.dataset.studioOpen)));
  const studioSearch = document.getElementById('studioSearch');
  if (studioSearch) studioSearch.oninput = () => { const q = studioSearch.value.trim().toLowerCase(); $app.querySelectorAll('[data-project-card]').forEach((c) => { c.style.display = !q || (c.dataset.name || '').includes(q) ? '' : 'none'; }); };
  /* Resume on entry: a generation job that is still running (or one
   * that failed within the last hour) is surfaced here with its
   * progress / error + retry — never a silent dead end. */
  (async () => {
    const r = await apiGet('/api/studio/jobs');
    if (!r.ok || state.view !== 'studio') return;
    const jobs = r.data.jobs || [];
    const active = jobs.find((j) => j.status === 'planning' || j.status === 'generating');
    if (active) { watchStudioJob(active.id, Date.parse(active.createdAt) || Date.now()); return; }
    const failed = jobs.find((j) => j.status === 'failed' && !j.projectId && Date.now() - (Date.parse(j.createdAt) || 0) < 60 * 60 * 1000);
    if (failed) showStudioJobFailed(failed.id, failed);
  })();
  loadBillingPanel();
  window.scrollTo({ top: 0 });
}

async function studioWorkspace(projectId) {
  navRegister('studioWs:' + projectId, () => studioWorkspace(projectId));
  state.view = 'studio-ws';
  const [proj, filesRes, depsRes] = await Promise.all([
    apiGet('/api/studio/projects/' + projectId),
    apiGet('/api/studio/projects/' + projectId + '/files'),
    apiGet('/api/hosting/deployments'),
  ]);
  if (state.view !== 'studio-ws') return;
  if (!proj.ok || !filesRes.ok) { state.view = 'studio'; return studioView(); }
  const project = proj.data.project;
  let files = filesRes.data.files;
  let versions = filesRes.data.versions || [];
  const myDep = (depsRes.ok ? depsRes.data.deployments : []).find((d) => d.projectId === projectId && d.kind === 'native' && d.status === 'live');
  $app.innerHTML = `
  <style>
    .ws-grid{display:flex;flex-direction:column;gap:10px}
    .ws-pane{display:none}
    .ws-pane.ws-active{display:block}
    .ws-tabs{display:flex;gap:6px;margin:10px 0 0}
    @media (min-width:900px){ .ws-grid{display:grid;grid-template-columns:260px 1fr 1.25fr;align-items:start} .ws-pane{display:block !important} .ws-tabs{display:none} }
  </style>
  <div class="section-title" style="margin-top:6px"><h2 id="wsTitle">🛠️ ${esc(project.name)}</h2></div>
  ${myDep ? `<p style="margin:4px 2px">🌐 ${t('proPublished')} <a href="${esc(myDep.url)}" target="_blank" rel="noopener">${esc(myDep.url)}</a></p>` : ''}
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0">
    <button class="btn" id="wsBack" style="padding:8px 12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('wsBack')}</button>
    <button class="btn" id="spPublish" style="padding:8px 12px">${t('proPublish')}</button>
    <button class="btn" id="spChecks" style="padding:8px 12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('proChecks')}</button>
    <button class="btn" id="spExport" style="padding:8px 12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('proExport')}</button>
  </div>
  <p class="form-msg" id="spMsg"></p>
  <div id="spChecksBox"></div>
  <div class="ws-tabs">
    <button class="btn" data-ws-tab="files" style="padding:8px 12px">${t('tabFiles')}</button>
    <button class="btn" data-ws-tab="editor" style="padding:8px 12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('tabEditor')}</button>
    <button class="btn" data-ws-tab="preview" style="padding:8px 12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('studioPreview')}</button>
  </div>
  <div class="ws-grid">
    <div class="ws-pane ws-active" id="wsPaneFiles">
      <div class="card">
        <h4 style="margin:0 0 6px">${t('proFiles')}</h4>
        <div id="spFileTree"></div>
        <h4 style="margin:14px 0 6px">${t('proVersions')}</h4>
        <div id="spVersions">${versions.length ? versions.map((v) => `<div class="row-card"><span><h3>${esc(v.label || 'version')}</h3><p>${esc(String(v.created_at).slice(0, 16))}</p></span><span style="margin:0 0 0 auto;display:flex;gap:6px"><button class="btn" data-sp-vdiff="${v.id}" style="padding:6px 12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('verDiff')}</button><button class="btn" data-sp-rollback="${v.id}" style="padding:6px 12px">${t('proRollback')}</button></span></div>`).join('') : '<p class="muted">—</p>'}</div>
      </div>
      <div class="card" style="margin-top:10px">
        <h4 style="margin:0 0 6px">${t('wsSettings')}</h4>
        <div class="field"><label for="wsName">${t('projectName')}</label><input id="wsName" type="text" maxlength="100" value="${esc(project.name)}"></div>
        <button class="btn" id="wsRename" style="width:100%">${t('wsRename')}</button>
        <button class="btn" id="wsDuplicate" style="width:100%;margin-top:6px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('wsDuplicate')}</button>
        <button class="btn" id="wsDelete" style="width:100%;margin-top:6px;background:#b91c1c">${t('wsDelete')}</button>
        <p class="muted" style="margin:8px 0 0">${project.kind === 'app' ? '📱' : '🌐'} · ${files.length} ${t('proFiles')} · ${esc(String(project.created_at || '').slice(0, 10))}</p>
        <h4 style="margin:14px 0 6px">${t('extRecord')}</h4>
        <div class="field"><select id="spExtProvider" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)"><option value="vercel">Vercel</option><option value="netlify">Netlify</option><option value="github-pages">GitHub Pages</option></select></div>
        <div class="field"><input id="spExtUrl" type="url" placeholder="${t('extRecordPh')}"></div>
        <button class="btn" id="spExtBtn" style="width:100%">${t('extRecord')}</button>
      </div>
      <div class="card" style="margin-top:10px">
        <h4 style="margin:0 0 6px">${t('assetsTitle')}</h4>
        <div id="spAssets"></div>
        <label class="btn" style="display:block;text-align:center;padding:9px;margin-top:8px">${t('assetsUpload')}<input id="spAssetFile" type="file" accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.ico,.woff,.woff2,.ttf,.otf,.mp4,.webm" style="display:none"></label>
        <p class="muted" style="margin:6px 0 0">${t('assetsHint')}</p>
      </div>
    </div>
    <div class="ws-pane" id="wsPaneEditor">
      <div class="card">
        <h4 style="margin:0 0 6px" id="wsCurrentFile">index.html</h4>
        <div id="spDraftBar"></div>
        <textarea id="spEditor" rows="16" style="width:100%;padding:10px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border);font-family:monospace;font-size:12px"></textarea>
        <button class="btn" id="spSaveFile" style="width:100%;margin-top:6px">${t('proSaveFile')}</button>
        <div class="field" style="margin-top:12px"><label>${t('proAiEdit')}</label><input id="spAiEdit" type="text" maxlength="2000" placeholder="${t('proAiEditPh')}"></div>
        <button class="btn" id="spAiEditBtn" style="width:100%">${t('proposeBtn')}</button>
        <div id="spProposal"></div>
        <p class="muted" style="margin:8px 0 0">${t('proNote')}</p>
      </div>
      <div class="card" style="margin-top:10px">
        <h4 style="margin:0 0 6px">${t('studioChatTitle')}</h4>
        <div id="spChatMsgs" style="height:260px;overflow:auto;display:flex;flex-direction:column;gap:6px;padding:4px 2px"></div>
        <div style="display:flex;gap:6px;margin-top:8px">
          <input id="spChatInput" type="text" maxlength="4000" placeholder="${t('studioChatPh')}" style="flex:1;padding:11px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <button class="btn" id="spChatSend" style="padding:11px 16px">${t('chatSend')}</button>
        </div>
      </div>
    </div>
    <div class="ws-pane" id="wsPanePreview">
      <div class="card">
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 6px">
          <button class="btn" data-sp-width="100%" style="padding:6px 10px">${t('previewDesktop')}</button>
          <button class="btn" data-sp-width="768px" style="padding:6px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('previewTablet')}</button>
          <button class="btn" data-sp-width="390px" style="padding:6px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('previewMobile')}</button>
          <button class="btn" id="spPreviewReload" style="padding:6px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('previewReload')}</button>
          <button class="btn" id="spSelectBtn" style="padding:6px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('selectBtn')}</button>
        </div>
        <div id="studioFrameWrap" style="margin:0 auto;max-width:100%;width:100%">
          <iframe id="studioFrame" style="width:100%;height:420px;border:1px solid var(--border);border-radius:12px;background:#fff" sandbox="allow-scripts allow-forms allow-popups allow-same-origin"></iframe>
        </div>
        <div id="spSelected" style="margin-top:10px"></div>
        <div style="display:flex;align-items:center;gap:8px;margin:10px 0 4px">
          <h4 style="margin:0">${t('previewConsole')}</h4>
          <button class="btn" id="spConsoleClear" style="padding:4px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('previewClear')}</button>
        </div>
        <div id="studioConsoleLines" style="height:130px;overflow:auto;padding:8px 10px;border:1px solid var(--border);border-radius:12px;background:var(--surface);font-family:monospace;font-size:11px;line-height:1.5"></div>
      </div>
    </div>
  </div>`;
  const smsg = (text, ok) => { const m = document.getElementById('spMsg'); if (m) { m.textContent = text; m.className = 'form-msg' + (ok ? ' ok' : ' err'); } };
  document.getElementById('wsBack').onclick = () => { state.view = 'studio'; studioView(); };
  $app.querySelectorAll('[data-ws-tab]').forEach((b) => b.onclick = () => {
    $app.querySelectorAll('[data-ws-tab]').forEach((x) => { x.style.background = 'var(--surface)'; x.style.color = 'var(--text)'; x.style.border = '1px solid var(--border)'; });
    b.style.background = ''; b.style.color = ''; b.style.border = '';
    ['files', 'editor', 'preview'].forEach((k) => { const p = document.getElementById('wsPane' + k[0].toUpperCase() + k.slice(1)); if (p) p.classList.toggle('ws-active', k === b.dataset.wsTab); });
  });
  /* --- Files tree (grouped by folder) + editor --- */
  let currentPath = 'index.html';
  const renderTree = () => {
    const groups = {};
    files.forEach((f) => { const i = f.path.indexOf('/'); const g = i >= 0 ? f.path.slice(0, i) : ''; (groups[g] = groups[g] || []).push(f); });
    document.getElementById('spFileTree').innerHTML = Object.keys(groups).sort().map((g) =>
      (g ? `<p class="muted" style="margin:8px 0 4px">📁 ${esc(g)}/</p>` : '') +
      groups[g].map((f) => `<button class="btn" data-sp-file="${esc(f.path)}" style="display:block;width:100%;text-align:left;padding:7px 10px;margin:3px 0;${f.path === currentPath ? '' : 'background:var(--surface);color:var(--text);border:1px solid var(--border)'}">📄 ${esc(f.path)}</button>`).join('')
    ).join('');
    document.querySelectorAll('[data-sp-file]').forEach((b) => b.onclick = () => {
      const cur = files.find((f) => f.path === currentPath);
      if (cur) cur.content = editorGet();
      currentPath = b.dataset.spFile;
      editorSet((files.find((f) => f.path === currentPath) || {}).content || '');
      document.getElementById('wsCurrentFile').textContent = currentPath;
      renderTree();
    });
  };
  /* --- Code editor (Phase 5): vendored CodeMirror (self-hosted, no
   * CDN) with line numbers + syntax colours; plain textarea fallback if
   * the library failed to load. All content flows via editorGet/Set. --- */
  const editorEl = document.getElementById('spEditor');
  let cm = null;
  const modeFor = (p) => (p.endsWith('.css') ? 'css' : (p.endsWith('.js') || p.endsWith('.json')) ? 'javascript' : 'htmlmixed');
  if (window.CodeMirror) {
    cm = window.CodeMirror.fromTextArea(editorEl, { lineNumbers: true, lineWrapping: true, matchBrackets: true, mode: modeFor(currentPath) });
    cm.setSize(null, 340);
  }
  const editorGet = () => (cm ? cm.getValue() : editorEl.value);
  const editorSet = (v) => { if (cm) { cm.setValue(v); cm.setOption('mode', modeFor(currentPath)); setTimeout(() => cm.refresh(), 30); } else editorEl.value = v; };
  editorSet((files.find((f) => f.path === 'index.html') || {}).content || '');
  renderTree();
  const collectFiles = () => { const cur = files.find((f) => f.path === currentPath); if (cur) cur.content = editorGet(); return files; };
  document.getElementById('spSaveFile').onclick = async () => {
    const res = await apiSend('/api/studio/projects/' + projectId + '/files', 'PUT', { files: collectFiles(), label: 'edit' });
    smsg(res.ok ? t('savedMsg') : (et(res.data.error) || t('loadError')), res.ok);
    if (res.ok) studioWorkspace(projectId);
  };
  /* --- Draft autosave (Phase 5): typing autosaves a draft server-side;
   * reopening the workspace offers restore. A draft is never a save. --- */
  let draftTimer = null;
  const queueDraft = () => {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { apiSend('/api/studio/projects/' + projectId + '/draft', 'PUT', { path: currentPath, content: editorGet() }); }, 1200);
  };
  if (cm) cm.on('change', queueDraft); else editorEl.addEventListener('input', queueDraft);
  (async () => {
    const dr = await apiGet('/api/studio/projects/' + projectId + '/drafts');
    if (!dr.ok || !dr.data.drafts.length) return;
    const bar = document.getElementById('spDraftBar');
    const renderDraftBar = () => {
      const pending = dr.data.drafts.filter((d) => { const f = files.find((x) => x.path === d.path); return f && f.content !== d.content; });
      bar.innerHTML = pending.map((d) => `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0 0 6px;padding:8px 10px;border:1px solid var(--border);border-radius:12px;background:var(--surface)"><span style="flex:1;font-size:12.5px">📝 ${t('draftFound')} <b>${esc(d.path)}</b></span><button class="btn" data-draft-restore="${esc(d.path)}" style="padding:5px 10px">${t('draftRestore')}</button><button class="btn" data-draft-discard="${esc(d.path)}" style="padding:5px 10px;background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('draftDiscard')}</button></div>`).join('');
      bar.querySelectorAll('[data-draft-restore]').forEach((b) => b.onclick = () => {
        const d = dr.data.drafts.find((x) => x.path === b.dataset.draftRestore);
        const f = files.find((x) => x.path === d.path);
        if (f) { f.content = d.content; if (currentPath === d.path) editorSet(d.content); }
        dr.data.drafts = dr.data.drafts.filter((x) => x.path !== d.path);
        renderDraftBar();
      });
      bar.querySelectorAll('[data-draft-discard]').forEach((b) => b.onclick = async () => {
        await apiSend('/api/studio/projects/' + projectId + '/draft', 'DELETE', { path: b.dataset.draftDiscard });
        dr.data.drafts = dr.data.drafts.filter((x) => x.path !== b.dataset.draftDiscard);
        renderDraftBar();
      });
    };
    renderDraftBar();
  })();
  /* --- AI Edit v2 (Phase 5): propose → per-file diff → explicit apply.
   * A proposal that deletes files needs its own confirmation tick. --- */
  const diffHtml = (before, after) => {
    const a = String(before ?? '').split('\n'); const b = String(after ?? '').split('\n');
    if (a.length * b.length > 1_000_000) return '<p class="muted">(diff too large to show)</p>';
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < m && j < n) { if (a[i] === b[j]) { out.push([' ', a[i]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push(['-', a[i]]); i++; } else { out.push(['+', b[j]]); j++; } }
    while (i < m) { out.push(['-', a[i]]); i++; }
    while (j < n) { out.push(['+', b[j]]); j++; }
    const keep = new Set();
    out.forEach((l, idx) => { if (l[0] !== ' ') for (let k = Math.max(0, idx - 2); k <= Math.min(out.length - 1, idx + 2); k++) keep.add(k); });
    let html = '', skipped = false;
    out.forEach((l, idx) => {
      if (!keep.has(idx)) { if (!skipped) { html += '<div style="opacity:.5">···</div>'; skipped = true; } return; }
      skipped = false;
      const color = l[0] === '+' ? 'color:#4ade80' : l[0] === '-' ? 'color:#f87171' : 'opacity:.75';
      html += `<div style="${color};white-space:pre-wrap;word-break:break-word">${l[0]} ${esc(l[1])}</div>`;
    });
    return `<div style="font-family:monospace;font-size:11px;line-height:1.5;max-height:260px;overflow:auto;padding:8px;border:1px solid var(--border);border-radius:10px;background:var(--surface)">${html}</div>`;
  };
  const proposalBox = document.getElementById('spProposal');
  const showProposal = (data) => {
    const changes = (data.changes || []).filter((c) => c.kind !== 'unchanged');
    const dels = data.deletions || [];
    proposalBox.innerHTML = `<div style="margin-top:10px;padding:10px;border:1px solid var(--border-strong);border-radius:12px">
      <h4 style="margin:0 0 4px">${t('proposalTitle')}</h4>
      ${data.summary ? `<p style="margin:0 0 8px">${esc(data.summary)}</p>` : ''}
      ${changes.length ? changes.map((c) => `<details style="margin:0 0 6px"><summary style="cursor:pointer;font-size:13px">${c.kind === 'added' ? '🟢' : c.kind === 'deleted' ? '🔴' : '🟡'} <b>${esc(c.path)}</b> <span class="muted">+${c.addedLines} / −${c.removedLines}${c.truncated ? ' · partial' : ''}</span></summary>${c.kind === 'added' ? diffHtml('', c.after) : c.kind === 'deleted' ? diffHtml(c.before, '') : diffHtml(c.before, c.after)}</details>`).join('') : `<p class="muted">${t('noChanges')}</p>`}
      ${dels.length ? `<div style="margin:8px 0;padding:8px 10px;border:1px solid #b91c1c;border-radius:10px"><b>${t('delWarn')}</b><br>${dels.map((p) => '🗑 ' + esc(p)).join('<br>')}<label style="display:flex;gap:6px;align-items:center;margin-top:8px;font-size:13px"><input type="checkbox" id="spDelConfirm"> ${t('delConfirm')}</label></div>` : ''}
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="btn" id="spApplyProposal" style="flex:1">${t('applyBtn')}</button>
        <button class="btn" id="spRejectProposal" style="background:var(--surface);color:var(--text);border:1px solid var(--border)">${t('discardBtn')}</button>
      </div></div>`;
    document.getElementById('spApplyProposal').onclick = async () => {
      const confirmDeletions = dels.length ? document.getElementById('spDelConfirm').checked : false;
      if (dels.length && !confirmDeletions) { smsg(t('delWarn'), false); return; }
      const res = await apiSend('/api/studio/projects/' + projectId + '/ai-edit/apply', 'POST', { proposalId: data.proposalId, confirmDeletions });
      if (res.ok) { smsg(t('savedMsg'), true); studioWorkspace(projectId); }
      else smsg(et(res.data.error) || t('loadError'), false);
    };
    document.getElementById('spRejectProposal').onclick = async () => {
      await apiSend('/api/studio/projects/' + projectId + '/ai-edit/reject', 'POST', { proposalId: data.proposalId });
      proposalBox.innerHTML = '';
    };
  };
  const proposeEdit = async (instruction) => {
    const tabBtn = $app.querySelector('[data-ws-tab="editor"]');
    if (tabBtn) tabBtn.click();
    smsg(t('thinking'), true);
    const res = await apiSend('/api/studio/projects/' + projectId + '/ai-edit/propose', 'POST', { instruction });
    if (!res.ok) { smsg(et(res.data.error) || t('loadError'), false); return; }
    smsg('', true);
    showProposal(res.data);
    proposalBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  document.getElementById('spAiEditBtn').onclick = async () => {
    const instruction = document.getElementById('spAiEdit').value.trim();
    if (!instruction) return;
    proposeEdit(instruction);
  };
  /* --- Settings: rename / duplicate / delete --- */
  document.getElementById('wsRename').onclick = async () => {
    const name = document.getElementById('wsName').value.trim();
    if (!name) return;
    const res = await apiSend('/api/studio/projects/' + projectId + '/rename', 'PUT', { name });
    if (res.ok) { document.getElementById('wsTitle').textContent = '🛠️ ' + res.data.project.name; smsg(t('savedMsg'), true); }
    else smsg(et(res.data.error) || t('loadError'), false);
  };
  document.getElementById('wsDuplicate').onclick = async () => {
    const res = await apiSend('/api/studio/projects/' + projectId + '/duplicate', 'POST', {});
    if (res.ok && res.data.projectId) studioWorkspace(res.data.projectId);
    else smsg(et(res.data.error) || t('loadError'), false);
  };
  document.getElementById('wsDelete').onclick = async () => {
    if (!confirm(t('wsDeleteConfirm'))) return;
    await apiSend('/api/studio/projects/' + projectId, 'DELETE', {});
    state.view = 'studio'; studioView();
  };
  /* --- Publish / checks / export / external record --- */
  document.getElementById('spPublish').onclick = async () => {
    const res = await apiSend('/api/hosting/publish', 'POST', { projectId });
    if (!res.ok) { smsg(et(res.data.error) || t('loadError'), false); return; }
    smsg('🌐 ' + res.data.deployment.url, true);
    studioWorkspace(projectId);
  };
  document.getElementById('spChecks').onclick = async () => {
    const res = await apiGet('/api/studio/projects/' + projectId + '/audit');
    if (!res.ok) return;
    const a = res.data.audit;
    const s = a.scores;
    const scoreLine = `<p style="margin:4px 0;font-size:13px"><b>${t('scoreOverall')}: ${s.overall}/100</b> · ${t('scoreSeo')}: ${s.seo} · ${t('scorePerf')}: ${s.performance} · ${t('scoreSec')}: ${s.security} · ${t('scoreA11y')}: ${s.accessibility}</p>`;
    document.getElementById('spChecksBox').innerHTML = '<div class="card" style="margin:8px 0">' + scoreLine + a.checks.map((c) => `<p style="margin:4px 0">${c.ok ? '✅' : '⚠️'} ${esc(c.detail)}</p>`).join('') + `<p class="muted">${esc(a.note)}</p>` + (a.failed.length ? `<button class="btn" id="spFixBtn" style="width:100%;margin-top:6px">${t('fixWithAi')}</button>` : '') + '</div>';
    const fixBtn = document.getElementById('spFixBtn');
    if (fixBtn) fixBtn.onclick = async () => {
      fixBtn.disabled = true;
      smsg(t('thinking'), true);
      const fr = await apiSend('/api/studio/projects/' + projectId + '/audit/fix', 'POST', {});
      if (!fr.ok) { smsg(et(fr.data.error) || t('loadError'), false); fixBtn.disabled = false; return; }
      if (fr.data.rounds === 0) { smsg(fr.data.message || t('savedMsg'), true); return; }
      smsg('', true);
      showProposal(fr.data);
      proposalBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
  };
  document.getElementById('spExport').onclick = async () => {
    const headers = {};
    if (tg) headers['x-init-data'] = tg.initData;
    if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
    const resp = await fetch('/api/studio/projects/' + projectId + '/export.zip', { headers });
    if (!resp.ok) { smsg(t('loadError'), false); return; }
    const blob = await resp.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'onno-project-' + projectId + '.zip';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  document.getElementById('spExtBtn').onclick = async () => {
    const res = await apiSend('/api/hosting/external', 'POST', { projectId, provider: document.getElementById('spExtProvider').value, url: document.getElementById('spExtUrl').value.trim() });
    smsg(res.ok ? t('savedMsg') : (et(res.data.error) || t('loadError')), res.ok);
  };
  $app.querySelectorAll('[data-sp-rollback]').forEach((b) => b.onclick = async () => {
    const res = await apiSend('/api/studio/projects/' + projectId + '/rollback', 'POST', { versionId: Number(b.dataset.spRollback) });
    smsg(res.ok ? t('savedMsg') : (et(res.data.error) || t('loadError')), res.ok);
    if (res.ok) studioWorkspace(projectId);
  });
  /* --- Version diff (Phase 6): what changed in this version vs the
   * previous one, rendered with the same per-file diff view. --- */
  $app.querySelectorAll('[data-sp-vdiff]').forEach((b) => b.onclick = async () => {
    const res = await apiGet('/api/studio/projects/' + projectId + '/versions/' + b.dataset.spVdiff + '/diff');
    if (!res.ok) { smsg(et(res.data.error) || t('loadError'), false); return; }
    const box = document.getElementById('spChecksBox');
    if (res.data.note) { box.innerHTML = `<div class="card" style="margin:8px 0"><p class="muted">${esc(res.data.note)}</p></div>`; return; }
    const changes = (res.data.changes || []).filter((c) => c.kind !== 'unchanged');
    box.innerHTML = '<div class="card" style="margin:8px 0">' + (changes.length ? changes.map((c) => `<details style="margin:0 0 6px"><summary style="cursor:pointer;font-size:13px">${c.kind === 'added' ? '🟢' : c.kind === 'deleted' ? '🔴' : '🟡'} <b>${esc(c.path)}</b> <span class="muted">+${c.addedLines} / −${c.removedLines}</span></summary>${c.kind === 'added' ? diffHtml('', c.after) : c.kind === 'deleted' ? diffHtml(c.before, '') : diffHtml(c.before, c.after)}</details>`).join('') : `<p class="muted">${t('noChanges')}</p>`) + '</div>';
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  /* --- Assets (Phase 4) --- */
  const renderAssets = async () => {
    const abox = document.getElementById('spAssets');
    if (!abox) return;
    const ar = await apiGet('/api/studio/projects/' + projectId + '/assets');
    const assets = ar.ok ? ar.data.assets : [];
    abox.innerHTML = assets.length ? assets.map((a) => `<div class="row-card"><span><h3 style="font-size:13px">assets/${esc(a.name)}</h3><p>${Math.max(1, Math.round(a.size / 1024))} KB</p></span><span style="margin:0 0 0 auto"><button class="btn" data-sp-asset-del="${a.id}" style="padding:6px 10px;background:#b91c1c">✕</button></span></div>`).join('') : `<p class="muted">${t('assetsEmpty')}</p>`;
    abox.querySelectorAll('[data-sp-asset-del]').forEach((b) => b.onclick = async () => { await apiSend('/api/studio/projects/' + projectId + '/assets/' + b.dataset.spAssetDel, 'DELETE', {}); renderAssets(); loadPreview(); });
  };
  renderAssets();
  document.getElementById('spAssetFile').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const fd = new FormData(); fd.append('file', file);
      const headers = {}; if (tg) headers['x-init-data'] = tg.initData; if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
      const resp = await fetch('/api/studio/projects/' + projectId + '/assets', { method: 'POST', headers, body: fd });
      if (!resp.ok) throw new Error('upload failed');
      renderAssets(); loadPreview();
    } catch (e) { smsg(t('loadError'), false); }
  };
  /* --- Project AI chat (Phase 4) --- */
  const chatBox = document.getElementById('spChatMsgs');
  let chatMessages = [];
  const paintChat = () => {
    chatBox.innerHTML = chatMessages.map((m) => m.role === 'user'
      ? `<div style="align-self:flex-end;max-width:88%;background:var(--grad);color:#fff;padding:8px 11px;border-radius:14px;white-space:pre-wrap">${esc(m.content)}</div>`
      : `<div style="align-self:flex-start;max-width:92%;background:var(--surface);border:1px solid var(--border);padding:8px 11px;border-radius:14px;white-space:pre-wrap">${esc(m.content)}</div>`).join('');
    chatBox.scrollTop = chatBox.scrollHeight;
  };
  (async () => { const cr = await apiGet('/api/studio/projects/' + projectId + '/chat'); if (cr.ok) { chatMessages = cr.data.messages; paintChat(); } })();
  const sendChat = async () => {
    const input = document.getElementById('spChatInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    chatMessages.push({ role: 'user', content: text }); paintChat();
    const btn = document.getElementById('spChatSend'); btn.disabled = true;
    const res = await apiSend('/api/studio/projects/' + projectId + '/chat', 'POST', { message: text });
    btn.disabled = false;
    if (res.ok) { chatMessages.push({ role: 'assistant', content: res.data.reply }); paintChat(); }
    else smsg(et(res.data.error) || t('loadError'), false);
  };
  document.getElementById('spChatSend').onclick = sendChat;
  document.getElementById('spChatInput').onkeydown = (e) => { if (e.key === 'Enter') sendChat(); };
  /* --- Served preview + console (Phase 2) --- */
  const frame = document.getElementById('studioFrame');
  const consoleLines = document.getElementById('studioConsoleLines');
  const addConsoleLine = (level, text) => {
    if (!consoleLines) return;
    const div = document.createElement('div');
    div.textContent = (level === 'error' ? '⛔ ' : level === 'warn' ? '⚠️ ' : '› ') + text;
    div.style.cssText = 'padding:2px 0;border-bottom:1px solid var(--border);' + (level === 'error' ? 'color:#e5484d' : level === 'warn' ? 'color:#f5a524' : '');
    consoleLines.appendChild(div);
    while (consoleLines.children.length > 100) consoleLines.removeChild(consoleLines.firstChild);
    consoleLines.scrollTop = consoleLines.scrollHeight;
  };
  if (window.__onnoConsoleHandler) window.removeEventListener('message', window.__onnoConsoleHandler);
  window.__onnoConsoleHandler = (e) => {
    if (e.origin !== location.origin) return;
    const d = e.data;
    if (!d || !document.getElementById('studioFrame')) return;
    if (d.__onnoSelect === 1 && d.element) { renderSelected(d.element); return; }
    if (d.__onnoConsole !== 1) return;
    addConsoleLine(d.level, d.text);
  };
  window.addEventListener('message', window.__onnoConsoleHandler);
  document.getElementById('spConsoleClear').onclick = () => { if (consoleLines) consoleLines.innerHTML = ''; };
  const loadPreview = async () => {
    const pv = await apiGet('/api/studio/projects/' + projectId + '/preview');
    if (pv.ok && pv.data.url) { frame.removeAttribute('srcdoc'); frame.src = pv.data.url; }
    else { addConsoleLine('warn', t('previewBasic')); frame.srcdoc = (files.find((f) => f.path === 'index.html') || {}).content || project.html || ''; }
  };
  loadPreview();
  document.getElementById('spPreviewReload').onclick = () => loadPreview();
  /* --- Visual Select (Phase 5): toggle selection in the preview, click
   * an element, describe the change — the AI locates the element in the
   * source from the descriptor (heuristic mapping, stated honestly). --- */
  let selectOn = false;
  const selBtn = document.getElementById('spSelectBtn');
  selBtn.onclick = () => {
    selectOn = !selectOn;
    selBtn.style.background = selectOn ? '' : 'var(--surface)';
    selBtn.style.color = selectOn ? '' : 'var(--text)';
    selBtn.style.border = selectOn ? '' : '1px solid var(--border)';
    if (frame.contentWindow) frame.contentWindow.postMessage({ __onnoSelectMode: selectOn }, '*');
    if (!selectOn) document.getElementById('spSelected').innerHTML = '';
  };
  const renderSelected = (el) => {
    const box = document.getElementById('spSelected');
    box.innerHTML = `<div style="padding:10px;border:1px solid var(--border-strong);border-radius:12px">
      <h4 style="margin:0 0 4px">🎯 ${esc(el.path || el.tag)}</h4>
      ${el.text ? `<p class="muted" style="margin:0 0 8px">“${esc(el.text)}”</p>` : ''}
      <div style="display:flex;gap:6px"><input id="spSelInstruction" type="text" maxlength="1000" placeholder="${t('selPh')}" style="flex:1;padding:10px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
      <button class="btn" id="spSelPropose" style="padding:10px 14px">${t('selPropose')}</button></div></div>`;
    document.getElementById('spSelPropose').onclick = () => {
      const ins = document.getElementById('spSelInstruction').value.trim();
      if (!ins) return;
      const target = `Change ONLY this element in the page: ${el.path}${el.text ? ` (its current text starts with: "${String(el.text).slice(0, 80)}")` : ''}. The element's current HTML begins: ${String(el.html || '').slice(0, 300)}`;
      proposeEdit(target + '\nRequested change: ' + ins + '\nKeep every other element, file and behaviour unchanged.');
    };
  };
  $app.querySelectorAll('[data-sp-width]').forEach((b) => b.onclick = () => {
    document.getElementById('studioFrameWrap').style.width = b.dataset.spWidth;
    $app.querySelectorAll('[data-sp-width]').forEach((x) => { x.style.background = 'var(--surface)'; x.style.color = 'var(--text)'; x.style.border = '1px solid var(--border)'; });
    b.style.background = ''; b.style.color = ''; b.style.border = '';
  });
  window.scrollTo({ top: 0 });
}

async function loadBillingPanel() {
  const box = document.getElementById('studioBillingBox');
  if (!box) return;
  const [ov, deps] = await Promise.all([apiGet('/api/billing/overview'), apiGet('/api/hosting/deployments')]);
  if (!ov.ok) { box.innerHTML = ''; return; }
  const d = ov.data;
  const taka = (p) => '৳' + (Number(p || 0) / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const alerts = (d.usage.alerts || []).map((a) => `<p style="margin:4px 0">⚠️ ${esc(a.resource)}: ${a.pct}%</p>`).join('');
  const depRows = (deps.ok ? deps.data.deployments : []).map((x) => `<div class="row-card"><span class="tile t-studio">${x.kind === 'native' ? '🏠' : '☁️'}</span><span><h3>${esc(x.kind === 'native' ? 'Native Hosting' : (x.provider || 'External'))}</h3><p>${esc(x.status)} • ${esc(String(x.createdAt).slice(0, 10))}</p></span><span style="margin:0 0 0 auto">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">Open ↗</a>` : ''}</span></div>`).join('');
  const invRows = (d.invoices || []).map((i) => `<div class="row-card"><span><h3>${esc(i.number)}</h3><p>${esc(i.status)} • ${esc(String(i.created_at).slice(0, 10))}</p></span><span style="margin:0 0 0 auto"><b>${taka(i.total_paisa)}</b></span></div>`).join('');
  box.innerHTML = `<div class="section-title" style="margin-top:18px"><h2>💳 ${t('hostingTitle')}</h2></div>
    <div class="card">
      <p style="margin:4px 0">${t('planWord')}: <b>${esc(d.plan.name)}</b> (${esc(d.subscription.status)})</p>
      <p style="margin:4px 0">${t('walletBalance')}: <b>${taka(d.wallet.balancePaisa)}</b></p>
      ${alerts ? `<h4 style="margin:10px 0 4px">${t('usageAlerts')}</h4>${alerts}` : ''}
      <div class="field" style="margin-top:10px"><label>${t('topUpBtn')} (৳)</label><input id="blTopupAmount" type="number" min="10" placeholder="100"></div>
      <button class="btn" id="blTopupBtn" style="width:100%">${t('topUpBtn')}</button>
      <p class="form-msg" id="blMsg"></p>
    </div>
    <div id="mfsBox"></div>
    ${depRows ? `<div class="section-title"><h2>Deployments</h2></div>${depRows}<p class="muted" style="margin:6px 2px">${esc(deps.data.runtimeNote || '')}</p>` : ''}
    ${invRows ? `<div class="section-title"><h2>Invoices</h2></div>${invRows}` : ''}`;
  document.getElementById('blTopupBtn').onclick = async () => {
    const amountPaisa = Math.round(Number(document.getElementById('blTopupAmount').value || 0) * 100);
    const m = document.getElementById('blMsg');
    if (!amountPaisa) { m.textContent = t('topUpOff'); m.className = 'form-msg err'; return; }
    const res = await apiSend('/api/payments/topup/init', 'POST', { amountPaisa });
    if (!res.ok) { m.textContent = res.data.code === 'PAYMENTS_OFF' ? t('topUpOff') : (et(res.data.error) || t('loadError')); m.className = 'form-msg err'; return; }
    if (res.data.gatewayUrl) window.open(res.data.gatewayUrl, '_blank');
  };
  loadMfsPanel();
}

async function loadMfsPanel() {
  const box = document.getElementById('mfsBox');
  if (!box) return;
  const [mRes, cRes, pRes] = await Promise.all([apiGet('/api/payments/mfs/methods'), apiGet('/api/payments/mfs/claims'), apiGet('/api/billing/plans')]);
  const methods = mRes.ok ? mRes.data.methods : [];
  const claims = cRes.ok ? cRes.data.claims : [];
  const pricedPlans = (pRes.ok ? pRes.data.plans : []).filter((pl) => pl.priceMonthlyPaisa != null && pl.priceMonthlyPaisa > 0);
  const claimRows = claims.map((c) => `<div class="row-card"><span class="tile t-studio">📱</span><span><h3>${esc(c.method)} • ৳${(c.amount_paisa / 100).toLocaleString('en-US')}</h3><p>${esc(c.provider_trx_id)} • ${esc(c.status)}${c.invoice_number ? ' • ' + esc(c.invoice_number) : ''}</p></span></div>`).join('');
  if (!methods.length) {
    box.innerHTML = `<div class="section-title" style="margin-top:18px"><h2>📱 ${t('mfsTitle')}</h2></div>
      <div class="card"><p class="muted" style="margin:0">${t('topUpOff')}</p></div>
      ${claimRows ? `<div class="section-title"><h2>${t('mfsMyClaims')}</h2></div>${claimRows}` : ''}`;
    return;
  }
  const planOptions = pricedPlans.map((pl) => `<option value="plan:${pl.id}:monthly">${esc(pl.name)} — ৳${(pl.priceMonthlyPaisa / 100).toLocaleString('en-US')} / month</option>`).join('');
  box.innerHTML = `<div class="section-title" style="margin-top:18px"><h2>📱 ${t('mfsTitle')}</h2></div>
    <div class="card">
      <p class="muted" style="margin:0 0 10px">${t('mfsIntro')}</p>
      <div class="field"><label>${t('mfsMethod')}</label>
        <select id="mfsPurpose" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          <option value="topup">${t('topUpBtn')}</option>${planOptions}
        </select></div>
      <div class="field"><label>${t('mfsMethod')}</label>
        <select id="mfsMethod" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border)">
          ${methods.map((m) => `<option value="${esc(m.method)}">${esc(m.displayName || m.method)}</option>`).join('')}
        </select></div>
      <div class="card" id="mfsInstructions" style="margin:8px 0"></div>
      <div class="field" id="mfsAmountWrap"><label>${t('mfsAmount')}</label><input id="mfsAmount" type="number" min="10" placeholder="100"></div>
      <div class="field"><label>${t('mfsSender')}</label><input id="mfsSender" type="tel" placeholder="01XXXXXXXXX"></div>
      <div class="field"><label>${t('mfsTrx')}</label><input id="mfsTrx" type="text" maxlength="20" placeholder="9HX7K2LMNP"></div>
      <button class="btn" id="mfsSubmit" style="width:100%">${t('mfsSubmit')}</button>
      <p class="form-msg" id="mfsMsg"></p>
    </div>
    ${claimRows ? `<div class="section-title"><h2>${t('mfsMyClaims')}</h2></div>${claimRows}` : ''}`;
  const showInstructions = () => {
    const m = methods.find((x) => x.method === document.getElementById('mfsMethod').value) || methods[0];
    document.getElementById('mfsInstructions').innerHTML = `<p style="margin:2px 0">${t('mfsSendTo')}: <b style="font-size:17px">${esc(m.number)}</b> (${esc(m.accountType)})</p>${m.instructions ? `<p class="muted" style="margin:4px 0 0">${esc(m.instructions)}</p>` : ''}`;
    const isTopup = document.getElementById('mfsPurpose').value === 'topup';
    document.getElementById('mfsAmountWrap').style.display = isTopup ? '' : 'none';
  };
  document.getElementById('mfsMethod').onchange = showInstructions;
  document.getElementById('mfsPurpose').onchange = showInstructions;
  showInstructions();
  document.getElementById('mfsSubmit').onclick = async () => {
    const m = document.getElementById('mfsMsg');
    const purposeVal = document.getElementById('mfsPurpose').value;
    const body = { method: document.getElementById('mfsMethod').value, senderNumber: document.getElementById('mfsSender').value.trim(), providerTrxId: document.getElementById('mfsTrx').value.trim() };
    if (purposeVal === 'topup') body.amountPaisa = Math.round(Number(document.getElementById('mfsAmount').value || 0) * 100);
    else { const [, planId, period] = purposeVal.split(':'); body.purpose = 'subscription'; body.planId = planId; body.period = period; }
    const res = await apiSend('/api/payments/mfs/claim', 'POST', body);
    if (!res.ok) { m.textContent = et(res.data.error) || t('loadError'); m.className = 'form-msg err'; return; }
    m.textContent = res.data.claim.status; m.className = 'form-msg ok';
    loadMfsPanel();
  };
}

/* ---------- view stack: ONE back behaviour everywhere ----------
 * Owner report 2026-12-03: going 2–3 pages deep and pressing back
 * dumped the user on Home, because every view hardcoded its own
 * BackButton target (usually navigate(prevView) = Home/Explore) and
 * views without a wiring inherited a stale one. Now every view
 * registers itself on a stack; back pops exactly ONE level —
 * Telegram BackButton, the Android system back (Telegram routes it
 * to the BackButton while it is visible) and the browser back
 * button (popstate) all funnel into navBack(). Sheets/menus/drawer
 * close BEFORE any view pops. Tab roots reset the stack. Scroll
 * position is saved per entry and restored on pop (best effort);
 * in-progress state lives in `state`/drafts, never only in the DOM. */
const viewStack = [];
let navPopping = false;
let lastUserScrollAt = 0;
window.addEventListener('wheel', () => { lastUserScrollAt = Date.now(); }, { passive: true });
window.addEventListener('touchmove', () => { lastUserScrollAt = Date.now(); }, { passive: true });
function stackSyncBackBtn() {
  if (!tg || !tg.BackButton) return;
  try { if (viewStack.length > 1) tg.BackButton.show(); else tg.BackButton.hide(); } catch (e) {}
}
let navSuppressPop = false;
function navRegister(key, render) {
  if (navPopping) return;
  const top = viewStack[viewStack.length - 1];
  if (top) top.scrollY = window.scrollY;
  if (top && top.key === key) { top.render = render; return; }
  // Returning to a view already on the stack (e.g. saving an agent
  // lands back on the Agents list) POPS to it instead of stacking a
  // duplicate — back from there must not resurrect the form.
  const idx = viewStack.findIndex((e) => e.key === key);
  if (idx >= 0) {
    const pops = viewStack.length - 1 - idx;
    viewStack.length = idx + 1;
    viewStack[idx].render = render;
    if (pops > 0) {
      navSuppressPop = true;
      setTimeout(() => { navSuppressPop = false; }, 600);
      try { history.go(-pops); } catch (e) { navSuppressPop = false; }
    }
    stackSyncBackBtn();
    return;
  }
  viewStack.push({ key, render, scrollY: 0 });
  try { history.pushState({ onnoNav: viewStack.length }, ''); } catch (e) {}
  stackSyncBackBtn();
}
function navReset(key, render) {
  viewStack.length = 0;
  viewStack.push({ key, render, scrollY: 0 });
  try { history.replaceState({ onnoNav: 1 }, ''); } catch (e) {}
  stackSyncBackBtn();
}
function overlayClosers() {
  return [
    [() => typeof confirmModal !== 'undefined' && confirmModal && !confirmModal.hidden, () => closeConfirm()],
    [() => !!document.getElementById('toolOverlay'), () => closeToolSheet()],
    [() => typeof sheetOverlay !== 'undefined' && sheetOverlay && !sheetOverlay.hidden, () => closeSheet()],
    [() => typeof searchOverlay !== 'undefined' && searchOverlay && !searchOverlay.hidden, () => closeSearch()],
    [() => typeof chatMenu !== 'undefined' && chatMenu && !chatMenu.hidden, () => closeChatMenu()],
    [() => !!state.chatDrawer, () => closeChatDrawer()],
  ];
}
function closeTopOverlay() {
  for (const [isOpen, close] of overlayClosers()) { if (isOpen()) { close(); return true; } }
  return false;
}
function popView() {
  if (viewStack.length <= 1) return;
  viewStack.pop();
  const top = viewStack[viewStack.length - 1];
  navPopping = true;
  try { top.render(); } finally { navPopping = false; }
  const restore = () => { if (Date.now() - lastUserScrollAt > 400) window.scrollTo({ top: top.scrollY || 0 }); };
  requestAnimationFrame(restore);
  setTimeout(restore, 350);
  stackSyncBackBtn();
}
function navBack() {
  if (closeTopOverlay()) return true;
  if (viewStack.length > 1) {
    try { history.back(); } catch (e) { popView(); }
    return true;
  }
  return false;
}
window.addEventListener('popstate', () => {
  if (navSuppressPop) { navSuppressPop = false; return; }
  if (closeTopOverlay()) {
    // A sheet was open: closing it consumed this back press, so put
    // the history entry back — the view underneath must not pop.
    try { history.pushState({ onnoNav: viewStack.length }, ''); } catch (e) {}
    return;
  }
  popView();
});

const VIEWS = { home: homeView, explore: exploreView, account: accountView, settings: settingsView, help: helpView, about: aboutView, kb: kbView, memory: memoryView, research: researchView, code: codeView, codeEditor: codeEditorView, team: teamView };
const AUTH_VIEWS = { register: () => registerView(), login: () => loginView(), forgot: () => forgotView() };
const TAB_VIEWS = ['home', 'explore', 'account'];
function navigate(view) {
  state.view = view; state.detail = null;
  syncHeaderContext();
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.nav === view));
  const render = () => (VIEWS[view] || homeView)();
  // Bottom-tab roots reset the stack (back at a root exits, as
  // Telegram expects); every other navigate() target PUSHES, so
  // back from Settings/KB/Research/etc. returns to where the user
  // actually came from instead of dumping them on a tab root.
  if (TAB_VIEWS.includes(view)) { navReset(view, render); render(); window.scrollTo({ top: 0 }); }
  else { navRegister(view, render); render(); }
  $app.focus({ preventScroll: true });
}
function openSection(id) {
  state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home';
  state.detail = id;
  detailView(id);
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => { haptic('select'); navigate(b.dataset.nav); }));
document.getElementById('themeQuick').addEventListener('click', () => {
  settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark'; saveSettings(); applyTheme(); haptic('select');
  if (state.view === 'settings') settingsView();
});

/* ---------- Smart Header: scroll engine, progress, ⋮ menu, search ----------
   Branding (logo + name in index.html) is untouched. This module adds:
   - velocity-aware Smart Scroll hide/reveal for the fixed header
   - the scroll progress line
   - the chat-only ⋮ menu (New Chat / Chat History / Delete Current Chat)
     backed by the conversation APIs — delete is scoped server-side to
     (user, agent, conversation) and always asks for confirmation first
   - global Quick Search over the EXISTING agents / products / sections
   There is deliberately NO notifications button (no notification backend
   exists — only a settings preference) and NO voice button (the Mini App
   has no voice feature). Nothing fake is shown. */
const topbar = document.getElementById('topbar');
const progressEl = document.getElementById('scrollProgress');
const chatMenuBtn = document.getElementById('chatMenuBtn');
const chatMenu = document.getElementById('chatMenu');
let hdrH = topbar.offsetHeight || 72;
let lastY = window.scrollY || 0;
let downAcc = 0;
let upAcc = 0;
let headerHidden = false;
let scrollRaf = 0;
const motionOff = () => settings.reduceMotion || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
/* Header visibility is CLASS-driven (body.header-hidden) with a single
   CSS transition — the scroll handler never writes per-frame transforms
   or juggles transitions, so there is nothing to flicker or jump. */
function setHeaderHidden(h) {
  if (h === headerHidden) return;
  headerHidden = h;
  document.body.classList.toggle('header-hidden', h);
}
let lastP = -1;
let scrolledOn = false;
function paintProgress() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
  if (Math.abs(p - lastP) > 0.0008) { lastP = p; progressEl.style.transform = 'scaleX(' + p + ')'; }
  const on = window.scrollY > 8;
  if (on !== scrolledOn) { scrolledOn = on; document.body.classList.toggle('scrolled', on); }
}
/* While the user is actively scrolling, decorative animations pause
   (CSS: body.scrolling …) so the compositor spends its budget on the
   scroll itself; they resume ~160ms after the last scroll frame. */
let scrollingNow = false;
let scrollIdleTimer = 0;
function markScrolling() {
  if (!scrollingNow) { scrollingNow = true; document.body.classList.add('scrolling'); }
  clearTimeout(scrollIdleTimer);
  scrollIdleTimer = setTimeout(() => { scrollingNow = false; document.body.classList.remove('scrolling'); }, 160);
}
function handleScroll() {
  scrollRaf = 0;
  markScrolling();
  const y = window.scrollY || 0;
  const dy = y - lastY;
  lastY = y;
  paintProgress();
  // The header NEVER auto-hides in the agent chat (the ⋮ menu lives
  // there), with reduced motion, or near the top of the page.
  if (motionOff() || state.view === 'chat' || y <= hdrH) {
    setHeaderHidden(false); downAcc = 0; upAcc = 0; return;
  }
  // Hysteresis: hide only after 70px of accumulated downward scroll,
  // reveal after just 6px upward — no show/hide oscillation.
  if (dy > 0) { downAcc += dy; upAcc = 0; if (downAcc >= 70) setHeaderHidden(true); }
  else if (dy < 0) { upAcc += -dy; downAcc = 0; if (upAcc >= 6) setHeaderHidden(false); }
}
window.addEventListener('scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(handleScroll); }, { passive: true });
window.addEventListener('resize', () => { hdrH = topbar.offsetHeight || hdrH; paintProgress(); });
/* Telegram-reported content inset (fullscreen mode only; 0 in the
   standard mode) — capped at 8px so the rendered header can never
   exceed ~80px. env(safe-area-inset-top) is NOT used: inside Telegram's
   WebView it inflated the bar with a blank band above the logo. */
function applyTelegramInset() {
  try {
    const inset = tg && (tg.contentSafeAreaInset || tg.safeAreaInset);
    const top = inset && typeof inset.top === 'number' ? inset.top : 0;
    document.documentElement.style.setProperty('--sat', Math.min(8, Math.max(0, top)) + 'px');
    hdrH = topbar.offsetHeight || hdrH;
  } catch {}
}
applyTelegramInset();
if (tg && tg.onEvent) { tg.onEvent('contentSafeAreaChanged', applyTelegramInset); tg.onEvent('safeAreaChanged', applyTelegramInset); }
/* Visible viewport height → --vvh. The chat column (composer docking)
   sizes itself from this, so the composer sits directly above the
   keyboard while it is open and docks above the bottom navigation when
   it closes. visualViewport is the reliable keyboard signal in Android
   WebViews; Telegram's viewportChanged and window resize back it up.
   No hardcoded screen heights anywhere. */
function scrollChatBottom() {
  const sc = document.getElementById('chatScroll');
  if (sc) sc.scrollTop = sc.scrollHeight;
}
let vvRaf = 0;
function syncViewportHeight() {
  vvRaf = 0;
  const vv = window.visualViewport;
  const h = Math.round(vv ? vv.height : window.innerHeight);
  document.documentElement.style.setProperty('--vvh', h + 'px');
  if (state.view === 'chat' && state.chatNearBottom !== false) scrollChatBottom();
}
function queueViewportSync() { if (!vvRaf) vvRaf = requestAnimationFrame(syncViewportHeight); }
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', queueViewportSync);
  window.visualViewport.addEventListener('scroll', queueViewportSync);
}
window.addEventListener('resize', queueViewportSync);
if (tg && tg.onEvent) tg.onEvent('viewportChanged', queueViewportSync);
syncViewportHeight();
/* View context: toggles the chat-only ⋮ button. Runs on view CHANGES
   only for scroll state — ordinary re-renders (typing in a search box,
   chat updates) must never reset the header mid-scroll. */
let lastCtxView = state.view;
function syncHeaderContext() {
  document.body.classList.toggle('chat-open', state.view === 'chat');
  if (state.view !== lastCtxView) {
    lastCtxView = state.view;
    if (state.view !== 'chat') closeChatMenu();
    setHeaderHidden(false); downAcc = 0; upAcc = 0; lastY = window.scrollY || 0;
  }
}
new MutationObserver(syncHeaderContext).observe($app, { childList: true });
syncHeaderContext();
paintProgress();

/* ----- chat ⋮ menu ----- */
function closeChatMenu() { chatMenu.hidden = true; chatMenuBtn.setAttribute('aria-expanded', 'false'); }
function openChatMenu() {
  chatMenu.querySelector('[data-menu-label="new"]').textContent = t('menuNewChat');
  chatMenu.querySelector('[data-menu-label="history"]').textContent = t('menuHistory');
  chatMenu.querySelector('[data-menu-label="delete"]').textContent = t('menuDelete');
  chatMenu.hidden = false;
  chatMenuBtn.setAttribute('aria-expanded', 'true');
}
chatMenuBtn.addEventListener('click', (e) => {
  e.stopPropagation(); haptic('select');
  if (state.view !== 'chat') return;
  chatMenu.hidden ? openChatMenu() : closeChatMenu();
});
document.addEventListener('click', (e) => {
  if (!chatMenu.hidden && !chatMenu.contains(e.target) && e.target !== chatMenuBtn) closeChatMenu();
});
chatMenu.querySelectorAll('[data-menu]').forEach((b) => b.addEventListener('click', async () => {
  const act = b.dataset.menu; closeChatMenu(); haptic('select');
  const a = state.chatAgent; if (!a) return;
  if (act === 'new') {
    if ((state.chatMessages || []).length === 0) { chatView(); return; } // already a fresh chat
    const { ok, data } = await apiSend(chatBase() + '/conversations', 'POST', {});
    if (!ok) { state.chatNotice = { text: t('deleteFailed'), kind: 'err' }; chatView(); return; }
    state.chatConversationId = data.conversation.id;
    state.chatMessages = [];
    chatView();
  } else if (act === 'history') {
    openHistorySheet(a);
  } else if (act === 'delete') {
    const cid = state.chatConversationId;
    if (!cid) return;
    openConfirm({
      title: t('deleteChatTitle'), text: t('deleteChatText'), okLabel: t('deleteConfirmBtn'), errorText: t('deleteFailed'),
      onOk: async () => {
        const { ok } = await apiSend(chatBase() + '/conversations/' + cid, 'DELETE', {});
        if (!ok) return false; // modal stays open with the error — never claim success
        state.chatConversationId = null;
        state.chatMessages = [];
        state.chatNotice = { text: t('chatDeleted'), kind: 'ok' };
        if (state.chatMode === 'onno') {
          const created = await apiSend('/api/chat/conversations', 'POST', {});
          if (created.ok) { state.chatConversationId = created.data.conversation.id; state.chatModel = null; loadModels(); }
        }
        chatView();
        return true;
      },
    });
  }
}));

/* ----- generic confirm modal ----- */
const confirmModal = document.getElementById('confirmModal');
let confirmCb = null;
function openConfirm({ title, text, okLabel, errorText, onOk }) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmText').textContent = text;
  document.getElementById('confirmOk').textContent = okLabel;
  document.getElementById('confirmCancel').textContent = t('cancelBtn');
  const err = document.getElementById('confirmErr');
  err.textContent = ''; err.dataset.errorText = errorText || '';
  confirmCb = onOk;
  confirmModal.hidden = false;
}
function closeConfirm() { confirmModal.hidden = true; confirmCb = null; }
document.getElementById('confirmCancel').addEventListener('click', closeConfirm);
confirmModal.addEventListener('click', (e) => { if (e.target === confirmModal) closeConfirm(); });
document.getElementById('confirmOk').addEventListener('click', async () => {
  if (!confirmCb) return;
  const btn = document.getElementById('confirmOk');
  btn.disabled = true;
  let okRes = false;
  try { okRes = await confirmCb(); } catch { okRes = false; }
  btn.disabled = false;
  if (okRes) closeConfirm();
  else document.getElementById('confirmErr').textContent = document.getElementById('confirmErr').dataset.errorText || t('deleteFailed');
});

/* ----- chat history sheet ----- */
const sheetOverlay = document.getElementById('sheetOverlay');
function closeSheet() { sheetOverlay.hidden = true; }
document.getElementById('sheetClose').addEventListener('click', closeSheet);
sheetOverlay.addEventListener('click', (e) => { if (e.target === sheetOverlay) closeSheet(); });
async function openHistorySheet(a) {
  document.getElementById('sheetTitle').textContent = t('menuHistory');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  body.innerHTML = `<div class="skel" style="height:64px"></div>`;
  sheetOverlay.hidden = false;
  const { ok, data } = await apiGet(chatBase() + '/conversations');
  if (!ok) { body.innerHTML = emptyState(t('wentWrong'), t('loadError')); return; }
  const convs = data.conversations || [];
  const meaningful = convs.filter((c) => c.messageCount > 0);
  if (!meaningful.length) { body.innerHTML = emptyState(t('menuHistory'), t('historyEmpty')); return; }
  body.innerHTML = convs.map((c) => `
    <button class="conv-row" data-conv="${c.id}">
      <span class="grow"><h4>${esc(c.preview || t('menuNewChat'))}</h4>
      <p>${esc(fmtDate(c.updatedAt))} • ${c.messageCount} ${t('messagesWord')}${c.id === state.chatConversationId ? ' • ' + t('currentChat') : ''}</p></span>
      <span class="chev">›</span>
    </button>`).join('');
  body.querySelectorAll('[data-conv]').forEach((b) => b.addEventListener('click', async () => {
    const cid = Number(b.dataset.conv);
    closeSheet(); haptic('select');
    if (cid === state.chatConversationId) return;
    const r = await apiGet(chatBase() + '/conversations/' + cid + '/messages');
    if (!r.ok) { state.chatNotice = { text: t('loadError'), kind: 'err' }; chatView(); return; }
    state.chatConversationId = cid;
    state.chatMessages = r.data.messages;
    if (state.chatMode === 'onno') {
      const conv = convs.find((c) => c.id === cid);
      state.chatModel = conv ? (conv.model || null) : null;
      loadModels();
    }
    chatView();
  }));
}

/* ================= Universal Workspace (Stage 2) =================
 * Tool catalog (tools.js registry), tool workspaces, the chat drawer
 * (history + projects + files + categories) and smart routing hints.
 * A tool is only ever shown Active when it genuinely works — pending
 * tools display their exact blocker (registry data, never faked). */
const toolFavIds = () => { try { return JSON.parse(localStorage.getItem('onno-tools-fav') || '[]'); } catch { return []; } };
const toolRecentIds = () => { try { return JSON.parse(localStorage.getItem('onno-tools-recent') || '[]'); } catch { return []; } };
/* Favorites + recents SYNC with the account (Stage 3 ecosystem rule):
 * localStorage is the offline cache; the server (user_tool_prefs) is
 * the source of truth for a signed-in user, shared with the bot and
 * the website. Sync is best-effort and never blocks the UI. */
async function syncToolPrefs() {
  const r = await apiGet('/api/me/tool-prefs');
  if (!r.ok || !r.data) return;
  try {
    localStorage.setItem('onno-tools-fav', JSON.stringify(r.data.favorites || []));
    localStorage.setItem('onno-tools-recent', JSON.stringify(r.data.recents || []));
  } catch {}
}
function toolMarkRecent(id) {
  try {
    const r = [id, ...toolRecentIds().filter((x) => x !== id)].slice(0, 12);
    localStorage.setItem('onno-tools-recent', JSON.stringify(r));
  } catch {}
  apiSend('/api/me/tool-prefs/recent', 'POST', { toolId: id }).catch(() => {});
}
function toolToggleFav(id) {
  const f = toolFavIds();
  const next = f.includes(id) ? f.filter((x) => x !== id) : [id, ...f];
  try { localStorage.setItem('onno-tools-fav', JSON.stringify(next)); } catch {}
  apiSend('/api/me/tool-prefs/favorite', 'POST', { toolId: id, favorite: next.includes(id) }).catch(() => {});
  return next.includes(id);
}
const findTool = (id) => (window.ONNO_TOOLS || []).find((x) => x.id === id) || null;
/* Tool statuses are a SERVER-side truth (e.g. Web Research flips
 * Active only after a real verified search; an external provider the
 * owner disabled flips back to Pending). The static tools.js is the
 * pre-verification snapshot — overlay the live catalog once per
 * session so the Mini App never shows a stale Pending/Active or a
 * blocker that no longer applies (live audit 2026-12-03: the app
 * showed 103 Active and Web Research "Pending — add a Tavily key"
 * hours after search was verified working). */
let toolStatusSyncPromise = null;
function syncToolStatuses() {
  if (!toolStatusSyncPromise) {
    toolStatusSyncPromise = apiGet('/api/tool-catalog').then((r) => {
      if (r.ok && Array.isArray(r.data.tools)) {
        const byId = new Map(r.data.tools.map((t) => [t.id, t]));
        (window.ONNO_TOOLS || []).forEach((t) => {
          const s = byId.get(t.id);
          if (s) { t.status = s.status; t.engine = s.engine; t.view = s.view || undefined; t.blocker = s.blocker || undefined; }
        });
        state.toolStatusSynced = true;
      }
      return state.toolStatusSynced;
    }).catch(() => false);
  }
  return toolStatusSyncPromise;
}
const toolName = (tool) => (tool.name && (tool.name[LANG] || tool.name.en)) || tool.id;
const toolDesc = (tool) => (tool.desc && (tool.desc[LANG] || tool.desc.en)) || '';
const toolBlocker = (tool) => (tool.blocker && (tool.blocker[LANG] || tool.blocker.en)) || '';
const toolCatName = (catId) => { const c = (window.ONNO_TOOL_CATS || []).find((x) => x.id === catId); return c ? (c.name[LANG] || c.name.en) : catId; };

function toolCardHtml(tool) {
  const fav = toolFavIds().includes(tool.id);
  return `<button class="tool-card" data-tool="${tool.id}">
    <span class="tool-ic">${tool.icon}</span>
    <span class="tool-tx"><h4>${esc(toolName(tool))}${fav ? ' ⭐' : ''}</h4><p>${esc(toolDesc(tool))}</p>
    <span class="tool-badge ${tool.status === 'active' ? 'ok' : 'pend'}">${tool.status === 'active' ? t('toolActive') : t('toolPending')}</span></span>
  </button>`;
}
function bindToolCards(root) {
  root.querySelectorAll('[data-tool]').forEach((el) => el.addEventListener('click', () => { haptic('select'); openToolSheet(el.dataset.tool); }));
}

function openToolsCatalog(cat, filter) {
  state.toolCat = cat || 'all';
  state.toolFilter = filter || 'all';
  state.toolQuery = state.toolQuery || '';
  toolsView();
}
function toolsView() {
  navRegister('tools', () => toolsView());
  state.view = 'tools';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('is-active', false));
  if (!state.toolStatusSynced) syncToolStatuses().then((ok) => { if (ok && state.view === 'tools') toolsView(); });
  const tools = window.ONNO_TOOLS || [];
  const q = (state.toolQuery || '').trim().toLowerCase();
  const f = state.toolFilter || 'all';
  const cat = state.toolCat || 'all';
  const favs = toolFavIds(); const recents = toolRecentIds();
  const matchQ = (tool) => !q || (toolName(tool) + ' ' + toolDesc(tool) + ' ' + tool.name.en + ' ' + (tool.name.bn || '')).toLowerCase().includes(q);
  const matchF = (tool) => f === 'all' ? true : f === 'popular' ? !!tool.pop : f === 'recent' ? recents.includes(tool.id) : f === 'favorites' ? favs.includes(tool.id) : f === 'active' ? tool.status === 'active' : f === 'pending' ? tool.status === 'pending' : true;
  const filtered = tools.filter((tool) => matchQ(tool) && matchF(tool) && (cat === 'all' || tool.cat === cat));
  const browsing = !q && f === 'all' && cat === 'all';
  const section = (title, list) => list.length ? `<div class="section-title"><h2>${esc(title)}</h2><span>${list.length}</span></div><div class="tool-grid">${list.map(toolCardHtml).join('')}</div>` : '';
  const filterChips = [['all', t('allWord')], ['popular', t('popularWord')], ['recent', t('recentWord')], ['favorites', t('favoritesWord')], ['active', t('toolActive')], ['pending', t('toolPending')]]
    .map(([id, label]) => `<button class="chip ${f === id ? 'is-on' : ''}" data-tfilter="${id}">${esc(label)}</button>`).join('');
  const catChips = [`<button class="chip ${cat === 'all' ? 'is-on' : ''}" data-tcat="all">${esc(t('allWord'))}</button>`,
    ...(window.ONNO_TOOL_CATS || []).map((c) => `<button class="chip ${cat === c.id ? 'is-on' : ''}" data-tcat="${c.id}">${c.icon} ${esc(c.name[LANG] || c.name.en)}</button>`)].join('');
  $app.innerHTML = `
    <div class="chat-head" style="display:flex;align-items:center;gap:10px;margin:6px 0 4px">
      <button class="chip" id="toolsBack" style="cursor:pointer">←</button>
      <div style="flex:1"><h2 style="margin:0;font-size:17px">🧰 ${t('toolsTitle')}</h2><p style="margin:0;color:var(--muted);font-size:12.5px">${tools.filter((x) => x.status === 'active').length} ${t('toolActive')} • ${tools.length} ${t('toolsTitle')}</p></div>
    </div>
    <input id="toolSearch" type="text" placeholder="${t('searchToolsPh')}" value="${esc(state.toolQuery || '')}" autocomplete="off"
      style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px 13px;color:var(--text);font-size:14px;outline:none;margin:8px 0">
    <div class="chip-row">${filterChips}</div>
    <div class="chip-row">${catChips}</div>
    ${browsing
      ? section('⭐ ' + t('popularWord'), tools.filter((x) => x.pop))
        + section('🕘 ' + t('recentWord'), recents.map(findTool).filter(Boolean))
        + section('⭐ ' + t('favoritesWord'), favs.map(findTool).filter(Boolean))
        + (window.ONNO_TOOL_CATS || []).map((c) => section(c.icon + ' ' + (c.name[LANG] || c.name.en), tools.filter((x) => x.cat === c.id))).join('')
      : (filtered.length ? `<div class="tool-grid" style="margin-top:10px">${filtered.map(toolCardHtml).join('')}</div>` : emptyState('🧰', t('noToolsFound')))}`;
  bindToolCards($app);
  const back = document.getElementById('toolsBack');
  if (back) back.onclick = () => { haptic('select'); openOnnoChat(); };
  const search = document.getElementById('toolSearch');
  if (search) {
    search.addEventListener('input', () => {
      state.toolQuery = search.value;
      clearTimeout(state._toolSearchT);
      state._toolSearchT = setTimeout(() => { toolsView(); const s2 = document.getElementById('toolSearch'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } }, 220);
    });
    if (state._toolSearchFocus) { search.focus(); state._toolSearchFocus = false; }
  }
  $app.querySelectorAll('[data-tfilter]').forEach((b) => b.addEventListener('click', () => { state.toolFilter = b.dataset.tfilter; state._toolSearchFocus = false; toolsView(); }));
  $app.querySelectorAll('[data-tcat]').forEach((b) => b.addEventListener('click', () => { state.toolCat = b.dataset.tcat; toolsView(); }));
}

/* Upload helper for tool workspaces (same /api/files path as chat). */
async function uploadUserFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  if (tg) fd.append('initData', tg.initData);
  const headers = {};
  if (tg) headers['x-init-data'] = tg.initData;
  if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
  const r = await fetch('/api/files', { method: 'POST', headers, body: fd });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'upload failed');
  return d.file;
}
async function fetchFileBlob(id) {
  const headers = {};
  if (tg) headers['x-init-data'] = tg.initData;
  if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
  const r = await fetch(`/api/files/${id}`, { headers });
  if (!r.ok) throw new Error('download failed');
  return r.blob();
}

async function downloadUserFile(id, name) {
  const headers = {};
  if (tg) headers['x-init-data'] = tg.initData;
  if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
  const r = await fetch(`/api/files/${id}`, { headers });
  if (!r.ok) return;
  const blob = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name || 'file';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function closeToolSheet() { const ov = document.getElementById('toolOverlay'); if (ov) ov.remove(); }

/* ================= Stage 5: media tools =================
 * Image tools run on the Canvas API; video/audio tools run on a
 * vendored ffmpeg.wasm core — ALL processing happens on the device,
 * media never leaves it. Commands come from mediaops.js builders,
 * which are validated against a real ffmpeg binary in the test suite. */
function mediaControlsHtml(tool) {
  const n = (id, ph, val) => `<input id="${id}" type="number" step="any" placeholder="${ph}" value="${val || ''}" style="flex:1;min-width:90px;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">`;
  const sel = (id, opts) => `<select id="${id}" style="flex:1;min-width:120px;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">${opts}</select>`;
  const row = (label, inner) => `<label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:13px;color:var(--muted)"><span style="flex:none;width:86px">${label}</span>${inner}</label>`;
  switch (tool.id) {
    case 'img-resize': return row(t('widthLbl'), n('mW', '1200')) + row(t('heightLbl'), n('mH', t('autoWord')));
    case 'img-crop': return row(t('aspectLbl'), sel('mAspect', '<option value="1">1:1</option><option value="1.333">4:3</option><option value="0.75">3:4</option><option value="1.778">16:9</option>')) + row(t('qualityLbl'), '<input id="mPct" type="range" min="20" max="100" value="80" style="flex:1">');
    case 'img-rotate': return row(t('angleLbl'), sel('mAngle', '<option value="90">90°</option><option value="180">180°</option><option value="270">270°</option>'));
    case 'img-flip': return row(t('dirLbl'), sel('mDir', '<option value="h">↔ Horizontal</option><option value="v">↕ Vertical</option>'));
    case 'img-compress': return row(t('qualityLbl'), '<input id="mQ" type="range" min="10" max="95" value="70" style="flex:1">') + row(t('formatLbl'), sel('mFmt', '<option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option>'));
    case 'img-convert': return row(t('formatLbl'), sel('mFmt', '<option value="image/png">PNG</option><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option>'));
    case 'img-watermark': return row(t('textLbl'), '<input id="mText" type="text" placeholder="© Onno AI" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">') + row(t('posLbl'), sel('mPos', '<option value="br">↘</option><option value="bl">↙</option><option value="tr">↗</option><option value="tl">↖</option><option value="c">•</option>'));
    case 'img-collage': return row(t('layoutLbl'), sel('mLayout', '<option value="row">▬ Row</option><option value="col">▮ Column</option><option value="grid">▦ Grid 2×2</option>'));
    case 'img-passport': return row(t('sizeLbl'), sel('mSize', '<option value="472x591">40×50 mm (BD passport)</option><option value="600x600">2×2 in</option>'));
    case 'video-trim': case 'audio-trim': return row(t('startSec'), n('mStart', '0', '0')) + row(t('durSec'), n('mDur', '10'));
    case 'video-thumb': return row(t('atSecLbl'), n('mAt', '1', '1'));
    case 'video-speed': return row(t('speedLbl'), sel('mSpeed', '<option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option>'));
    case 'video-resize': return row(t('widthLbl'), sel('mWidth', '<option value="1280">1280</option><option value="854">854</option><option value="640" selected>640</option><option value="480">480</option><option value="320">320</option>'));
    case 'audio-convert': return row(t('formatLbl'), sel('mFmt', '<option value="mp3">MP3</option><option value="wav">WAV</option><option value="m4a">M4A (AAC)</option>'));
    case 'audio-volume': return row(t('factorLbl'), sel('mFactor', '<option value="0.5">0.5×</option><option value="1.5">1.5×</option><option value="2">2×</option><option value="3">3×</option>'));
    case 'audio-fx': return row(t('effectLbl'), sel('mEffect', '<option value="fadein">Fade in</option><option value="bass">Bass boost</option><option value="treble">Treble boost</option><option value="reverse">Reverse</option><option value="normalize">Normalize loudness</option><option value="denoise">Noise reduction</option>'));
    case 'pdf-rotate': return row(t('angleLbl'), sel('mAngle', '<option value="90">90°</option><option value="180">180°</option><option value="270">270°</option>'));
    case 'pdf-extract': return row(t('pagesLbl'), '<input id="mPages" type="text" placeholder="1-3,5" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">');
    case 'poster': return row(t('sizeLbl'), sel('mSize2', '<option value="square">Square 1:1</option><option value="portrait">Portrait A4</option><option value="story">Story 9:16</option>')) + row(t('layoutLbl'), sel('mLayout', '<option value="center">Center</option><option value="bottom">Bottom</option><option value="top">Top</option>')) + row(t('textLbl'), '<input id="mTitle" type="text" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">') + row('', '<input id="mSub" type="text" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">') + row(t('effectLbl'), sel('mAccent', '<option value="sky">Sky</option><option value="amber">Amber</option><option value="green">Green</option><option value="rose">Rose</option><option value="violet">Violet</option>'));
    case 'thumbnail-creator': return row(t('textLbl'), '<input id="mTitle" type="text" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">') + row(t('layoutLbl'), sel('mLayout', '<option value="bottom">Bottom</option><option value="center">Center</option>')) + row(t('effectLbl'), sel('mAccent', '<option value="amber">Amber</option><option value="sky">Sky</option><option value="rose">Rose</option><option value="green">Green</option><option value="violet">Violet</option>'));
    case 'pdf-protect': return row(t('modeLbl'), sel('mMode', '<option value="protect">🔐 Protect</option><option value="unlock">🔓 Unlock</option>')) + row(t('passwordPh'), '<input id="mPassword" type="text" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">');
    case 'font-convert': return row(t('formatLbl'), sel('mFontTarget', '<option value="woff2">WOFF2 (smallest, web)</option><option value="otf">OTF</option><option value="ttf">TTF</option>'));
    case 'csv-analyzer': return row(t('askDataLbl'), '<input id="mQuestion" type="text" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">');
    case 'chart-gen': return row(t('chartTypeLbl'), sel('mChartType', '<option value="bar">📊 Bar</option><option value="line">📈 Line</option><option value="pie">🥧 Pie</option>')) + row(t('textLbl'), '<input id="mChartTitle" type="text" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">');
    default: return '';
  }
}
function mediaAccept(tool) {
  if (tool.id === 'font-convert') return '.ttf,.otf,.woff,.woff2';
  if (tool.id === 'rar-extract') return '.rar,.zip,.7z,.tar,.gz,.tgz,.bz2,.xz';
  if (tool.id === 'csv-analyzer') return '.csv,text/csv,text/plain';
  if (tool.id === 'zip-extract') return '.zip,application/zip';
  if (tool.id === 'zip-create' || tool.id === 'file-metadata') return '*/*';
  if (tool.cat === 'pdf') return '.pdf,application/pdf';
  return tool.cat === 'image' ? 'image/*' : tool.cat === 'video' ? 'video/*' : 'audio/*';
}
function mediaToolBody(tool) {
  const accept = mediaAccept(tool);
  const multi = tool.op === 'merge' || tool.op === 'aMerge' || tool.id === 'img-collage' || tool.id === 'pdf-merge' || tool.id === 'zip-create' || tool.id === 'img2pdf';
  if (tool.id === 'chart-gen') {
    return `
    <textarea id="mChartData" rows="6" placeholder="${t('chartDataPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none;margin-bottom:8px"></textarea>
    ${mediaControlsHtml(tool)}
    <button class="btn" id="mRun" style="width:100%;margin-top:4px">▶ ${t('procBtn')}</button>
    <p class="form-msg" id="mMsg"></p>
    <div id="mOut" hidden>
      <div class="section-title" style="margin:12px 2px 8px"><h2 style="font-size:14px">${t('toolResult')}</h2><span id="mOutMeta" style="color:var(--muted);font-size:12px"></span></div>
      <div id="mPreview" style="display:flex;justify-content:center;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:10px"></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn" id="mDl" style="flex:1">⬇ ${t('downloadBtn')}</button>
        <button class="btn" id="mSave" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">💾 ${t('mediaSaveBtn')}</button>
      </div>
      <p style="color:var(--muted);font-size:12px;margin:8px 2px 0" id="mSaveNote"></p>
    </div>`;
  }
  return `
    <button class="btn" id="mPick" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-bottom:8px">📎 ${t('chooseFile')}</button>
    <input id="mFile" type="file" accept="${accept}" ${multi ? 'multiple' : ''} hidden>
    <div class="chip" id="mFileChip" style="margin:0 0 8px;display:none"></div>
    ${tool.engine === 'onnx' ? `<p style="color:var(--muted);font-size:12px;margin:0 2px 8px">${t('onnxNote')}</p>` : ''}
    ${mediaControlsHtml(tool)}
    <button class="btn" id="mRun" style="width:100%;margin-top:4px">▶ ${t('procBtn')}</button>
    <button class="btn" id="mCancel" hidden style="width:100%;margin-top:8px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">✕ ${t('mediaCancel')}</button>
    <div id="mProgWrap" hidden style="margin-top:10px"><div style="height:8px;background:var(--surface2);border-radius:99px;overflow:hidden"><div id="mProg" style="height:100%;width:0%;background:var(--accent);transition:width .2s"></div></div></div>
    <p class="form-msg" id="mMsg"></p>
    <div id="mOut" hidden>
      <div class="section-title" style="margin:12px 2px 8px"><h2 style="font-size:14px">${t('toolResult')}</h2><span id="mOutMeta" style="color:var(--muted);font-size:12px"></span></div>
      <div id="mPreview" style="display:flex;justify-content:center;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:10px"></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn" id="mDl" style="flex:1">⬇ ${t('downloadBtn')}</button>
        <button class="btn" id="mSave" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">💾 ${t('mediaSaveBtn')}</button>
      </div>
      <p style="color:var(--muted);font-size:12px;margin:8px 2px 0" id="mSaveNote"></p>
    </div>`;
}
function loadImgEl(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
    img.src = url;
  });
}
/* Stage 9A: Poster Maker + Thumbnail Designer — template designers on
 * the Canvas engine (NOT AI generation). Photo optional: without one, an
 * accent gradient is the background. Layout math lives in designops.js. */
async function runDesignTool(tool, files) {
  const D = window.ONNO_DESIGN;
  const isThumb = tool.id === 'thumbnail-creator';
  const size = isThumb ? { w: 1280, h: 720 } : D.posterSize((document.getElementById('mSize2') || {}).value || 'square');
  const accent = D.ACCENTS[(document.getElementById('mAccent') || {}).value] || D.ACCENTS.sky;
  const title = ((document.getElementById('mTitle') || {}).value || '').trim() || (isThumb ? 'My Video' : 'My Poster');
  const sub = isThumb ? '' : ((document.getElementById('mSub') || {}).value || '').trim();
  const layout = (document.getElementById('mLayout') || {}).value || 'center';
  const cv = document.createElement('canvas');
  cv.width = size.w; cv.height = size.h;
  const cx = cv.getContext('2d');
  if (files && files.length) {
    const loaded = await loadImgEl(files[0]);
    const img = loaded.img;
    const scale = Math.max(size.w / img.naturalWidth, size.h / img.naturalHeight);
    const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
    cx.drawImage(img, (size.w - dw) / 2, (size.h - dh) / 2, dw, dh);
    URL.revokeObjectURL(loaded.url);
    cx.fillStyle = 'rgba(2,6,16,0.45)';
    cx.fillRect(0, 0, size.w, size.h);
  } else {
    const g = cx.createLinearGradient(0, 0, size.w, size.h);
    g.addColorStop(0, accent[0]); g.addColorStop(1, accent[1]);
    cx.fillStyle = g;
    cx.fillRect(0, 0, size.w, size.h);
  }
  const maxW = size.w * 0.86;
  let font = isThumb ? 96 : Math.round(size.w * 0.088);
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  const wrapAt = (f) => D.wrapLines(title, Math.max(6, Math.floor(maxW / (f * 0.58))));
  cx.font = '800 ' + font + 'px system-ui, sans-serif';
  let lines = wrapAt(font);
  while (lines.some((l) => cx.measureText(l).width > maxW) && font > 26) { font -= 6; cx.font = '800 ' + font + 'px system-ui, sans-serif'; lines = wrapAt(font); }
  lines = lines.slice(0, isThumb ? 3 : 5);
  const lh = font * 1.18;
  let y = size.h * D.titleAnchor(layout) - ((lines.length - 1) * lh) / 2;
  cx.fillStyle = accent[0];
  const barW = Math.min(size.w * 0.3, 280);
  cx.fillRect((size.w - barW) / 2, y - lh * 0.95, barW, Math.max(6, font * 0.12));
  cx.shadowColor = 'rgba(0,0,0,0.55)';
  cx.shadowBlur = Math.round(font * 0.22);
  cx.shadowOffsetY = 3;
  cx.fillStyle = '#FFFFFF';
  for (const line of lines) { cx.fillText(line, size.w / 2, y); y += lh; }
  cx.shadowColor = 'transparent'; cx.shadowBlur = 0; cx.shadowOffsetY = 0;
  if (sub) {
    const sf = Math.max(22, Math.round(font * 0.42));
    cx.font = '500 ' + sf + 'px system-ui, sans-serif';
    cx.fillStyle = 'rgba(255,255,255,0.92)';
    const slines = D.wrapLines(sub, Math.max(10, Math.floor(maxW / (sf * 0.55)))).slice(0, 3);
    y += sf * 0.2;
    for (const line of slines) { cx.fillText(line, size.w / 2, y); y += sf * 1.3; }
  }
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  return { blob, mime: 'image/png', name: isThumb ? 'onno-thumbnail.png' : 'onno-poster.png' };
}

async function runCanvasTool(tool, files) {
  if (tool.id === 'poster' || tool.id === 'thumbnail-creator') return runDesignTool(tool, files);
  const first = await loadImgEl(files[0]);
  const img = first.img;
  const W = img.naturalWidth, H = img.naturalHeight;
  const cv = document.createElement('canvas');
  const cx = cv.getContext('2d');
  let outMime = 'image/png', outQ = undefined;
  const fmtEl = document.getElementById('mFmt');
  if (tool.id === 'img-resize') {
    const wEl = document.getElementById('mW'), hEl = document.getElementById('mH');
    let w = parseInt(wEl && wEl.value, 10) || W;
    let h = parseInt(hEl && hEl.value, 10) || Math.round(H * (w / W));
    if (!parseInt(wEl && wEl.value, 10) && parseInt(hEl && hEl.value, 10)) w = Math.round(W * (h / H));
    cv.width = w; cv.height = h; cx.drawImage(img, 0, 0, w, h);
    outMime = files[0].type === 'image/jpeg' ? 'image/jpeg' : 'image/png'; outQ = 0.92;
  } else if (tool.id === 'img-crop') {
    const aspect = parseFloat(document.getElementById('mAspect').value);
    const pct = (parseInt(document.getElementById('mPct').value, 10) || 80) / 100;
    let cw = W * pct, ch = cw / aspect;
    if (ch > H * pct) { ch = H * pct; cw = ch * aspect; }
    cv.width = Math.round(cw); cv.height = Math.round(ch);
    cx.drawImage(img, (W - cw) / 2, (H - ch) / 2, cw, ch, 0, 0, cv.width, cv.height);
    outMime = 'image/jpeg'; outQ = 0.92;
  } else if (tool.id === 'img-rotate') {
    const deg = parseInt(document.getElementById('mAngle').value, 10) || 90;
    const swap = deg === 90 || deg === 270;
    cv.width = swap ? H : W; cv.height = swap ? W : H;
    cx.translate(cv.width / 2, cv.height / 2); cx.rotate((deg * Math.PI) / 180);
    cx.drawImage(img, -W / 2, -H / 2);
    outMime = 'image/jpeg'; outQ = 0.92;
  } else if (tool.id === 'img-flip') {
    const dir = document.getElementById('mDir').value;
    cv.width = W; cv.height = H;
    cx.translate(dir === 'h' ? W : 0, dir === 'v' ? H : 0);
    cx.scale(dir === 'h' ? -1 : 1, dir === 'v' ? -1 : 1);
    cx.drawImage(img, 0, 0);
    outMime = 'image/jpeg'; outQ = 0.92;
  } else if (tool.id === 'img-compress' || tool.id === 'img-convert') {
    cv.width = W; cv.height = H;
    if ((fmtEl && fmtEl.value) === 'image/jpeg') { cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); }
    cx.drawImage(img, 0, 0);
    outMime = fmtEl ? fmtEl.value : 'image/jpeg';
    outQ = tool.id === 'img-compress' ? (parseInt(document.getElementById('mQ').value, 10) || 70) / 100 : 0.92;
  } else if (tool.id === 'img-watermark') {
    cv.width = W; cv.height = H; cx.drawImage(img, 0, 0);
    const text = (document.getElementById('mText').value || '© Onno AI').slice(0, 60);
    const pos = document.getElementById('mPos').value;
    const size = Math.max(14, Math.round(W * 0.045));
    cx.font = '700 ' + size + 'px sans-serif';
    cx.globalAlpha = 0.65; cx.fillStyle = '#fff'; cx.shadowColor = 'rgba(0,0,0,.7)'; cx.shadowBlur = size / 3;
    const tw = cx.measureText(text).width, pad = size * 0.8;
    const x = pos === 'tl' || pos === 'bl' ? pad : pos === 'c' ? (W - tw) / 2 : W - tw - pad;
    const y = pos === 'tl' || pos === 'tr' ? pad + size : pos === 'c' ? H / 2 : H - pad;
    cx.fillText(text, x, y);
    outMime = 'image/jpeg'; outQ = 0.92;
  } else if (tool.id === 'img-passport') {
    const parts = document.getElementById('mSize').value.split('x');
    const w = parseInt(parts[0], 10), h = parseInt(parts[1], 10);
    cv.width = w; cv.height = h;
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
    const scale = Math.max(w / W, h / H);
    cx.drawImage(img, (w - W * scale) / 2, (h - H * scale) / 2, W * scale, H * scale);
    outMime = 'image/jpeg'; outQ = 0.95;
  } else if (tool.id === 'img-collage') {
    const loaded = [];
    for (const f of files.slice(0, 4)) loaded.push((await loadImgEl(f)).img);
    const layout = document.getElementById('mLayout').value;
    const cell = 800;
    const cols = layout === 'row' ? loaded.length : layout === 'col' ? 1 : 2;
    const rows = layout === 'row' ? 1 : layout === 'col' ? loaded.length : Math.ceil(loaded.length / 2);
    cv.width = cols * cell; cv.height = rows * cell;
    cx.fillStyle = '#111'; cx.fillRect(0, 0, cv.width, cv.height);
    loaded.forEach((im, i) => {
      const dx = (i % cols) * cell, dy = Math.floor(i / cols) * cell;
      const sc = Math.max(cell / im.naturalWidth, cell / im.naturalHeight);
      cx.drawImage(im, dx + (cell - im.naturalWidth * sc) / 2, dy + (cell - im.naturalHeight * sc) / 2, im.naturalWidth * sc, im.naturalHeight * sc);
    });
    outMime = 'image/jpeg'; outQ = 0.9;
  }
  URL.revokeObjectURL(first.url);
  const blob = await new Promise((r) => cv.toBlob(r, outMime, outQ));
  if (!blob) throw new Error('canvas export failed');
  return { blob, mime: outMime };
}
async function loadFFmpegEngine() {
  if (window.__ffReady) return window.__ffReady;
  window.__ffReady = (async () => {
    const mod = await import('./vendor/ffmpeg/esm/index.js');
    const ff = new mod.FFmpeg();
    ff.on('progress', (e) => { if (window.__ffProgress) { try { window.__ffProgress(e.progress); } catch {} } });
    const base = new URL('./vendor/ffmpeg/', window.location.href).href;
    await ff.load({ classWorkerURL: base + 'esm/worker.js', coreURL: base + 'core/ffmpeg-core.js', wasmURL: base + 'core/ffmpeg-core.wasm' });
    return ff;
  })();
  return window.__ffReady;
}
async function runFfmpegTool(tool, files, onProgress) {
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > 200 * 1024 * 1024) throw new Error(t('fileTooBig'));
  const ff = await loadFFmpegEngine();
  const names = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const ext = ((f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin');
    const name = 'in' + i + '.' + ext;
    names.push(name);
    await ff.writeFile(name, new Uint8Array(await f.arrayBuffer()));
  }
  const firstExt = '.' + names[0].split('.').pop();
  const mimeFor = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.mp4': 'video/mp4' };
  const val = (id) => { const el = document.getElementById(id); return el ? el.value : undefined; };
  const opts = {
    start: val('mStart'), dur: val('mDur'), at: val('mAt'), speed: val('mSpeed'),
    width: val('mWidth'), factor: val('mFactor'), effect: val('mEffect'), format: val('mFmt'),
    ext: firstExt, mime: mimeFor[firstExt] || 'application/octet-stream',
  };
  const spec = window.ONNO_MEDIA.buildFfmpeg(tool.op, names, opts);
  if (!spec) throw new Error('unsupported op');
  if (spec.preFiles) for (const [name, content] of Object.entries(spec.preFiles)) await ff.writeFile(name, new TextEncoder().encode(content));
  window.__ffProgress = onProgress;
  let code;
  try { code = await ff.exec(spec.args); } finally { window.__ffProgress = null; }
  if (code !== 0) throw new Error('ffmpeg exit ' + code);
  const data = await ff.readFile(spec.out);
  for (const n of names) { try { await ff.deleteFile(n); } catch {} }
  try { await ff.deleteFile(spec.out); } catch {}
  if (spec.preFiles) for (const name of Object.keys(spec.preFiles)) { try { await ff.deleteFile(name); } catch {} }
  return { blob: new Blob([data], { type: spec.outMime }), mime: spec.outMime, outName: spec.out };
}
/* ================= Stage 6: PDF & file tools ================= */
function loadVendorScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (window.__vendorLoading && window.__vendorLoading[src]) return window.__vendorLoading[src];
  window.__vendorLoading = window.__vendorLoading || {};
  window.__vendorLoading[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve(window[globalName]);
    s.onerror = () => reject(new Error('failed to load ' + src));
    document.head.appendChild(s);
  });
  return window.__vendorLoading[src];
}
async function loadPdfLib() { return loadVendorScript('./vendor/pdf-lib/pdf-lib.min.js', 'PDFLib'); }
async function loadPdfJs() {
  const lib = await loadVendorScript('./vendor/pdfjs/pdf.min.js', 'pdfjsLib');
  if (lib && lib.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) {
    lib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.js';
  }
  return lib;
}
async function pdfRenderPagePngs(file, maxPages, scale) {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const n = Math.min(doc.numPages, maxPages);
  const pngs = [];
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: scale || 2 });
    const cv = document.createElement('canvas');
    cv.width = Math.round(viewport.width); cv.height = Math.round(viewport.height);
    await page.render({ canvasContext: cv.getContext('2d'), viewport }).promise;
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    pngs.push({ name: 'page-' + i + '.png', blob });
  }
  return { pngs, totalPages: doc.numPages };
}
/* Stage 9A: qpdf (Apache 2.0) compiled to WASM — PDF password
 * protect/unlock runs 100% on-device. Module cached after first load. */
function loadQpdf() {
  if (!window.__qpdfP) {
    window.__qpdfP = import('./vendor/qpdf/qpdf.js').then((m) => m.default({
      locateFile: () => new URL('./vendor/qpdf/qpdf.wasm', document.baseURI).href,
      noInitialRun: true,
    }));
  }
  return window.__qpdfP;
}

async function runPdfTool(tool, files) {
  const P = window.ONNO_PDF;
  const buf = async (f) => new Uint8Array(await f.arrayBuffer());
  if (tool.op === 'protect') {
    const mode = (document.getElementById('mMode') || {}).value || 'protect';
    const pw = (document.getElementById('mPassword') || {}).value || '';
    if (!pw) throw new Error(t('passwordPh'));
    const qpdf = await loadQpdf();
    try { qpdf.FS.unlink('/in.pdf'); } catch {}
    try { qpdf.FS.unlink('/out.pdf'); } catch {}
    qpdf.FS.writeFile('/in.pdf', await buf(files[0]));
    const args = mode === 'protect'
      ? ['--encrypt', pw, pw, '256', '--', '/in.pdf', '/out.pdf']
      : ['--password=' + pw, '--decrypt', '/in.pdf', '/out.pdf'];
    const rc = qpdf.callMain(args);
    if (rc !== 0) throw new Error(mode === 'unlock' ? 'Unlock failed — wrong password or not a protected PDF.' : 'Protect failed — is this a valid PDF?');
    const out = qpdf.FS.readFile('/out.pdf');
    return { blob: new Blob([out], { type: 'application/pdf' }), mime: 'application/pdf', name: mode === 'protect' ? 'onno-protected.pdf' : 'onno-unlocked.pdf' };
  }
  if (tool.op === 'merge') {
    const L = await loadPdfLib();
    const out = await P.pdfMerge(L, await Promise.all(files.map((f) => f.arrayBuffer())));
    return { blob: new Blob([out], { type: 'application/pdf' }), mime: 'application/pdf', name: 'onno-merged.pdf' };
  }
  if (tool.op === 'rotate') {
    const L = await loadPdfLib();
    const deg = parseInt((document.getElementById('mAngle') || {}).value, 10) || 90;
    const out = await P.pdfRotate(L, await files[0].arrayBuffer(), deg);
    return { blob: new Blob([out], { type: 'application/pdf' }), mime: 'application/pdf', name: 'onno-rotated.pdf' };
  }
  if (tool.op === 'extract') {
    const L = await loadPdfLib();
    const spec = (document.getElementById('mPages') || {}).value || '';
    const out = await P.pdfExtract(L, await files[0].arrayBuffer(), spec);
    return { blob: new Blob([out], { type: 'application/pdf' }), mime: 'application/pdf', name: 'onno-extracted.pdf' };
  }
  if (tool.op === 'split') {
    const L = await loadPdfLib();
    const parts = await P.pdfSplitParts(L, await files[0].arrayBuffer());
    const zip = P.zipStore(parts);
    return { blob: new Blob([zip], { type: 'application/zip' }), mime: 'application/zip', name: 'onno-split-pages.zip' };
  }
  if (tool.op === 'pagenumbers') {
    const L = await loadPdfLib();
    const out = await P.pdfPageNumbers(L, await files[0].arrayBuffer());
    return { blob: new Blob([out], { type: 'application/pdf' }), mime: 'application/pdf', name: 'onno-numbered.pdf' };
  }
  if (tool.op === 'img2pdf') {
    const L = await loadPdfLib();
    const images = [];
    for (const f of files) {
      if (f.type === 'image/png' || f.type === 'image/jpeg') images.push({ data: await buf(f), type: f.type });
      else {
        const { img, url } = await loadImgEl(f);
        const cv = document.createElement('canvas');
        cv.width = img.naturalWidth; cv.height = img.naturalHeight;
        cv.getContext('2d').drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        images.push({ data: new Uint8Array(await blob.arrayBuffer()), type: 'image/png' });
      }
    }
    const out = await P.imagesToPdf(L, images);
    return { blob: new Blob([out], { type: 'application/pdf' }), mime: 'application/pdf', name: 'onno-images.pdf' };
  }
  if (tool.op === 'toimg') {
    const { pngs } = await pdfRenderPagePngs(files[0], 20, 2);
    if (pngs.length === 1) return { blob: pngs[0].blob, mime: 'image/png', name: 'onno-page-1.png' };
    const parts = [];
    for (const p of pngs) parts.push({ name: p.name, data: new Uint8Array(await p.blob.arrayBuffer()) });
    return { blob: new Blob([P.zipStore(parts)], { type: 'application/zip' }), mime: 'application/zip', name: 'onno-pages.zip' };
  }
  if (tool.op === 'ocr') {
    const { pngs, totalPages } = await pdfRenderPagePngs(files[0], 3, 2);
    const texts = [];
    for (const p of pngs) {
      const uploaded = await uploadUserFile(new File([p.blob], p.name, { type: 'image/png' }));
      const { ok, data } = await apiSend('/api/chat/tools/run', 'POST', { toolId: 'ocr', input: '', fileId: uploaded.id });
      if (!ok) throw new Error(data.error || 'OCR failed');
      texts.push('--- ' + p.name + ' ---\n' + (data.text || ''));
    }
    const note = totalPages > 3 ? '\n\n(First 3 of ' + totalPages + ' pages)' : '';
    return { text: texts.join('\n\n') + note };
  }
  if (tool.op === 'zipcreate') {
    const parts = [];
    for (const f of files) parts.push({ name: f.name, data: await buf(f) });
    return { blob: new Blob([P.zipStore(parts)], { type: 'application/zip' }), mime: 'application/zip', name: 'onno-archive.zip' };
  }
  if (tool.op === 'zipextract') {
    const data = await buf(files[0]);
    const entries = P.readZipEntries(data);
    const out = [];
    for (const e of entries) {
      if (e.name.endsWith('/')) continue;
      const raw = data.subarray(e.dataStart, e.dataStart + e.compSize);
      if (e.method === 0) out.push({ name: e.name, blob: new Blob([raw]) });
      else if (e.method === 8) {
        if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack deflated entries.');
        const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        const ab = await new Response(stream).arrayBuffer();
        out.push({ name: e.name, blob: new Blob([ab]) });
      } else throw new Error('Unsupported ZIP entry method ' + e.method);
    }
    if (!out.length) throw new Error('No files found inside the ZIP.');
    return { entries: out };
  }
  if (tool.op === 'metadata') {
    const f = files[0];
    const lines = ['Name: ' + f.name, 'Size: ' + f.size + ' bytes (' + Math.max(1, Math.round(f.size / 1024)) + ' KB)', 'Type: ' + (f.type || 'unknown'), 'Modified: ' + (f.lastModified ? new Date(f.lastModified).toLocaleString() : '—')];
    if (f.type.startsWith('image/')) {
      const { img, url } = await loadImgEl(f);
      lines.push('Dimensions: ' + img.naturalWidth + ' × ' + img.naturalHeight + ' px');
      URL.revokeObjectURL(url);
    } else if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
      const L = await loadPdfLib();
      lines.push('Pages: ' + (await P.pdfPageCount(L, await f.arrayBuffer())));
    } else if (f.type.startsWith('audio/') || f.type.startsWith('video/')) {
      const url = URL.createObjectURL(f);
      const el = document.createElement(f.type.startsWith('video/') ? 'video' : 'audio');
      await new Promise((res) => { el.preload = 'metadata'; el.onloadedmetadata = res; el.onerror = res; el.src = url; });
      if (isFinite(el.duration)) lines.push('Duration: ' + Math.round(el.duration) + ' sec');
      if (el.videoWidth) lines.push('Dimensions: ' + el.videoWidth + ' × ' + el.videoHeight + ' px');
      URL.revokeObjectURL(url);
    }
    return { text: lines.join('\n') };
  }
  throw new Error('unsupported pdf op');
}
/* ================= Stage 7: data tools (CSV + charts) ================= */
/* Stage 9B: on-device AI models via ONNX Runtime Web (MIT) — the
 * runtime + models are vendored; photos never leave the phone.
 * Providers: WebGPU when the device exposes it, WASM otherwise. */
function loadOrt() {
  if (!window.__ortP) {
    window.__ortP = import('./vendor/ort/ort.webgpu.min.mjs').then((ort) => {
      ort.env.wasm.wasmPaths = new URL('./vendor/ort/', document.baseURI).href;
      ort.env.wasm.numThreads = 1;
      return ort;
    });
  }
  return window.__ortP;
}
const __ortSessions = {};
async function ortSession(name) {
  if (!__ortSessions[name]) {
    const ort = await loadOrt();
    const url = new URL('./vendor/models/' + name, document.baseURI).href;
    const providers = (typeof navigator !== 'undefined' && 'gpu' in navigator) ? ['webgpu', 'wasm'] : ['wasm'];
    let sess;
    try {
      sess = await ort.InferenceSession.create(url, { executionProviders: providers });
    } catch (e) {
      // WebGPU session creation fails outright on some devices
      // (unsupported ops in its JS shape computation) instead of
      // falling back by itself — retry once on the WASM backend,
      // which runs everywhere. If WASM also fails, ITS error is
      // the one the user sees.
      if (providers.length < 2) throw e;
      sess = await ort.InferenceSession.create(url, { executionProviders: ['wasm'] });
    }
    sess.__ort = ort;
    __ortSessions[name] = sess;
  }
  return __ortSessions[name];
}

/* ---------- Background Remover Studio & Photo Editor ----------
 * A full editor around the SAME on-device U-2-Net pipeline
 * (ortSession + ONNO_ONNX, WebGPU→WASM fallback). Everything
 * is local: photos never leave the device.
 *
 * What is REAL here (and what is not):
 * - Removal: U-2-NetP inference. The stage timeline is driven
 *   by real events — no invented percentages.
 * - Magic Brush erase/restore edits the model's actual alpha
 *   mask (restore paints back the model's own alpha).
 * - Backgrounds: colors, gradients, the user's own image, and
 *   procedurally DRAWN scene backgrounds (canvas art, not AI
 *   photos — labelled as designed scenes).
 * - Effects: silhouette drop shadow, background blur, subject
 *   filters, subject scale/position — all canvas compositing.
 * - Generative features (AI background generation, object
 *   removal/inpainting, outpainting, AI shadow) are NOT faked
 *   here: they need models/APIs the owner has not approved.
 * Export is capped at 4096 px on the long edge for browser
 * memory safety. */
const BG_PRESETS = {
  sunset: { css: 'linear-gradient(160deg,#f59e0b,#ef4444 55%,#7c3aed)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, w * 0.3, h); g.addColorStop(0, '#f59e0b'); g.addColorStop(0.55, '#ef4444'); g.addColorStop(1, '#7c3aed'); c.fillStyle = g; c.fillRect(0, 0, w, h); } },
  ocean: { css: 'linear-gradient(160deg,#67e8f9,#0ea5e9 55%,#1e3a8a)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, w * 0.3, h); g.addColorStop(0, '#67e8f9'); g.addColorStop(0.55, '#0ea5e9'); g.addColorStop(1, '#1e3a8a'); c.fillStyle = g; c.fillRect(0, 0, w, h); } },
  forest: { css: 'linear-gradient(160deg,#bbf7d0,#22c55e 55%,#14532d)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, w * 0.3, h); g.addColorStop(0, '#bbf7d0'); g.addColorStop(0.55, '#22c55e'); g.addColorStop(1, '#14532d'); c.fillStyle = g; c.fillRect(0, 0, w, h); } },
  studio: { css: 'radial-gradient(circle at 50% 35%,#f8fafc,#94a3b8 75%,#475569)', draw: (c, w, h) => { const g = c.createRadialGradient(w / 2, h * 0.35, 10, w / 2, h * 0.35, Math.max(w, h) * 0.85); g.addColorStop(0, '#f8fafc'); g.addColorStop(0.75, '#94a3b8'); g.addColorStop(1, '#475569'); c.fillStyle = g; c.fillRect(0, 0, w, h); } },
};
/* Procedurally drawn scene backgrounds — deterministic
 * canvas art (sky, sun, hills, sea, trees, snow, bokeh…).
 * Rendered fresh at any export size; thumbnails in the
 * gallery use matching CSS approximations. */
const BG_SCENES = {
  nature: { css: 'linear-gradient(180deg,#7dd3fc 55%,#4ade80 55.2%)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#7dd3fc'); g.addColorStop(0.6, '#bae6fd'); g.addColorStop(0.601, '#4ade80'); g.addColorStop(1, '#16a34a'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#fde047'; c.beginPath(); c.arc(w * 0.8, h * 0.16, Math.min(w, h) * 0.07, 0, 7); c.fill(); c.fillStyle = '#22c55e'; c.beginPath(); c.ellipse(w * 0.25, h * 0.72, w * 0.42, h * 0.16, 0, 0, 7); c.fill(); c.fillStyle = '#15803d'; for (var i = 0; i < 5; i++) { var tx = w * (0.08 + i * 0.2), ty = h * 0.66; c.beginPath(); c.moveTo(tx, ty - h * 0.16); c.lineTo(tx - w * 0.045, ty); c.lineTo(tx + w * 0.045, ty); c.fill(); } } },
  beach: { css: 'linear-gradient(180deg,#7dd3fc 40%,#38bdf8 40.2%,#0ea5e9 62%,#fde68a 62.2%)', draw: (c, w, h) => { c.fillStyle = '#7dd3fc'; c.fillRect(0, 0, w, h * 0.4); const g = c.createLinearGradient(0, h * 0.4, 0, h * 0.62); g.addColorStop(0, '#38bdf8'); g.addColorStop(1, '#0284c7'); c.fillStyle = g; c.fillRect(0, h * 0.4, w, h * 0.22); c.fillStyle = '#fde68a'; c.fillRect(0, h * 0.62, w, h * 0.38); c.fillStyle = '#fef08a'; c.beginPath(); c.arc(w * 0.15, h * 0.13, Math.min(w, h) * 0.06, 0, 7); c.fill(); c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = Math.max(2, h * 0.006); for (var i = 0; i < 3; i++) { c.beginPath(); c.moveTo(0, h * (0.47 + i * 0.05)); c.bezierCurveTo(w * 0.3, h * (0.44 + i * 0.05), w * 0.7, h * (0.5 + i * 0.05), w, h * (0.46 + i * 0.05)); c.stroke(); } } },
  mountain: { css: 'linear-gradient(180deg,#a5b4fc,#e0e7ff 60%,#94a3b8)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#a5b4fc'); g.addColorStop(1, '#e0e7ff'); c.fillStyle = g; c.fillRect(0, 0, w, h); var peaks = [[0.05, 0.78, 0.34], [0.38, 0.62, 0.3], [0.62, 0.8, 0.36], [0.85, 0.68, 0.28]]; peaks.forEach(function (p, idx) { var bx = w * p[0], by = h * p[1], pw = w * p[2]; c.fillStyle = idx % 2 ? '#64748b' : '#475569'; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + pw / 2, by - h * 0.42); c.lineTo(bx + pw, by); c.fill(); c.fillStyle = '#f8fafc'; c.beginPath(); c.moveTo(bx + pw / 2 - pw * 0.09, by - h * 0.42 + h * 0.085); c.lineTo(bx + pw / 2, by - h * 0.42); c.lineTo(bx + pw / 2 + pw * 0.09, by - h * 0.42 + h * 0.085); c.lineTo(bx + pw / 2 + pw * 0.03, by - h * 0.42 + h * 0.05); c.lineTo(bx + pw / 2 - pw * 0.02, by - h * 0.42 + h * 0.09); c.fill(); }); c.fillStyle = '#94a3b8'; c.fillRect(0, h * 0.8, w, h * 0.2); } },
  floral: { css: 'radial-gradient(circle at 30% 30%,#fce7f3,#f9a8d4 70%,#ec4899)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#fdf2f8'); g.addColorStop(1, '#fbcfe8'); c.fillStyle = g; c.fillRect(0, 0, w, h); var cols = ['#f472b6', '#fb7185', '#e879f9', '#f9a8d4', '#fda4af']; for (var i = 0; i < 26; i++) { var fx = ((i * 37.7) % 100) / 100 * w, fy = ((i * 53.3) % 100) / 100 * h, r = Math.min(w, h) * (0.02 + (i % 4) * 0.008); c.fillStyle = cols[i % cols.length]; c.globalAlpha = 0.75; for (var p = 0; p < 5; p++) { var a = p / 5 * Math.PI * 2; c.beginPath(); c.ellipse(fx + Math.cos(a) * r, fy + Math.sin(a) * r, r * 0.75, r * 0.45, a, 0, 7); c.fill(); } c.fillStyle = '#fde047'; c.beginPath(); c.arc(fx, fy, r * 0.36, 0, 7); c.fill(); c.globalAlpha = 1; } } },
  sunsetScene: { css: 'linear-gradient(180deg,#f59e0b,#ef4444 60%,#7c2d12)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#fbbf24'); g.addColorStop(0.55, '#f97316'); g.addColorStop(0.8, '#dc2626'); g.addColorStop(1, '#7c2d12'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#fef3c7'; c.beginPath(); c.arc(w * 0.5, h * 0.62, Math.min(w, h) * 0.13, 0, 7); c.fill(); c.fillStyle = '#451a03'; c.beginPath(); c.ellipse(w * 0.2, h * 0.94, w * 0.55, h * 0.14, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(w * 0.85, h * 0.97, w * 0.5, h * 0.16, 0, 0, 7); c.fill(); } },
  christmas: { css: 'linear-gradient(180deg,#052e16,#14532d 70%,#166534)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#052e16'); g.addColorStop(1, '#166534'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#14532d'; [-0.06, 0.3, 0.62, 0.9].forEach(function (fx) { var bx = w * fx; for (var tier = 0; tier < 3; tier++) { var tw = w * (0.3 - tier * 0.07), ty = h * (0.45 + tier * 0.2); c.beginPath(); c.moveTo(bx + w * 0.15, ty - h * 0.22); c.lineTo(bx + w * 0.15 - tw / 2, ty); c.lineTo(bx + w * 0.15 + tw / 2, ty); c.fill(); } }); c.fillStyle = '#f8fafc'; for (var i = 0; i < 90; i++) { c.globalAlpha = 0.5 + (i % 5) * 0.1; c.beginPath(); c.arc(((i * 29.3) % 100) / 100 * w, ((i * 47.9) % 100) / 100 * h, Math.max(1.4, Math.min(w, h) * 0.004), 0, 7); c.fill(); } c.globalAlpha = 1; c.fillStyle = '#dc2626'; [[0.2, 0.5], [0.45, 0.66], [0.7, 0.44], [0.85, 0.6]].forEach(function (o) { c.beginPath(); c.arc(w * o[0], h * o[1], Math.min(w, h) * 0.014, 0, 7); c.fill(); }); } },
  wedding: { css: 'radial-gradient(circle at 50% 30%,#fff7ed,#fde68a 130%)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#fffbeb'); g.addColorStop(1, '#fde68a'); c.fillStyle = g; c.fillRect(0, 0, w, h); for (var i = 0; i < 22; i++) { c.fillStyle = i % 2 ? 'rgba(251,191,36,.28)' : 'rgba(255,255,255,.5)'; c.beginPath(); c.arc(((i * 41.3) % 100) / 100 * w, ((i * 31.7) % 100) / 100 * h, Math.min(w, h) * (0.02 + (i % 4) * 0.012), 0, 7); c.fill(); } c.strokeStyle = 'rgba(180,83,9,.5)'; c.lineWidth = Math.max(3, w * 0.008); c.beginPath(); c.arc(w * 0.5, h * 0.98, w * 0.34, Math.PI, 0); c.stroke(); c.fillStyle = 'rgba(217,119,6,.55)'; c.fillRect(w * 0.16, h * 0.62, w * 0.02, h * 0.36); c.fillRect(w * 0.82, h * 0.62, w * 0.02, h * 0.36); } },
  sky: { css: 'linear-gradient(180deg,#38bdf8,#e0f2fe)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#38bdf8'); g.addColorStop(1, '#e0f2fe'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,.92)'; [[0.2, 0.2, 1], [0.55, 0.12, 0.7], [0.78, 0.3, 1.15], [0.35, 0.45, 0.8], [0.68, 0.55, 0.6]].forEach(function (cl) { var cx = w * cl[0], cy = h * cl[1], s = Math.min(w, h) * 0.055 * cl[2]; [[0, 0, 1], [-1.1, 0.15, 0.7], [1.1, 0.15, 0.75], [-0.5, -0.3, 0.65], [0.55, -0.28, 0.6]].forEach(function (o) { c.beginPath(); c.arc(cx + o[0] * s, cy + o[1] * s, s * o[2], 0, 7); c.fill(); }); }); } },
  office: { css: 'linear-gradient(180deg,#e2e8f0 70%,#94a3b8 70.2%)', draw: (c, w, h) => { c.fillStyle = '#e2e8f0'; c.fillRect(0, 0, w, h * 0.7); c.fillStyle = '#94a3b8'; c.fillRect(0, h * 0.7, w, h * 0.3); c.fillStyle = '#bae6fd'; c.fillRect(w * 0.08, h * 0.1, w * 0.36, h * 0.42); c.fillRect(w * 0.56, h * 0.1, w * 0.36, h * 0.42); c.strokeStyle = '#f8fafc'; c.lineWidth = Math.max(3, w * 0.008); c.strokeRect(w * 0.08, h * 0.1, w * 0.36, h * 0.42); c.strokeRect(w * 0.56, h * 0.1, w * 0.36, h * 0.42); c.beginPath(); c.moveTo(w * 0.26, h * 0.1); c.lineTo(w * 0.26, h * 0.52); c.moveTo(w * 0.74, h * 0.1); c.lineTo(w * 0.74, h * 0.52); c.stroke(); c.fillStyle = '#475569'; c.fillRect(0, h * 0.68, w, h * 0.035); } },
  graduation: { css: 'linear-gradient(180deg,#172554,#1e3a8a 65%,#78350f)', draw: (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#172554'); g.addColorStop(0.65, '#1e3a8a'); g.addColorStop(1, '#78350f'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(251,191,36,.9)'; [0.12, 0.5, 0.88].forEach(function (fx) { c.fillRect(w * fx - w * 0.035, h * 0.3, w * 0.07, h * 0.52); c.fillRect(w * fx - w * 0.055, h * 0.24, w * 0.11, h * 0.045); }); c.fillStyle = 'rgba(251,191,36,.25)'; for (var i = 0; i < 14; i++) { c.beginPath(); c.arc(((i * 53.1) % 100) / 100 * w, ((i * 23.7) % 60) / 100 * h, Math.min(w, h) * 0.008, 0, 7); c.fill(); } } },
};
const BG_STAGES = ['model', 'analyze', 'remove', 'create', 'ready'];
const BG_FILTERS = {
  none: '', bw: 'grayscale(1)', sepia: 'sepia(0.7)', warm: 'sepia(0.35) saturate(1.3)', cool: 'saturate(0.85) hue-rotate(15deg)', vivid: 'saturate(1.6) contrast(1.08)',
};

function bgRemoveView() {
  state.view = 'bgremove';
  navRegister('bgremove', () => bgRemoveView());
  const FX0 = () => ({
    shadowOn: false, shadowBlur: 18, shadowX: 0, shadowY: 14, shadowOpacity: 45, shadowColor: '#000000',
    bgBlur: 0, bright: 100, contrast: 100, satur: 100, filter: 'none',
    subjScale: 100, subjX: 0, subjY: 0, feather: 1, edge: 0,
  });
  const S = {
    file: null, img: null, imgUrl: null,
    aiAlpha: null, maskAlpha: null, outW: 0, outH: 0,
    bg: { kind: 'transparent' }, bgImg: null, bgImgUrl: null,
    fx: FX0(), crop: 'none', template: null, exportSize: null, ytTitle: '',
    brush: null, brushSize: 36, zoom: 1, busy: false,
    undoStack: [], redoStack: [], batch: [],
  };
  const checker = 'repeating-conic-gradient(#cbd5e1 0% 25%, #f8fafc 0% 50%) 0 0/22px 22px';
  const INP = 'width:100%;padding:10px;border-radius:10px;background:var(--surface);color:var(--text);border:1px solid var(--border)';
  const TABBTN = 'flex:1;padding:9px 4px;border-radius:10px;background:var(--surface2);color:var(--text);border:1px solid var(--border);cursor:pointer;font-size:13px';
  const swatch = (val, title, bgCss) => `<button data-bg-sw="${val}" title="${title}" style="width:42px;height:42px;border-radius:50%;border:2px solid var(--border);background:${bgCss};cursor:pointer"></button>`;
  $app.innerHTML = `
    <button class="link-btn" id="bgBack">← ${t('back')}</button>
    <div class="section-title"><h2>✂️ ${t('bgTitle')}</h2></div>
    <p class="sub" style="text-align:left">✅ ${t('bgOnDevice')} · ✅ ${t('bgNoUpload')} · ✅ ${t('bgHighQ')}</p>
    <div id="bgDrop" style="border:2px dashed var(--border);border-radius:16px;padding:26px 14px;text-align:center;background:var(--surface)">
      <div style="font-size:34px">☁️⬆️</div>
      <p style="margin:8px 0 2px"><b>${t('bgDrop')}</b></p>
      <p class="sub">JPG, PNG, WEBP · ${t('bgMaxSize')} 10MB</p>
      <button class="btn" id="bgChoose" style="margin-top:8px">📁 ${t('bgChoose')}</button>
      <input id="bgFile" type="file" accept="image/jpeg,image/png,image/webp" style="display:none">
    </div>
    <div id="bgFileBar" style="display:none;margin-top:10px" class="list"><div class="item">
      <span class="k" id="bgFileName" style="flex:1"></span>
      <span class="v"><button class="link-btn" id="bgReplace">${t('bgReplace')}</button> · <button class="link-btn" id="bgRemoveFile" style="color:#ff8fa3">✕</button></span>
    </div></div>
    <button class="btn" id="bgProcess" style="width:100%;margin-top:12px;display:none">✂️ ${t('bgProcess')}</button>
    <div id="bgPreviewWrap" style="display:none;position:relative;margin-top:12px;border-radius:14px;border:1px solid var(--border);overflow:hidden;background:var(--surface)">
      <img id="bgPreviewImg" alt="" style="display:block;width:100%">
      <div id="bgSpinOverlay" style="display:none;position:absolute;inset:0;background:rgba(10,12,20,.45);align-items:center;justify-content:center;flex-direction:column;gap:12px">
        <div class="bg-spinner"></div>
        <div id="bgSpinText" style="color:#fff;font-weight:700;font-size:15px;text-shadow:0 1px 4px rgba(0,0,0,.65)"></div>
      </div>
    </div>
    <div id="bgStages" style="display:none;margin-top:14px" class="list">
      ${BG_STAGES.map((k) => `<div class="item"><span class="k" id="bgStageIcon-${k}">⚪</span><span class="k" style="flex:1">${t('bgStage_' + k)}</span><span class="v" id="bgStageState-${k}">${t('bgWaiting')}</span></div>`).join('')}
      <p class="sub" style="text-align:left;margin:8px 2px 0">🔒 ${t('bgPrivacyNote')}</p>
    </div>
    <p class="form-msg" id="bgMsg"></p>
    <div id="bgEditor" style="display:none;margin-top:12px">
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <button class="btn" id="bgUndo" style="width:auto;padding:6px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">↩️ ${t('bgUndo')}</button>
        <button class="btn" id="bgRedo" style="width:auto;padding:6px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">↪️ ${t('bgRedo')}</button>
        <button class="btn" id="bgReset" style="width:auto;padding:6px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">♻️ ${t('bgReset')}</button>
        <button class="btn" id="bgZoomOut" style="width:auto;padding:6px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">➖</button>
        <button class="btn" id="bgZoomIn" style="width:auto;padding:6px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">➕</button>
        <button class="btn" id="bgFit" style="width:auto;padding:6px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">${t('bgFit')}</button>
        <span class="sub" id="bgZoomPct">100%</span>
        <button class="btn" id="bgFull" style="width:auto;padding:6px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⛶</button>
        <span class="sub" id="bgOutSize" style="margin-left:auto"></span>
      </div>
      <div id="bgStageWrap" style="position:relative;overflow:hidden;border-radius:14px;border:1px solid var(--border);background:${checker};margin-top:8px">
        <div id="bgZoomBox" style="position:relative;transform-origin:center center;transition:transform .18s ease">
          <canvas id="bgCanvas" style="display:block;width:100%"></canvas>
          <img id="bgOrigImg" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none">
        </div>
      </div>
      <label class="sub" style="display:block;margin-top:10px">${t('bgCompare')}</label>
      <input id="bgCompareRange" type="range" min="0" max="100" value="0" style="width:100%">
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn" id="bgQuickPng" style="flex:1">⬇ ${t('bgDlPng')}</button>
        <button class="btn" id="bgQuickRetry" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">↻ ${t('bgTryAgain')}</button>
      </div>
      <div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap">
        ${[['bg', 'bgTabBg'], ['edit', 'bgTabEdit'], ['fx', 'bgTabFx'], ['crop', 'bgTabCrop'], ['tpl', 'bgTabTpl'], ['exp', 'bgTabExp']].map(([id, key]) => `<button data-bg-tab="${id}" style="${TABBTN}">${t(key)}</button>`).join('')}
      </div>
      <div id="bgPanel-bg" style="margin-top:10px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          ${swatch('transparent', t('bgTransparent'), checker)}
          ${swatch('#ffffff', t('bgWhite'), '#ffffff')}
          ${swatch('#000000', t('bgBlack'), '#000000')}
          ${swatch('#ef4444', t('bgRed'), '#ef4444')}
          ${swatch('#2563eb', t('bgBlue'), '#2563eb')}
          ${Object.keys(BG_PRESETS).map((k) => `<button data-bg-preset="${k}" title="${k}" style="width:42px;height:42px;border-radius:50%;border:2px solid var(--border);background:${BG_PRESETS[k].css};cursor:pointer"></button>`).join('')}
          <label title="${t('bgCustomColor')}" style="width:42px;height:42px;border-radius:50%;border:2px dashed var(--border);display:inline-flex;align-items:center;justify-content:center;cursor:pointer">🎨<input id="bgColorPick" type="color" value="#10b981" style="display:none"></label>
          <button class="btn" id="bgUploadBg" style="width:auto;padding:8px 12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">🖼️ ${t('bgUploadBg')}</button>
          <input id="bgBgFile" type="file" accept="image/*" style="display:none">
        </div>
        <div class="section-title"><h2>${t('bgGallery')}</h2></div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
          ${Object.keys(BG_SCENES).map((k) => `<button data-bg-scene="${k}" style="height:52px;border-radius:10px;border:2px solid var(--border);background:${BG_SCENES[k].css};cursor:pointer;color:#fff;font-size:11px;text-shadow:0 1px 3px rgba(0,0,0,.6);display:flex;align-items:flex-end;padding:4px">${t('bgScene_' + k)}</button>`).join('')}
        </div>
        <label class="sub" style="display:block;margin-top:10px">${t('bgBlurBg')}</label>
        <input id="bgBgBlur" type="range" min="0" max="30" value="0" style="width:100%">
      </div>
      <div id="bgPanel-edit" style="margin-top:10px;display:none">
        <div style="display:flex;gap:6px">
          <button class="btn" id="bgBrushErase" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">🧽 ${t('bgErase')}</button>
          <button class="btn" id="bgBrushRestore" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">🖌️ ${t('bgRestore')}</button>
          <button class="btn" id="bgBrushOff" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">👁️ ${t('bgPreviewMode')}</button>
        </div>
        <label class="sub" style="display:block;margin-top:10px">${t('bgBrushSize')}</label>
        <input id="bgBrushSize" type="range" min="8" max="120" value="36" style="width:100%">
        <label class="sub" style="display:block;margin-top:6px">${t('bgFeather')}</label>
        <input id="bgFeather" type="range" min="0" max="8" value="1" style="width:100%">
        <label class="sub" style="display:block;margin-top:6px">${t('bgEdge')}</label>
        <input id="bgEdgeRange" type="range" min="0" max="100" value="0" style="width:100%">
        <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="bgShowMask"> <span class="sub">${t('bgShowMask')}</span></label>
      </div>
      <div id="bgPanel-fx" style="margin-top:10px;display:none">
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="bgShadowOn"> <span class="sub">${t('bgShadow')}</span></label>
        <label class="sub" style="display:block;margin-top:8px">${t('bgShadowBlur')}</label>
        <input id="bgShadowBlur" type="range" min="0" max="60" value="18" style="width:100%">
        <div style="display:flex;gap:8px">
          <div style="flex:1"><label class="sub">${t('bgShadowX')}</label><input id="bgShadowX" type="range" min="-60" max="60" value="0" style="width:100%"></div>
          <div style="flex:1"><label class="sub">${t('bgShadowY')}</label><input id="bgShadowY" type="range" min="-40" max="80" value="14" style="width:100%"></div>
        </div>
        <label class="sub" style="display:block;margin-top:6px">${t('bgShadowOpacity')}</label>
        <input id="bgShadowOpacity" type="range" min="0" max="100" value="45" style="width:100%">
        <label class="sub" style="display:block;margin-top:6px">${t('bgShadowColor')}</label>
        <input id="bgShadowColor" type="color" value="#000000" style="width:64px;height:36px;border:1px solid var(--border);border-radius:8px;background:var(--surface)">
        <div class="section-title"><h2>${t('bgFilters')}</h2></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${Object.keys(BG_FILTERS).map((k) => `<button data-bg-filter="${k}" style="${TABBTN};flex:none;padding:8px 12px">${t('bgFilter_' + k)}</button>`).join('')}
        </div>
        <label class="sub" style="display:block;margin-top:10px">${t('bgBright')}</label>
        <input id="bgBright" type="range" min="40" max="160" value="100" style="width:100%">
        <label class="sub" style="display:block;margin-top:6px">${t('bgContrast')}</label>
        <input id="bgContrastR" type="range" min="40" max="160" value="100" style="width:100%">
        <label class="sub" style="display:block;margin-top:6px">${t('bgSatur')}</label>
        <input id="bgSaturR" type="range" min="0" max="200" value="100" style="width:100%">
      </div>
      <div id="bgPanel-crop" style="margin-top:10px;display:none">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${[['none', 'bgCropNone'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:2', '3:2'], ['16:9', '16:9'], ['35:45', 'bgCropPassport']].map(([v, key]) => `<button data-bg-crop="${v}" style="${TABBTN};flex:none;padding:8px 12px">${key.startsWith('bg') ? t(key) : key}</button>`).join('')}
        </div>
        <label class="sub" style="display:block;margin-top:10px">${t('bgSubjScale')}</label>
        <input id="bgSubjScale" type="range" min="30" max="160" value="100" style="width:100%">
        <div style="display:flex;gap:8px">
          <div style="flex:1"><label class="sub">${t('bgSubjX')}</label><input id="bgSubjX" type="range" min="-40" max="40" value="0" style="width:100%"></div>
          <div style="flex:1"><label class="sub">${t('bgSubjY')}</label><input id="bgSubjY" type="range" min="-40" max="40" value="0" style="width:100%"></div>
        </div>
      </div>
      <div id="bgPanel-tpl" style="margin-top:10px;display:none">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button class="btn" data-bg-tpl="passport" style="background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">🪪 ${t('bgTplPassport')}</button>
          <button class="btn" data-bg-tpl="profile" style="background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">👤 ${t('bgTplProfile')}</button>
          <button class="btn" data-bg-tpl="product" style="background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">🛍️ ${t('bgTplProduct')}</button>
          <button class="btn" data-bg-tpl="youtube" style="background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">▶️ ${t('bgTplYoutube')}</button>
        </div>
        <input id="bgYtTitle" type="text" placeholder="${t('bgYtTitlePh')}" style="${INP};margin-top:10px;display:none">
        <p class="sub" style="text-align:left;margin-top:8px">${t('bgTplNote')}</p>
      </div>
      <div id="bgPanel-exp" style="margin-top:10px;display:none">
        <div style="display:flex;gap:8px">
          <button class="btn" id="bgDlPng" style="flex:1">⬇ PNG</button>
          <button class="btn" id="bgDlJpg" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⬇ JPG</button>
          <button class="btn" id="bgDlWebp" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⬇ WebP</button>
        </div>
        <button class="btn" id="bgSaveFiles" style="width:100%;margin-top:8px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">💾 ${t('bgSaveFiles')}</button>
        <button class="btn" id="bgRetry" style="width:100%;margin-top:8px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">↻ ${t('bgTryAgain')}</button>
      </div>
    </div>
    <div class="section-title"><h2>${t('bgBatchTitle')}</h2></div>
    <p class="sub" style="text-align:left">${t('bgBatchNote')}</p>
    <button class="btn" id="bgBatchChoose" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">🗂️ ${t('bgBatchChoose')}</button>
    <input id="bgBatchFile" type="file" accept="image/jpeg,image/png,image/webp" multiple style="display:none">
    <div id="bgBatchList" style="margin-top:8px"></div>
    <div style="display:flex;gap:8px;margin-top:8px">
      <button class="btn" id="bgBatchRun" style="flex:1;display:none">${t('bgBatchRun')}</button>
      <button class="btn" id="bgBatchZip" style="flex:1;display:none;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⬇ ZIP</button>
    </div>`;
  const $ = (id) => document.getElementById(id);
  $('bgBack').onclick = () => { if (!navBack()) showView('home'); };
  const msg = (text, ok) => formMsg($('bgMsg'), text, ok);
  const E = () => window.ONNO_EDIT;

  const setStage = (key, st) => {
    const icon = $('bgStageIcon-' + key); const stateEl = $('bgStageState-' + key);
    if (!icon || !stateEl) return;
    if (st === 'active') { icon.textContent = '🔄'; stateEl.textContent = t('bgInProgress'); const sp = $('bgSpinText'); if (sp) sp.textContent = t('bgStage_' + key); }
    else if (st === 'done') { icon.textContent = '✅'; stateEl.textContent = t('bgDone'); }
    else if (st === 'error') { icon.textContent = '❌'; stateEl.textContent = t('bgError'); }
    else { icon.textContent = '⚪'; stateEl.textContent = t('bgWaiting'); }
  };
  const resetStages = () => BG_STAGES.forEach((k) => setStage(k, 'wait'));

  /* ----- mask + subject ----- */
  const SZ = 320;
  function buildMaskCanvas() {
    const curved = E().alphaCurve(S.maskAlpha, S.fx.edge);
    const cv = document.createElement('canvas');
    cv.width = SZ; cv.height = SZ;
    const c = cv.getContext('2d');
    const im = c.createImageData(SZ, SZ);
    for (let i = 0; i < SZ * SZ; i++) { im.data[i * 4] = 255; im.data[i * 4 + 1] = 255; im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = curved[i]; }
    c.putImageData(im, 0, 0);
    return cv;
  }
  function buildSubject() {
    const cv = document.createElement('canvas');
    cv.width = S.outW; cv.height = S.outH;
    const c = cv.getContext('2d');
    c.drawImage(S.img, 0, 0, S.outW, S.outH);
    c.globalCompositeOperation = 'destination-in';
    if (S.fx.feather > 0) c.filter = `blur(${Math.max(1, Math.round(S.fx.feather * (S.outW / SZ)))}px)`;
    c.drawImage(buildMaskCanvas(), 0, 0, S.outW, S.outH);
    c.filter = 'none';
    return cv;
  }
  function drawBgInto(c, w, h) {
    if (S.bg.kind === 'color') { c.fillStyle = S.bg.value; c.fillRect(0, 0, w, h); return; }
    if (S.bg.kind === 'transparent') return;
    const tmp = document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    const tc = tmp.getContext('2d');
    if (S.bg.kind === 'preset') BG_PRESETS[S.bg.value].draw(tc, w, h);
    else if (S.bg.kind === 'scene') BG_SCENES[S.bg.value].draw(tc, w, h);
    else if (S.bg.kind === 'image' && S.bgImg) {
      const sc = Math.max(w / S.bgImg.naturalWidth, h / S.bgImg.naturalHeight);
      const dw = S.bgImg.naturalWidth * sc, dh = S.bgImg.naturalHeight * sc;
      tc.drawImage(S.bgImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    if (S.fx.bgBlur > 0) {
      c.filter = `blur(${S.fx.bgBlur}px)`;
      const m = S.fx.bgBlur * 2;
      c.drawImage(tmp, -m, -m, w + m * 2, h + m * 2);
      c.filter = 'none';
    } else c.drawImage(tmp, 0, 0);
  }
  /* ----- the composite render (preview AND export source) ----- */
  function render() {
    if (!S.img || !S.maskAlpha) return;
    const subject = buildSubject();
    let cw = S.outW, ch = S.outH;
    if (S.exportSize) { cw = S.exportSize.w; ch = S.exportSize.h; }
    else if (S.crop !== 'none') {
      const [aw, ah] = S.crop.split(':').map(Number);
      const target = aw / ah;
      if (S.outW / S.outH > target) { cw = Math.round(S.outH * target); ch = S.outH; }
      else { cw = S.outW; ch = Math.round(S.outW / target); }
    }
    const cv = $('bgCanvas');
    cv.width = cw; cv.height = ch;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, cw, ch);
    const showMask = $('bgShowMask') && $('bgShowMask').checked;
    if (showMask) {
      c.fillStyle = '#111827'; c.fillRect(0, 0, cw, ch);
      c.drawImage(buildMaskCanvas(), 0, 0, cw, ch);
      return;
    }
    drawBgInto(c, cw, ch);
    // Subject placement: scale + offset inside the frame.
    const fit = Math.min(cw / S.outW, ch / S.outH);
    const dw = S.outW * fit * (S.fx.subjScale / 100);
    const dh = S.outH * fit * (S.fx.subjScale / 100);
    const dx = (cw - dw) / 2 + (S.fx.subjX / 100) * cw;
    const dy = (ch - dh) / 2 + (S.fx.subjY / 100) * ch;
    if (S.fx.shadowOn) {
      const sil = document.createElement('canvas');
      sil.width = S.outW; sil.height = S.outH;
      const sc2 = sil.getContext('2d');
      sc2.drawImage(subject, 0, 0);
      sc2.globalCompositeOperation = 'source-in';
      sc2.fillStyle = S.fx.shadowColor; sc2.fillRect(0, 0, S.outW, S.outH);
      c.save();
      c.globalAlpha = S.fx.shadowOpacity / 100;
      if (S.fx.shadowBlur > 0) c.filter = `blur(${Math.round(S.fx.shadowBlur * (cw / S.outW))}px)`;
      c.drawImage(sil, dx + S.fx.shadowX * (cw / S.outW), dy + S.fx.shadowY * (ch / S.outH), dw, dh);
      c.restore();
    }
    const filt = [BG_FILTERS[S.fx.filter] || '', `brightness(${S.fx.bright}%)`, `contrast(${S.fx.contrast}%)`, `saturate(${S.fx.satur}%)`].filter(Boolean).join(' ');
    c.filter = filt;
    c.drawImage(subject, dx, dy, dw, dh);
    c.filter = 'none';
    if (S.template === 'youtube' && S.ytTitle) {
      const fs = Math.round(cw * 0.052);
      c.font = `900 ${fs}px system-ui, sans-serif`;
      c.lineWidth = Math.max(3, fs * 0.16);
      c.strokeStyle = 'rgba(0,0,0,.85)';
      c.fillStyle = '#ffffff';
      const tw = Math.min(cw * 0.56, c.measureText(S.ytTitle).width);
      void tw;
      c.strokeText(S.ytTitle, cw * 0.045, ch * 0.88, cw * 0.56);
      c.fillText(S.ytTitle, cw * 0.045, ch * 0.88, cw * 0.56);
    }
    const sizeEl = $('bgOutSize');
    if (sizeEl) sizeEl.textContent = `${cw}×${ch}`;
  }

  /* ----- file intake ----- */
  const setFile = async (file) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) { msg(t('bgBadType')); return; }
    if (file.size > 10 * 1024 * 1024) { msg(t('bgTooBig')); return; }
    if (S.imgUrl) URL.revokeObjectURL(S.imgUrl);
    S.file = file; S.aiAlpha = null; S.maskAlpha = null;
    S.fx = FX0(); S.crop = 'none'; S.template = null; S.exportSize = null; S.bg = { kind: 'transparent' };
    S.undoStack = []; S.redoStack = [];
    try {
      const loaded = await loadImgEl(file);
      S.img = loaded.img; S.imgUrl = loaded.url;
    } catch { msg(t('bgError')); return; }
    $('bgFileName').textContent = `🖼️ ${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB · ${S.img.naturalWidth}×${S.img.naturalHeight}`;
    $('bgFileBar').style.display = '';
    $('bgProcess').style.display = '';
    $('bgEditor').style.display = 'none';
    $('bgStages').style.display = 'none';
    // The ORIGINAL photo is visible from this moment on —
    // before and during processing (remove.bg-style).
    $('bgPreviewImg').src = S.imgUrl;
    $('bgSpinOverlay').style.display = 'none';
    $('bgPreviewWrap').style.display = '';
    msg('');
  };
  $('bgChoose').onclick = () => $('bgFile').click();
  $('bgReplace').onclick = () => $('bgFile').click();
  $('bgFile').onchange = () => setFile($('bgFile').files[0]);
  $('bgRemoveFile').onclick = () => {
    S.file = null; S.img = null; S.aiAlpha = null; S.maskAlpha = null;
    if (S.imgUrl) URL.revokeObjectURL(S.imgUrl);
    $('bgFileBar').style.display = 'none'; $('bgProcess').style.display = 'none';
    $('bgEditor').style.display = 'none'; $('bgStages').style.display = 'none';
    $('bgPreviewWrap').style.display = 'none';
  };
  const drop = $('bgDrop');
  ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.style.borderColor = 'var(--accent,#4f8cff)'; }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.style.borderColor = 'var(--border)'; }));
  drop.addEventListener('drop', (e) => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) setFile(f); });

  /* ----- processing (the real U-2-Net pipeline) ----- */
  const processImage = async () => {
    if (!S.img || S.busy) return;
    S.busy = true;
    $('bgProcess').style.display = 'none';
    $('bgEditor').style.display = 'none';
    $('bgStages').style.display = '';
    // Spinner + live stage text OVER the still-visible
    // original photo. The spinner only ever accompanies
    // real work — it stops the moment processing ends.
    $('bgPreviewWrap').style.display = '';
    $('bgSpinOverlay').style.display = 'flex';
    resetStages();
    msg('');
    const O = window.ONNO_ONNX;
    try {
      setStage('model', 'active');
      const sess = await ortSession('u2netp-fixed.onnx');
      const ort = sess.__ort;
      setStage('model', 'done');
      setStage('analyze', 'active');
      const small = document.createElement('canvas');
      small.width = SZ; small.height = SZ;
      const sctx = small.getContext('2d', { willReadFrequently: true });
      sctx.drawImage(S.img, 0, 0, SZ, SZ);
      const px = sctx.getImageData(0, 0, SZ, SZ).data;
      const tensor = new ort.Tensor('float32', O.u2netInput(px, SZ), [1, 3, SZ, SZ]);
      setStage('analyze', 'done');
      setStage('remove', 'active');
      const out = await sess.run({ [sess.inputNames[0]]: tensor });
      const alpha = O.maskAlpha(out[sess.outputNames[0]].data);
      setStage('remove', 'done');
      setStage('create', 'active');
      const W = S.img.naturalWidth, H = S.img.naturalHeight;
      const cap = Math.min(1, 4096 / Math.max(W, H));
      S.outW = Math.max(1, Math.round(W * cap)); S.outH = Math.max(1, Math.round(H * cap));
      S.aiAlpha = new Uint8ClampedArray(alpha);
      S.maskAlpha = new Uint8ClampedArray(alpha);
      S.undoStack = []; S.redoStack = [];
      setStage('create', 'done');
      setStage('ready', 'done');
      $('bgOrigImg').src = S.imgUrl;
      $('bgSpinOverlay').style.display = 'none';
      $('bgPreviewWrap').style.display = 'none';
      $('bgEditor').style.display = '';
      render();
      // The RESULT is the main event: bring it into view
      // immediately (on phones it otherwise sits below the
      // stage list, as the owner's screenshots showed).
      const wrap = $('bgStageWrap');
      if (wrap && wrap.scrollIntoView) setTimeout(() => wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    } catch (e) {
      BG_STAGES.forEach((k) => { const ic = $('bgStageIcon-' + k); if (ic && ic.textContent === '🔄') setStage(k, 'error'); });
      $('bgSpinOverlay').style.display = 'none';
      msg(`${t('bgError')}: ${e && e.message ? String(e.message).slice(0, 140) : ''}`);
      $('bgProcess').style.display = '';
    } finally {
      S.busy = false;
    }
  };
  $('bgProcess').onclick = processImage;
  $('bgRetry').onclick = processImage;

  /* ----- tabs ----- */
  $app.querySelectorAll('[data-bg-tab]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-bg-tab');
    ['bg', 'edit', 'fx', 'crop', 'tpl', 'exp'].forEach((k) => { const p = $('bgPanel-' + k); if (p) p.style.display = k === id ? '' : 'none'; });
  }));

  /* ----- background controls ----- */
  const setBg = (bg) => { S.bg = bg; render(); };
  $app.querySelectorAll('[data-bg-sw]').forEach((b) => b.addEventListener('click', () => {
    const v = b.getAttribute('data-bg-sw');
    setBg(v === 'transparent' ? { kind: 'transparent' } : { kind: 'color', value: v });
  }));
  $app.querySelectorAll('[data-bg-preset]').forEach((b) => b.addEventListener('click', () => setBg({ kind: 'preset', value: b.getAttribute('data-bg-preset') })));
  $app.querySelectorAll('[data-bg-scene]').forEach((b) => b.addEventListener('click', () => setBg({ kind: 'scene', value: b.getAttribute('data-bg-scene') })));
  $('bgColorPick').oninput = () => setBg({ kind: 'color', value: $('bgColorPick').value });
  $('bgUploadBg').onclick = () => $('bgBgFile').click();
  $('bgBgFile').onchange = async () => {
    const f = $('bgBgFile').files[0];
    if (!f) return;
    try {
      const loaded = await loadImgEl(f);
      if (S.bgImgUrl) URL.revokeObjectURL(S.bgImgUrl);
      S.bgImg = loaded.img; S.bgImgUrl = loaded.url;
      setBg({ kind: 'image' });
    } catch { msg(t('bgError')); }
  };
  $('bgBgBlur').oninput = () => { S.fx.bgBlur = Number($('bgBgBlur').value); render(); };

  /* ----- brush (mask editing) ----- */
  const pushUndo = () => { S.undoStack.push(new Uint8ClampedArray(S.maskAlpha)); if (S.undoStack.length > 25) S.undoStack.shift(); S.redoStack = []; };
  const setBrush = (mode) => {
    S.brush = mode;
    ['bgBrushErase', 'bgBrushRestore', 'bgBrushOff'].forEach((id) => { const el = $(id); if (el) el.style.borderColor = 'var(--border)'; });
    const active = mode === 'erase' ? 'bgBrushErase' : mode === 'restore' ? 'bgBrushRestore' : 'bgBrushOff';
    const el = $(active); if (el) el.style.borderColor = 'var(--accent,#4f8cff)';
    $('bgCanvas').style.touchAction = mode ? 'none' : '';
    $('bgCanvas').style.cursor = mode ? 'crosshair' : '';
  };
  $('bgBrushErase').onclick = () => setBrush('erase');
  $('bgBrushRestore').onclick = () => setBrush('restore');
  $('bgBrushOff').onclick = () => setBrush(null);
  $('bgBrushSize').oninput = () => { S.brushSize = Number($('bgBrushSize').value); };
  $('bgFeather').oninput = () => { S.fx.feather = Number($('bgFeather').value); render(); };
  $('bgEdgeRange').oninput = () => { S.fx.edge = Number($('bgEdgeRange').value); render(); };
  $('bgShowMask').onchange = () => render();
  let brushing = false;
  const brushAt = (ev) => {
    const cv = $('bgCanvas');
    const rect = cv.getBoundingClientRect();
    const cx = (ev.clientX - rect.left) / rect.width;
    const cy = (ev.clientY - rect.top) / rect.height;
    if (cx < 0 || cy < 0 || cx > 1 || cy > 1) return;
    // Map the displayed composite back to subject space
    // (undo the crop fit + subject scale/offset).
    let cw = S.outW, ch = S.outH;
    if (S.exportSize) { cw = S.exportSize.w; ch = S.exportSize.h; }
    else if (S.crop !== 'none') {
      const [aw, ah] = S.crop.split(':').map(Number);
      const target = aw / ah;
      if (S.outW / S.outH > target) { cw = Math.round(S.outH * target); } else { ch = Math.round(S.outW / target); }
    }
    const fit = Math.min(cw / S.outW, ch / S.outH);
    const dw = S.outW * fit * (S.fx.subjScale / 100);
    const dh = S.outH * fit * (S.fx.subjScale / 100);
    const dx = (cw - dw) / 2 + (S.fx.subjX / 100) * cw;
    const dy = (ch - dh) / 2 + (S.fx.subjY / 100) * ch;
    const sx = (cx * cw - dx) / dw, sy = (cy * ch - dy) / dh;
    if (sx < 0 || sy < 0 || sx > 1 || sy > 1) return;
    const mx = sx * SZ, my = sy * SZ;
    const radius = (S.brushSize / rect.width) * SZ;
    const x0 = Math.max(0, Math.floor(mx - radius)), x1 = Math.min(SZ - 1, Math.ceil(mx + radius));
    const y0 = Math.max(0, Math.floor(my - radius)), y1 = Math.min(SZ - 1, Math.ceil(my + radius));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - mx, y - my);
      const wgt = E().brushWeight(d, radius);
      if (!wgt) continue;
      const i = y * SZ + x;
      if (S.brush === 'erase') S.maskAlpha[i] = Math.round(S.maskAlpha[i] * (1 - wgt));
      else if (S.brush === 'restore') S.maskAlpha[i] = Math.round(S.maskAlpha[i] + (S.aiAlpha[i] - S.maskAlpha[i]) * wgt);
    }
  };
  $('bgCanvas').addEventListener('pointerdown', (ev) => {
    if (!S.brush || !S.maskAlpha) return;
    brushing = true; pushUndo(); brushAt(ev); render();
    ev.preventDefault();
  });
  $('bgCanvas').addEventListener('pointermove', (ev) => { if (brushing && S.brush) { brushAt(ev); render(); } });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((evn) => $('bgCanvas').addEventListener(evn, () => { brushing = false; }));

  /* ----- undo / redo / reset ----- */
  $('bgUndo').onclick = () => {
    if (!S.undoStack.length) return;
    S.redoStack.push(new Uint8ClampedArray(S.maskAlpha));
    S.maskAlpha = S.undoStack.pop();
    render();
  };
  $('bgRedo').onclick = () => {
    if (!S.redoStack.length) return;
    S.undoStack.push(new Uint8ClampedArray(S.maskAlpha));
    S.maskAlpha = S.redoStack.pop();
    render();
  };
  $('bgReset').onclick = () => {
    if (S.aiAlpha) { pushUndo(); S.maskAlpha = new Uint8ClampedArray(S.aiAlpha); }
    S.fx = FX0(); S.crop = 'none'; S.template = null; S.exportSize = null; S.bg = { kind: 'transparent' };
    render();
  };

  /* ----- compare + zoom + fullscreen ----- */
  $('bgCompareRange').oninput = () => {
    const v = Number($('bgCompareRange').value);
    const orig = $('bgOrigImg');
    orig.style.display = v > 0 ? '' : 'none';
    orig.style.clipPath = `inset(0 ${100 - v}% 0 0)`;
  };
  const applyZoom = () => {
    $('bgZoomBox').style.transform = `scale(${S.zoom})`;
    const pct = $('bgZoomPct');
    if (pct) pct.textContent = `${Math.round(S.zoom * 100)}%`;
  };
  $('bgZoomIn').onclick = () => { S.zoom = Math.min(3, S.zoom + 0.25); applyZoom(); };
  $('bgZoomOut').onclick = () => { S.zoom = Math.max(0.5, S.zoom - 0.25); applyZoom(); };
  $('bgFit').onclick = () => { S.zoom = 1; applyZoom(); };
  $('bgFull').onclick = () => { const w = $('bgStageWrap'); if (w && w.requestFullscreen) w.requestFullscreen().catch(() => {}); };

  /* ----- effects + crop controls ----- */
  const bindRange = (id, key, parse) => { const el = $(id); if (el) el.oninput = () => { S.fx[key] = parse ? parse(el.value) : Number(el.value); render(); }; };
  $('bgShadowOn').onchange = () => { S.fx.shadowOn = $('bgShadowOn').checked; render(); };
  bindRange('bgShadowBlur', 'shadowBlur'); bindRange('bgShadowX', 'shadowX'); bindRange('bgShadowY', 'shadowY');
  bindRange('bgShadowOpacity', 'shadowOpacity');
  $('bgShadowColor').oninput = () => { S.fx.shadowColor = $('bgShadowColor').value; render(); };
  $app.querySelectorAll('[data-bg-filter]').forEach((b) => b.addEventListener('click', () => { S.fx.filter = b.getAttribute('data-bg-filter'); render(); }));
  bindRange('bgBright', 'bright'); bindRange('bgContrastR', 'contrast'); bindRange('bgSaturR', 'satur');
  $app.querySelectorAll('[data-bg-crop]').forEach((b) => b.addEventListener('click', () => { S.crop = b.getAttribute('data-bg-crop'); S.template = null; S.exportSize = null; render(); }));
  bindRange('bgSubjScale', 'subjScale'); bindRange('bgSubjX', 'subjX'); bindRange('bgSubjY', 'subjY');

  /* ----- templates ----- */
  $app.querySelectorAll('[data-bg-tpl]').forEach((b) => b.addEventListener('click', () => {
    const tpl = b.getAttribute('data-bg-tpl');
    S.template = tpl;
    $('bgYtTitle').style.display = tpl === 'youtube' ? '' : 'none';
    if (tpl === 'passport') { S.crop = '35:45'; S.exportSize = { w: 1050, h: 1350 }; if (S.bg.kind === 'transparent') S.bg = { kind: 'color', value: '#ffffff' }; S.fx.subjScale = 96; }
    else if (tpl === 'profile') { S.crop = '1:1'; S.exportSize = { w: 1024, h: 1024 }; S.fx.subjScale = 100; }
    else if (tpl === 'product') { S.crop = '1:1'; S.exportSize = { w: 1600, h: 1600 }; S.bg = { kind: 'color', value: '#ffffff' }; S.fx.shadowOn = true; $('bgShadowOn').checked = true; S.fx.subjScale = 85; }
    else if (tpl === 'youtube') { S.crop = '16:9'; S.exportSize = { w: 1280, h: 720 }; S.fx.subjScale = 92; S.fx.subjX = 20; }
    render();
  }));
  $('bgYtTitle').oninput = () => { S.ytTitle = $('bgYtTitle').value.slice(0, 60); render(); };

  /* ----- export ----- */
  const downloadBlob = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const canvasBlob = (type, q) => new Promise((r) => $('bgCanvas').toBlob(r, type, q));
  const downloadPng = async () => { const b = await canvasBlob('image/png'); if (b) downloadBlob(b, 'onno-edited.png'); };
  $('bgDlPng').onclick = downloadPng;
  $('bgQuickPng').onclick = downloadPng;
  $('bgQuickRetry').onclick = processImage;
  $('bgDlJpg').onclick = async () => {
    // JPG has no alpha: if the background is transparent,
    // composite over white for this download only.
    if (S.bg.kind === 'transparent') {
      const cv = document.createElement('canvas');
      cv.width = $('bgCanvas').width; cv.height = $('bgCanvas').height;
      const c = cv.getContext('2d');
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage($('bgCanvas'), 0, 0);
      const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
      if (b) downloadBlob(b, 'onno-edited.jpg');
      return;
    }
    const b = await canvasBlob('image/jpeg', 0.92);
    if (b) downloadBlob(b, 'onno-edited.jpg');
  };
  $('bgDlWebp').onclick = async () => { const b = await canvasBlob('image/webp', 0.92); if (b) downloadBlob(b, 'onno-edited.webp'); };
  $('bgSaveFiles').onclick = async () => {
    const b = await canvasBlob('image/png');
    if (!b) return;
    try {
      const f = await uploadUserFile(new File([b], 'onno-edited.png', { type: 'image/png' }));
      msg('💾 ' + (f && f.name ? f.name : 'onno-edited.png'), true);
    } catch { msg(t('bgError')); }
  };

  /* ----- batch removal + ZIP ----- */
  const paintBatch = () => {
    const box = $('bgBatchList');
    if (!box) return;
    box.innerHTML = S.batch.length ? `<div class="list">${S.batch.map((it, i) => `<div class="item"><span class="k" style="flex:1">🖼️ ${esc(it.name)}<br><small style="color:var(--muted)">${esc(it.status)}</small></span>${it.blob ? `<span class="v"><button class="link-btn" data-bg-batch-dl="${i}">⬇</button></span>` : ''}</div>`).join('')}</div>` : '';
    box.querySelectorAll('[data-bg-batch-dl]').forEach((el) => el.addEventListener('click', () => {
      const it = S.batch[Number(el.getAttribute('data-bg-batch-dl'))];
      if (it && it.blob) downloadBlob(it.blob, it.name.replace(/\.[^.]+$/, '') + '-nobg.png');
    }));
    $('bgBatchRun').style.display = S.batch.length ? '' : 'none';
    $('bgBatchZip').style.display = S.batch.some((it) => it.blob) ? '' : 'none';
  };
  $('bgBatchChoose').onclick = () => $('bgBatchFile').click();
  $('bgBatchFile').onchange = () => {
    S.batch = [...$('bgBatchFile').files].slice(0, 12).map((f) => ({ file: f, name: f.name, status: t('bgWaiting'), blob: null }));
    paintBatch();
  };
  $('bgBatchRun').onclick = async () => {
    const O = window.ONNO_ONNX;
    let sess;
    try { sess = await ortSession('u2netp-fixed.onnx'); } catch { msg(t('bgError')); return; }
    const ort = sess.__ort;
    for (const it of S.batch) {
      if (it.blob) continue;
      it.status = t('bgInProgress'); paintBatch();
      try {
        const loaded = await loadImgEl(it.file);
        const img = loaded.img;
        const small = document.createElement('canvas');
        small.width = SZ; small.height = SZ;
        const sctx = small.getContext('2d', { willReadFrequently: true });
        sctx.drawImage(img, 0, 0, SZ, SZ);
        const px = sctx.getImageData(0, 0, SZ, SZ).data;
        const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', O.u2netInput(px, SZ), [1, 3, SZ, SZ]) });
        const alpha = O.maskAlpha(out[sess.outputNames[0]].data);
        const W = img.naturalWidth, H = img.naturalHeight;
        const cap = Math.min(1, 4096 / Math.max(W, H));
        const oW = Math.max(1, Math.round(W * cap)), oH = Math.max(1, Math.round(H * cap));
        const maskCv = document.createElement('canvas');
        maskCv.width = SZ; maskCv.height = SZ;
        const mctx = maskCv.getContext('2d');
        const mImg = mctx.createImageData(SZ, SZ);
        for (let i = 0; i < SZ * SZ; i++) { mImg.data[i * 4] = 255; mImg.data[i * 4 + 1] = 255; mImg.data[i * 4 + 2] = 255; mImg.data[i * 4 + 3] = alpha[i]; }
        mctx.putImageData(mImg, 0, 0);
        const full = document.createElement('canvas');
        full.width = oW; full.height = oH;
        const fctx = full.getContext('2d');
        fctx.drawImage(img, 0, 0, oW, oH);
        fctx.globalCompositeOperation = 'destination-in';
        fctx.drawImage(maskCv, 0, 0, oW, oH);
        URL.revokeObjectURL(loaded.url);
        it.blob = await new Promise((r) => full.toBlob(r, 'image/png'));
        it.status = it.blob ? t('bgDone') : t('bgError');
      } catch { it.status = t('bgError'); }
      paintBatch();
    }
  };
  $('bgBatchZip').onclick = async () => {
    const done = S.batch.filter((it) => it.blob);
    if (!done.length) return;
    const entries = [];
    for (const it of done) {
      entries.push({ name: it.name.replace(/\.[^.]+$/, '') + '-nobg.png', data: new Uint8Array(await it.blob.arrayBuffer()) });
    }
    const zip = E().zipStore(entries);
    downloadBlob(new Blob([zip], { type: 'application/zip' }), 'onno-batch.zip');
  };
}

async function runOnnxTool(tool, files) {
  const O = window.ONNO_ONNX;
  const loaded = await loadImgEl(files[0]);
  const img = loaded.img;
  const W = img.naturalWidth, H = img.naturalHeight;
  if (tool.op === 'bgrm') {
    const S = 320;
    const small = document.createElement('canvas');
    small.width = S; small.height = S;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, 0, 0, S, S);
    const px = sctx.getImageData(0, 0, S, S).data;
    const sess = await ortSession('u2netp-fixed.onnx');
    const ort = sess.__ort;
    const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', O.u2netInput(px, S), [1, 3, S, S]) });
    const alpha = O.maskAlpha(out[sess.outputNames[0]].data);
    const maskCv = document.createElement('canvas');
    maskCv.width = S; maskCv.height = S;
    const mctx = maskCv.getContext('2d');
    const mImg = mctx.createImageData(S, S);
    for (let i = 0; i < S * S; i++) { mImg.data[i * 4] = 255; mImg.data[i * 4 + 1] = 255; mImg.data[i * 4 + 2] = 255; mImg.data[i * 4 + 3] = alpha[i]; }
    mctx.putImageData(mImg, 0, 0);
    const full = document.createElement('canvas');
    full.width = W; full.height = H;
    const fctx = full.getContext('2d');
    fctx.drawImage(img, 0, 0);
    fctx.globalCompositeOperation = 'destination-in';
    fctx.drawImage(maskCv, 0, 0, W, H);
    URL.revokeObjectURL(loaded.url);
    const blob = await new Promise((r) => full.toBlob(r, 'image/png'));
    return { blob, mime: 'image/png', name: 'onno-nobg.png' };
  }
  const MAXW = 512;
  const scale = Math.min(1, MAXW / W);
  const iw = Math.max(1, Math.round(W * scale)), ih = Math.max(1, Math.round(H * scale));
  const cv = document.createElement('canvas');
  cv.width = iw; cv.height = ih;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, iw, ih);
  URL.revokeObjectURL(loaded.url);
  const px = ctx.getImageData(0, 0, iw, ih).data;
  const sess = await ortSession('realesr-general-x4v3.onnx');
  const ort = sess.__ort;
  const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', O.esrganInput(px, iw, ih), [1, 3, ih, iw]) });
  const o = out[sess.outputNames[0]];
  const ow = o.dims[3], oh = o.dims[2];
  const ocv = document.createElement('canvas');
  ocv.width = ow; ocv.height = oh;
  const octx = ocv.getContext('2d');
  const oImg = octx.createImageData(ow, oh);
  oImg.data.set(O.esrganOutput(o.data, ow, oh));
  octx.putImageData(oImg, 0, 0);
  const blob = await new Promise((r) => ocv.toBlob(r, 'image/png'));
  return { blob, mime: 'image/png', name: 'onno-upscaled.png' };
}

/* Stage 9E: Font Converter — opentype.js (MIT) + wawoff2 (MIT,
 * Google's woff2 compiled to WASM, embedded in the vendored files).
 * Conversion matrix (honest): WOFF2 <-> sfnt via wawoff2; any input
 * -> OTF via opentype re-serialization; TTF output only from TTF or
 * WOFF2 inputs (CFF-outline fonts cannot become TrueType glyf). */
function loadOpentype() { return loadVendorScript('./vendor/fonts/opentype.min.js', 'opentype'); }

function loadWoff2(kind) {
  const key = '__woff2_' + kind;
  if (!window[key]) {
    window[key] = (async () => {
      const src = kind === 'compress' ? './vendor/fonts/woff2-compress.js' : './vendor/fonts/woff2-decompress.js';
      const code = await (await fetch(src)).text();
      const module = { exports: {} };
      new Function('module', 'exports', code)(module, module.exports);
      const em = module.exports;
      await new Promise((resolve, reject) => {
        const to = setTimeout(() => (em.calledRun ? resolve() : reject(new Error('woff2 engine load timeout'))), 20000);
        if (em.calledRun) { clearTimeout(to); resolve(); }
        else em.onRuntimeInitialized = () => { clearTimeout(to); resolve(); };
      });
      return em;
    })();
  }
  return window[key];
}

async function runFontTool(tool, files) {
  const target = (document.getElementById('mFontTarget') || {}).value || 'woff2';
  const f = files[0];
  const buf = new Uint8Array(await f.arrayBuffer());
  const base = f.name.replace(/\.[^.]+$/, '');
  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  const done = (bytes, ext, mime) => ({ blob: new Blob([bytes], { type: mime }), mime, name: base + '.' + ext });
  let sfnt = buf;
  if (magic === 'wOF2') {
    const em = await loadWoff2('decompress');
    const out = em.decompress(buf);
    if (out === false) throw new Error('This WOFF2 file could not be decoded.');
    sfnt = out;
    if (target === 'ttf') return done(sfnt, 'ttf', 'font/ttf');
  } else if (magic === 'wOFF') {
    const ot = await loadOpentype();
    sfnt = new Uint8Array(ot.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)).toArrayBuffer());
    if (target === 'otf') return done(sfnt, 'otf', 'font/otf');
  }
  if (target === 'woff2') {
    const em = await loadWoff2('compress');
    const out = em.compress(sfnt);
    if (out === false) throw new Error('WOFF2 conversion failed for this font.');
    return done(out, 'woff2', 'font/woff2');
  }
  if (target === 'otf') {
    const ot = await loadOpentype();
    return done(new Uint8Array(ot.parse(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength)).toArrayBuffer()), 'otf', 'font/otf');
  }
  // target ttf
  const isTrueType = magic === '\x00\x01\x00\x00' || magic === 'true';
  if (isTrueType) return done(buf, 'ttf', 'font/ttf');
  throw new Error('This font uses CFF outlines — it cannot become a TrueType (TTF) file. Choose OTF or WOFF2 instead.');
}

/* Stage 9E: RAR / archive extraction — libarchive.js (wrapper MIT,
 * libarchive core BSD-2) in a Web Worker, 100% on-device. The same
 * vendored library build is proven against a real RAR5 archive in
 * the test suite (Node build of the identical package). */
async function loadLibarchive() {
  if (!window.__libarchiveP) {
    window.__libarchiveP = (async () => {
      const mod = await import('./vendor/libarchive/libarchive.js');
      mod.Archive.init({ workerUrl: './vendor/libarchive/worker-bundle.js' });
      return mod.Archive;
    })();
  }
  return window.__libarchiveP;
}

async function runArchiveTool(tool, files) {
  const Archive = await loadLibarchive();
  const archive = await Archive.open(files[0]);
  const list = await archive.getFilesArray();
  const out = [];
  for (const e of list) {
    const name = (e.file && e.file.name) || '';
    if (!name || name.endsWith('/')) continue;
    const extracted = await e.file.extract();
    out.push({ name: name.split('/').pop(), blob: extracted });
  }
  if (!out.length) throw new Error('No files found inside this archive.');
  return { entries: out };
}

async function runDataTool(tool, files) {
  const D = window.ONNO_DATA;
  if (tool.op === 'csv') {
    const text = await files[0].text();
    const rows = D.parseCsv(text);
    if (!rows.length) throw new Error('No rows found in that file.');
    const stats = D.columnStats(rows);
    const statsText = D.statsToText(stats, rows.slice(0, 7));
    const q = ((document.getElementById('mQuestion') || {}).value || '').trim() || 'Give the key insights from this dataset.';
    const { ok, data } = await apiSend('/api/chat/tools/run', 'POST', { toolId: 'data', input: q + '\n\nDataset summary (computed exactly from the file):\n' + statsText });
    if (!ok) throw new Error(data.error || 'AI analysis failed');
    return { text: statsText + '\n\n--- AI Analysis ---\n' + (data.text || '') };
  }
  if (tool.op === 'chart') {
    const raw = (document.getElementById('mChartData') || {}).value || '';
    const data = D.parseChartData(raw);
    if (data.length < 2) throw new Error('Add at least two "Label, value" lines.');
    const type = (document.getElementById('mChartType') || {}).value || 'bar';
    const title = ((document.getElementById('mChartTitle') || {}).value || '').slice(0, 80);
    const cv = document.createElement('canvas');
    cv.width = 1000; cv.height = 620;
    const cx = cv.getContext('2d');
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    cx.fillStyle = dark ? '#111827' : '#ffffff';
    cx.fillRect(0, 0, cv.width, cv.height);
    const ink = dark ? '#F9FAFB' : '#111827';
    const muted = dark ? '#9CA3AF' : '#6B7280';
    const palette = ['#0EA5E9', '#F59E0B', '#10B981', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316'];
    if (title) { cx.fillStyle = ink; cx.font = '700 30px sans-serif'; cx.textAlign = 'center'; cx.fillText(title, 500, 48); }
    const top = title ? 84 : 40, bottom = 540, left = 90, right = 970;
    const max = Math.max.apply(null, data.map((d) => d.value)) || 1;
    const min = Math.min(0, Math.min.apply(null, data.map((d) => d.value)));
    if (type === 'pie') {
      const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
      let ang = -Math.PI / 2;
      const cxp = 380, cyp = 320, r = 200;
      data.forEach((d, i) => {
        const slice = (Math.max(0, d.value) / total) * Math.PI * 2;
        cx.beginPath(); cx.moveTo(cxp, cyp); cx.arc(cxp, cyp, r, ang, ang + slice); cx.closePath();
        cx.fillStyle = palette[i % palette.length]; cx.fill();
        ang += slice;
      });
      cx.fillStyle = ink; cx.font = '16px sans-serif'; cx.textAlign = 'left';
      data.forEach((d, i) => {
        const y = 150 + i * 34;
        cx.fillStyle = palette[i % palette.length]; cx.fillRect(640, y - 13, 16, 16);
        cx.fillStyle = ink;
        cx.fillText(d.label + ' — ' + d.value + ' (' + Math.round((Math.max(0, d.value) / total) * 100) + '%)', 666, y);
      });
    } else {
      cx.strokeStyle = muted; cx.lineWidth = 1;
      cx.beginPath(); cx.moveTo(left, top); cx.lineTo(left, bottom); cx.lineTo(right, bottom); cx.stroke();
      cx.fillStyle = muted; cx.font = '14px sans-serif'; cx.textAlign = 'right';
      for (let g = 0; g <= 4; g++) {
        const v = min + ((max - min) * g) / 4;
        const y = bottom - ((v - min) / (max - min || 1)) * (bottom - top);
        cx.fillText(String(Math.round(v * 100) / 100), left - 8, y + 5);
        cx.strokeStyle = dark ? '#1F2937' : '#E5E7EB';
        cx.beginPath(); cx.moveTo(left, y); cx.lineTo(right, y); cx.stroke();
      }
      const step = (right - left) / data.length;
      if (type === 'bar') {
        data.forEach((d, i) => {
          const h = ((d.value - min) / (max - min || 1)) * (bottom - top);
          cx.fillStyle = palette[i % palette.length];
          cx.fillRect(left + step * i + step * 0.18, bottom - h, step * 0.64, h);
          cx.fillStyle = ink; cx.font = '15px sans-serif'; cx.textAlign = 'center';
          cx.fillText(String(d.value), left + step * i + step / 2, bottom - h - 8);
          cx.fillStyle = muted;
          cx.fillText(d.label.slice(0, 12), left + step * i + step / 2, bottom + 22);
        });
      } else {
        cx.strokeStyle = palette[0]; cx.lineWidth = 3;
        cx.beginPath();
        data.forEach((d, i) => {
          const x = left + step * i + step / 2;
          const y = bottom - ((d.value - min) / (max - min || 1)) * (bottom - top);
          if (i === 0) cx.moveTo(x, y); else cx.lineTo(x, y);
        });
        cx.stroke();
        data.forEach((d, i) => {
          const x = left + step * i + step / 2;
          const y = bottom - ((d.value - min) / (max - min || 1)) * (bottom - top);
          cx.beginPath(); cx.arc(x, y, 5, 0, Math.PI * 2); cx.fillStyle = palette[0]; cx.fill();
          cx.fillStyle = ink; cx.font = '15px sans-serif'; cx.textAlign = 'center';
          cx.fillText(String(d.value), x, y - 12);
          cx.fillStyle = muted;
          cx.fillText(d.label.slice(0, 12), x, bottom + 22);
        });
      }
    }
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    if (!blob) throw new Error('chart render failed');
    return { blob, mime: 'image/png', name: 'onno-chart.png' };
  }
  throw new Error('unsupported data op');
}
function wireMediaTool(tool) {
  let files = [];
  let outBlob = null, outName = 'output.bin', outMime = '';
  const pick = document.getElementById('mPick');
  const input = document.getElementById('mFile');
  const chip = document.getElementById('mFileChip');
  const msg = document.getElementById('mMsg');
  const runBtn = document.getElementById('mRun');
  if (pick && input) {
    pick.onclick = () => input.click();
    input.onchange = () => {
      files = Array.from(input.files || []);
      if (chip) {
        chip.style.display = files.length ? '' : 'none';
        chip.textContent = files.map((f) => '📎 ' + f.name + ' (' + Math.max(1, Math.round(f.size / 1024)) + ' KB)').join('  ');
      }
    };
  }
  const cancelBtn = document.getElementById('mCancel');
  if (cancelBtn) cancelBtn.onclick = async () => {
    try { const ff = await window.__ffReady; if (ff) ff.terminate(); } catch {}
    window.__ffReady = null;
    if (msg) formMsg(msg, t('mediaCancelled'));
    if (runBtn) { runBtn.disabled = false; runBtn.textContent = '▶ ' + t('procBtn'); }
    cancelBtn.hidden = true;
    const pw = document.getElementById('mProgWrap'); if (pw) pw.hidden = true;
  };
  if (runBtn) runBtn.onclick = async () => {
    if (!files.length && tool.id !== 'chart-gen' && tool.id !== 'poster' && tool.id !== 'thumbnail-creator') { if (msg) formMsg(msg, t('chooseFile')); return; }
    runBtn.disabled = true;
    runBtn.textContent = '⏳ ' + (tool.engine === 'ffmpeg' ? t('mediaLoad') : t('toolWorking'));
    if (msg) msg.textContent = '';
    const pw = document.getElementById('mProgWrap');
    const bar = document.getElementById('mProg');
    try {
      let result;
      if (tool.engine === 'canvas') {
        result = await runCanvasTool(tool, files);
        outName = 'onno-' + tool.id + '.' + (result.mime.split('/')[1] || 'png').replace('jpeg', 'jpg');
      } else if (tool.engine === 'pdf') {
        result = await runPdfTool(tool, files);
        if (result.name) outName = result.name;
      } else if (tool.engine === 'data') {
        result = await runDataTool(tool, files);
        if (result.name) outName = result.name;
      } else if (tool.engine === 'onnx') {
        result = await runOnnxTool(tool, files);
        if (result.name) outName = result.name;
      } else if (tool.engine === 'font') {
        result = await runFontTool(tool, files);
        if (result.name) outName = result.name;
      } else if (tool.engine === 'archive') {
        result = await runArchiveTool(tool, files);
      } else {
        if (pw) pw.hidden = false;
        if (cancelBtn) cancelBtn.hidden = false;
        result = await runFfmpegTool(tool, files, (p) => { if (bar) bar.style.width = Math.round(Math.max(0, Math.min(1, p)) * 100) + '%'; });
        outName = 'onno-' + tool.id + '-' + result.outName;
      }
      const wrap = document.getElementById('mOut');
      const prev = document.getElementById('mPreview');
      const meta = document.getElementById('mOutMeta');
      const saveBtn = document.getElementById('mSave');
      const dlBtn = document.getElementById('mDl');
      const note = document.getElementById('mSaveNote');
      if (result.text !== undefined) {
        outBlob = new Blob([result.text], { type: 'text/plain;charset=utf-8' });
        outMime = 'text/plain';
        outName = 'onno-' + tool.id + '.txt';
        if (wrap && prev) {
          wrap.hidden = false;
          prev.style.display = 'block';
          prev.innerHTML = `<pre style="white-space:pre-wrap;word-break:break-word;font-size:12.5px;margin:0;max-height:320px;overflow:auto">${esc(result.text)}</pre>`;
          if (meta) meta.textContent = '';
        }
        if (saveBtn) saveBtn.style.display = 'none';
        if (dlBtn) dlBtn.style.display = '';
        if (note) note.textContent = '';
      } else if (result.entries) {
        outBlob = null; outMime = '';
        if (wrap && prev) {
          wrap.hidden = false;
          prev.style.display = 'block';
          prev.innerHTML = result.entries.map((e, i) => `<div style="display:flex;align-items:center;gap:8px;padding:6px 2px;border-bottom:1px solid var(--border)"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px">📄 ${esc(e.name)}</span><span style="color:var(--muted);font-size:12px">${Math.max(1, Math.round(e.blob.size / 1024))} KB</span><button class="chip" data-entry="${i}" style="cursor:pointer">⬇</button></div>`).join('');
          prev.querySelectorAll('[data-entry]').forEach((b) => {
            b.onclick = () => {
              const e = result.entries[Number(b.getAttribute('data-entry'))];
              const a = document.createElement('a');
              a.href = URL.createObjectURL(e.blob);
              a.download = e.name.split('/').pop() || 'file';
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            };
          });
          if (meta) meta.textContent = result.entries.length + ' ' + t('entriesWord');
        }
        if (saveBtn) saveBtn.style.display = 'none';
        if (dlBtn) dlBtn.style.display = 'none';
        if (note) note.textContent = '';
      } else {
        outBlob = result.blob; outMime = result.mime;
        if (wrap && prev) {
          wrap.hidden = false;
          prev.style.display = 'flex';
          const url = URL.createObjectURL(outBlob);
          prev.innerHTML = outMime.startsWith('image/')
            ? `<img src="${url}" alt="" style="max-width:100%;max-height:300px;border-radius:10px">`
            : outMime.startsWith('video/')
              ? `<video src="${url}" controls playsinline style="max-width:100%;max-height:300px;border-radius:10px"></video>`
              : outMime.startsWith('audio/')
                ? `<audio src="${url}" controls style="width:100%"></audio>`
                : `<div style="font-size:40px;padding:16px">${outMime === 'application/pdf' ? '📕' : '📦'}</div>`;
          if (meta) meta.textContent = Math.max(1, Math.round(outBlob.size / 1024)) + ' KB';
        }
        const canSave = outMime.startsWith('image/') || outMime.startsWith('audio/') || outMime === 'application/pdf' || outMime === 'application/zip';
        if (saveBtn) saveBtn.style.display = canSave ? '' : 'none';
        if (dlBtn) dlBtn.style.display = '';
        if (note) note.textContent = canSave ? '' : t('downloadOnlyNote');
      }
      if (msg) formMsg(msg, '✅ ' + t('mediaDone'), true);
    } catch (e) {
      if (msg) formMsg(msg, t('mediaFailed') + ' (' + String(e && e.message || e).slice(0, 120) + ')');
    }
    runBtn.disabled = false;
    runBtn.textContent = '▶ ' + t('procBtn');
    if (cancelBtn) cancelBtn.hidden = true;
    if (pw) pw.hidden = true;
  };
  const dl = document.getElementById('mDl');
  if (dl) dl.onclick = () => {
    if (!outBlob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(outBlob);
    a.download = outName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const save = document.getElementById('mSave');
  if (save) save.onclick = async () => {
    if (!outBlob) return;
    save.disabled = true;
    try {
      await uploadUserFile(new File([outBlob], outName, { type: outMime }));
      if (msg) formMsg(msg, '💾 ' + t('mediaSaved'), true);
    } catch { if (msg) formMsg(msg, t('mediaFailed')); }
    save.disabled = false;
  };
}
/* Stage 9A: React App Runner — esbuild-wasm (MIT) bundles the user's
 * React code 100% on-device; the preview runs in a sandboxed iframe.
 * NO user code ever executes on the server. React/ReactDOM/scheduler
 * production builds are vendored under vendor/react-tree (MIT). */
const REACT_SAMPLE = [
  "import React, { useState } from 'react';",
  "import { createRoot } from 'react-dom/client';",
  '',
  'function App() {',
  '  const [count, setCount] = useState(0);',
  '  const [name, setName] = useState(\'\');',
  '  return (',
  '    <div style={{ fontFamily: \'system-ui\', padding: 24, textAlign: \'center\' }}>',
  '      <h1>⚛️ My React App</h1>',
  '      <p>Hello {name || \'friend\'}! Edit the code and press Run.</p>',
  '      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" style={{ padding: 8, borderRadius: 8, border: \'1px solid #ccc\' }} />',
  '      <div style={{ marginTop: 16 }}>',
  '        <button onClick={() => setCount(count + 1)} style={{ padding: \'10px 18px\', borderRadius: 10, border: 0, background: \'#0EA5E9\', color: \'#fff\', fontSize: 16 }}>Clicked {count} times</button>',
  '      </div>',
  '    </div>',
  '  );',
  '}',
  '',
  "createRoot(document.getElementById('root')).render(<App />);",
].join('\n');

function loadEsbuild() {
  if (!window.__esbP) {
    window.__esbP = import('./vendor/esbuild/browser.js').then(async (esb) => {
      await esb.initialize({ wasmURL: new URL('./vendor/esbuild/esbuild.wasm', document.baseURI).href });
      return esb;
    });
  }
  return window.__esbP;
}

const __reactFileCache = {};
function reactTreePlugin() {
  const base = './vendor/react-tree/';
  const entryFor = {
    react: 'react/index.js', 'react-dom': 'react-dom/index.js',
    'react-dom/client': 'react-dom/client.js', scheduler: 'scheduler/index.js',
    'react/jsx-runtime': 'react/jsx-runtime.js',
  };
  const prodSwap = (p) => p.replace(/\.development\.js$/, '.production.min.js').replace(/scheduler\.development\.js$/, 'scheduler.production.min.js');
  return {
    name: 'onno-react-tree',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return null;
        if (entryFor[args.path]) return { path: entryFor[args.path], namespace: 'vrt' };
        if (args.path.startsWith('.')) {
          const dir = args.importer.split('/').slice(0, -1).join('/');
          let p = (dir ? dir + '/' : '') + args.path.replace(/^\.\//, '');
          if (!p.endsWith('.js')) p += '.js';
          return { path: prodSwap(p), namespace: 'vrt' };
        }
        return { errors: [{ text: 'Package "' + args.path + '" is not available in the React Runner. Only react and react-dom are included.' }] };
      });
      build.onLoad({ filter: /.*/, namespace: 'vrt' }, async (args) => {
        if (!__reactFileCache[args.path]) {
          const res = await fetch(base + args.path);
          if (!res.ok) return { errors: [{ text: 'Could not load ' + args.path }] };
          __reactFileCache[args.path] = await res.text();
        }
        return { contents: __reactFileCache[args.path], loader: 'js' };
      });
    },
  };
}

/* Stage 9C: Kokoro TTS (Apache 2.0) in the browser. The web bundle is
 * vendored; the model + voices download once from Hugging Face and are
 * cached by the browser. Bengali runs on the server (Piper voice). */
function loadKokoro() {
  if (!window.__kokoroP) {
    window.__kokoroP = import('./vendor/kokoro/kokoro.web.js').then(async (k) => {
      k.env.backends.onnx.wasm.wasmPaths = new URL('./vendor/kokoro/', document.baseURI).href;
      return k.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm' });
    });
  }
  return window.__kokoroP;
}

function showAudioResult(prefix, blob, name) {
  const out = document.getElementById(prefix + 'Out');
  const audio = document.getElementById(prefix + 'Audio');
  if (!out || !audio) return;
  out.hidden = false;
  audio.src = URL.createObjectURL(blob);
  const dl = document.getElementById(prefix + 'Dl');
  if (dl) dl.onclick = () => {
    const a = document.createElement('a');
    a.href = audio.src;
    a.download = name;
    a.click();
  };
  const save = document.getElementById(prefix + 'Save');
  if (save) save.onclick = async () => {
    save.disabled = true;
    try { await uploadUserFile(new File([blob], name, { type: 'audio/wav' })); save.textContent = '✅ ' + t('mediaSaved'); }
    catch { save.disabled = false; }
  };
}

function openToolSheet(id) {
  const tool = findTool(id);
  if (!tool) return;
  if (!state.toolStatusSynced) {
    const before = tool.status + '/' + tool.engine;
    syncToolStatuses().then((ok) => {
      const now = findTool(id);
      if (ok && now && (now.status + '/' + now.engine) !== before && document.getElementById('toolOverlay')) openToolSheet(id);
    });
  }
  toolMarkRecent(id);
  closeToolSheet();
  const fav = toolFavIds().includes(id);
  const ov = document.createElement('div');
  ov.className = 'tool-overlay';
  ov.id = 'toolOverlay';
  const acceptFor = { image: 'image/*', audio: 'audio/*', document: '.pdf,.txt,.md,.csv,.json', any: 'image/*,audio/*,.pdf,.txt,.md,.csv,.json' };
  let body = '';
  if (tool.status === 'pending') {
    body = `<div class="state" style="padding:14px"><h3>⏳ ${t('toolPending')}</h3><p>${esc(toolBlocker(tool))}</p></div>`;
  } else if (tool.engine === 'chat') {
    body = `<button class="btn" id="toolOpen" style="width:100%">${t('openBtn')} — Onno Chat</button>`;
  } else if (tool.engine === 'view') {
    body = `<button class="btn" id="toolOpen" style="width:100%">${t('openBtn')}</button>`;
  } else if (tool.engine === 'ai') {
    body = `
      ${tool.needsFile ? `<div class="chip" id="toolFileChip" style="margin:0 0 8px;display:none"></div>
        <button class="btn" id="toolAttach" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-bottom:8px">📎 ${t('attachBtn')}</button>
        <input id="toolFileInput" type="file" accept="${acceptFor[tool.needsFile] || '*/*'}" hidden>` : ''}
      <textarea id="toolInput" rows="4" placeholder="${t('toolInputPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none"></textarea>
      <button class="btn" id="toolRun" style="width:100%;margin-top:8px">▶ ${t('toolRun')}</button>
      <p class="form-msg" id="toolMsg"></p>
      <div id="toolResultWrap" hidden>
        <div class="section-title" style="margin:12px 2px 8px"><h2 style="font-size:14px">${t('toolResult')}</h2></div>
        <div class="tool-result" id="toolResult"></div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn" id="toolCopy" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">📋 ${t('copyBtn')}</button>
          <button class="btn" id="toolDownload" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⬇ ${t('downloadBtn')}</button>
        </div>
      </div>`;
  } else if ((tool.engine === 'canvas' || tool.engine === 'ffmpeg' || tool.engine === 'pdf' || tool.engine === 'data' || tool.engine === 'onnx' || tool.engine === 'font' || tool.engine === 'archive') && tool.status === 'active') {
    body = mediaToolBody(tool);
  } else if (tool.engine === 'pptx' && tool.status === 'active') {
    body = `
      <input id="pTopic" type="text" placeholder="${t('topicPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none">
      <label style="display:flex;align-items:center;gap:8px;margin:10px 0;font-size:13px;color:var(--muted)"><span style="flex:none;width:86px">${t('sizeLbl')}</span>
        <select id="pSlides" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px"><option value="4">4</option><option value="6" selected>6</option><option value="8">8</option><option value="10">10</option><option value="12">12</option></select></label>
      <button class="btn" id="pGen" style="width:100%">▶ ${t('genBtn')}</button>
      <p class="form-msg" id="pMsg"></p>
      <div id="pOut" hidden style="margin-top:10px">
        <div class="chip" id="pFileChip" style="margin:0 0 8px"></div>
        <button class="btn" id="pDl" style="width:100%">⬇ ${t('downloadBtn')} (.pptx)</button>
      </div>`;
  } else if (tool.engine === 'external' && tool.status === 'active') {
    body = `
      <div class="chip" id="xProvider" style="margin:0 0 8px">🌐 …</div>
      <p style="color:var(--muted);font-size:12px;margin:0 2px 8px" id="xNote"></p>
      <p style="font-size:13px;margin:0 2px 10px" id="xRemaining"></p>
      <textarea id="xPrompt" rows="3" placeholder="${t('extPromptPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none"></textarea>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn" id="xCopy" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">📋 ${t('copyBtn')}</button>
        <button class="btn" id="xOpen" style="flex:2">🌐 ${t('extOpenBtn')}</button>
      </div>
      <p class="form-msg" id="xMsg"></p>`;
  } else if (tool.engine === 'office' && tool.status === 'active') {
    body = `
      <input id="oFile" type="file" accept=".docx,.xlsx,.pptx,.odt,.ods,.odp,.rtf,.doc,.xls,.ppt,.csv" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px">
      <p style="color:var(--muted);font-size:12px;margin:8px 2px">Word / Excel / PowerPoint / OpenDocument → PDF (max 10 MB). PDF → Office is not supported.</p>
      <button class="btn" id="oGo" style="width:100%">▶ ${t('runBtn')}</button>
      <p class="form-msg" id="oMsg"></p>
      <div id="oOut" hidden style="margin-top:10px">
        <div class="chip" id="oFileChip" style="margin:0 0 8px"></div>
        <button class="btn" id="oDl" style="width:100%">⬇ ${t('downloadBtn')} (.pdf)</button>
      </div>`;
  } else if (tool.engine === 'ebook' && tool.status === 'active') {
    const fld = 'width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);font-size:14px;outline:none;margin:0 0 8px';
    body = `
      <input id="ebFile" type="file" accept=".epub,.txt,.html,.htm,.docx,.mobi,.azw3" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px">
      <p style="color:var(--muted);font-size:12px;margin:8px 2px" id="ebInfo">EPUB / TXT / HTML / DOCX / MOBI (max 10 MB). AZW3 is not supported.</p>
      <div id="ebForm" hidden>
        <p style="color:var(--muted);font-size:12px;margin:4px 2px 8px">${t('ebMetaNote')}</p>
        <input id="ebTitle" placeholder="${t('ebTitlePh')}" style="${fld}">
        <input id="ebAuthor" placeholder="${t('ebAuthorPh')}" style="${fld}">
        <input id="ebLang" placeholder="${t('ebLangPh')}" style="${fld}">
        <input id="ebPub" placeholder="${t('ebPubPh')}" style="${fld}">
        <input id="ebDate" placeholder="${t('ebDatePh')}" style="${fld}">
        <textarea id="ebDesc" rows="2" placeholder="${t('ebDescPh')}" style="${fld}"></textarea>
        <p style="color:var(--muted);font-size:12px;margin:2px 2px 6px" id="ebCoverNote"></p>
        <label style="display:block;font-size:13px;color:var(--muted);margin:0 2px 6px">${t('ebCoverLbl')}</label>
        <input id="ebCover" type="file" accept=".jpg,.jpeg,.png,.webp" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px">
        <label style="display:block;font-size:13px;color:var(--muted);margin:10px 2px 6px">${t('ebOutLbl')}</label>
        <select id="ebOut" style="width:100%;background:var(--surface2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;color:var(--text);font-size:14px"></select>
      </div>
      <button class="btn" id="ebGo" style="width:100%;margin-top:10px">▶ ${t('ebConvertBtn')}</button>
      <p class="form-msg" id="ebMsg"></p>
      <div id="ebDone" hidden style="margin-top:10px">
        <div class="chip" id="ebFileChip" style="margin:0 0 8px"></div>
        <button class="btn" id="ebDl" style="width:100%">⬇ ${t('downloadBtn')}</button>
      </div>`;
  } else if (tool.engine === 'url' && tool.status === 'active') {
    body = `
      <input id="uUrl" type="url" placeholder="https://example.com/article" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none">
      <button class="btn" id="uGo" style="width:100%;margin-top:8px">▶ ${t('analyzeBtn')}</button>
      <p class="form-msg" id="uMsg"></p>
      <div id="uOut" hidden>
        <div class="section-title" style="margin:12px 2px 8px"><h2 style="font-size:14px" id="uTitle"></h2></div>
        <p style="color:var(--muted);font-size:12px;margin:0 0 8px" id="uMeta"></p>
        <div class="tool-result" id="uSummary"></div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn" id="uCopy" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">📋 ${t('copyBtn')}</button>
          <button class="btn" id="uDl" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⬇ ${t('downloadBtn')}</button>
        </div>
      </div>`;
  } else if (tool.engine === 'tts' && tool.status === 'active') {
    const voiceOpts = window.ONNO_TTS.VOICES.map((v) => `<option value="${v.id}">${v.label}</option>`).join('') + '<option value="bn">বাংলা (Bengali) · Server voice</option>';
    body = `
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:13px;color:var(--muted)"><span style="flex:none;width:86px">${t('voiceLbl')}</span><select id="vVoice" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">${voiceOpts}</select></label>
      <label id="vSpeakerRow" hidden style="align-items:center;gap:8px;margin:0 0 8px;font-size:13px;color:var(--muted)"><span style="flex:none;width:86px">${t('speakerLbl')}</span><select id="vSpeaker" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px"><option value="0">Voice 1</option><option value="1">Voice 2</option><option value="2">Voice 3</option><option value="3">Voice 4</option></select></label>
      <textarea id="vText" rows="5" placeholder="${t('ttsPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none"></textarea>
      <button class="btn" id="vGo" style="width:100%;margin-top:8px">▶ ${t('genBtn')}</button>
      <p class="form-msg" id="vMsg"></p>
      <div id="vOut" hidden>
        <audio id="vAudio" controls style="width:100%"></audio>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn" id="vDl" style="flex:1">⬇ ${t('downloadBtn')}</button>
          <button class="btn" id="vSave" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">💾 ${t('mediaSaveBtn')}</button>
        </div>
        <p style="color:var(--muted);font-size:12px;margin:8px 2px 0" id="vNote"></p>
      </div>`;
  } else if (tool.engine === 'podcast' && tool.status === 'active') {
    const pOpts = window.ONNO_TTS.VOICES.map((v) => `<option value="${v.id}">${v.label}</option>`).join('');
    body = `
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 8px">${t('podcastHint')}</p>
      <textarea id="pScript" rows="8" placeholder="${t('scriptPh')}" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none"></textarea>
      <label style="display:flex;align-items:center;gap:8px;margin:8px 0;font-size:13px;color:var(--muted)"><span style="flex:none;width:86px">Voice A</span><select id="pVoiceA" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">${pOpts}</select></label>
      <label style="display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:13px;color:var(--muted)"><span style="flex:none;width:86px">Voice B</span><select id="pVoiceB" style="flex:1;background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:9px;color:var(--text);font-size:14px">${pOpts}</select></label>
      <button class="btn" id="pGo" style="width:100%">▶ ${t('genBtn')}</button>
      <p class="form-msg" id="pMsg"></p>
      <div id="pOut" hidden>
        <audio id="pAudio" controls style="width:100%"></audio>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn" id="pDl" style="flex:1">⬇ ${t('downloadBtn')}</button>
          <button class="btn" id="pSave" style="flex:1;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">💾 ${t('mediaSaveBtn')}</button>
        </div>
      </div>`;
  } else if (tool.engine === 'react' && tool.status === 'active') {
    body = `
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 8px">${t('reactHint')}</p>
      <textarea id="rCode" rows="13" spellcheck="false" style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:12.5px;font-family:ui-monospace,Menlo,monospace;outline:none"></textarea>
      <button class="btn" id="rRun" style="width:100%;margin-top:8px">▶ ${t('runBtn')}</button>
      <p class="form-msg" id="rMsg"></p>
      <iframe id="rFrame" sandbox="allow-scripts" title="React preview" style="width:100%;height:380px;border:1px solid var(--border);border-radius:14px;background:#fff" hidden></iframe>
      <button class="btn" id="rDl" hidden style="width:100%;margin-top:8px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">⬇ ${t('bundleBtn')}</button>`;
  } else {
    body = `<div class="state" style="padding:14px"><h3>⏳ ${t('toolPending')}</h3><p>${esc(toolBlocker(tool))}</p></div>`;
  }
  ov.innerHTML = `
    <div class="tool-sheet">
      <div class="tool-sheet-head">
        <span class="tool-ic" style="width:44px;height:44px;font-size:22px">${tool.icon}</span>
        <div style="flex:1;min-width:0"><h3 style="margin:0;font-size:16px">${esc(toolName(tool))}</h3>
        <p style="margin:0;color:var(--muted);font-size:12px">${esc(toolCatName(tool.cat))} • ${tool.status === 'active' ? t('toolActive') : t('toolPending')} • ${t('freeWord')}</p></div>
        <button class="chip" id="toolFav" title="${t('favoritesWord')}" style="cursor:pointer">${fav ? '⭐' : '☆'}</button>
        <button class="chip" id="toolClose" style="cursor:pointer">✕</button>
      </div>
      <p style="color:var(--muted);font-size:13.5px;margin:8px 0 12px">${esc(toolDesc(tool))}</p>
      ${body}
    </div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', (e) => { if (e.target === ov) closeToolSheet(); });
  document.getElementById('toolClose').onclick = () => closeToolSheet();
  document.getElementById('toolFav').onclick = (e) => { const on = toolToggleFav(id); e.currentTarget.textContent = on ? '⭐' : '☆'; haptic('select'); };
  if ((tool.engine === 'canvas' || tool.engine === 'ffmpeg' || tool.engine === 'pdf' || tool.engine === 'data' || tool.engine === 'onnx' || tool.engine === 'font' || tool.engine === 'archive') && tool.status === 'active') wireMediaTool(tool);
  if (tool.engine === 'pptx' && tool.status === 'active') {
    const genBtn = document.getElementById('pGen');
    if (genBtn) genBtn.onclick = async () => {
      const topic = (document.getElementById('pTopic').value || '').trim();
      const msg = document.getElementById('pMsg');
      if (!topic) { if (msg) formMsg(msg, t('topicPh')); return; }
      genBtn.disabled = true;
      genBtn.textContent = '⏳ ' + t('toolWorking');
      const { ok, data } = await apiSend('/api/presentations/generate', 'POST', { topic, slides: Number(document.getElementById('pSlides').value) || 6 });
      genBtn.disabled = false;
      genBtn.textContent = '▶ ' + t('genBtn');
      if (!ok) { if (msg) formMsg(msg, et(data.error) || data.error || t('wentWrong')); return; }
      if (msg) formMsg(msg, '✅ ' + t('mediaDone'), true);
      const out = document.getElementById('pOut');
      const chip = document.getElementById('pFileChip');
      if (out) out.hidden = false;
      if (chip) chip.textContent = '📽️ ' + data.file.name + ' • ' + data.slideCount + ' slides • ' + Math.max(1, Math.round(data.file.size / 1024)) + ' KB';
      const dl = document.getElementById('pDl');
      if (dl) dl.onclick = () => downloadUserFile(data.file.id, data.file.name);
    };
  }
  if (tool.engine === 'external' && tool.status === 'active') {
    let extKey = '';
    const xRem = document.getElementById('xRemaining');
    const paintExt = (data) => {
      const mine = (data.tools || []).find((x) => x.toolId === tool.id);
      const prov = document.getElementById('xProvider');
      const note = document.getElementById('xNote');
      if (prov && mine) prov.textContent = '🌐 ' + mine.provider + ' • ' + mine.host;
      if (note && mine) note.textContent = (mine.note && (mine.note[LANG] || mine.note.en)) || '';
      if (xRem && data.quota) xRem.textContent = t('extRemaining', { left: data.quota.remaining, total: data.quota.limit });
    };
    apiGet('/api/tools/external').then(({ ok, data }) => { if (ok) paintExt(data); });
    const copyBtn = document.getElementById('xCopy');
    if (copyBtn) copyBtn.onclick = async () => {
      const v = (document.getElementById('xPrompt').value || '').trim();
      if (!v) return;
      try { await navigator.clipboard.writeText(v); formMsg(document.getElementById('xMsg'), '✅ ' + t('copiedMsg'), true); } catch { /* clipboard unavailable */ }
    };
    const openBtn = document.getElementById('xOpen');
    if (openBtn) openBtn.onclick = async () => {
      const msg = document.getElementById('xMsg');
      if (!extKey) extKey = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'k' + Date.now() + Math.random().toString(36).slice(2);
      openBtn.disabled = true;
      const { ok, data } = await apiSend('/api/tools/external/launch', 'POST', { toolId: tool.id, idempotencyKey: extKey });
      openBtn.disabled = false;
      if (!ok) {
        if (data && data.error === 'EXTERNAL_QUOTA_EXHAUSTED') { if (msg) formMsg(msg, t('extExhausted')); if (data.quota && xRem) xRem.textContent = t('extRemaining', { left: data.quota.remaining, total: data.quota.limit }); }
        else if (msg) formMsg(msg, (data && data.error) || t('wentWrong'));
        return;
      }
      extKey = ''; // a successful launch consumes the key; the next tap is a new launch
      if (data.quota && xRem) xRem.textContent = t('extRemaining', { left: data.quota.remaining, total: data.quota.limit });
      if (window.Telegram && Telegram.WebApp && Telegram.WebApp.openLink) Telegram.WebApp.openLink(data.url);
      else window.open(data.url, '_blank');
    };
  }
  if (tool.engine === 'office' && tool.status === 'active') {
    const oBtn = document.getElementById('oGo');
    if (oBtn) oBtn.onclick = async () => {
      const msg = document.getElementById('oMsg');
      const input = document.getElementById('oFile');
      const file = input && input.files && input.files[0];
      if (!file) { if (msg) formMsg(msg, t('pickFileFirst')); return; }
      oBtn.disabled = true;
      oBtn.textContent = '⏳ ' + t('toolWorking');
      try {
        const up = await uploadUserFile(file);
        const { ok, data } = await apiSend('/api/tools/office-convert', 'POST', { fileId: up.id });
        if (!ok) throw new Error((data && data.error) || 'Conversion failed');
        if (msg) formMsg(msg, '✅ ' + t('mediaDone'), true);
        const out = document.getElementById('oOut');
        const chip = document.getElementById('oFileChip');
        if (out) out.hidden = false;
        if (chip) chip.textContent = '📄 ' + data.file.name + ' • ' + Math.max(1, Math.round(data.file.size / 1024)) + ' KB';
        const dl = document.getElementById('oDl');
        if (dl) dl.onclick = () => downloadUserFile(data.file.id, data.file.name);
      } catch (e) {
        if (msg) formMsg(msg, (e && e.message) || t('wentWrong'));
      }
      oBtn.disabled = false;
      oBtn.textContent = '▶ ' + t('runBtn');
    };
  }
  if (tool.engine === 'ebook' && tool.status === 'active') {
    let ebFileId = null;
    let ebOutputs = [];
    const ebFileInput = document.getElementById('ebFile');
    if (ebFileInput) ebFileInput.onchange = async () => {
      const msg = document.getElementById('ebMsg');
      const info = document.getElementById('ebInfo');
      const file = ebFileInput.files && ebFileInput.files[0];
      ebFileId = null;
      document.getElementById('ebForm').hidden = true;
      if (!file) return;
      if (msg) formMsg(msg, '⏳ ' + t('toolWorking'));
      try {
        const up = await uploadUserFile(file);
        const { ok, data } = await apiSend('/api/tools/ebook-inspect', 'POST', { fileId: up.id });
        if (!ok) throw new Error((data && (data.message || data.error)) || 'Inspect failed');
        ebFileId = up.id;
        ebOutputs = data.outputs || [];
        if (info) info.textContent = t('ebDetected', { fmt: String(data.format).toUpperCase(), chapters: data.chapters, images: data.images });
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
        set('ebTitle', data.meta && data.meta.title); set('ebAuthor', data.meta && data.meta.author);
        set('ebLang', data.meta && data.meta.language); set('ebPub', data.meta && data.meta.publisher);
        set('ebDate', data.meta && data.meta.date); set('ebDesc', data.meta && data.meta.description);
        const cn = document.getElementById('ebCoverNote');
        if (cn) cn.textContent = data.hasCover ? t('ebHasCover') : t('ebNoCover');
        const sel = document.getElementById('ebOut');
        if (sel) sel.innerHTML = ebOutputs.map((o) => `<option value="${o}">${o.toUpperCase()}</option>`).join('');
        document.getElementById('ebForm').hidden = false;
        if (msg) formMsg(msg, '');
        if (!ebOutputs.length && msg) formMsg(msg, t('ebUnsupported'));
      } catch (e) {
        if (msg) formMsg(msg, (e && e.message) || t('wentWrong'));
      }
    };
    const ebBtn = document.getElementById('ebGo');
    if (ebBtn) ebBtn.onclick = async () => {
      const msg = document.getElementById('ebMsg');
      if (!ebFileId) { if (msg) formMsg(msg, t('pickFileFirst')); return; }
      const to = (document.getElementById('ebOut') || {}).value;
      if (!to) { if (msg) formMsg(msg, t('ebUnsupported')); return; }
      ebBtn.disabled = true;
      ebBtn.textContent = '⏳ ' + t('toolWorking');
      try {
        let coverFileId = null;
        const coverInput = document.getElementById('ebCover');
        const coverFile = coverInput && coverInput.files && coverInput.files[0];
        if (coverFile) { const cup = await uploadUserFile(coverFile); coverFileId = cup.id; }
        const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
        const meta = { title: val('ebTitle'), author: val('ebAuthor'), language: val('ebLang'), publisher: val('ebPub'), date: val('ebDate'), description: val('ebDesc') };
        const payload = { fileId: ebFileId, to, meta };
        if (coverFileId) payload.coverFileId = coverFileId;
        const { ok, data } = await apiSend('/api/tools/ebook-convert', 'POST', payload);
        if (!ok) throw new Error((data && (data.message || data.error)) || 'Conversion failed');
        if (msg) formMsg(msg, '✅ ' + t('mediaDone'), true);
        const done = document.getElementById('ebDone');
        const chip = document.getElementById('ebFileChip');
        if (done) done.hidden = false;
        if (chip) chip.textContent = '📖 ' + data.file.name + ' • ' + Math.max(1, Math.round(data.file.size / 1024)) + ' KB';
        const dl = document.getElementById('ebDl');
        if (dl) dl.onclick = () => downloadUserFile(data.file.id, data.file.name);
      } catch (e) {
        if (msg) formMsg(msg, (e && e.message) || t('wentWrong'));
      }
      ebBtn.disabled = false;
      ebBtn.textContent = '▶ ' + t('ebConvertBtn');
    };
  }
  if (tool.engine === 'url' && tool.status === 'active') {
    const goBtn = document.getElementById('uGo');
    if (goBtn) goBtn.onclick = async () => {
      const url = (document.getElementById('uUrl').value || '').trim();
      const msg = document.getElementById('uMsg');
      if (!url) { if (msg) formMsg(msg, 'https://…'); return; }
      goBtn.disabled = true;
      goBtn.textContent = '⏳ ' + t('toolWorking');
      const { ok, data } = await apiSend('/api/tools/url-analyze', 'POST', { url });
      goBtn.disabled = false;
      goBtn.textContent = '▶ ' + t('analyzeBtn');
      if (!ok) { if (msg) formMsg(msg, et(data.error) || data.error || t('wentWrong')); return; }
      if (msg) msg.textContent = '';
      const out = document.getElementById('uOut');
      if (out) out.hidden = false;
      const titleEl = document.getElementById('uTitle');
      if (titleEl) titleEl.textContent = data.title || data.finalUrl;
      const metaEl = document.getElementById('uMeta');
      if (metaEl) metaEl.textContent = data.finalUrl + ' • ' + data.wordCount + ' words';
      const sumEl = document.getElementById('uSummary');
      if (sumEl) sumEl.textContent = data.summary || '';
      const copyBtn = document.getElementById('uCopy');
      if (copyBtn) copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(data.summary || ''); copyBtn.textContent = '✓ ' + t('copiedMsg'); setTimeout(() => { copyBtn.textContent = '📋'; copyBtn.title = t('copyBtn'); }, 1600); } catch {} };
      const dlBtn = document.getElementById('uDl');
      if (dlBtn) dlBtn.onclick = () => {
        const blob = new Blob([(data.title || '') + '\n' + data.finalUrl + '\n\n' + (data.summary || '')], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'url-analysis.txt';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      };
    };
  }
  if (tool.engine === 'react' && tool.status === 'active') {
    const codeEl = document.getElementById('rCode');
    if (codeEl && !codeEl.value) codeEl.value = REACT_SAMPLE;
    const runBtn = document.getElementById('rRun');
    if (runBtn) runBtn.onclick = async () => {
      const msg = document.getElementById('rMsg');
      runBtn.disabled = true;
      runBtn.textContent = '⏳ ' + t('toolWorking');
      try {
        const esb = await loadEsbuild();
        const out = await esb.build({
          stdin: { contents: codeEl.value, loader: 'tsx', resolveDir: '/' },
          bundle: true, write: false, format: 'iife', platform: 'browser',
          define: { 'process.env.NODE_ENV': '"production"' },
          plugins: [reactTreePlugin()],
        });
        const code = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
        const frame = document.getElementById('rFrame');
        frame.hidden = false;
        frame.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script>' + code + '<\/script></body></html>';
        if (msg) formMsg(msg, '✅ ' + t('mediaDone'), true);
        const dl = document.getElementById('rDl');
        dl.hidden = false;
        dl.onclick = () => {
          const blob = new Blob([code], { type: 'text/javascript' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'react-app-bundle.js';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        };
      } catch (e) {
        const errs = (e && e.errors && e.errors.length) ? e.errors.map((x) => x.text).join('\n') : String((e && e.message) || e);
        if (msg) formMsg(msg, errs.slice(0, 600));
      }
      runBtn.disabled = false;
      runBtn.textContent = '▶ ' + t('runBtn');
    };
  }
  if (tool.engine === 'tts' && tool.status === 'active') {
    const voiceSel = document.getElementById('vVoice');
    const speakerRow = document.getElementById('vSpeakerRow');
    if (voiceSel && speakerRow) voiceSel.onchange = () => { speakerRow.hidden = voiceSel.value !== 'bn'; speakerRow.style.display = voiceSel.value === 'bn' ? 'flex' : 'none'; };
    const goBtn = document.getElementById('vGo');
    if (goBtn) goBtn.onclick = async () => {
      const msg = document.getElementById('vMsg');
      const text = (document.getElementById('vText').value || '').trim();
      if (!text) { if (msg) formMsg(msg, t('ttsPh')); return; }
      goBtn.disabled = true;
      goBtn.textContent = '⏳ ' + t('toolWorking');
      try {
        let blob;
        const note = document.getElementById('vNote');
        if (voiceSel.value === 'bn') {
          const { ok, data } = await apiSend('/api/tools/tts-bn', 'POST', { text: text.slice(0, 600), sid: Number((document.getElementById('vSpeaker') || {}).value || 0) });
          if (!ok) throw new Error(data.error === 'TTS_BN_NOT_READY' ? t('ttsBnBusy') : (et(data.error) || data.error || t('wentWrong')));
          blob = await fetchFileBlob(data.file.id);
          if (note) note.textContent = 'Bengali voice: Piper bn_BD-google-medium · data: OpenSLR (CC BY-SA 4.0), CMU Indic · engine: sherpa-onnx';
        } else {
          const tts = await loadKokoro();
          const out = await tts.generate(text.slice(0, 1500), { voice: voiceSel.value });
          blob = out.toBlob();
          if (note) note.textContent = 'Kokoro-82M (Apache 2.0) · generated on your device';
        }
        if (msg) msg.textContent = '';
        showAudioResult('v', blob, 'onno-tts.wav');
      } catch (e) {
        if (msg) formMsg(msg, String((e && e.message) || e).slice(0, 300));
      }
      goBtn.disabled = false;
      goBtn.textContent = '▶ ' + t('genBtn');
    };
  }
  if (tool.engine === 'podcast' && tool.status === 'active') {
    const goBtn = document.getElementById('pGo');
    if (goBtn) goBtn.onclick = async () => {
      const msg = document.getElementById('pMsg');
      const script = document.getElementById('pScript').value || '';
      const segs = window.ONNO_TTS.parseScript(script);
      if (!segs.length) { if (msg) formMsg(msg, t('scriptPh')); return; }
      if (segs.length > 24 || script.length > 4000) { if (msg) formMsg(msg, '≤ 24 segments / 4000 characters'); return; }
      goBtn.disabled = true;
      goBtn.textContent = '⏳ ' + t('toolWorking');
      try {
        const tts = await loadKokoro();
        const vA = document.getElementById('pVoiceA').value;
        const vB = document.getElementById('pVoiceB').value;
        const arrays = [];
        for (let i = 0; i < segs.length; i++) {
          if (msg) msg.textContent = '⏳ ' + (i + 1) + ' / ' + segs.length;
          const out = await tts.generate(segs[i].text, { voice: segs[i].voice === 'A' ? vA : vB });
          arrays.push(out.audio);
        }
        const joined = window.ONNO_TTS.concatSegments(arrays, 24000, 0.55);
        const blob = new Blob([window.ONNO_TTS.floatToWavBytes(joined, 24000)], { type: 'audio/wav' });
        if (msg) msg.textContent = '';
        showAudioResult('p', blob, 'onno-podcast.wav');
      } catch (e) {
        if (msg) formMsg(msg, String((e && e.message) || e).slice(0, 300));
      }
      goBtn.disabled = false;
      goBtn.textContent = '▶ ' + t('genBtn');
    };
    const vB = document.getElementById('pVoiceB');
    if (vB) vB.value = 'am_michael';
  }
  const openBtn = document.getElementById('toolOpen');
  if (openBtn) openBtn.onclick = () => {
    closeToolSheet();
    if (tool.engine === 'chat') { openOnnoChat(); return; }
    if (tool.view === 'studio') studioView();
    else if (tool.view === 'code') codeView();
    else if (tool.view === 'kb') kbView();
    else if (tool.view === 'research') researchView();
    else if (tool.view === 'planner') plannerView();
    else if (tool.view === 'create') createView();
    else if (tool.view === 'bgremove') bgRemoveView();
  };
  if (tool.engine === 'ai' && tool.status === 'active') {
    let toolFile = null;
    const attachBtn = document.getElementById('toolAttach');
    const fileInput = document.getElementById('toolFileInput');
    const chip = document.getElementById('toolFileChip');
    if (attachBtn && fileInput) {
      attachBtn.onclick = () => fileInput.click();
      fileInput.onchange = async () => {
        const f = fileInput.files && fileInput.files[0];
        if (!f) return;
        try {
          toolFile = await uploadUserFile(f);
          if (chip) { chip.style.display = ''; chip.textContent = (toolFile.kind === 'image' ? '🖼️ ' : toolFile.kind === 'audio' ? '🎙️ ' : '📄 ') + toolFile.name; }
        } catch (e) {
          const m = document.getElementById('toolMsg');
          if (m) formMsg(m, t('attachFailed'));
        }
      };
    }
    const runBtn = document.getElementById('toolRun');
    if (runBtn) runBtn.onclick = async () => {
      const input = document.getElementById('toolInput').value.trim();
      const msg = document.getElementById('toolMsg');
      runBtn.disabled = true;
      runBtn.textContent = '⏳ ' + t('toolWorking');
      const { ok, data } = await apiSend('/api/chat/tools/run', 'POST', { toolId: tool.preset, input, fileId: toolFile ? toolFile.id : null });
      runBtn.disabled = false;
      runBtn.textContent = '▶ ' + t('toolRun');
      if (!ok) { if (msg) formMsg(msg, et(data.error) || data.error || t('wentWrong')); return; }
      if (msg) msg.textContent = '';
      const wrap = document.getElementById('toolResultWrap');
      const res = document.getElementById('toolResult');
      if (wrap && res) { wrap.hidden = false; res.textContent = data.text || ''; }
      const copyBtn = document.getElementById('toolCopy');
      if (copyBtn) copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(data.text || ''); copyBtn.textContent = '✓ ' + t('copiedMsg'); setTimeout(() => { copyBtn.textContent = '📋'; copyBtn.title = t('copyBtn'); }, 1600); } catch {} };
      const dlBtn = document.getElementById('toolDownload');
      if (dlBtn) dlBtn.onclick = () => {
        const blob = new Blob([data.text || ''], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = tool.id + '-result.txt';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      };
    };
  }
}

/* ----- chat drawer: history + shortcuts + categories ----- */
async function openChatDrawer() {
  state.chatDrawer = true;
  state.drawerConvs = null;
  chatView();
  const { ok, data } = await apiGet('/api/chat/conversations');
  if (!state.chatDrawer || state.view !== 'chat') return;
  if (ok) { state.drawerConvs = data.conversations || []; state.aiConfigured = !!data.aiConfigured; }
  chatView();
}
function closeChatDrawer() { state.chatDrawer = false; chatView(); }
async function switchToConversation(cid, convs) {
  if (cid === state.chatConversationId) { closeChatDrawer(); return; }
  const r = await apiGet('/api/chat/conversations/' + cid + '/messages');
  if (!r.ok) { state.chatNotice = { text: t('loadError'), kind: 'err' }; closeChatDrawer(); return; }
  state.chatConversationId = cid;
  state.chatMessages = r.data.messages;
  const conv = (convs || []).find((c) => c.id === cid);
  state.chatModel = conv ? (conv.model || null) : null;
  state.chatDrawer = false;
  chatView();
  loadModels();
}
function openRenameSheet(cid, current) {
  document.getElementById('sheetTitle').textContent = t('renameBtn');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  body.innerHTML = `
    <input id="renameInput" type="text" maxlength="120" value="${esc(current || '')}" placeholder="${t('renamePrompt')}"
      style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:12px;color:var(--text);font-size:14px;outline:none">
    <button class="btn" id="renameSave" style="width:100%;margin-top:10px">${t('saveBtn')}</button>`;
  sheetOverlay.hidden = false;
  const save = document.getElementById('renameSave');
  if (save) save.onclick = async () => {
    const title = document.getElementById('renameInput').value.trim();
    const { ok } = await apiSend(`/api/chat/conversations/${cid}/rename`, 'PUT', { title });
    closeSheet();
    if (ok && state.chatDrawer) openChatDrawer();
  };
}
async function openFilesSheet() {
  document.getElementById('sheetTitle').textContent = t('myFiles');
  document.getElementById('sheetClose').textContent = t('cancelBtn');
  const body = document.getElementById('sheetBody');
  body.innerHTML = `<div class="skel" style="height:64px"></div>`;
  sheetOverlay.hidden = false;
  const { ok, data } = await apiGet('/api/files');
  if (!ok) { body.innerHTML = emptyState('📁', t('loadError')); return; }
  const files = data.files || [];
  if (!files.length) { body.innerHTML = emptyState('📁', t('kbNoFiles')); return; }
  body.innerHTML = files.map((f) => `
    <div class="conv-row" style="cursor:default">
      <span class="grow"><h4>${f.kind === 'image' ? '🖼️' : f.kind === 'audio' ? '🎙️' : '📄'} ${esc(f.name)}</h4>
      <p>${esc(fmtDate(f.createdAt))} • ${Math.max(1, Math.round(f.size / 1024))} KB</p></span>
      <button class="chip" data-fdl="${f.id}" data-fname="${esc(f.name)}" style="cursor:pointer">⬇</button>
      <button class="chip" data-fdel="${f.id}" style="cursor:pointer">🗑</button>
    </div>`).join('');
  body.querySelectorAll('[data-fdl]').forEach((b) => b.addEventListener('click', () => downloadUserFile(Number(b.dataset.fdl), b.dataset.fname)));
  body.querySelectorAll('[data-fdel]').forEach((b) => b.addEventListener('click', async () => {
    await apiSend('/api/files/' + b.dataset.fdel, 'DELETE');
    openFilesSheet();
  }));
}
function drawerHtml() {
  const convs = state.drawerConvs;
  const q = (state.drawerQuery || '').trim().toLowerCase();
  const list = (convs || []).filter((c) => (state.drawerShowArchived ? !!c.archived : !c.archived) && (!q || ((c.title || '') + ' ' + (c.preview || '')).toLowerCase().includes(q)));
  const rows = convs === null
    ? `<div class="skel" style="height:64px"></div>`
    : (list.length ? list.map((c) => `
      <div class="conv-row drawer-conv ${c.id === state.chatConversationId ? 'is-active' : ''}" data-conv="${c.id}">
        <span class="grow"><h4>${c.pinned ? '📌 ' : ''}${esc(c.title || c.preview || t('untitledChat'))}</h4>
        <p>${esc(fmtDate(c.updatedAt))} • ${c.messageCount} ${t('messagesWord')}${c.id === state.chatConversationId ? ' • ' + t('currentChat') : ''}</p></span>
        <span class="conv-acts">
          <button data-cact="rename" data-cid="${c.id}" data-ctitle="${esc(c.title || '')}" title="${t('renameBtn')}">✏️</button>
          <button data-cact="pin" data-cid="${c.id}" data-cpin="${c.pinned ? 1 : 0}" title="${c.pinned ? t('unpinBtn') : t('pinBtn')}">${c.pinned ? '📍' : '📌'}</button>
          <button data-cact="archive" data-cid="${c.id}" data-carch="${c.archived ? 1 : 0}" title="${t('archiveBtn')}">🗄</button>
          <button data-cact="del" data-cid="${c.id}" title="${t('removeBtn')}">🗑</button>
        </span>
      </div>`).join('') : emptyState('💬', t('historyEmpty')));
  return `
  <div class="drawer-overlay" id="drawerOverlay">
    <aside class="drawer">
      <div class="tool-sheet-head">
        <div style="flex:1"><h3 style="margin:0;font-size:16px">✦ ${t('workspaceTitle')}</h3></div>
        <button class="chip" id="drawerClose" style="cursor:pointer">✕</button>
      </div>
      <button class="btn" id="drawerNewChat" style="width:100%;margin:10px 0">＋ ${t('menuNewChat')}</button>
      <input id="drawerSearch" type="text" placeholder="${t('searchChatsPh')}" value="${esc(state.drawerQuery || '')}" autocomplete="off"
        style="width:100%;box-sizing:border-box;background:var(--surface2);border:1px solid var(--border);border-radius:14px;padding:11px 12px;color:var(--text);font-size:14px;outline:none">
      <div class="drawer-sec">${t('toolsTitle')}</div>
      <div class="chip-row">${(window.ONNO_TOOL_CATS || []).map((c) => `<button class="chip" data-dcat="${c.id}">${c.icon} ${esc(c.name[LANG] || c.name.en)}</button>`).join('')}</div>
      <button class="row-card" id="drawerTools" style="width:100%"><span class="tile t-agents">🧰</span><span><h3>${t('toolsTitle')}</h3><p>${t('searchToolsPh')}</p></span><span class="chev">›</span></button>
      <div class="drawer-sec">${t('myProjects')} • ${t('myFiles')}</div>
      <button class="row-card" id="drawerProjects" style="width:100%"><span class="tile t-studio">🛠️</span><span><h3>${t('myProjects')}</h3><p>Onno Studio</p></span><span class="chev">›</span></button>
      <button class="row-card" id="drawerFiles" style="width:100%"><span class="tile t-books">📁</span><span><h3>${t('myFiles')}</h3><p>${t('kbSub')}</p></span><span class="chev">›</span></button>
      <button class="row-card" id="drawerPrompts" style="width:100%"><span class="tile t-market">📌</span><span><h3>${t('savedPrompts')}</h3><p>${t('savedPromptsSub')}</p></span><span class="chev">›</span></button>
      <div class="drawer-sec">${t('menuHistory')} <button class="chip" id="drawerArchivedToggle" style="cursor:pointer;float:right">${state.drawerShowArchived ? t('activeChats') : '🗄 ' + t('archivedWord')}</button></div>
      <div id="drawerConvs">${rows}</div>
    </aside>
  </div>`;
}
function wireDrawer() {
  const ov = document.getElementById('drawerOverlay');
  if (!ov) return;
  ov.addEventListener('click', (e) => { if (e.target === ov) closeChatDrawer(); });
  document.getElementById('drawerClose').onclick = () => closeChatDrawer();
  document.getElementById('drawerNewChat').onclick = async () => {
    const { ok, data } = await apiSend('/api/chat/conversations', 'POST', {});
    if (ok) {
      state.chatConversationId = data.conversation.id;
      state.chatMessages = [];
      state.chatModel = null;
      state.chatDrawer = false;
      chatView();
      loadModels();
    }
  };
  const search = document.getElementById('drawerSearch');
  if (search) search.addEventListener('input', () => {
    state.drawerQuery = search.value;
    clearTimeout(state._drawerSearchT);
    state._drawerSearchT = setTimeout(() => { chatView(); const s2 = document.getElementById('drawerSearch'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } }, 220);
  });
  ov.querySelectorAll('[data-dcat]').forEach((b) => b.addEventListener('click', () => { state.chatDrawer = false; openToolsCatalog(b.dataset.dcat); }));
  document.getElementById('drawerTools').onclick = () => { state.chatDrawer = false; openToolsCatalog(); };
  document.getElementById('drawerProjects').onclick = () => { state.chatDrawer = false; studioView(); };
  document.getElementById('drawerFiles').onclick = () => { openFilesSheet(); };
  const dp = document.getElementById('drawerPrompts');
  if (dp) dp.onclick = () => { state.chatDrawer = false; chatView(); setTimeout(() => openPromptsSheet(), 60); };
  const dat = document.getElementById('drawerArchivedToggle');
  if (dat) dat.onclick = () => { state.drawerShowArchived = !state.drawerShowArchived; openChatDrawer(); };
  ov.querySelectorAll('[data-conv]').forEach((row) => row.addEventListener('click', (e) => {
    if (e.target.closest('[data-cact]')) return;
    switchToConversation(Number(row.dataset.conv), state.drawerConvs || []);
  }));
  ov.querySelectorAll('[data-cact]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const cid = Number(b.dataset.cid);
    const act = b.dataset.cact;
    if (act === 'archive') {
      const { ok } = await apiSend(`/api/chat/conversations/${cid}/archive`, 'PUT', { archived: b.dataset.carch !== '1' });
      if (ok) openChatDrawer();
    }
    else if (act === 'rename') openRenameSheet(cid, b.dataset.ctitle || '');
    else if (act === 'pin') {
      const { ok } = await apiSend(`/api/chat/conversations/${cid}/pin`, 'PUT', { pinned: b.dataset.cpin !== '1' });
      if (ok) openChatDrawer();
    } else if (act === 'del') {
      openConfirm({
        title: t('removeBtn'), text: t('deleteChatConfirm'), okLabel: t('removeBtn'),
        onOk: async () => {
          const { ok } = await apiSend('/api/chat/conversations/' + cid, 'DELETE');
          if (ok) {
            if (cid === state.chatConversationId) { state.chatDrawer = false; openOnnoChat(); }
            else openChatDrawer();
          }
        },
      });
    }
  }));
}

/* Smart routing: as the user types, suggest the matching tool (§8).
 * Rule-based (registry keywords, EN + BN) — a suggestion chip only;
 * sending normally is always possible. */
function matchToolForText(text) {
  const s = ' ' + String(text || '').toLowerCase() + ' ';
  if (s.trim().length < 4) return null;
  for (const tool of window.ONNO_TOOLS || []) {
    if (!tool.kw) continue;
    for (const kw of tool.kw) {
      if (s.includes(kw.toLowerCase())) return tool;
    }
  }
  return null;
}

/* Keyboard awareness: when the on-screen keyboard opens, the
 * visualViewport shrinks — hide the bottom nav so it never floats
 * over the keyboard and the composer stays reachable. */
if (window.visualViewport) {
  let kbBase = window.visualViewport.height;
  window.visualViewport.addEventListener('resize', () => {
    const h = window.visualViewport.height;
    if (h > kbBase) kbBase = h;
    document.body.classList.toggle('kb-open', kbBase - h > 140);
  });
}

/* ----- global quick search ----- */
const searchOverlay = document.getElementById('searchOverlay');
let searchData = null;
function closeSearch() { searchOverlay.hidden = true; }
document.getElementById('searchClose').addEventListener('click', closeSearch);
searchOverlay.addEventListener('click', (e) => { if (e.target === searchOverlay) closeSearch(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeSearch(); closeSheet(); closeConfirm(); closeChatMenu(); }
});
async function loadSearchData() {
  const [agentsR, mR, bR, tplR] = await Promise.all([
    fetch('/api/agents').then((r) => r.json()).catch(() => ({ agents: [] })),
    fetch('/api/products?section=market').then((r) => r.json()).catch(() => ({ products: [] })),
    fetch('/api/products?section=books').then((r) => r.json()).catch(() => ({ products: [] })),
    fetch('/api/agent-templates').then((r) => r.json()).catch(() => ({ templates: [] })),
  ]);
  searchData = {
    agents: agentsR.agents || [],
    templates: tplR.templates || [],
    products: [...(mR.products || []).map((p) => ({ ...p, section: 'market' })), ...(bR.products || []).map((p) => ({ ...p, section: 'books' }))],
  };
}
/* Search matching: plain substring first; otherwise a query token
 * still matches when it shares a ≥4-letter prefix with a word in the
 * text — "writer" must find "Writing Assistant" / "write" (live
 * audit 2026-12-03: substring-only matching missed it). */
function searchHit(hay, q) {
  const h = (hay || '').toLowerCase();
  if (!q || h.includes(q)) return true;
  const words = h.split(/[^a-z0-9\u0980-\u09FF]+/).filter(Boolean);
  return q.split(/\s+/).filter(Boolean).every((tok) => {
    if (h.includes(tok)) return true;
    return words.some((w) => { let i = 0; while (i < w.length && i < tok.length && w[i] === tok[i]) i++; return i >= 4; });
  });
}
function renderSearch(qRaw) {
  const box = document.getElementById('searchResults');
  const q = (qRaw || '').trim().toLowerCase();
  const secs = navSections().filter((sec) => !q || searchHit(sec.title + ' ' + secL(sec).tagline, q));
  const agents = searchData ? searchData.agents.filter((a) => !q || searchHit(a.name + ' ' + a.category + ' ' + (a.description || ''), q)) : [];
  const templates = searchData ? (searchData.templates || []).filter((tp) => !q || searchHit((tp.name || '') + ' ' + (tp.nameBn || '') + ' ' + tp.category + ' ' + (tp.description || '') + ' ' + (tp.descriptionBn || ''), q)) : [];
  const products = searchData ? searchData.products.filter((p) => !q || searchHit(p.title + ' ' + (p.description || '') + ' ' + p.category, q)) : [];
  if (q && !secs.length && !agents.length && !templates.length && !products.length) { box.innerHTML = emptyState(t('gSearchTitle'), t('gSearchEmpty')); return; }
  const group = (label, rows) => rows.length ? `<div class="section-title" style="margin:14px 2px 9px"><h2 style="font-size:14px">${esc(label)}</h2></div>${rows.join('')}` : '';
  box.innerHTML =
    group(t('exploreTitle'), secs.map((sec) => `<button class="row-card" data-sr-section="${sec.id}"><span class="tile ${TILE[sec.id]}">${ICONS[sec.id]}</span><span><h3>${esc(sec.title)}</h3><p>${esc(secL(sec).tagline)}</p></span><span class="chev">›</span></button>`)) +
    group(state.config.sections.find((x) => x.id === 'agents').title, agents.slice(0, 8).map((a) => `<button class="row-card" data-sr-agent="${a.id}"><span class="agent-icon" style="width:45px;height:45px;font-size:22px;border-radius:14px">${esc(a.icon)}</span><span><h3>${esc(a.name)}</h3><p>${esc(a.category)}</p></span><span class="chev">›</span></button>`)) +
    group(t('templatesTitle'), templates.slice(0, 8).map((tp) => `<button class="row-card" data-sr-template="${esc(tp.id)}"><span class="agent-icon" style="width:45px;height:45px;font-size:22px;border-radius:14px">${esc(tp.icon)}</span><span><h3>${esc(LANG === 'bn' && tp.nameBn ? tp.nameBn : tp.name)}</h3><p>${esc(tp.category)}</p></span><span class="chev">›</span></button>`)) +
    group(t('productsWord'), products.slice(0, 8).map((p) => `<button class="row-card" data-sr-product="${p.id}" data-sr-psec="${p.section}" data-sr-ptitle="${esc(p.title)}"><span class="tile ${TILE[p.section]}">${ICONS[p.section]}</span><span><h3>${esc(p.title)}</h3><p>${esc(p.category)}</p></span><span class="chev">›</span></button>`));
}
document.getElementById('searchQuick').addEventListener('click', async () => {
  haptic('select');
  if (!state.config) return;
  document.getElementById('searchTitle').textContent = t('gSearchTitle');
  document.getElementById('searchClose').textContent = t('cancelBtn');
  const input = document.getElementById('gq');
  input.placeholder = t('gSearchPlaceholder');
  input.value = '';
  searchOverlay.hidden = false;
  renderSearch('');
  if (!searchData) { loadSearchData().then(() => renderSearch(input.value)); }
  setTimeout(() => input.focus(), 60);
});
let searchDebounce = 0;
document.getElementById('gq').addEventListener('input', (e) => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => renderSearch(e.target.value), 110);
});
/* The ONE section-routing table: global search results and the
 * bot's section deep links (?section=<id>) both land through here,
 * so a section can never open at Home by mistake. */
function routeToSection(id) {
  if (id === 'market' || id === 'books') openShop(id);
  else if (id === 'agents') openAgents();
  else if (id === 'chat') openOnnoChat();
  else if (id === 'flow') { state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home'; flowView(); }
  else if (id === 'academy') { state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home'; academyView(); }
  else if (id === 'studio') { state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home'; studioView(); }
  else openSection(id);
}
document.getElementById('searchResults').addEventListener('click', (e) => {
  const secBtn = e.target.closest('[data-sr-section]');
  const agBtn = e.target.closest('[data-sr-agent]');
  const tplBtn = e.target.closest('[data-sr-template]');
  const prBtn = e.target.closest('[data-sr-product]');
  if (secBtn) {
    const id = secBtn.dataset.srSection; closeSearch(); haptic();
    routeToSection(id);
  } else if (agBtn) {
    closeSearch(); haptic(); agentDetail(Number(agBtn.dataset.srAgent));
  } else if (tplBtn) {
    // A template result opens the agent builder pre-filled — exactly
    // what tapping the template card in the Agents view does.
    const tp = (searchData && searchData.templates || []).find((x) => x.id === tplBtn.dataset.srTemplate);
    closeSearch(); haptic();
    if (tp) builderView(null, { name: LANG === 'bn' && tp.nameBn ? tp.nameBn : tp.name, icon: tp.icon, category: tp.category, description: LANG === 'bn' && tp.descriptionBn ? tp.descriptionBn : tp.description, systemPrompt: tp.systemPrompt, templateId: tp.id, tiers: tp.tiers, tools: [] });
  } else if (prBtn) {
    closeSearch(); haptic();
    state.shopQuery = prBtn.dataset.srPtitle; state.shopCategory = 'All';
    openShop(prBtn.dataset.srPsec);
  }
});

/* ---------- boot ---------- */
/* Deep link to ONE tool: the bot's 🧰 AI Tools "Open in the app"
 * button sends /app?tool=<id> (a bare /app landed on Home and the
 * user had to hunt for the tool again — owner report 2026-12-03);
 * t.me startapp links can send start_param "tool_<id>" instead.
 * Parsed once here, then consumed after the auth gates let the user
 * in (end of init, or verifyView success after first registration),
 * so the route survives the registration gate. One-shot: the flag
 * clears on first use and never re-fires on later Home visits. */
let pendingDeepTool = null;
try {
  const q = new URLSearchParams(location.search).get('tool');
  const sp = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || '';
  pendingDeepTool = q || (sp.startsWith('tool_') ? sp.slice(5) : null) || sessionStorage.getItem('onno-deep-tool');
  if (pendingDeepTool) sessionStorage.setItem('onno-deep-tool', pendingDeepTool);
} catch (e) { /* deep link is best-effort; a plain open still works */ }
function openDeepToolIfAny() {
  if (!pendingDeepTool) return;
  const id = pendingDeepTool;
  pendingDeepTool = null;
  try { sessionStorage.removeItem('onno-deep-tool'); } catch (e) {}
  if (findTool(id)) openToolSheet(id);
}
/* Deep link to ONE section: the bot's section buttons (Onno Agents,
 * Onno Flow, Onno Market, Onno Books, Onno Academy) send
 * /app?section=<id> — a bare /app landed on Home and the user had to
 * hunt for the section (owner report 2026-12-03, same family as the
 * tool deep-link fix). Same one-shot, gate-surviving pattern. */
const DEEP_SECTIONS = ['agents', 'flow', 'studio', 'market', 'books', 'academy', 'chat'];
let pendingDeepSection = null;
try {
  const q = new URLSearchParams(location.search).get('section');
  const sp = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || '';
  const cand = q || (sp.startsWith('section_') ? sp.slice(8) : null) || sessionStorage.getItem('onno-deep-section');
  if (cand && DEEP_SECTIONS.includes(cand)) { pendingDeepSection = cand; sessionStorage.setItem('onno-deep-section', cand); }
} catch (e) { /* deep link is best-effort; a plain open still works */ }
function openDeepSectionIfAny() {
  if (!pendingDeepSection) return;
  const id = pendingDeepSection;
  pendingDeepSection = null;
  try { sessionStorage.removeItem('onno-deep-section'); } catch (e) {}
  routeToSection(id);
}
async function init() {
  loadingView();
  try {
    const cfgRes = await fetch('/api/config');
    if (!cfgRes.ok) throw new Error('Config failed');
    state.config = await cfgRes.json();
    if (!localStorage.getItem('onno-lang')) {
      const lc = tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.language_code;
      const detected = lc && String(lc).toLowerCase().startsWith('bn') ? 'bn' : 'en';
      if (detected !== LANG) { LANG = detected; localStorage.setItem('onno-lang', detected); applyLang(); }
    }
    if (tg && tg.initData) {
      try {
        const r = await fetch('/api/auth/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: tg.initData, startParam: (tg.initDataUnsafe && tg.initDataUnsafe.start_param) || '' }) });
        if (r.ok) { const d = await r.json(); state.user = d.user; state.isOwner = !!d.isOwner; state.account = d.account || null; state.avatarUrl = d.avatarUrl || null; }
      } catch { /* account view shows the open-from-Telegram state */ }
    }
    if (!state.user && state.sessionToken) {
      try {
        const r = await fetch('/api/auth/session', { headers: { Authorization: 'Bearer ' + state.sessionToken } });
        if (r.ok) { const d = await r.json(); state.account = d.account; state.user = d.user; state.isOwner = !!d.isOwner; state.avatarUrl = d.avatarUrl || null; }
        else { localStorage.removeItem('onno-session'); state.sessionToken = null; }
      } catch { /* stay guest */ }
    }
    if (state.user) syncToolPrefs(); // account-synced favorites + recents
    // First-entry gate: a verified Telegram user without an Onno AI account
    // creates one first; an unverified account finishes email verification.
    if (state.user && !state.account) return registerView();
    if (state.user && state.account && !state.account.emailVerified) return verifyView(state.account.email);
    syncToolStatuses();
    navigate('home');
    openDeepSectionIfAny();
    openDeepToolIfAny();
  } catch { errorView(); }
}
applyTheme();
applyLang();
if (tg) { try { tg.ready(); tg.expand(); } catch {} }
/* ONE Telegram BackButton handler for the whole app — it funnels
 * into the view stack (navBack). Views never register their own
 * anymore; visibility is driven by stack depth (stackSyncBackBtn). */
if (tg && tg.BackButton) { try { tg.BackButton.onClick(() => { haptic('select'); navBack(); }); } catch (e) {} }
init();
