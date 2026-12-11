// Generación automática de clips tras el análisis y plan Pro para los dueños (ADMIN_EMAILS).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { startApp, client, makeVideo, waitFor } from './helpers.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-90s.mp4');
let ctx;

before(async () => {
  await makeVideo(VID);
  ctx = await startApp({ AUTO_RENDER: '1', ADMIN_EMAILS: 'Duena@Example.com' });
});
after(async () => ctx.close());

test('la dueña tiene Pro sin pagar y sus clientes siguen en Gratis', async () => {
  const owner = client(ctx.base);
  await owner.register('duena@example.com');
  const me = (await owner.get('/api/me')).body.user;
  assert.equal(me.limits.key, 'pro');
  assert.equal(me.limits.maxClipsPerProject, 20);
  const cliente = client(ctx.base);
  await cliente.register('cliente@example.com');
  assert.equal((await cliente.get('/api/me')).body.user.limits.key, 'free');
});

test('al subir un video los momentos se generan solos, sin pulsar «Generar clip»', async () => {
  const c = client(ctx.base);
  await c.register('auto@example.com');
  const up = await c.upload(VID, 'podcast.mp4');
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const pid = up.body.project.id;
  const done = await waitFor(async () => {
    const r = await c.get(`/api/projects/${pid}`);
    const { project, clips } = r.body;
    if (project.status === 'error') return r.body;
    return project.status === 'ready' && clips.length && clips.every((k) => ['done', 'error'].includes(k.status)) && r.body;
  }, { timeoutMs: 240e3 });
  assert.equal(done.project.status, 'ready', done.project.statusDetail);
  assert.ok(done.clips.length >= 1);
  for (const k of done.clips) assert.equal(k.status, 'done', k.statusDetail);
  assert.equal((await c.get(done.clips[0].file)).status, 200);
});
