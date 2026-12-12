// Proyectos desde un enlace de YouTube (con un yt-dlp simulado: las pruebas no usan la red).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp, client, makeVideo, waitFor } from './helpers.js';
import { youtubeId, resetYtCache } from '../src/youtube.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-90s.mp4');
let ctx;

before(async () => {
  await makeVideo(VID);
  process.env.FAKE_YT_SOURCE = VID;
  const fake = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-yt-')), 'yt-dlp');
  const script = fileURLToPath(new URL('./fixtures/fake-ytdlp.mjs', import.meta.url));
  fs.writeFileSync(fake, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
  resetYtCache();
  ctx = await startApp({ YTDLP_PATH: fake });
});
after(async () => ctx.close());

test('reconoce enlaces de YouTube y rechaza los demás', () => {
  assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://m.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://vimeo.com/123456'), null);
  assert.equal(youtubeId('javascript:alert(1)'), null);
  assert.equal(youtubeId('https://www.youtube.com/watch?v=a;rm -rf'), null);
});

test('un enlace de YouTube se descarga, se analiza y queda listo con sus ajustes', async () => {
  const c = client(ctx.base);
  await c.register('yt@example.com');
  assert.equal((await c.get('/api/config')).body.youtube, true);
  const info = await c.post('/api/youtube/info', { url: 'https://youtu.be/abcdefghijk' });
  assert.equal(info.status, 200, JSON.stringify(info.body));
  assert.deepEqual([info.body.video.title, info.body.video.duration], ['Entrevista en YouTube', 90]);

  const r = await c.post('/api/projects/link', { url: 'https://www.youtube.com/watch?v=abcdefghijk', layout: 'blur', length: 'short' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.project.title, 'Entrevista en YouTube');
  assert.equal(r.body.project.sourceUrl, 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.match(r.body.project.thumb, /i\.ytimg\.com\/vi\/abcdefghijk/);
  const done = await waitFor(async () => {
    const x = await c.get(`/api/projects/${r.body.project.id}`);
    return ['ready', 'error'].includes(x.body.project.status) && x.body;
  });
  assert.equal(done.project.status, 'ready', done.project.statusDetail);
  assert.ok(done.project.width > 0 && done.project.sizeBytes > 0);
  assert.ok(done.clips.length >= 1);
  assert.ok(done.clips.every((k) => k.layout === 'blur'));
  assert.equal((await c.get('/api/me')).body.user.usage.videos, 1);
});

test('enlaces no válidos, videos privados o demasiado largos dan un mensaje claro', async () => {
  const c = client(ctx.base);
  await c.register('yt2@example.com');
  const bad = await c.post('/api/projects/link', { url: 'https://vimeo.com/1' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /enlace de YouTube válido/);
  const priv = await c.post('/api/youtube/info', { url: 'https://www.youtube.com/watch?v=privado1' });
  assert.equal(priv.status, 400);
  assert.match(priv.body.error, /privado/);
  const long = await c.post('/api/projects/link', { url: 'https://www.youtube.com/watch?v=largo123' });
  assert.equal(long.status, 413);
  assert.match(long.body.error, /120 min/);
  assert.equal((await c.get('/api/me')).body.user.usage.videos, 0, 'los intentos fallidos no gastan cupo');
});

test('un directo en curso se graba los minutos elegidos y queda listo', async () => {
  const c = client(ctx.base);
  await c.register('live@example.com');
  const info = await c.post('/api/youtube/info', { url: 'https://www.youtube.com/live/endirecto1' });
  assert.equal(info.status, 200, JSON.stringify(info.body));
  assert.equal(info.body.video.live, true);
  assert.deepEqual((await c.get('/api/config')).body.liveMinutes, [5, 10, 15, 30, 60]);

  const sinMin = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirecto1' });
  assert.equal(sinMin.status, 400);
  assert.match(sinMin.body.error, /minutos/);
  const tanto = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirecto1', liveMinutes: 30 });
  assert.equal(tanto.status, 413, 'el plan Gratis graba hasta 10 min');

  const r = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirecto1', liveMinutes: 5, length: 'short' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.project.live, true);
  assert.equal(r.body.project.duration, 300);
  assert.match(r.body.project.statusDetail, /Grabando el directo/);
  const done = await waitFor(async () => {
    const x = await c.get(`/api/projects/${r.body.project.id}`);
    return ['ready', 'error'].includes(x.body.project.status) && x.body;
  });
  assert.equal(done.project.status, 'ready', done.project.statusDetail);
  // La «emisión» de prueba termina a los 90 s: se queda lo grabado hasta entonces.
  assert.ok(Math.abs(done.project.duration - 90) < 2, `duración ${done.project.duration}`);
  assert.ok(done.clips.length >= 1);

  const soon = await c.post('/api/youtube/info', { url: 'https://www.youtube.com/watch?v=proximo12' });
  assert.equal(soon.status, 400);
  assert.match(soon.body.error, /todavía no ha empezado/);
});
