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
    await transport.sendMail({ from: s.from, to, subject, text });
    return true;
  } catch { return false; }
}

export function codeEmail(kind: 'verify' | 'reset', code: string): { subject: string; text: string } {
  return kind === 'verify'
    ? { subject: 'ONNO AI — verify your email', text: `Welcome to ONNO AI!\n\nYour email verification code is: ${code}\nIt expires in 15 minutes. If you did not create an ONNO AI account, ignore this email.` }
    : { subject: 'ONNO AI — password reset code', text: `You asked to reset your ONNO AI password.\n\nYour reset code is: ${code}\nIt expires in 15 minutes. If you did not ask for this, ignore this email — your password will not change.` };
}
