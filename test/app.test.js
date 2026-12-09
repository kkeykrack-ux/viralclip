import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, client, makeVideo, waitFor } from './helpers.js';
import { probe } from '../src/media.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-90s.mp4');
const VID_SHORT = path.join(os.tmpdir(), 'vc-fixture-12s-noaudio.mp4');
let ctx;

before(async () => {
  await makeVideo(VID);
  await makeVideo(VID_SHORT, { seconds: 12, audio: false, w: 640, h: 360 });
  ctx = await startApp();
});
after(async () => ctx.close());

test('registro, sesión, login y logout', async () => {
  const c = client(ctx.base);
  assert.equal((await c.get('/api/me')).status, 401);
  assert.equal((await c.register('mal-correo')).status, 400);
  assert.equal((await c.post('/api/auth/register', { name: 'A', email: 'a@b.co', password: '123' })).status, 400);
  const r = await c.register('ana@example.com');
  assert.equal(r.status, 201);
  assert.equal(r.body.user.plan, 'free');
  assert.ok(!('password_hash' in r.body.user));
  assert.equal((await c.get('/api/me')).status, 200);
  assert.equal((await client(ctx.base).register('ANA@example.com')).status, 409);
  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/me')).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'ana@example.com', password: 'otra-clave' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'ana@example.com', password: 'clave-segura-123' })).status, 200);
  assert.equal((await c.get('/api/me')).status, 200);
});

test('rechaza peticiones de otro origen (CSRF)', async () => {
  const c = client(ctx.base);
  const r = await c.post('/api/auth/register', { name: 'X', email: 'x@example.com', password: 'clave-segura-123' }, { origin: 'https://malicioso.example' });
  assert.equal(r.status, 403);
});

test('subir → analizar por audio → generar clip vertical real', async () => {
  const c = client(ctx.base);
  await c.register('bea@example.com');
  const up = await c.upload(VID, 'entrevista.mp4');
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const pid = up.body.project.id;
  assert.equal(up.body.project.title, 'entrevista');

  const done = await waitFor(async () => {
    const r = await c.get(`/api/projects/${pid}`);
    return ['ready', 'error'].includes(r.body.project.status) && r.body;
  });
  assert.equal(done.project.status, 'ready', done.project.statusDetail);
  assert.equal(done.project.detectionMethod, 'audio');
  assert.match(done.project.statusDetail, /no está configurada/);
  assert.ok(done.clips.length >= 1);
  // La ráfaga fuerte está entre 40 y 55 s: algún momento debe cubrirla.
  assert.ok(done.clips.some((k) => k.start <= 45 && k.end >= 50), JSON.stringify(done.clips));
  assert.equal(done.clips[0].subtitles, false);

  // Miniatura y video original accesibles para el dueño (con soporte de rangos para el reproductor).
  assert.equal((await c.get(`/api/projects/${pid}/thumb`)).status, 200);
  const range = await c.get(`/api/projects/${pid}/video`, { range: 'bytes=0-99' });
  assert.equal(range.status, 206);

  const clip = done.clips.find((k) => k.start <= 45 && k.end >= 50);
  const rr = await c.post(`/api/clips/${clip.id}/render`, { start: 40, end: 52, layout: 'crop' });
  assert.equal(rr.status, 200, JSON.stringify(rr.body));
  const rendered = await waitFor(async () => {
    const r = await c.get(`/api/projects/${pid}`);
    const k = r.body.clips.find((x) => x.id === clip.id);
    return ['done', 'error'].includes(k.status) && k;
  });
  assert.equal(rendered.status, 'done', rendered.statusDetail);
  const file = await c.get(`/api/clips/${clip.id}/file?download=1`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-disposition'), /attachment; filename="viralclip_/);
  const out = path.join(os.tmpdir(), `vc-out-${Date.now()}.mp4`);
  fs.writeFileSync(out, file.body);
  const info = await probe(out);
  assert.equal(info.width, 720);
  assert.equal(info.height, 1280);
  assert.ok(Math.abs(info.duration - 12) < 0.6, `duración ${info.duration}`);
  assert.ok(info.hasAudio);
  fs.rmSync(out);

  // Diseño con fondo desenfocado y clip manual.
  const man = await c.post(`/api/projects/${pid}/clips`, { start: 5, end: 11, title: 'Mi clip' });
  assert.equal(man.status, 201);
  await c.post(`/api/clips/${man.body.clip.id}/render`, { layout: 'blur' });
  const r2 = await waitFor(async () => {
    const k = (await c.get(`/api/projects/${pid}`)).body.clips.find((x) => x.id === man.body.clip.id);
    return ['done', 'error'].includes(k.status) && k;
  });
  assert.equal(r2.status, 'done', r2.statusDetail);
  assert.equal(r2.layout, 'blur');

  // Validación de tiempos.
  assert.equal((await c.post(`/api/projects/${pid}/clips`, { start: 80, end: 200 })).status, 400);
  assert.equal((await c.post(`/api/projects/${pid}/clips`, { start: 10, end: 11 })).status, 400);

  // Historial.
  const list = await c.get('/api/projects');
  assert.equal(list.body.projects.length, 1);
  assert.equal(list.body.projects[0].doneCount, 2);

  // Otro usuario no puede ver nada de este proyecto.
  const intruso = client(ctx.base);
  await intruso.register('intruso@example.com');
  assert.equal((await intruso.get(`/api/projects/${pid}`)).status, 404);
  assert.equal((await intruso.get(`/api/projects/${pid}/video`)).status, 404);
  assert.equal((await intruso.get(`/api/clips/${clip.id}/file`)).status, 404);
  assert.equal((await intruso.del(`/api/projects/${pid}`)).status, 404);

  // Borrar proyecto elimina archivos.
  const dir = path.dirname(ctx.db.prepare('SELECT video_path FROM projects WHERE id=?').get(pid).video_path);
  assert.ok(fs.existsSync(dir));
  assert.equal((await c.del(`/api/projects/${pid}`)).status, 200);
  assert.ok(!fs.existsSync(dir));
  assert.equal((await c.get('/api/projects')).body.projects.length, 0);
});

test('video sin audio y archivo no válido', async () => {
  const c = client(ctx.base);
  await c.register('carla@example.com');
  const bad = path.join(os.tmpdir(), 'vc-no-es-video.mp4');
  fs.writeFileSync(bad, 'esto no es un video');
  const r = await c.upload(bad);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /No se pudo leer el video/);

  const up = await c.upload(VID_SHORT, 'mudo.mp4');
  assert.equal(up.status, 201);
  const p = await waitFor(async () => {
    const x = await c.get(`/api/projects/${up.body.project.id}`);
    return ['ready', 'error'].includes(x.body.project.status) && x.body;
  });
  assert.equal(p.project.status, 'ready', p.project.statusDetail);
  assert.equal(p.project.detectionMethod, 'interval');
  assert.ok(p.clips.length >= 1);
});

test('límites del plan gratis: 3 videos al mes, también tras borrar', async () => {
  const c = client(ctx.base);
  await c.register('dani@example.com');
  for (let i = 0; i < 3; i++) {
    const r = await c.upload(VID_SHORT);
    assert.equal(r.status, 201);
    if (i === 0) {
      await ctx.queue.idle();
      assert.equal((await c.del(`/api/projects/${r.body.project.id}`)).status, 200);
    }
  }
  const r = await c.upload(VID_SHORT);
  assert.equal(r.status, 402);
  assert.equal(r.body.code, 'quota');
  await ctx.queue.idle();
});

test('configuración pública indica servicios no configurados', async () => {
  const r = await client(ctx.base).get('/api/config');
  assert.deepEqual(r.body.ai, { transcription: false, momentsAI: false, transcriptionProvider: null, aiProvider: null });
  assert.equal(r.body.paypal.enabled, false);
  assert.equal(r.body.billing.monthly.price, '9.99');
  assert.equal(r.body.billing.yearly.price, '79.99');
  const c = client(ctx.base);
  await c.register('eva@example.com');
  assert.equal((await c.post('/api/billing/subscribe', { plan: 'monthly' })).status, 503);
});

test('límite de intentos por cliente real detrás de un proxy', async () => {
  const c = client(ctx.base);
  const bad = { email: 'nadie@example.com', password: 'incorrecta-123' };
  let last;
  for (let i = 0; i < 31; i++) last = await c.post('/api/auth/login', bad, { 'x-forwarded-for': '203.0.113.7' });
  assert.equal(last.status, 429);
  // Otro cliente detrás del mismo proxy no queda bloqueado.
  assert.equal((await c.post('/api/auth/login', bad, { 'x-forwarded-for': '198.51.100.9' })).status, 401);
});
