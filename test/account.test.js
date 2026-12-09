import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, client, makeVideo, mockServer } from './helpers.js';

const outbox = [];
const mailer = { send: async (m) => { outbox.push(m); return { messageId: 'x' }; } };
let ctx, paypal;
const subs = {};

before(async () => {
  paypal = await mockServer((req) => {
    if (req.url === '/v1/oauth2/token') return { body: { access_token: 't', expires_in: 3600 } };
    const m = req.url.match(/^\/v1\/billing\/subscriptions\/(I-[A-Z0-9]+)(\/cancel)?$/);
    if (m && m[2]) { subs[m[1]].status = 'CANCELLED'; return { status: 204 }; }
    if (m) return { body: subs[m[1]] };
    return { status: 404 };
  });
  ctx = await startApp({ PAYPAL_CLIENT_ID: 'c', PAYPAL_CLIENT_SECRET: 's', PAYPAL_API_BASE: paypal.url,
    PAYPAL_PLAN_MONTHLY: 'P-M', PAYPAL_PLAN_YEARLY: 'P-Y' }, { mailer });
});
after(async () => { await ctx.close(); paypal.close(); });

// Confirma el correo con el enlace que llegó al buzón de prueba.
async function verify(c, email) {
  const m = [...outbox].reverse().find((x) => x.to === email && /verificar/.test(x.text));
  const token = m.text.match(/#\/verificar\/([\w-]+)/)[1];
  assert.equal((await c.post('/api/auth/verify', { token })).status, 200);
}

test('verificación de correo: sin confirmar no se puede subir; el enlace confirma la cuenta', async () => {
  const c = client(ctx.base);
  const reg = await c.register('nueva@example.com', 'clave-nueva-123');
  assert.equal(reg.body.user.emailVerified, false);
  const m = outbox.find((x) => x.to === 'nueva@example.com');
  assert.match(m.subject, /Confirma tu correo/);
  assert.match(m.html, /Confirmar correo/);

  const vid = await makeVideo(path.join(os.tmpdir(), 'vc-fixture-12s-noaudio.mp4'), { seconds: 12, audio: false, w: 640, h: 360 });
  const up = await c.upload(vid);
  assert.equal(up.status, 403);
  assert.equal(up.body.code, 'unverified');

  // Reenviar invalida el enlace anterior.
  const first = m.text.match(/#\/verificar\/([\w-]+)/)[1];
  assert.equal((await c.post('/api/auth/verify/resend')).status, 200);
  assert.equal((await c.post('/api/auth/verify', { token: first })).status, 400);
  assert.equal((await client(ctx.base).post('/api/auth/verify/resend')).status, 401);

  await verify(c, 'nueva@example.com');
  assert.equal((await c.get('/api/me')).body.user.emailVerified, true);
  assert.equal((await c.post('/api/auth/verify/resend')).body.already, true);
  assert.equal((await c.upload(vid)).status, 201);
  await ctx.queue.idle();

  // Enlace caducado.
  const c2 = client(ctx.base);
  await c2.register('tarde@example.com', 'clave-tarde-123');
  ctx.db.prepare('UPDATE verify_tokens SET expires_at=?').run(Date.now() - 1);
  const t = outbox.at(-1).text.match(/#\/verificar\/([\w-]+)/)[1];
  assert.equal((await c2.post('/api/auth/verify', { token: t })).status, 400);
});

test('el registro exige aceptar términos', async () => {
  const r = await client(ctx.base).post('/api/auth/register', { name: 'Sin', email: 'sin@example.com', password: 'clave-segura-123' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Términos/);
  const cfg = (await client(ctx.base).get('/api/config')).body;
  assert.equal(cfg.mail, true);
});

test('recuperar contraseña por correo', async () => {
  const c = client(ctx.base);
  await c.register('olvido@example.com', 'clave-vieja-123');
  const otra = client(ctx.base);
  await otra.post('/api/auth/login', { email: 'olvido@example.com', password: 'clave-vieja-123' });

  outbox.length = 0; // descarta el correo de verificación del registro
  // No revela si el correo existe.
  assert.equal((await client(ctx.base).post('/api/auth/forgot', { email: 'nadie@example.com' })).status, 200);
  assert.equal(outbox.length, 0);

  assert.equal((await client(ctx.base).post('/api/auth/forgot', { email: 'OLVIDO@example.com' })).status, 200);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].to, 'olvido@example.com');
  const token = outbox[0].text.match(/#\/restablecer\/([\w-]+)/)[1];
  assert.match(outbox[0].html, /Restablecer contraseña/);

  const anon = client(ctx.base);
  assert.equal((await anon.post('/api/auth/reset', { token: 'falso', password: 'nueva-clave-123' })).status, 400);
  assert.equal((await anon.post('/api/auth/reset', { token, password: 'corta' })).status, 400);
  const ok = await anon.post('/api/auth/reset', { token, password: 'nueva-clave-123' });
  assert.equal(ok.status, 200);
  assert.equal((await anon.get('/api/me')).status, 200);
  // El enlace es de un solo uso y cierra las demás sesiones.
  assert.equal((await client(ctx.base).post('/api/auth/reset', { token, password: 'otra-clave-123' })).status, 400);
  assert.equal((await otra.get('/api/me')).status, 401);
  assert.equal((await client(ctx.base).post('/api/auth/login', { email: 'olvido@example.com', password: 'clave-vieja-123' })).status, 401);
  assert.equal((await client(ctx.base).post('/api/auth/login', { email: 'olvido@example.com', password: 'nueva-clave-123' })).status, 200);

  // Enlace caducado.
  await client(ctx.base).post('/api/auth/forgot', { email: 'olvido@example.com' });
  const t2 = outbox.at(-1).text.match(/#\/restablecer\/([\w-]+)/)[1];
  ctx.db.prepare('UPDATE password_resets SET expires_at=?').run(Date.now() - 1);
  assert.equal((await client(ctx.base).post('/api/auth/reset', { token: t2, password: 'nueva-clave-456' })).status, 400);
});

test('cambiar contraseña', async () => {
  const c = client(ctx.base);
  await c.register('cambio@example.com', 'clave-uno-123');
  assert.equal((await c.post('/api/account/password', { currentPassword: 'mala', newPassword: 'clave-dos-123' })).status, 400);
  assert.equal((await c.post('/api/account/password', { currentPassword: 'clave-uno-123', newPassword: 'corta' })).status, 400);
  assert.equal((await c.post('/api/account/password', { currentPassword: 'clave-uno-123', newPassword: 'clave-dos-123' })).status, 200);
  assert.equal((await c.get('/api/me')).status, 200);
  assert.equal((await client(ctx.base).post('/api/auth/login', { email: 'cambio@example.com', password: 'clave-dos-123' })).status, 200);
});

test('eliminar cuenta: cancela la suscripción en PayPal y borra los archivos', async () => {
  const c = client(ctx.base);
  const reg = await c.register('baja@example.com', 'clave-baja-123');
  const uid = reg.body.user.id;
  await verify(c, 'baja@example.com');
  const vid = await makeVideo(path.join(os.tmpdir(), 'vc-fixture-12s-noaudio.mp4'), { seconds: 12, audio: false, w: 640, h: 360 });
  assert.equal((await c.upload(vid)).status, 201);
  await ctx.queue.idle();
  // Suscripción activa registrada para este usuario.
  subs['I-BAJAAAAAAA'] = { id: 'I-BAJAAAAAAA', plan_id: 'P-M', custom_id: uid, status: 'ACTIVE' };
  ctx.db.prepare(`INSERT INTO subscriptions (id, user_id, plan_key, paypal_plan_id, status, created_at, updated_at)
                  VALUES ('I-BAJAAAAAAA', ?, 'monthly', 'P-M', 'ACTIVE', 0, 0)`).run(uid);
  const dir = path.join(ctx.cfg.storageDir, uid);
  assert.ok(fs.existsSync(dir));

  assert.equal((await c.del('/api/account', { password: 'incorrecta' })).status, 400);
  const r = await c.del('/api/account', { password: 'clave-baja-123' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(subs['I-BAJAAAAAAA'].status, 'CANCELLED');
  assert.ok(!fs.existsSync(dir));
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM projects WHERE user_id=?').get(uid).n, 0);
  assert.equal((await c.get('/api/me')).status, 401);
  assert.equal((await client(ctx.base).post('/api/auth/login', { email: 'baja@example.com', password: 'clave-baja-123' })).status, 401);
});

test('el correo sale de verdad por SMTP (nodemailer → servidor SMTP local)', async () => {
  const { SMTPServer } = await import('smtp-server');
  const { createMailer, resetEmail } = await import('../src/mailer.js');
  const received = [];
  const smtp = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS'], logger: false,
    onData(stream, session, cb) {
      let raw = '';
      stream.on('data', (d) => { raw += d; });
      stream.on('end', () => { received.push({ to: session.envelope.rcptTo.map((r) => r.address), raw }); cb(); });
    },
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const port = smtp.server.address().port;
  const mail = createMailer({ smtp: { host: '127.0.0.1', port, user: '', pass: '', from: 'VIRALCLIP AI <no-responder@viralclip.test>' } });
  await mail.send({ to: 'cliente@example.com', ...resetEmail({ name: 'Ana <script>', link: 'https://viralclip.test/#/restablecer/abc' }) });
  await new Promise((r) => smtp.close(r));
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].to, ['cliente@example.com']);
  assert.match(received[0].raw, /Subject: =\?UTF-8\?Q\?Restablece_tu_contrase=C3=B1a/);
  assert.match(received[0].raw, /restablecer\/abc/);
  assert.doesNotMatch(received[0].raw, /<p>Hola Ana <script>/);
  assert.equal(createMailer({ smtp: { host: '', from: '' } }), null);
});
