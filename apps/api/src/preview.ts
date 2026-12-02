import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.js';
import { getProjectFiles } from './studioPro.js';

/**
 * Studio Phase 2 — SERVED draft preview.
 *
 * The old preview rendered only index.html into a srcdoc iframe, so a
 * multi-file project's styles.css / app.js / sub-pages never loaded and
 * the preview lied about the result. The draft preview now serves the
 * project's CURRENT files over HTTP (same resolver idea as /hosted/),
 * scoped to the owner by a short-lived signed token: an iframe cannot
 * send auth headers, so the token travels in the URL — it binds
 * user + project, lives 10 minutes, and is HMAC-signed with a key
 * derived from BOT_TOKEN (which never leaves the server).
 *
 * HTML responses get a small console bridge injected (preview ONLY —
 * published /hosted/ pages are never touched) so the workspace Console
 * shows the previewed page's real console output and errors.
 */

const TTL_MS = 10 * 60 * 1000;

function previewKey(): Buffer {
  return createHash('sha256').update('onno-preview-v1:' + (process.env.BOT_TOKEN ?? '')).digest();
}

export function mintPreviewToken(userId: number, projectId: number): { token: string; expiresInSec: number } {
  const exp = Date.now() + TTL_MS;
  const payload = `${userId}.${projectId}.${exp}`;
  const sig = createHmac('sha256', previewKey()).update(payload).digest();
  return { token: Buffer.from(payload, 'utf8').toString('base64url') + '.' + sig.toString('base64url'), expiresInSec: TTL_MS / 1000 };
}

/** Returns the bound user id when the token is valid FOR THIS PROJECT. */
export function verifyPreviewToken(token: string, projectId: number): number | null {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 2) return null;
  let payload: string;
  let given: Buffer;
  try {
    payload = Buffer.from(parts[0], 'base64url').toString('utf8');
    given = Buffer.from(parts[1], 'base64url');
  } catch { return null; }
  const expected = createHmac('sha256', previewKey()).update(payload).digest();
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const [uidStr, pidStr, expStr] = payload.split('.');
  const userId = Number(uidStr);
  const exp = Number(expStr);
  if (!Number.isInteger(userId) || userId <= 0 || Number(pidStr) !== projectId || !exp || Date.now() > exp) return null;
  return userId;
}

/** Resolve a file of the project's CURRENT draft (owner-scoped). */
export function resolvePreviewFile(db: Db, userId: number, projectId: number, relPath: string): { content: string; path: string } | null {
  let rel = String(relPath ?? '').replace(/^\/+/, '');
  try { rel = decodeURIComponent(rel); } catch { return null; }
  if (rel.split('/').some((seg) => seg === '..' || seg === '.')) return null; // stored paths are flat-normalized; traversal is never legitimate
  const files = getProjectFiles(db, userId, projectId);
  if (!files) return null;
  const wanted = rel === '' ? 'index.html' : rel.endsWith('/') ? rel + 'index.html' : rel;
  const exact = files.find((f) => f.path === wanted);
  if (exact) return { content: exact.content, path: exact.path };
  const index = files.find((f) => f.path === 'index.html');
  return index ? { content: index.content, path: 'index.html' } : null;
}

/** The preview console bridge: forwards the framed page's console calls
 * and uncaught errors to the parent window. Injected into preview HTML
 * only; kept tiny and dependency-free on purpose. */
export const CONSOLE_BRIDGE = `<script>(function(){function send(level,text){try{parent.postMessage({__onnoConsole:1,level:level,text:String(text).slice(0,500)},'*')}catch(e){}}
var c=window.console||{};['log','info','warn','error'].forEach(function(m){var orig=(c[m]||function(){}).bind(c);c[m]=function(){try{send(m,Array.prototype.map.call(arguments,function(a){try{return typeof a==='object'?JSON.stringify(a):String(a)}catch(e){return String(a)}}).join(' '))}catch(e){}return orig.apply(null,arguments)}});
window.addEventListener('error',function(e){send('error',(e.message||'Error')+(e.filename?' @ '+e.filename+':'+e.lineno:''))});
window.addEventListener('unhandledrejection',function(e){send('error','Unhandled promise rejection: '+String((e.reason&&e.reason.message)||e.reason))});
/* Phase 5 — Visual Select: the parent workspace can switch selection on;
 * hovering outlines elements and a click reports a DESCRIPTOR (tag, id,
 * classes, text, ancestor path, outerHTML snippet) back to the parent.
 * The mapping from a clicked element to source code is heuristic — the
 * AI locates the element in the project files from this descriptor. */
var selMode=false,lastHl=null;
function describeEl(el){var path=[];var n=el;for(var i=0;i<4&&n&&n.tagName;i++){var s=n.tagName.toLowerCase();if(n.id)s+='#'+n.id;else if(typeof n.className==='string'&&n.className.trim())s+='.'+n.className.trim().split(/\\s+/).slice(0,2).join('.');path.unshift(s);n=n.parentElement}return{tag:el.tagName?el.tagName.toLowerCase():'',id:el.id||'',classes:typeof el.className==='string'?el.className:'',text:(el.textContent||'').trim().replace(/\\s+/g,' ').slice(0,120),path:path.join(' > '),html:(el.outerHTML||'').slice(0,400)}}
window.addEventListener('message',function(e){if(e.data&&typeof e.data.__onnoSelectMode!=='undefined'){selMode=!!e.data.__onnoSelectMode;if(!selMode&&lastHl){lastHl.style.outline='';lastHl=null}if(document.body)document.body.style.cursor=selMode?'crosshair':''}});
document.addEventListener('mouseover',function(e){if(!selMode)return;if(lastHl&&lastHl!==e.target)lastHl.style.outline='';lastHl=e.target;try{lastHl.style.outline='2px solid #7c6cff'}catch(err){}},true);
document.addEventListener('click',function(e){if(!selMode)return;e.preventDefault();e.stopPropagation();try{parent.postMessage({__onnoSelect:1,element:describeEl(e.target)},'*')}catch(err){}},true);
})();</script>`;

export function injectConsoleBridge(html: string): string {
  const head = /<head[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + CONSOLE_BRIDGE + html.slice(head.index + head[0].length);
  const htmlTag = /<html[^>]*>/i.exec(html);
  if (htmlTag) return html.slice(0, htmlTag.index + htmlTag[0].length) + CONSOLE_BRIDGE + html.slice(htmlTag.index + htmlTag[0].length);
  return CONSOLE_BRIDGE + html;
}
