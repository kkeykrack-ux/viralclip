import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, client, makeVideo, waitFor } from './helpers.js';
import { purgeExpired } from '../src/retention.js';
import { groupLines, replaceLines } from '../src/media.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-12s-noaudio.mp4');
let ctx;
before(async () => {
  await makeVideo(VID, { seconds: 12, audio: false, w: 640, h: 360 });
  ctx = await startApp({ ADMIN_EMAILS: 'Jefa@Example.com' });
});
after(async () => ctx.close());

async function readyProject(c) {
  const up = await c.upload(VID, 'mi-video.mp4');
  return waitFor(async () => {
    const r = await c.get(`/api/projects/${up.body.project.id}`);
    return r.body.project.status === 'ready' && r.body;
  });
}

test('replaceLines conserva tiempos y no toca otras frases', () => {
  const w = [{ word: 'uno', start: 0, end: 0.5 }, { word: 'dos.', start: 0.6, end: 1 },
    { word: 'tres', start: 3, end: 3.5 }, { word: 'fuera', start: 20, end: 21 }];
  assert.equal(groupLines(w, 0, 10).length, 2); // la pausa de 2 s separa frases
  const out = replaceLines(w, 0, 10, ['Uno, dos y tres.', '']);
  assert.deepEqual(out.map((x) => x.word), ['Uno,', 'dos', 'y', 'tres.', 'fuera']);
  assert.equal(out[0].start, 0);
  assert.equal(out[3].end, 1);
  assert.throws(() => replaceLines(w, 0, 10, ['solo una']));
});

test('editar subtítulos de un clip', async () => {
  const c = client(ctx.base);
  await c.register('subs@example.com');
  const p = await readyProject(c);
  const clip = p.clips[0];
  // Sin transcripción → 409.
  assert.equal((await c.get(`/api/clips/${clip.id}/captions`)).status, 409);
  // Se simula una transcripción guardada (como la que deja Whisper).
  const words = [{ word: 'Hola', start: 1, end: 1.5 }, { word: 'munod.', start: 1.6, end: 2.2 }, { word: 'Chau', start: 4, end: 4.6 }];
  ctx.db.prepare('UPDATE projects SET transcript_json=? WHERE id=?').run(JSON.stringify({ words, segments: [] }), p.project.id);

  const g = await c.get(`/api/clips/${clip.id}/captions?start=0&end=10`);
  assert.equal(g.status, 200);
  assert.deepEqual(g.body.lines.map((l) => l.text), ['Hola munod.', 'Chau']);
  assert.equal((await c.put(`/api/clips/${clip.id}/captions`, { start: 0, end: 10, texts: ['uno'] })).status, 409);
  assert.equal((await c.put(`/api/clips/${clip.id}/captions`, { start: 0, end: 10, texts: [{}, 'x'] })).status, 400);
  const r = await c.put(`/api/clips/${clip.id}/captions`, { start: 0, end: 10, texts: ['Hola mundo.', 'Adiós'] });
  assert.equal(r.status, 200);
  const g2 = await c.get(`/api/clips/${clip.id}/captions?start=0&end=10`);
  assert.deepEqual(g2.body.lines.map((l) => l.text), ['Hola mundo.', 'Adiós']);
  assert.equal(g2.body.lines[1].start, 4);

  // Otro usuario no puede leer ni editar.
  const x = client(ctx.base);
  await x.register('otro-subs@example.com');
  assert.equal((await x.get(`/api/clips/${clip.id}/captions`)).status, 404);
  assert.equal((await x.put(`/api/clips/${clip.id}/captions`, { texts: [] })).status, 404);

  // El render usa los subtítulos editados.
  const rr = await c.post(`/api/clips/${clip.id}/render`, { start: 0, end: 6, subtitles: true });
  assert.equal(rr.status, 200);
  assert.equal(rr.body.clip.subtitles, true);
  const done = await waitFor(async () => {
    const k = (await c.get(`/api/projects/${p.project.id}`)).body.clips.find((y) => y.id === clip.id);
    return ['done', 'error'].includes(k.status) && k;
  });
  assert.equal(done.status, 'done', done.statusDetail);
});

test('renombrar proyecto', async () => {
  const c = client(ctx.base);
  await c.register('nombre@example.com');
  const p = await readyProject(c);
  assert.equal(p.project.title, 'mi-video');
  assert.equal((await c.patch(`/api/projects/${p.project.id}`, { title: '   ' })).status, 400);
  const r = await c.patch(`/api/projects/${p.project.id}`, { title: 'Entrevista con <b>Ana</b>' });
  assert.equal(r.status, 200);
  assert.equal(r.body.project.title, 'Entrevista con <b>Ana</b>'); // se guarda tal cual; la interfaz lo escapa
  const x = client(ctx.base);
  await x.register('ajeno@example.com');
  assert.equal((await x.patch(`/api/projects/${p.project.id}`, { title: 'robado' })).status, 404);
});

test('panel de administración solo para ADMIN_EMAILS', async () => {
  const u = client(ctx.base);
  await u.register('normal@example.com');
  assert.equal((await u.get('/api/admin/stats')).status, 404);
  assert.equal((await u.get('/api/me')).body.user.isAdmin, false);
  assert.equal((await client(ctx.base).get('/api/admin/stats')).status, 401);
  const a = client(ctx.base);
  await a.register('jefa@example.com');
  assert.equal((await a.get('/api/me')).body.user.isAdmin, true);
  const s = await a.get('/api/admin/stats');
  assert.equal(s.status, 200);
  assert.ok(s.body.users >= 2);
  assert.equal(typeof s.body.mrrUsd, 'number');
  assert.ok(s.body.storageBytes > 0);
  assert.ok(s.body.recentUsers.some((x) => x.email === 'normal@example.com'));
  assert.ok(!('password_hash' in s.body.recentUsers[0]));
});

test('retención: borra proyectos gratis caducados y respeta Pro', async () => {
  const c = client(ctx.base);
  const free = (await c.register('caduca@example.com')).body.user.id;
  const p = await readyProject(c);
  assert.ok(p.project.expiresAt > Date.now() + 29 * 864e5);
  const dir = path.dirname(ctx.db.prepare('SELECT video_path FROM projects WHERE id=?').get(p.project.id).video_path);

  const c2 = client(ctx.base);
  const pro = (await c2.register('pro-ret@example.com')).body.user.id;
  const p2 = await readyProject(c2);
  ctx.db.prepare("UPDATE users SET plan='pro', pro_until=? WHERE id=?").run(Date.now() + 10 * 864e5, pro);
  assert.equal((await c2.get(`/api/projects/${p2.project.id}`)).body.project.expiresAt, null);

  const log = { info() {} };
  assert.equal(purgeExpired(ctx.db, ctx.cfg, Date.now(), log), 0);
  const in31 = Date.now() + 31 * 864e5;
  purgeExpired(ctx.db, ctx.cfg, in31, log);
  assert.equal((await c.get(`/api/projects/${p.project.id}`)).status, 404);
  assert.ok(!fs.existsSync(dir));
  assert.equal((await c2.get(`/api/projects/${p2.project.id}`)).status, 200);
  assert.ok(free);
});
