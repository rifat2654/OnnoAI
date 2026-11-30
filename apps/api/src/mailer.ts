import nodemailer from 'nodemailer';
import { config } from './config.js';

export function mailerConfigured(): boolean {
  const s = config.smtp;
  return !!((s.host && s.user && s.pass && s.from) || (config.brevoApiKey && config.brevoSenderEmail));
}

/** Brevo HTTPS transport (port 443 — works on Railway plans where SMTP is blocked). */
async function sendViaBrevo(to: string, subject: string, text: string): Promise<boolean> {
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': config.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: config.mailFromName, email: config.brevoSenderEmail },
        to: [{ email: to }], subject, textContent: text,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 201) return true;
    console.error(`[mailer] Brevo send FAILED (${res.status}) to ${to}: ${(await res.text()).slice(0, 200)}`);
    return false;
  } catch (e) {
    console.error(`[mailer] Brevo send FAILED to ${to}: ${errText(e)}`);
    return false;
  }
}

/**
 * Pluggable mailer — the ONLY place email sending lives.
 * Transports: SMTP (when SMTP_* env vars are set later, with the owner's chosen
 * sender/service) — otherwise the no-op/log transport below: the send is logged
 * (recipient + subject only, NEVER the code/body) and reported as not sent, so
 * verification/recovery flows run end-to-end without any provider configured.
 */
function buildTransport(port: number) {
  const s = config.smtp;
  return nodemailer.createTransport({
    host: s.host, port, secure: port === 465, requireTLS: port === 587,
    // Fail FAST (10-15s), never hang for minutes — blocked ports must surface quickly.
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    // Gmail shows App Passwords in spaced groups ("xxxx xxxx xxxx xxxx") — spaces are
    // display-only, so strip ALL whitespace or Gmail rejects the login with 535.
    auth: { user: s.user.trim(), pass: s.pass.replace(/\s+/g, '') },
  });
}

function errText(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string };
  return [err.responseCode, err.code, err.message].filter(Boolean).join(' ').slice(0, 300);
}

/** Boot-time check: logs the REAL error (never credentials) so failures are diagnosable from server logs. */
export async function verifySmtp(): Promise<void> {
  if (!mailerConfigured()) { console.log('[mailer] not configured — verification/reset emails are OFF'); return; }
  if (config.brevoApiKey) {
    try {
      const res = await fetch('https://api.brevo.com/v3/account', {
        headers: { 'api-key': config.brevoApiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      console.log(res.ok
        ? `[mailer] Brevo HTTPS transport OK (sender ${config.brevoSenderEmail})`
        : `[mailer] Brevo check FAILED (${res.status}) — API key invalid or sender not verified`);
    } catch (e) { console.error(`[mailer] Brevo check FAILED: ${errText(e)}`); }
  }
  if (config.smtp.user && config.smtp.pass) {
    try {
      await buildTransport(config.smtp.port).verify();
      console.log(`[mailer] SMTP connection OK (${config.smtp.host}:${config.smtp.port}, user ${config.smtp.user})`);
    } catch (e) {
      console.error(`[mailer] SMTP verify FAILED on port ${config.smtp.port}: ${errText(e)}`);
    }
  }
}

export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  if (!mailerConfigured()) {
    console.log(`[mailer:noop] email sending not configured — skipped send to ${to} (${subject})`);
    return false;
  }
  // Brevo HTTPS first when its key exists: on Railway Trial/Hobby every SMTP port
  // is blocked, so trying SMTP first would only waste ~20s in timeouts per email.
  if (config.brevoApiKey && config.brevoSenderEmail) {
    if (await sendViaBrevo(to, subject, text)) return true;
    console.error('[mailer] Brevo failed — falling back to SMTP');
  }
  const s = config.smtp;
  if (!(s.user && s.pass)) return false;
  const from = `"${config.mailFromName}" <${s.from}>`;
  // Try the configured port first; if the connection/auth fails, try the other
  // standard Gmail port once (465 SSL ⇄ 587 STARTTLS) before giving up.
  const ports = [s.port, s.port === 465 ? 587 : 465];
  for (const port of ports) {
    try {
      await buildTransport(port).sendMail({ from, to, subject, text });
      if (port !== s.port) console.log(`[mailer] sent via fallback port ${port} to ${to}`);
      return true;
    } catch (e) {
      console.error(`[mailer] send FAILED via ${s.host}:${port} to ${to}: ${errText(e)}`);
    }
  }
  return false;
}

export function codeEmail(kind: 'verify' | 'reset', code: string): { subject: string; text: string } {
  const head = 'ONNO AI — Your AI Ecosystem\n----------------------------------------\n\n';
  const foot = '\n\n----------------------------------------\nONNO AI • Agents • Flow • Studio • Market • Books • Academy\nThis is an automatic email — please do not reply.';
  return kind === 'verify'
    ? { subject: 'Your ONNO AI verification code', text: `${head}Welcome to ONNO AI! 🎉\n\nYour email verification code is:\n\n    ${code}\n\nEnter it in the ONNO AI app to verify your account. The code expires in 15 minutes.\n\nIf you did not create an ONNO AI account, you can safely ignore this email.${foot}` }
    : { subject: 'Your ONNO AI password reset code', text: `${head}You asked to reset your ONNO AI password.\n\nYour password reset code is:\n\n    ${code}\n\nEnter it in the ONNO AI app within 15 minutes.\n\nIf you did not ask for this, ignore this email — your password will not change.${foot}` };
}
