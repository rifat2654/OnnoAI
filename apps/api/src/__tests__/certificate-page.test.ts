import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-certpage';

let app: any;
let code = '';
let courseId = 0;
let lessonId = 0;
let testDb: any;

beforeAll(async () => {
  const dbMod = await import('../db.js');
  const db = dbMod.openDb(':memory:');
  testDb = db;
  const eco = await import('../ecosystem.js');
  db.prepare("INSERT INTO users (telegram_id, username, first_name, last_name, role) VALUES (990001, NULL, 'Test', 'Student', 'customer')").run();
  const user = db.prepare('SELECT id FROM users WHERE telegram_id = 990001').get() as { id: number };
  const course = eco.createCourse(db, { title: 'Cert Page Course', description: 'd', priceTaka: null });
  db.prepare("UPDATE courses SET status = 'published' WHERE id = ?").run(course.id);
  const lesson = eco.addLesson(db, course.id, { title: 'L1', content: 'x' });
  eco.markLessonDone(db, user.id, lesson.id);
  const cert = eco.issueCertificate(db, user.id, course.id);
  code = cert!.code;
  courseId = course.id;
  lessonId = lesson.id;
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

async function registerAndLogin(tid: number) {
  const email = `certbtn${tid}@example.com`;
  const reg = await request(app).post('/api/auth/register').send({ devUser: { id: tid, username: 'u' + tid, first_name: 'U' + tid }, email, password: 'password-123' });
  expect(reg.status).toBe(201);
  const ver = await request(app).post('/api/auth/verify-email').send({ email, code: reg.body.devCode });
  expect(ver.status).toBe(200);
  const login = await request(app).post('/api/auth/login').send({ email, password: 'password-123' });
  expect(login.status).toBe(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

describe('printable certificate page (/certificates/:code)', () => {
  it('renders the real record with branding and print setup', async () => {
    const r = await request(app).get(`/certificates/${code}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.text).toContain('Test Student');
    expect(r.text).toContain('Cert Page Course');
    expect(r.text).toContain(code);
    expect(r.text).toContain('Certificate of Completion');
    expect(r.text).toContain('window.print()');
    expect(r.text).toContain('@page { size: A4 landscape; margin: 0; }');
    expect(r.text).toContain(`/api/certificates/${code}`);
    // Design upgrade: gold seal, Onno Academy signature line, QR of the
    // verification URL. The student name is the FULL profile name
    // (first + last joined — the seed stores them separately on purpose).
    expect(r.text).toContain('seal-star');
    expect(r.text).toContain('Issued by Onno Academy');
    expect(r.text).toContain('<svg');
    expect(r.text).toContain('Scan to verify');
    expect(r.text).toContain('height: 209mm');
  });

  it('mobile fit: the sheet is wrapped in a scaler that shrinks it to the screen width; print resets the transform', async () => {
    const r = await request(app).get(`/certificates/${code}`);
    expect(r.status).toBe(200);
    // Scaler markup + fit script (owner screenshot 2026-12-08: on a phone
    // the fixed A4-size sheet squeezed its footer out of the frame).
    expect(r.text).toContain('id="certScaler"');
    expect(r.text).toContain('id="certSheet"');
    expect(r.text).toContain("sheet.style.transform = 'scale(' + s + ')'");
    expect(r.text).toContain('transform-origin: top left');
    // The sheet must NOT be width-capped by the viewport anymore (that cap
    // was the squeeze); scaling does the fitting now.
    expect(r.text).not.toContain('width: 297mm; max-width: 100%');
    // Print must ignore the on-screen scale entirely.
    expect(r.text).toContain('transform: none !important');
  });

  it('unknown code → clean 404 page, no data leak', async () => {
    const r = await request(app).get('/certificates/ONNO-0000000000');
    expect(r.status).toBe(404);
    expect(r.text).toContain('Certificate not found');
    expect(r.text).not.toContain('Test Student');
    expect(r.text).not.toContain('at Object');
  });

  it('the JSON verification endpoint is unchanged', async () => {
    const r = await request(app).get(`/api/certificates/${code}`);
    expect(r.status).toBe(200);
    expect(r.body.certificate.student).toBe('Test Student');
    expect(r.body.certificate.course).toBe('Cert Page Course');
  });

  it('course detail carries the certificate ONLY for a student who earned it', async () => {
    const auth = await registerAndLogin(990002);
    // Not enrolled, nothing earned: no certificate field.
    let detail = await request(app).get(`/api/courses/${courseId}`).set(auth);
    expect(detail.status).toBe(200);
    expect(detail.body.certificate).toBeUndefined();
    // Enrolled but not finished: still no certificate.
    const enr = await request(app).post(`/api/courses/${courseId}/enroll`).set(auth).send({});
    expect(enr.status).toBe(200);
    detail = await request(app).get(`/api/courses/${courseId}`).set(auth);
    expect(detail.body.certificate).toBeUndefined();
    // Finish the only lesson: the completion response issues the cert…
    const done = await request(app).post(`/api/courses/${courseId}/lessons/${lessonId}/done`).set(auth).send({});
    expect(done.status).toBe(200);
    expect(done.body.certificate?.code).toMatch(/^ONNO-/);
    // …and the detail now carries it permanently for this student.
    detail = await request(app).get(`/api/courses/${courseId}`).set(auth);
    expect(detail.body.certificate?.code).toBe(done.body.certificate.code);
    // Guests never see a certificate field.
    const guest = await request(app).get(`/api/courses/${courseId}`);
    expect(guest.body.certificate).toBeUndefined();
  });

  it('the Mini App renders the permanent certificate button from that field', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');
    expect(appJs).toContain('r.data.certificate ? `<a class="btn" href="/certificates/');
    expect(appJs).toContain("${t('certView')}");
  });

  it('a legacy 100% student without a certificate row gets it issued on view', async () => {
    const auth = await registerAndLogin(990003);
    const enr = await request(app).post(`/api/courses/${courseId}/enroll`).set(auth).send({});
    expect(enr.status).toBe(200);
    // Simulate the pre-certificate era: progress complete in the DB, no row.
    const row = testDb.prepare('SELECT id FROM users WHERE telegram_id = 990003').get() as { id: number };
    const uid = row.id;
    testDb.prepare('INSERT OR IGNORE INTO lesson_progress (user_id, lesson_id) VALUES (?, ?)').run(uid, lessonId);
    const before = testDb.prepare('SELECT COUNT(*) AS c FROM certificates WHERE user_id = ? AND course_id = ?').get(uid, courseId) as { c: number };
    expect(before.c).toBe(0);
    const detail = await request(app).get(`/api/courses/${courseId}`).set(auth);
    expect(detail.body.certificate?.code).toMatch(/^ONNO-/);
    const after = testDb.prepare('SELECT COUNT(*) AS c FROM certificates WHERE user_id = ? AND course_id = ?').get(uid, courseId) as { c: number };
    expect(after.c).toBe(1);
  });

  it('non-earners get the locked motivational card (progress-aware) in the same spot', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');
    expect(appJs).toContain("t('certLockedProgress', { n: r.data.progress.total - r.data.progress.done })");
    expect(appJs).toContain("t('certLockedStart')");
    expect(appJs).toContain('border:1px dashed var(--border)');
  });

  it('certificate page is English-only: the English course title wins, no Bengali script renders', async () => {
    // Give the seeded course a Bengali stored title + an English title,
    // like the real Academy course.
    testDb.prepare('UPDATE courses SET title = ?, title_en = ? WHERE id = ?')
      .run('Onno AI – AI অটোমেশন: বিগিনার টু প্রো', 'Onno AI – AI Automation: Beginner to Pro', courseId);
    const page = await request(app).get(`/certificates/${code}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain('Onno AI – AI Automation: Beginner to Pro');
    expect(/[\u0980-\u09FF]/.test(page.text)).toBe(false);
    // The verification JSON keeps the stored title as the record and adds
    // the display title the certificate prints.
    const json = await request(app).get(`/api/certificates/${code}`);
    expect(json.body.certificate.course).toContain('অটোমেশন');
    expect(json.body.certificate.courseTitle).toBe('Onno AI – AI Automation: Beginner to Pro');
  });
});
