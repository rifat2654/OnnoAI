import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.ALLOW_DEV_AUTH = 'true';
process.env.ADMIN_SECRET = ['test', 'admin', 'secret'].join('-');
process.env.UPLOADS_DIR = '/tmp/onno-test-uploads-certpage';

let app: any;
let code = '';

beforeAll(async () => {
  const dbMod = await import('../db.js');
  const db = dbMod.openDb(':memory:');
  const eco = await import('../ecosystem.js');
  db.prepare("INSERT INTO users (telegram_id, username, first_name, role) VALUES (990001, NULL, 'Test Student', 'customer')").run();
  const user = db.prepare('SELECT id FROM users WHERE telegram_id = 990001').get() as { id: number };
  const course = eco.createCourse(db, { title: 'Cert Page Course', description: 'd', priceTaka: null });
  const lesson = eco.addLesson(db, course.id, { title: 'L1', content: 'x' });
  eco.markLessonDone(db, user.id, lesson.id);
  const cert = eco.issueCertificate(db, user.id, course.id);
  code = cert!.code;
  const mod = await import('../app.js');
  app = mod.createApp(db);
});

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
});
