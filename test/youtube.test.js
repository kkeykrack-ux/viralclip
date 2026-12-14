// Proyectos desde un enlace de YouTube (con un yt-dlp simulado: las pruebas no usan la red).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp, client, makeVideo, waitFor } from './helpers.js';
import { youtubeId, sourceLink, isPrivateHost, resetYtCache } from '../src/youtube.js';
import { findSpikes, clipAround, overlapsAny } from '../src/live.js';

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

test('acepta enlaces de cualquier plataforma pública y nunca direcciones internas', () => {
  assert.deepEqual(sourceLink('https://youtu.be/dQw4w9WgXcQ'), { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', youtubeId: 'dQw4w9WgXcQ', site: 'YouTube' });
  assert.equal(sourceLink('https://www.tiktok.com/@canal/video/7300000000000000000').site, 'TikTok');
  assert.equal(sourceLink('https://fb.watch/abc123/').site, 'Facebook');
  assert.equal(sourceLink('https://www.instagram.com/reel/Cabc/').site, 'Instagram');
  assert.equal(sourceLink('https://kick.com/canal').site, 'Kick');
  assert.equal(sourceLink('https://cdn.ejemplo.com/video.m3u8#x').url, 'https://cdn.ejemplo.com/video.m3u8');
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://x.com/a', 'http://localhost:3000/a', 'http://127.0.0.1/a',
    'http://192.168.1.5/v.mp4', 'http://10.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://intranet/', 'https://user:pw@x.com/v', 'no es un enlace']) {
    assert.equal(sourceLink(bad), null, bad);
  }
  assert.equal(isPrivateHost('172.20.1.1'), true);
  assert.equal(isPrivateHost('8.8.8.8'), false);
});

test('radar de directos: detecta picos de sonido (gritos, aplausos) frente a lo normal', () => {
  const quiet = Array.from({ length: 120 }, (_, i) => -30 + Math.sin(i) * 1.5); // 60 s de charla normal
  assert.deepEqual(findSpikes(quiet, 0.5), []);
  const loud = [...quiet, ...Array(16).fill(-12), ...quiet.slice(0, 40)]; // 8 s de gritos en el segundo 60
  const sp = findSpikes(loud, 0.5);
  assert.equal(sp.length, 1);
  assert.ok(Math.abs(sp[0].t - 59) <= 2, `pico en ${sp[0].t}`);
  assert.ok(sp[0].rise > 15);
  assert.equal(findSpikes(loud.slice(0, 50), 0.5).length, 0, 'sin suficiente sonido previo no se decide nada');
  assert.equal(findSpikes(loud, 0.5, { from: 100 }).length, 0, 'solo devuelve picos nuevos');
  assert.ok(findSpikes(loud.slice(0, 126), 0.5)[0].ongoing, 'avisa de un pico que sigue en curso');
  assert.deepEqual(clipAround(60, 30, 200), { start: 42, end: 72 });
  assert.deepEqual(clipAround(5, 30, 200), { start: 0, end: 30 });
  assert.deepEqual(clipAround(95, 30, 100), { start: 70, end: 100 });
  assert.deepEqual(clipAround(40, 30, 200, 55), { start: 29, end: 59 }, 'incluye el final del alboroto y la reacción');
  assert.deepEqual(clipAround(40, 30, 200, 90), { start: 37, end: 67 }, 'si es muy largo, empieza justo antes del pico');
  assert.equal(overlapsAny({ start: 40, end: 70 }, [{ start_sec: 45, end_sec: 75 }]), true);
  assert.equal(overlapsAny({ start: 40, end: 70 }, [{ start_sec: 65, end_sec: 95 }]), false);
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
  const bad = await c.post('/api/projects/link', { url: 'esto no es un enlace' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /enlace válido/);
  const inner = await c.post('/api/youtube/info', { url: 'http://192.168.1.20/video.mp4' });
  assert.equal(inner.status, 400);
  const drm = await c.post('/api/youtube/info', { url: 'https://www.netflix.com/watch/80000000' });
  assert.equal(drm.status, 400);
  assert.match(drm.body.error, /DRM/);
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

test('un enlace de TikTok (o de otra plataforma) se descarga y se analiza igual', async () => {
  const c = client(ctx.base);
  await c.register('tiktok@example.com');
  const info = await c.post('/api/youtube/info', { url: 'https://www.tiktok.com/@fans/video/7300000000000000001' });
  assert.equal(info.status, 200, JSON.stringify(info.body));
  assert.equal(info.body.video.site, 'TikTok');
  const r = await c.post('/api/projects/link', { url: 'https://www.tiktok.com/@fans/video/7300000000000000001', length: 'short' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.project.sourceSite, 'TikTok');
  assert.equal(r.body.project.thumb, null);
  const done = await waitFor(async () => { const x = await c.get(`/api/projects/${r.body.project.id}`); return ['ready', 'error'].includes(x.body.project.status) && x.body; });
  assert.equal(done.project.status, 'ready', done.project.statusDetail);
  assert.match(done.project.thumb, /\/thumb$/);
  assert.ok(done.clips.length >= 1);
});

test('clips en vivo: el radar saca el momento épico en cuanto ocurre (pico de gritos o aplausos)', async () => {
  const live = await startApp({ YTDLP_PATH: ctx.cfg.ytdlpPath });
  try {
    const c = client(live.base);
    await c.register('envivo@example.com');
    // Ya no hay que elegir «cada cuántos minutos»: es al instante.
    const r = await c.post('/api/projects/link', { url: 'https://kick.com/casa-en-vivo', liveMode: 'stream', length: 'short', layout: 'fit' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.project.liveMode, 'stream');
    assert.equal(r.body.project.status, 'live');
    assert.equal(r.body.project.sourceSite, 'Kick');
    const id = r.body.project.id;
    const del = await c.del(`/api/projects/${id}`);
    assert.ok([409, 200].includes(del.status));
    if (del.status === 200) return;

    const done = await waitFor(async () => {
      const x = await c.get(`/api/projects/${id}`);
      return ['ready', 'error'].includes(x.body.project.status) && x.body;
    });
    assert.equal(done.project.status, 'ready', done.project.statusDetail);
    assert.match(done.project.statusDetail, /Directo terminado/);
    assert.ok(Math.abs(done.project.duration - 90) < 3, `duración ${done.project.duration}`);
    // El video de prueba tiene un estallido de sonido entre 40 y 55 s: ese es el momento épico.
    const epic = done.clips.find((k) => /Momento épico/.test(k.title));
    assert.ok(epic, `clips: ${done.clips.map((k) => `${k.title} ${k.start}-${k.end}`).join(' | ')}`);
    assert.ok(epic.start <= 41 && epic.end >= 45, `el clip contiene el pico (${epic.start}-${epic.end})`);
    assert.ok(done.clips.every((k) => k.end <= done.project.duration + 1));
    await live.queue.idle();
    const after = (await c.get(`/api/projects/${id}`)).body;
    const rendered = after.clips.filter((k) => k.status === 'done');
    assert.ok(rendered.length >= 1 && rendered.length <= 3, `genera sin pasar el límite del plan: ${after.clips.map((k) => `${k.status} ${k.statusDetail} ${k.start}-${k.end}`).join(' | ')}`);
    const file = await c.get(rendered[0].file);
    assert.equal(file.status, 200);
    assert.ok(file.body.length > 10000);
    const dir = path.join(live.cfg.storageDir);
    const left = fs.readdirSync(path.join(dir, fs.readdirSync(dir).find((d) => !d.startsWith('.')), id));
    assert.ok(!left.includes('live'), 'se borra la grabación temporal al terminar');
    assert.equal(after.project.statusDetail.includes('Directo terminado'), true);
  } finally { await live.close(); }
});

test('Clips en vivo: si falla la conexión se explica y se puede volver a conectar', async () => {
  fs.rmSync(path.join(os.tmpdir(), 'vc-fake-nf-httpswwwyoutubecomwatchvendirectoNF1'), { force: true });
  const live = await startApp({ YTDLP_PATH: ctx.cfg.ytdlpPath });
  try {
    const c = client(live.base);
    await c.register('reconecta@example.com');
    const r = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirectoNF1', liveMode: 'stream', length: 'short', layout: 'fit' });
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
