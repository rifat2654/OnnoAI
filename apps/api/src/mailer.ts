import nodemailer from 'nodemailer';
import { config } from './config.js';

export function mailerConfigured(): boolean {
  const s = config.smtp;
  return !!(s.host && s.user && s.pass && s.from);
}

/**
 * Pluggable mailer — the ONLY place email sending lives.
 * Transports: SMTP (when SMTP_* env vars are set later, with the owner's chosen
 * sender/service) — otherwise the no-op/log transport below: the send is logged
 * (recipient + subject only, NEVER the code/body) and reported as not sent, so
 * verification/recovery flows run end-to-end without any provider configured.
 */
export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  if (!mailerConfigured()) {
    console.log(`[mailer:noop] email sending not configured — skipped send to ${to} (${subject})`);
    return false;
  }
  try {
    const s = config.smtp;
    const transport = nodemailer.createTransport({
      host: s.host, port: s.port, secure: s.port === 465,
      auth: { user: s.user, pass: s.pass },
    });
    await transport.sendMail({ from: `"${config.mailFromName}" <${s.from}>`, to, subject, text });
    return true;
  } catch { return false; }
}

export function codeEmail(kind: 'verify' | 'reset', code: string): { subject: string; text: string } {
  const head = 'ONNO AI — Your AI Ecosystem\n----------------------------------------\n\n';
  const foot = '\n\n----------------------------------------\nONNO AI • Agents • Flow • Studio • Market • Books • Academy\nThis is an automatic email — please do not reply.';
  return kind === 'verify'
    ? { subject: 'Your ONNO AI verification code', text: `${head}Welcome to ONNO AI! 🎉\n\nYour email verification code is:\n\n    ${code}\n\nEnter it in the ONNO AI app to verify your account. The code expires in 15 minutes.\n\nIf you did not create an ONNO AI account, you can safely ignore this email.${foot}` }
    : { subject: 'Your ONNO AI password reset code', text: `${head}You asked to reset your ONNO AI password.\n\nYour password reset code is:\n\n    ${code}\n\nEnter it in the ONNO AI app within 15 minutes.\n\nIf you did not ask for this, ignore this email — your password will not change.${foot}` };
}
