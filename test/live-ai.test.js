// «Clips en vivo» con IA (Groq simulado): la IA revisa el pico de sonido y repasa lo último.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp, client, makeVideo, waitFor, mockServer } from './helpers.js';
import { resetYtCache } from '../src/youtube.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-90s.mp4');
let groq, ctx;
const prompts = [];

before(async () => {
  await makeVideo(VID);
  process.env.FAKE_YT_SOURCE = VID;
  const fake = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-yt-')), 'yt-dlp');
  const script = fileURLToPath(new URL('./fixtures/fake-ytdlp.mjs', import.meta.url));
  fs.writeFileSync(fake, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
  resetYtCache();
  groq = await mockServer((req, body) => {
    if (req.url === '/openai/v1/audio/transcriptions') {
      const segments = [];
      for (let t = 0; t < 90; t += 5) segments.push({ start: t, end: t + 5, text: t === 40 ? '¡No puede ser! ¡Te vas de la casa!' : `Charla ${t}` });
      return { body: { language: 'Spanish', duration: 90, text: '…', segments } };
    }
    const user = body.messages[1].content;
    prompts.push(user);
    const spike = /sube de golpe/.test(user);
    const clip = spike
      ? { start: 35, end: 70, title: 'La expulsión que nadie esperaba', hook: '¡No puede ser!', category: 'Drama', reason: 'Grito y reacción del público.', scores: { hook: 10, value: 8, standalone: 9, emotion: 10 } }
      : { start: 0, end: 30, title: 'Charla tranquila', hook: 'Charla 0', category: 'Historia', reason: 'Normal.', scores: { hook: 3, value: 3, standalone: 5, emotion: 2 } };
    return { body: { choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ clips: [clip] }) } }] } };
  });
  ctx = await startApp({ YTDLP_PATH: fake, GROQ_API_KEY: 'gsk-test', GROQ_BASE_URL: `${groq.url}/openai/v1` });
});
after(async () => { await ctx.close(); groq.close(); });

test('con IA: el pico de sonido se convierte en un clip con título de la IA y lo flojo se descarta', async () => {
  const c = client(ctx.base);
  await c.register('envivo-ia@example.com');
  const r = await c.post('/api/projects/link', { url: 'https://www.youtube.com/live/endirectoIA1', liveMode: 'stream', length: 'short', layout: 'fit' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const done = await waitFor(async () => {
    const x = await c.get(`/api/projects/${r.body.project.id}`);
    return ['ready', 'error'].includes(x.body.project.status) && x.body;
  });
  assert.equal(done.project.status, 'ready', done.project.statusDetail);
  assert.equal(done.project.detectionMethod, 'ai');
  assert.ok(prompts.some((p) => /sube de golpe/.test(p)), 'la IA revisó el pico de sonido');
  const epic = done.clips.find((k) => k.title === 'La expulsión que nadie esperaba');
  assert.ok(epic, done.clips.map((k) => k.title).join(' | '));
  assert.ok(epic.start <= 40 && epic.end >= 45);
  assert.equal(epic.ai.category, 'Drama');
  assert.ok(epic.score >= 90);
  assert.ok(!done.clips.some((k) => k.title === 'Charla tranquila'), 'lo que no es viral no se convierte en clip');
  assert.ok(epic.subtitles, 'lleva subtítulos');
  await ctx.queue.idle();
  const after = (await c.get(`/api/projects/${r.body.project.id}`)).body;
  assert.equal(after.clips.find((k) => k.id === epic.id).status, 'done');
});
