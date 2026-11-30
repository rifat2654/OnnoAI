import { describe, it, expect, beforeAll } from 'vitest';

// Brevo key present (fake) + sender set → mailer must report configured, and a
// send attempt must fail GRACEFULLY (false), never throw. No real email is sent:
// the fake key makes Brevo reject the request.
process.env.BREVO_API_KEY = 'xkeysib-fake-test-key';
process.env.SMTP_USER = 'sender@gmail.com';
delete process.env.SMTP_PASS;

let mailer: any;
beforeAll(async () => { mailer = await import('../mailer.js'); });

describe('Mailer (Brevo HTTPS transport)', () => {
  it('reports configured when a Brevo key + sender exist (no SMTP password needed)', () => {
    expect(mailer.mailerConfigured()).toBe(true);
  });
  it('a failed send returns false instead of throwing', async () => {
    const mail = mailer.codeEmail('verify', '123456');
    expect(mail.subject).toContain('ONNO AI');
    expect(mail.text).toContain('123456');
    await expect(mailer.sendMail('someone@gmail.com', mail.subject, mail.text)).resolves.toBe(false);
  }, 30000);
});
