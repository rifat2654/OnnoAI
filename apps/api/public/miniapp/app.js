'use strict';
/* Onno AI Mini App — real functional SPA. Data comes from /api/config and
   verified Telegram auth (/api/auth/telegram). No fake stats or balances. */

const tg = (window.Telegram && window.Telegram.WebApp) || null;
const $app = document.getElementById('app');

const ICONS = {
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
const TILE = { agents: 't-agents', flow: 't-flow', studio: 't-studio', market: 't-market', books: 't-books', academy: 't-academy' };

const settings = Object.assign(
  { theme: 'auto', haptics: true, reduceMotion: false },
  JSON.parse(localStorage.getItem('onno-settings') || '{}')
);
function saveSettings() { localStorage.setItem('onno-settings', JSON.stringify(settings)); }

const state = { config: null, user: null, isOwner: false, account: null, avatarUrl: null, sessionToken: localStorage.getItem('onno-session') || null, view: 'home', detail: null, prevView: 'home', query: '', shopSection: 'market', shopQuery: '', shopCategory: 'All', products: null };

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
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
  document.getElementById('themeQuick').innerHTML = t === 'dark' ? ICONS.sun : ICONS.moon;
  document.body.classList.toggle('reduce-motion', !!settings.reduceMotion);
  if (tg) { try { tg.setHeaderColor(t === 'dark' ? '#0b1026' : '#e2e8fb'); tg.setBackgroundColor(t === 'dark' ? '#070a18' : '#eef1fc'); } catch {} }
}

/* ---------- states ---------- */
function loadingView() {
  $app.innerHTML = `<div class="skel" style="height:104px;border-radius:24px"></div>
    <div class="skel" style="height:22px;width:45%;margin:24px 0 12px"></div>
    <div class="grid">${'<div class="skel" style="height:158px"></div>'.repeat(4)}</div>`;
}
function errorView(msg) {
  $app.innerHTML = `<div class="state"><div class="big">${ICONS.empty}</div>
    <h3>Something went wrong</h3><p>${esc(msg || 'Could not load Onno AI. Check your connection and try again.')}</p>
    <button class="btn" id="retryBtn">Try again</button></div>`;
  document.getElementById('retryBtn').onclick = () => { haptic(); init(); };
}
function emptyState(title, text) {
  return `<div class="state"><div class="big">${ICONS.empty}</div><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
}

/* ---------- shared pieces ---------- */
function displayName() {
  if (state.user) return state.user.first_name || 'friend';
  const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  return (u && u.first_name) || 'friend';
}
function avatarHtml(cls) {
  if (state.avatarUrl) return `<img class="avatar ${cls || ''}" src="${esc(state.avatarUrl)}" alt="">`;
  const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (u && u.photo_url) return `<img class="avatar ${cls || ''}" src="${esc(u.photo_url)}" alt="">`;
  const initials = (displayName().trim()[0] || 'O').toUpperCase();
  return `<div class="avatar avatar-fallback ${cls || ''}" aria-hidden="true">${esc(initials)}</div>`;
}
function cardHtml(s) {
  return `<button class="card" data-section="${s.id}" aria-label="${esc(s.title)} — coming soon">
    <span class="tile ${TILE[s.id]}">${ICONS[s.id]}</span>
    <h3>${esc(s.title)}</h3><p>${esc(s.tagline)}</p>
    <span class="badge">COMING SOON</span></button>`;
}
function bindCards(root) {
  root.querySelectorAll('[data-section]').forEach((el) => el.addEventListener('click', () => {
    haptic();
    const id = el.dataset.section;
    if (id === 'market' || id === 'books') openShop(id); else openSection(id);
  }));
}
function priceText(p) {
  if (p.isFree) return '<span style="color:#34d399;font-weight:800">FREE</span>';
  return (p.discountPriceTaka != null ? `<span style="text-decoration:line-through;color:var(--muted);font-weight:400;margin-right:6px">৳${p.priceTaka}</span>` : '') + `<span style="font-weight:800">৳${p.effectivePriceTaka}</span>`;
}
async function openShop(section) {
  state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home';
  state.shopSection = section; state.view = 'shop'; state.products = null;
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('is-active'));
  if (tg && tg.BackButton) { tg.BackButton.show(); tg.BackButton.onClick(() => navigate(state.prevView)); }
  $app.innerHTML = `<div class="skel" style="height:46px;margin-bottom:12px"></div><div class="grid">${'<div class="skel" style="height:210px"></div>'.repeat(4)}</div>`;
  window.scrollTo({ top: 0 });
  try {
    const r = await fetch(`/api/products?section=${section}`);
    if (!r.ok) throw new Error();
    state.products = (await r.json()).products;
  } catch { state.products = []; $app.innerHTML = ''; errorView('Could not load products.'); return; }
  shopView();
}
function shopView() {
  const section = state.shopSection;
  const meta = state.config.sections.find((s) => s.id === section);
  const cats = ['All', ...(state.config.productCategories[section] || [])];
  const q = state.shopQuery.trim().toLowerCase();
  const items = (state.products || []).filter((p) =>
    (state.shopCategory === 'All' || p.category === state.shopCategory) &&
    (!q || (p.title + ' ' + p.description).toLowerCase().includes(q)));
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>${esc(meta.title)}</h2><span>${items.length} product${items.length === 1 ? '' : 's'}</span></div>
    <label class="search">${ICONS.search}<input id="sq" type="search" placeholder="Search products…" value="${esc(state.shopQuery)}" aria-label="Search products"></label>
    <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px">${cats.map((c) => `<button data-cat="${esc(c)}" class="chip" style="cursor:pointer;${state.shopCategory === c ? 'background:var(--grad);color:#fff;border-color:transparent' : ''}">${esc(c)}</button>`).join('')}</div>
    ${items.length ? `<div class="grid">${items.map((p) => `
      <button class="card" data-product="${p.id}" style="padding:0;overflow:hidden;text-align:left">
        ${p.hasCover ? `<img src="${esc(p.coverUrl)}" alt="" style="width:100%;height:110px;object-fit:cover;display:block">` : `<span class="tile ${TILE[section]}" style="width:100%;height:110px;border-radius:0;margin:0">${ICONS[section]}</span>`}
        <span style="display:block;padding:12px 13px 13px"><h3>${esc(p.title)}</h3>
        <p style="min-height:30px">${esc(p.category)} • ${esc(p.description.slice(0, 60))}${p.description.length > 60 ? '…' : ''}</p>
        <span style="display:block;margin-top:8px">${priceText(p)}</span></span></button>`).join('')}</div>`
      : emptyState(section === 'books' ? 'No books yet' : 'No products yet', 'The Owner has not published anything here yet. New items will appear here as soon as they are published.')}
  `;
  const input = document.getElementById('sq');
  input.addEventListener('input', () => { state.shopQuery = input.value; const pos = input.selectionStart; shopView(); const n = document.getElementById('sq'); n.focus(); n.setSelectionRange(pos, pos); });
  $app.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { state.shopCategory = b.dataset.cat; haptic('select'); shopView(); }));
  $app.querySelectorAll('[data-product]').forEach((el) => el.addEventListener('click', () => { haptic(); productView(Number(el.dataset.product)); }));
}
async function productView(id) {
  let p = (state.products || []).find((x) => x.id === id);
  if (!p) { try { const r = await fetch(`/api/products/${id}`); if (r.ok) p = (await r.json()).product; } catch {} }
  if (!p) return errorView('Product not found.');
  state.prevShop = true;
  if (tg && tg.BackButton) { tg.BackButton.show(); tg.BackButton.onClick(() => { state.view = 'shop'; shopView(); }); }
  const buyArea = p.isFree
    ? (p.hasFile
      ? `<a class="btn" style="display:block;text-align:center;text-decoration:none" href="/api/products/${p.id}/download">⬇ Download Free</a>`
      : `<p style="text-align:center;color:var(--muted);font-size:13px;margin-top:14px">This free product's file will be available here once the Owner adds it.</p>`)
    : `<button class="btn" id="buyBtn" style="width:100%">Buy Now — ৳${p.effectivePriceTaka}</button>
       <p style="text-align:center;color:var(--muted);font-size:12.5px;margin-top:10px">Payments are not open yet — buying will start here as soon as the Owner launches sales.</p>`;
  $app.innerHTML = `
    ${p.hasCover ? `<img src="${esc(p.coverUrl)}" alt="" style="width:100%;height:210px;object-fit:cover;border-radius:20px;border:1px solid var(--border)">` : ''}
    <div class="detail-hero" style="padding-top:16px"><span class="badge">${esc(p.category).toUpperCase()}</span>
      <h1 style="margin-top:8px">${esc(p.title)}</h1>
      <p>${esc(p.description || '')}</p>
      <p style="font-size:19px;margin-top:12px">${priceText(p)}</p></div>
    ${buyArea}
    <button class="btn" id="backShop" style="width:100%;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border);margin-top:12px">Back to ${state.shopSection === 'books' ? 'Books' : 'Market'}</button>`;
  const bb = document.getElementById('backShop'); if (bb) bb.onclick = () => { haptic(); state.view = 'shop'; shopView(); };
  const buy = document.getElementById('buyBtn');
  if (buy) buy.onclick = () => { haptic(); const msg = 'Payments are not open yet. The Owner will announce when buying starts.'; if (tg && tg.showAlert) tg.showAlert(msg); else alert(msg); };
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
  if (!state.user) {
    authShell(`<h1>Create your account</h1><p class="sub">Accounts are created inside Telegram, so your Onno AI account stays linked to your verified Telegram identity.</p>
      <p class="form-msg err">Please open Onno AI from the Telegram bot first, then tap “Open ONNO AI App”.</p>
      <button class="btn" style="width:100%" onclick="location.reload()">Reload</button>`);
    return;
  }
  authShell(`
    <h1>Welcome to Onno AI ✨</h1>
    <p class="sub">Create your account to finish setting up. It will be linked to your Telegram — ${esc(displayName())}.</p>
    ${note ? `<p class="form-msg err">${esc(note)}</p>` : ''}
    <div class="field"><label for="rEmail">Gmail / Email</label><input id="rEmail" type="email" autocomplete="email" placeholder="you@gmail.com"></div>
    <div class="field"><label for="rPw">Password (min 8 characters)</label><input id="rPw" type="password" autocomplete="new-password" placeholder="••••••••"></div>
    <div class="field"><label for="rPw2">Confirm password</label><input id="rPw2" type="password" autocomplete="new-password" placeholder="••••••••"></div>
    <p class="form-msg" id="rMsg"></p>
    <button class="btn" id="rBtn" style="width:100%">Create account</button>
    <div class="link-row"><span style="color:var(--muted)">Already registered?</span><button class="link-btn" id="goLogin">Log in</button></div>`);
  document.getElementById('goLogin').onclick = () => loginView();
  document.getElementById('rBtn').onclick = async () => {
    const email = document.getElementById('rEmail').value.trim();
    const pw = document.getElementById('rPw').value, pw2 = document.getElementById('rPw2').value;
    const msg = document.getElementById('rMsg');
    if (pw !== pw2) return formMsg(msg, 'Passwords do not match.');
    const { ok, data } = await apiPost('/api/auth/register', { initData: tg ? tg.initData : '', email, password: pw });
    if (!ok) return formMsg(msg, data.error || 'Registration failed.');
    state.account = data.account;
    verifyView(email, data.emailSent
      ? (data.resent ? '✅ Welcome back! We emailed you a fresh 6-digit verification code.' : '✅ Account created! We emailed you a 6-digit verification code.')
      : '✅ Account created! ' + SETUP_NOTICE);
  };
}
const SETUP_NOTICE = 'The owner is still setting up email delivery, so codes cannot be emailed yet — please try again later or contact the owner.';
function verifyView(email, note) {
  state.view = 'verify';
  // No explicit note (e.g. returning unverified user): only warn when email is truly off.
  if (note === undefined) note = state.config && !state.config.emailConfigured ? SETUP_NOTICE : '';
  authShell(`
    <h1>Verify your email 📩</h1>
    <p class="sub">Enter the 6-digit code sent to <b>${esc(email)}</b>. It expires in 15 minutes.</p>
    ${note ? `<p class="form-msg ok">${esc(note)}</p>` : ''}
    <div class="field"><label for="vCode">Verification code</label><input id="vCode" class="code-input" inputmode="numeric" maxlength="6" placeholder="••••••"></div>
    <p class="form-msg" id="vMsg"></p>
    <button class="btn" id="vBtn" style="width:100%">Verify & enter Onno AI</button>
    <div class="link-row"><button class="link-btn" id="vBack">← Back</button><button class="link-btn" id="vResend">Resend code</button></div>`);
  document.getElementById('vBack').onclick = () => registerView();
  document.getElementById('vResend').onclick = async () => {
    const msg = document.getElementById('vMsg');
    formMsg(msg, 'Sending a fresh code…');
    const { ok, data } = await apiPost('/api/auth/resend', { initData: tg ? tg.initData : '' });
    if (!ok) return formMsg(msg, data.error || 'Could not resend the code.');
    formMsg(msg, data.emailSent
      ? '✅ A fresh code was sent — check your inbox (and Spam folder).'
      : (data.emailServiceConfigured ? '⚠️ Email is set up, but sending failed just now. Please try again in a minute — if it keeps failing, tell the owner.' : SETUP_NOTICE), data.emailSent);
  };
  document.getElementById('vBtn').onclick = async () => {
    const msg = document.getElementById('vMsg');
    const { ok, data } = await apiPost('/api/auth/verify-email', { email, code: document.getElementById('vCode').value });
    if (!ok) return formMsg(msg, data.error || 'Verification failed.');
    state.account = data.account;
    haptic(); navigate('home');
  };
}
function loginView(note) {
  state.view = 'login';
  authShell(`
    <h1>Welcome back 👋</h1>
    <p class="sub">Log in with your Onno AI email and password.</p>
    ${note ? `<p class="form-msg err">${esc(note)}</p>` : ''}
    <div class="field"><label for="lEmail">Email</label><input id="lEmail" type="email" autocomplete="email" placeholder="you@gmail.com"></div>
    <div class="field"><label for="lPw">Password</label><input id="lPw" type="password" autocomplete="current-password" placeholder="••••••••"></div>
    <p class="form-msg" id="lMsg"></p>
    <button class="btn" id="lBtn" style="width:100%">Log in</button>
    <div class="link-row"><button class="link-btn" id="goForgot">Forgot password?</button><button class="link-btn" id="goRegister">Create account</button></div>`);
  document.getElementById('goRegister').onclick = () => registerView();
  document.getElementById('goForgot').onclick = () => forgotView();
  document.getElementById('lBtn').onclick = async () => {
    const email = document.getElementById('lEmail').value.trim();
    const msg = document.getElementById('lMsg');
    const { ok, status, data } = await apiPost('/api/auth/login', { email, password: document.getElementById('lPw').value });
    if (!ok) {
      if (data.needsVerification) return verifyView(email, 'Your email is not verified yet — enter the code we sent you.');
      return formMsg(msg, data.error || 'Login failed.');
    }
    if (state.user && data.telegramId && data.telegramId !== state.user.telegram_id)
      return formMsg(msg, 'This email belongs to a different Telegram account. Open Onno AI from that Telegram account.');
    state.sessionToken = data.token; localStorage.setItem('onno-session', data.token);
    state.account = data.account;
    haptic(); navigate('account');
  };
}
function forgotView() {
  state.view = 'forgot';
  authShell(`
    <h1>Reset password 🔑</h1>
    <p class="sub">Enter your registered email — we will send a 6-digit reset code.</p>
    <div class="field"><label for="fEmail">Email</label><input id="fEmail" type="email" autocomplete="email" placeholder="you@gmail.com"></div>
    <p class="form-msg" id="fMsg"></p>
    <button class="btn" id="fBtn" style="width:100%">Send reset code</button>
    <div class="link-row"><button class="link-btn" id="fBack">← Back to login</button><span></span></div>`);
  document.getElementById('fBack').onclick = () => loginView();
  document.getElementById('fBtn').onclick = async () => {
    const email = document.getElementById('fEmail').value.trim();
    const msg = document.getElementById('fMsg');
    const { ok, data } = await apiPost('/api/auth/forgot', { email });
    if (!ok) return formMsg(msg, 'Something went wrong. Try again.');
    resetView(email, data.emailSent ? '✅ Reset code sent — check your email.' : 'If this email is registered, a code will be sent once email delivery is on. (The owner is still setting up email delivery.)');
  };
}
function resetView(email, note) {
  state.view = 'reset';
  authShell(`
    <h1>Set a new password</h1>
    <p class="sub">${esc(note || '')}</p>
    <div class="field"><label for="xCode">Reset code</label><input id="xCode" class="code-input" inputmode="numeric" maxlength="6" placeholder="••••••"></div>
    <div class="field"><label for="xPw">New password (min 8 characters)</label><input id="xPw" type="password" autocomplete="new-password" placeholder="••••••••"></div>
    <p class="form-msg" id="xMsg"></p>
    <button class="btn" id="xBtn" style="width:100%">Save new password</button>`);
  document.getElementById('xBtn').onclick = async () => {
    const msg = document.getElementById('xMsg');
    const { ok, data } = await apiPost('/api/auth/reset', { email, code: document.getElementById('xCode').value, newPassword: document.getElementById('xPw').value });
    if (!ok) return formMsg(msg, data.error || 'Reset failed.');
    loginView(); formMsg(document.getElementById('lMsg'), '✅ Password changed — please log in.', true);
  };
}

/* ---------- views ---------- */
function homeView() {
  const secs = state.config.sections;
  const roleChip = state.user
    ? `<span class="chip"><span class="dot"></span>${state.isOwner ? 'Owner account' : 'Registered member'}</span>`
    : `<span class="chip"><span class="dot"></span>Onno AI member</span>`;
  $app.innerHTML = `
    <section class="hero"><div class="profile">${avatarHtml()}
      <div><h1>Welcome, ${esc(displayName())} 👋</h1>
      <p class="sub">Your all-in-one AI platform — agents, automation, studio, market, books & academy.</p>
      ${roleChip}</div></div></section>
    <div class="section-title"><h2>Explore Onno AI</h2><span>${secs.length} sections</span></div>
    <div class="grid">${secs.map(cardHtml).join('')}</div>
    <div class="section-title"><h2>Need anything?</h2></div>
    <div class="quick">
      <button data-goto="help">${ICONS.help} Help & FAQ</button>
      <button data-goto="about">${ICONS.info} About Onno AI</button>
    </div>`;
  bindCards($app);
  bindGoto($app);
}
function exploreView() {
  const q = state.query.trim().toLowerCase();
  const secs = state.config.sections.filter((s) => !q || (s.title + ' ' + s.tagline + ' ' + s.description).toLowerCase().includes(q));
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>Explore</h2><span>${secs.length} of ${state.config.sections.length}</span></div>
    <label class="search">${ICONS.search}<input id="q" type="search" placeholder="Search sections…" value="${esc(state.query)}" aria-label="Search sections"></label>
    ${secs.length ? secs.map((s) => `<button class="row-card" data-section="${s.id}">
        <span class="tile ${TILE[s.id]}">${ICONS[s.id]}</span>
        <span><h3>${esc(s.title)}</h3><p>${esc(s.description)}</p></span>
        <span class="badge" style="margin:0 0 0 auto">SOON</span></button>`).join('')
      : emptyState('No sections found', 'Nothing matches your search yet. Try a different word.')}
  `;
  const input = document.getElementById('q');
  input.addEventListener('input', () => { state.query = input.value; const pos = input.selectionStart; exploreView(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(pos, pos); });
  bindCards($app);
}
async function apiGet(path) {
  const headers = {};
  if (tg) headers['x-init-data'] = tg.initData;
  if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
  const r = await fetch(path, { headers });
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}
async function apiSend(path, method, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
  const r = await fetch(path, { method, headers, body: JSON.stringify({ initData: tg ? tg.initData : '', ...(body || {}) }) });
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}

function accountView() {
  state.view = 'account';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.nav === 'account'));
  if (!state.user && !state.sessionToken) {
    $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>My Account</h2></div>` +
      emptyState('Open from Telegram', 'Your account appears when you open Onno AI from the Telegram bot, so we can verify it is really you.') +
      `<button class="btn" id="toLogin" style="width:100%">Log in with email</button>`;
    document.getElementById('toLogin').onclick = () => loginView();
    return;
  }
  $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>My Account</h2></div>
    <div class="skel" style="height:110px;margin-bottom:12px"></div><div class="skel" style="height:170px"></div>`;
  (async () => {
    const { ok, data } = await apiGet('/api/me/summary');
    if (state.view !== 'account') return;
    if (!ok) { $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>My Account</h2></div>` + emptyState('Could not load your account', 'Please check your connection and try again.') + `<button class="btn" id="accRetry" style="width:100%">Retry</button>`; document.getElementById('accRetry').onclick = accountView; return; }
    renderAccount(data);
  })();
}

function renderAccount(s) {
  state.avatarUrl = s.profile.avatarUrl || null;
  const p = s.profile, acc = s.account, st = s.settings;
  const verifiedBadge = acc ? (acc.emailVerified ? ' <span class="badge" style="color:#34d399;border-color:rgba(52,211,153,.5);background:rgba(52,211,153,.08)">✓ VERIFIED</span>' : ' <span class="badge">NOT VERIFIED</span>') : '';
  const purchases = s.purchases.length ? s.purchases.map((o) => `
      <div class="item"><span class="k">${esc(o.productTitle)}<br><small>${esc(String(o.createdAt).slice(0, 10))} • ${o.status === 'paid' ? 'Paid ✅' : esc(o.status)}</small></span>
      <span class="v">৳${o.amountTaka}${o.downloadAvailable ? `<br><a class="link-btn" href="/api/products/${o.productId}/download" style="font-size:13px">⬇ Download</a>` : ''}</span></div>`).join('')
    : `<div class="item"><span class="k">No purchases yet</span><span class="v">—</span></div>
       <div class="item"><span class="k" style="font-weight:400">Your orders, payment status and secure downloads will appear here after your first purchase.</span><span class="v"></span></div>`;
  const sessionRows = acc ? (s.sessions.list.length ? s.sessions.list.map((x) => `
      <div class="item"><span class="k">Web login</span><span class="v" style="font-weight:500;font-size:12.5px">Signed in ${esc(String(x.createdAt).slice(0, 10))}<br>Expires ${esc(String(x.expiresAt).slice(0, 10))}</span></div>`).join('')
    : `<div class="item"><span class="k">Web login sessions</span><span class="v">None</span></div>`) : '';
  $app.innerHTML = `
    <section class="hero"><div class="profile">${avatarHtml()}
      <div><h1>${esc(p.name)}</h1>
      <p class="sub">${p.username ? '@' + esc(p.username) : 'Onno AI member'}${acc ? '<br>' + esc(acc.email) : ''}</p>
      <span class="chip"><span class="dot"></span>${esc(p.role)} • Member since ${esc(p.memberSince)}</span></div></div></section>

    <div class="section-title"><h2>Membership & Premium</h2></div>
    <div class="list">
      <div class="item"><span class="k">Current plan</span><span class="v">${esc(s.membership.tier)}${s.membership.tier === 'Premium' ? ' ⭐' : ''}</span></div>
      <div class="item"><span class="k">Status</span><span class="v">${esc(s.membership.status)}</span></div>
      <div class="item"><span class="k">Plan expires</span><span class="v">${s.membership.expiresAt ? esc(String(s.membership.expiresAt).slice(0, 10)) : 'Never (Free plan)'}</span></div>
      <div class="item"><span class="k">Free plan includes</span><span class="v" style="font-weight:500">All sections, purchases & downloads</span></div>
      <div class="item"><span class="k">Premium</span><span class="v" style="font-weight:500">${s.membership.tier === 'Premium' ? 'Active ⭐' : (s.referral.campaignEnabled ? `Earn it: ${s.referral.required} verified referrals = ${s.referral.premiumDays} days Premium` : 'Referral rewards are not active yet')}</span></div>
    </div>

    <div class="section-title"><h2>Refer & Earn Premium</h2><span>${s.referral.campaignEnabled ? 'Campaign LIVE' : 'Not active yet'}</span></div>
    <div class="form-card" style="margin-top:0;max-width:none">
      <p class="sub" style="text-align:left;margin-top:0">${s.referral.campaignEnabled
        ? `Invite friends with your link. When ${s.referral.required} of them join AND verify their email, you get ${s.referral.premiumDays} days of Premium — automatically.`
        : 'Referral rewards are not active yet. Your link already works and sign-ups are tracked — rewards will count when the owner switches the campaign on.'}</p>
      <div class="field"><label>Your referral link</label><input id="refLink" readonly value="${esc(s.referral.link)}"></div>
      <button class="btn" id="refCopy" style="width:100%;margin-top:10px">Copy my referral link</button>
      <p class="form-msg" id="refMsg"></p>
      <div style="margin-top:8px">
        <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted)"><span>Progress to next reward</span><span>${s.referral.progressInCycle} / ${s.referral.required}</span></div>
        <div style="height:9px;border-radius:99px;background:var(--surface2);border:1px solid var(--border);margin-top:6px;overflow:hidden"><div style="height:100%;width:${Math.round((s.referral.progressInCycle / Math.max(1, s.referral.required)) * 100)}%;background:var(--grad);border-radius:99px"></div></div>
      </div>
      <div class="list" style="margin-top:14px;box-shadow:none">
        <div class="item"><span class="k">Verified referrals</span><span class="v">${s.referral.verifiedCount}</span></div>
        <div class="item"><span class="k">Joined, not verified yet</span><span class="v">${s.referral.pendingCount}</span></div>
      </div>
      <div class="section-title" style="margin:16px 0 8px"><h2 style="font-size:14.5px">Reward history</h2></div>
      ${s.referral.grants.length ? s.referral.grants.map((g) => `<div class="list" style="box-shadow:none;margin-bottom:8px"><div class="item"><span class="k">Premium — ${g.days} days</span><span class="v" style="font-weight:500">${g.active ? 'Active until ' + esc(String(g.expiresAt).slice(0, 10)) : 'Expired ' + esc(String(g.expiresAt).slice(0, 10))}</span></div></div>`).join('') : '<p class="sub" style="text-align:left">No rewards yet — they will appear here when you earn them.</p>'}
    </div>

    <div class="section-title"><h2>My Purchases</h2><span>${s.purchases.length} order${s.purchases.length === 1 ? '' : 's'}</span></div>
    <div class="list">${purchases}</div>

    <div class="section-title"><h2>Account settings</h2></div>
    <div class="form-card" style="margin-top:0;max-width:none">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:6px">
        ${avatarHtml()}
        <div>
          <button class="btn" id="photoBtn" style="padding:9px 16px">📷 Change Photo</button>
          ${p.hasCustomAvatar ? '<button class="link-btn" id="photoRemove" style="display:block;margin-top:7px;color:#ff8fa3">Remove photo</button>' : ''}
          <input type="file" id="photoInput" accept="image/jpeg,image/png,image/webp" style="display:none">
        </div>
      </div>
      <p class="form-msg" id="photoMsg"></p>
      <div class="field" style="margin-top:0"><label for="pFirst">First name</label><input id="pFirst" value="${esc(p.firstName)}"></div>
      <div class="field"><label for="pLast">Last name</label><input id="pLast" value="${esc(p.lastName)}"></div>
      <p class="form-msg" id="pMsg"></p>
      <button class="btn" id="pSave" style="width:100%">Save profile</button>
      <div class="field"><label>Email address</label><input value="${acc ? esc(acc.email) : 'Not linked yet'}" disabled></div>
      <p class="sub" style="text-align:left;margin:8px 0 0">Email status: ${acc ? (acc.emailVerified ? 'Verified ✅' : 'Not verified') + verifiedBadge : 'Create an account below to link an email.'}</p>
      ${acc && !acc.emailVerified ? '<button class="btn" id="resendBtn" style="width:100%;margin-top:10px">Resend verification code</button><p class="form-msg" id="rMsg"></p>' : ''}
      ${acc ? '<p class="sub" style="text-align:left;margin:8px 0 0">To change your email address, contact Support below — for your security, email changes are reviewed manually.</p>' : ''}
    </div>
    ${acc ? `
    <div class="form-card" style="margin-top:14px;max-width:none">
      <div class="field" style="margin-top:0"><label for="cCur">Current password</label><input id="cCur" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="cNew">New password (min 8 characters)</label><input id="cNew" type="password" autocomplete="new-password"></div>
      <p class="form-msg" id="cMsg"></p>
      <button class="btn" id="cSave" style="width:100%">Change password</button>
    </div>` : `<button class="btn" id="toRegister" style="width:100%;margin-top:16px">Create your Onno AI account</button>`}

    <div class="section-title"><h2>Preferences</h2></div>
    <div class="list">
      <div class="switch-row"><span>Theme<small>Saved to your account</small></span>
        <span class="seg" style="border:0;background:none;padding:0" id="themeSeg">
          ${['auto', 'dark', 'light'].map((m) => `<button data-theme-mode="${m}" aria-pressed="${settings.theme === m}" style="padding:7px 10px">${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}
        </span></div>
      <div class="switch-row"><span>Product updates<small>News about launches & offers</small></span>
        <button class="switch" id="notifSwitch" role="switch" aria-checked="${st.notifications}" aria-label="Product update notifications"></button></div>
      <div class="switch-row"><span>Language<small id="langNote">${st.language === 'bn' ? 'বাংলা selected — Bengali interface is coming soon; the app currently shows English.' : 'Interface language'}</small></span>
        <span class="seg" style="border:0;background:none;padding:0" id="langSeg">
          <button data-lang="en" aria-pressed="${st.language === 'en'}" style="padding:7px 10px">English</button>
          <button data-lang="bn" aria-pressed="${st.language === 'bn'}" style="padding:7px 10px">বাংলা</button>
        </span></div>
    </div>

    <div class="section-title"><h2>Security & Privacy</h2></div>
    <div class="list">
      <div class="item"><span class="k">Telegram identity</span><span class="v">${esc(p.name)}${p.username ? ' (@' + esc(p.username) + ')' : ''}<br><small style="color:var(--muted)">ID ${p.telegramId} • Connected ✅</small></span></div>
      ${sessionRows}
    </div>
    ${acc ? '<button class="btn" id="logoutAllBtn" style="width:100%;margin-top:12px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">Log out all web sessions</button><p class="form-msg" id="sMsg"></p>' : ''}
    <div class="list" style="margin-top:14px">
      ${s.deletionRequest
        ? `<div class="item"><span class="k">Account deletion</span><span class="v" style="font-weight:500">Requested ${esc(String(s.deletionRequest.createdAt).slice(0, 10))} — pending owner review</span></div>`
        : `<div class="item"><span class="k">Delete my account</span><span class="v"><button class="link-btn" id="delReqBtn" style="color:#ff8fa3">Request deletion</button></span></div>`}
    </div>
    <p class="form-msg" id="dMsg"></p>

    <div class="section-title"><h2>Support</h2></div>
    <div class="quick" style="margin-top:0">
      <button data-goto="help">${ICONS.help} Help Center</button>
      <button id="contactBtn">${ICONS.info} Contact Support</button>
    </div>
    <div class="form-card" style="margin-top:14px;max-width:none">
      <div class="field" style="margin-top:0"><label for="repText">Report a Problem</label><input id="repText" placeholder="Describe the problem in a few words…"></div>
      <p class="form-msg" id="repMsg"></p>
      <button class="btn" id="repBtn" style="width:100%">Send report</button>
    </div>
    <button class="btn" id="logoutBtn" style="width:100%;margin-top:22px;background:var(--surface2);color:var(--text);box-shadow:none;border:1px solid var(--border)">Log out</button>`;
  bindGoto($app);

  const saveSettingsMsg = async (body) => { await apiSend('/api/me/settings', 'PUT', body); };
  const refCopy = document.getElementById('refCopy');
  if (refCopy) refCopy.onclick = async () => {
    const msg = document.getElementById('refMsg');
    const link = document.getElementById('refLink').value;
    try { await navigator.clipboard.writeText(link); formMsg(msg, '✅ Referral link copied — share it anywhere!', true); }
    catch { document.getElementById('refLink').select(); formMsg(msg, 'Link selected — copy it now.', true); }
    haptic('success');
  };
  const photoInput = document.getElementById('photoInput');
  document.getElementById('photoBtn').onclick = () => photoInput.click();
  photoInput.onchange = async () => {
    const msg = document.getElementById('photoMsg');
    const file = photoInput.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return formMsg(msg, 'Photo too large — please choose one under 5MB.');
    const fd = new FormData();
    fd.append('avatar', file);
    if (tg) fd.append('initData', tg.initData);
    const headers = {};
    if (state.sessionToken) headers.Authorization = 'Bearer ' + state.sessionToken;
    formMsg(msg, 'Uploading…', true);
    try {
      const r = await fetch('/api/me/avatar', { method: 'POST', headers, body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return formMsg(msg, d.error || 'Upload failed.');
      state.avatarUrl = d.avatarUrl;
      formMsg(msg, '✅ Photo updated.', true); haptic('success');
      setTimeout(accountView, 700);
    } catch { formMsg(msg, 'Upload failed — check your connection and try again.'); }
  };
  const photoRemove = document.getElementById('photoRemove');
  if (photoRemove) photoRemove.onclick = async () => {
    const msg = document.getElementById('photoMsg');
    const { ok, data } = await apiSend('/api/me/avatar', 'DELETE', {});
    if (!ok) return formMsg(msg, data.error || 'Could not remove the photo.');
    state.avatarUrl = null;
    formMsg(msg, '✅ Photo removed — your Telegram photo shows again.', true);
    setTimeout(accountView, 700);
  };
  document.getElementById('pSave').onclick = async () => {
    const msg = document.getElementById('pMsg');
    const { ok, data } = await apiSend('/api/auth/profile', 'PUT', { firstName: document.getElementById('pFirst').value, lastName: document.getElementById('pLast').value });
    if (!ok) return formMsg(msg, data.error || 'Could not save.');
    if (data.user) state.user = data.user;
    formMsg(msg, '✅ Profile saved.', true); haptic('success');
  };
  const resendBtn = document.getElementById('resendBtn');
  if (resendBtn) resendBtn.onclick = async () => {
    const msg = document.getElementById('rMsg');
    const { ok, data } = await apiPost('/api/auth/resend', { initData: tg ? tg.initData : '' });
    formMsg(msg, ok ? (data.emailSent ? '✅ A fresh code was sent — check your inbox.' : 'Email sending failed just now — please try again shortly.') : (data.error || 'Could not resend.'), ok && data.emailSent);
    if (ok && data.emailSent) verifyView(acc.email, 'Enter the fresh code we just emailed you.');
  };
  const cSave = document.getElementById('cSave');
  if (cSave) cSave.onclick = async () => {
    const msg = document.getElementById('cMsg');
    const { ok, data } = await apiPost('/api/auth/change-password', { initData: tg ? tg.initData : '', currentPassword: document.getElementById('cCur').value, newPassword: document.getElementById('cNew').value });
    if (!ok) return formMsg(msg, data.error || 'Could not change password.');
    localStorage.removeItem('onno-session'); state.sessionToken = null;
    formMsg(msg, '✅ Password changed. Web sessions were signed out for your safety.', true); haptic('success');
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
  document.querySelectorAll('#langSeg [data-lang]').forEach((b) => b.onclick = async () => {
    document.querySelectorAll('#langSeg [data-lang]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    await saveSettingsMsg({ language: b.dataset.lang });
    document.getElementById('langNote').textContent = b.dataset.lang === 'bn' ? 'বাংলা selected — Bengali interface is coming soon; the app currently shows English.' : 'Interface language';
    haptic();
  });
  const logoutAllBtn = document.getElementById('logoutAllBtn');
  if (logoutAllBtn) logoutAllBtn.onclick = async () => {
    const msg = document.getElementById('sMsg');
    const { ok, data } = await apiSend('/api/me/logout-all', 'POST', {});
    if (!ok) return formMsg(msg, data.error || 'Could not log out sessions.');
    if (state.sessionToken) { localStorage.removeItem('onno-session'); state.sessionToken = null; }
    formMsg(msg, `✅ Signed out ${data.sessionsRemoved} web session(s).`, true);
    setTimeout(accountView, 900);
  };
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) logoutBtn.onclick = async () => {
    if (state.sessionToken) {
      await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + state.sessionToken } }).catch(() => {});
      localStorage.removeItem('onno-session'); state.sessionToken = null;
      state.account = null; state.user = null; state.avatarUrl = null;
      loginView('You have been logged out.');
    } else {
      // Telegram identity signs back in automatically on the next open (by
      // design) — this signs out of the app screens for this session.
      state.account = null; state.user = null; state.avatarUrl = null;
      loginView('You have been logged out. Reopen Onno AI from Telegram anytime — you will be signed in automatically.');
    }
    haptic();
  };
  const delBtn = document.getElementById('delReqBtn');
  if (delBtn) delBtn.onclick = async () => {
    const msg = document.getElementById('dMsg');
    if (delBtn.dataset.armed !== '1') { delBtn.dataset.armed = '1'; delBtn.textContent = 'Tap again to confirm'; formMsg(msg, 'This sends a deletion request to the owner for review. It does not delete anything instantly.'); return; }
    const { ok, data } = await apiSend('/api/me/delete-request', 'POST', {});
    if (!ok) return formMsg(msg, data.error || 'Could not send the request.');
    formMsg(msg, '✅ Deletion request sent. The owner will review it.', true);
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
    if (!ok) return formMsg(msg, data.error || 'Could not send the report.');
    document.getElementById('repText').value = '';
    formMsg(msg, '✅ Report sent. Thank you — the owner will review it.', true); haptic('success');
  };
}

function settingsView() {
  const t = settings.theme;
  const seg = (v, label) => `<button data-theme="${v}" aria-pressed="${t === v}">${label}</button>`;
  $app.innerHTML = `
    <div class="section-title" style="margin-top:6px"><h2>Settings</h2></div>
    <p style="color:var(--muted);font-size:13px;margin:0 2px 8px">Appearance</p>
    <div class="seg" role="group" aria-label="Theme">${seg('auto', 'Auto')}${seg('dark', 'Dark')}${seg('light', 'Light')}</div>
    <p style="color:var(--muted);font-size:13px;margin:18px 2px 8px">Experience</p>
    <div class="list">
      <div class="switch-row"><span>Haptic feedback<small>A gentle vibration on taps (Telegram only)</small></span>
        <button class="switch" id="swHaptics" role="switch" aria-checked="${settings.haptics}" aria-label="Haptic feedback"></button></div>
      <div class="switch-row"><span>Reduce animations<small>Calmer interface with minimal motion</small></span>
        <button class="switch" id="swMotion" role="switch" aria-checked="${settings.reduceMotion}" aria-label="Reduce animations"></button></div>
    </div>
    <p style="color:var(--muted);font-size:13px;margin:18px 2px 8px">Support</p>
    <div class="quick" style="margin-top:0">
      <button data-goto="help">${ICONS.help} Help & FAQ</button>
      <button data-goto="about">${ICONS.info} About Onno AI</button>
    </div>
    <p style="text-align:center;color:var(--muted);font-size:12px;margin-top:22px">Onno AI • Version ${esc(state.config.appVersion || '')} • Foundation</p>`;
  $app.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => { settings.theme = b.dataset.theme; saveSettings(); applyTheme(); settingsView(); haptic('select'); }));
  const bindSwitch = (id, key) => { const el = document.getElementById(id); el.addEventListener('click', () => { settings[key] = !settings[key]; saveSettings(); el.setAttribute('aria-checked', settings[key]); applyTheme(); haptic('select'); }); };
  bindSwitch('swHaptics', 'haptics'); bindSwitch('swMotion', 'reduceMotion');
  bindGoto($app);
}
function helpView() {
  const faq = [
    ['What is Onno AI?', 'Onno AI is an all-in-one AI platform inside Telegram: AI agents, automations, a content studio, a digital market, books and an academy — launching step by step.'],
    ['Why does everything say Coming Soon?', 'The foundation is live first so your account and the platform are ready. Each section will open one by one, and launches will be announced in the bot.'],
    ['How do I open the Mini App?', 'In the Onno AI bot, tap the “Open ONNO AI App” button in the menu, or the menu button beside the message box.'],
    ['Is my account free?', 'Yes. Registration is free, and this foundation has no payments or sales.'],
    ['How do I change the theme?', 'Go to Settings and choose Auto, Dark or Light. Auto follows your Telegram theme.'],
  ];
  $app.innerHTML = `<div class="section-title" style="margin-top:6px"><h2>Help & FAQ</h2></div>` +
    faq.map(([q, a]) => `<details class="faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');
}
function aboutView() {
  $app.innerHTML = `
    <div class="detail-hero"><span class="tile" style="background:var(--grad)">${ICONS.info}</span>
      <h1>About Onno AI</h1>
      <p>Onno AI is an all-in-one AI platform — agents, automation, content studio, digital market, books and academy — in one place, inside Telegram.</p></div>
    <div class="section-title"><h2>What is coming</h2></div>
    <ul class="feat">${state.config.sections.map((s) => `<li>${ICONS.check}<span><b>${esc(s.title)}</b> — ${esc(s.tagline)}</span></li>`).join('')}</ul>
    <p style="text-align:center;color:var(--muted);font-size:12px;margin-top:16px">Version ${esc(state.config.appVersion || '')} • Foundation release</p>`;
}
function detailView(id) {
  const s = state.config.sections.find((x) => x.id === id);
  if (!s) return navigate(state.prevView);
  $app.innerHTML = `
    <div class="detail-hero"><span class="tile ${TILE[s.id]}">${ICONS[s.id]}</span>
      <h1>${esc(s.title)}</h1><span class="badge">COMING SOON</span>
      <p>${esc(s.description)}</p></div>
    <div class="section-title"><h2>What it will include</h2></div>
    <ul class="feat">${s.features.map((f) => `<li>${ICONS.check}<span>${esc(f)}</span></li>`).join('')}</ul>
    <button class="btn" id="backBtn" style="width:100%">Back</button>`;
  document.getElementById('backBtn').onclick = () => { haptic(); navigate(state.prevView); };
}
function bindGoto(root) {
  root.querySelectorAll('[data-goto]').forEach((el) => el.addEventListener('click', () => { haptic(); state.prevView = state.view; navigate(el.dataset.goto); }));
}

/* ---------- navigation ---------- */
const VIEWS = { home: homeView, explore: exploreView, account: accountView, settings: settingsView, help: helpView, about: aboutView };
function navigate(view) {
  state.view = view; state.detail = null;
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.nav === view));
  if (tg && tg.BackButton) tg.BackButton.hide();
  (VIEWS[view] || homeView)();
  window.scrollTo({ top: 0 });
  $app.focus({ preventScroll: true });
}
function openSection(id) {
  state.prevView = ['home', 'explore'].includes(state.view) ? state.view : 'home';
  state.detail = id;
  detailView(id);
  if (tg && tg.BackButton) { tg.BackButton.show(); tg.BackButton.onClick(() => navigate(state.prevView)); }
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => { haptic('select'); navigate(b.dataset.nav); }));
document.getElementById('themeQuick').addEventListener('click', () => {
  settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark'; saveSettings(); applyTheme(); haptic('select');
  if (state.view === 'settings') settingsView();
});

/* ---------- boot ---------- */
async function init() {
  loadingView();
  try {
    const cfgRes = await fetch('/api/config');
    if (!cfgRes.ok) throw new Error('Config failed');
    state.config = await cfgRes.json();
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
    // First-entry gate: a verified Telegram user without an Onno AI account
    // creates one first; an unverified account finishes email verification.
    if (state.user && !state.account) return registerView();
    if (state.user && state.account && !state.account.emailVerified) return verifyView(state.account.email);
    navigate('home');
  } catch { errorView(); }
}
applyTheme();
if (tg) { try { tg.ready(); tg.expand(); } catch {} }
init();
