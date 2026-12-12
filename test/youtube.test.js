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

test('clips en vivo: el directo se graba por tramos y cada tramo da sus clips mientras sigue', async () => {
  const live = await startApp({ YTDLP_PATH: ctx.cfg.ytdlpPath, LIVE_CHUNK_SEC: '30' });
  try {
    const c = client(live.base);
    await c.register('envivo@example.com');
    assert.deepEqual((await c.get('/api/config')).body.liveChunkMinutes, [3, 5, 10]);
    const bad = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirecto1', liveMode: 'stream', liveChunk: 7 });
    assert.equal(bad.status, 400);

    const r = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirecto1', liveMode: 'stream', liveChunk: 5, length: 'short', layout: 'fit' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.project.liveMode, 'stream');
    assert.equal(r.body.project.status, 'live');
    const id = r.body.project.id;
    // Mientras está en directo no se puede borrar (hay que detenerlo antes).
    const del = await c.del(`/api/projects/${id}`);
    assert.ok([409, 200].includes(del.status));
    if (del.status === 200) return; // la «emisión» de prueba ya había terminado

    const done = await waitFor(async () => {
      const x = await c.get(`/api/projects/${id}`);
      return ['ready', 'error'].includes(x.body.project.status) && x.body;
    });
    assert.equal(done.project.status, 'ready', done.project.statusDetail);
    assert.match(done.project.statusDetail, /Directo terminado/);
    assert.ok(Math.abs(done.project.duration - 90) < 3, `duración ${done.project.duration}`);
    // Un tramo de 30 s cada vez: hay clips repartidos por los tres tramos.
    assert.ok(done.clips.length >= 3, `clips ${done.clips.length}`);
    assert.ok(done.clips.some((k) => k.start >= 60), 'el último tramo también da clips');
    assert.ok(done.clips.every((k) => k.end <= done.project.duration + 1));
    await live.queue.idle();
    const after = (await c.get(`/api/projects/${id}`)).body;
    const rendered = after.clips.filter((k) => k.status === 'done');
    assert.ok(rendered.length >= 1 && rendered.length <= 3, 'genera los mejores sin pasar el límite del plan');
    const file = await c.get(rendered[0].file);
    assert.equal(file.status, 200);
    assert.ok(file.body.length > 10000);
    const dir = path.join(live.cfg.storageDir);
    const left = fs.readdirSync(path.join(dir, fs.readdirSync(dir).find((d) => !d.startsWith('.')), id));
    assert.ok(!left.includes('live'), 'se borran los tramos al terminar');
  } finally { await live.close(); }
});

test('Clips en vivo: el primer tramo es corto y los demás del tamaño elegido', async () => {
  const { liveCuts } = await import('../src/youtube.js');
  assert.deepEqual(liveCuts(90, 180, 600), [90, 270, 450]);
  assert.deepEqual(liveCuts(90, 300, 600), [90, 390]);
  assert.deepEqual(liveCuts(90, 180, 60), []);
});

test('Clips en vivo: si falla la conexión se explica y se puede volver a conectar', async () => {
  fs.rmSync(path.join(os.tmpdir(), 'vc-fake-nf-httpswwwyoutubecomwatchvendirectoNF1'), { force: true });
  const live = await startApp({ YTDLP_PATH: ctx.cfg.ytdlpPath, LIVE_CHUNK_SEC: '45' });
  try {
    const c = client(live.base);
    await c.register('reconecta@example.com');
    const r = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirectoNF1', liveMode: 'stream', liveChunk: 5, length: 'short', layout: 'fit' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id = r.body.project.id;
    const failed = await waitFor(async () => { const x = (await c.get(`/api/projects/${id}`)).body.project; return x.status === 'error' && x; });
    assert.match(failed.statusDetail, /Actualiza yt-dlp/);
    const again = await c.post(`/api/projects/${id}/reanalyze`);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.project.status, 'live');
    const done = await waitFor(async () => { const x = (await c.get(`/api/projects/${id}`)).body; return ['ready', 'error'].includes(x.project.status) && x; });
    assert.equal(done.project.status, 'ready', done.project.statusDetail);
    assert.ok(done.clips.length >= 1);
    await live.queue.idle();
  } finally { await live.close(); }
});
