// Alternativa gratuita: Groq (Whisper + gpt-oss) con su API compatible con OpenAI.
// El servidor de Groq se simula SOLO en esta prueba, imitando sus respuestas documentadas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { startApp, client, makeVideo, waitFor, mockServer } from './helpers.js';
import { getConfig, aiStatus } from '../src/config.js';
import { wordsFromSegments } from '../src/ai.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-90s.mp4');
let groq, ctx;
const seen = { transcribe: 0, chat: [] };
const limit = { on: false }; // simula el límite de uso del nivel gratuito (HTTP 429)

before(async () => {
  await makeVideo(VID);
  groq = await mockServer((req, body, raw) => {
    assert.equal(req.headers.authorization, 'Bearer gsk-test');
    if (limit.on) return { status: 429, headers: { 'retry-after': '0.01' }, body: { error: { message: 'Rate limit reached', type: 'tokens' } } };
    if (req.url === '/openai/v1/audio/transcriptions') {
      seen.transcribe++;
      assert.match(raw.toString('latin1'), /whisper-large-v3-turbo/);
      // Sin tiempos por palabra: la app debe repartirlos dentro de cada frase.
      const segments = [];
      for (let t = 0; t < 90; t += 5) segments.push({ start: t, end: t + 5, text: `Frase número ${t / 5}` });
      return { body: { language: 'Spanish', duration: 90, text: '…', segments } };
    }
    assert.equal(req.url, '/openai/v1/chat/completions');
    assert.equal(body.model, 'openai/gpt-oss-120b');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.match(body.messages[0].content, /JSON Schema/);
    seen.chat.push(body.messages[1].content);
    const content = body.messages[1].content.includes('<clip>')
      ? { title: 'Lo que nadie te dice', description: 'Míralo hasta el final.', hashtags: ['tips', '#viral'] }
      : { clips: [{ start: 10, end: 35, title: 'Momento clave', reason: 'Gancho claro.', score: 88 }] };
    return { body: { id: 'chatcmpl-1', object: 'chat.completion', model: body.model,
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(content) } }] } };
  });
  ctx = await startApp({ GROQ_API_KEY: 'gsk-test', GROQ_BASE_URL: `${groq.url}/openai/v1` });
});
after(async () => { await ctx.close(); groq.close(); });

test('elige proveedor: OpenAI/Claude si hay clave; si no, Groq', () => {
  assert.deepEqual(aiStatus(getConfig({ GROQ_API_KEY: 'g' })),
    { transcription: true, momentsAI: true, transcriptionProvider: 'Groq', aiProvider: 'Groq' });
  assert.deepEqual(aiStatus(getConfig({ GROQ_API_KEY: 'g', OPENAI_API_KEY: 'o', ANTHROPIC_API_KEY: 'a' })),
    { transcription: true, momentsAI: true, transcriptionProvider: 'OpenAI', aiProvider: 'Claude' });
  assert.deepEqual(aiStatus(getConfig({ GROQ_API_KEY: 'g', OPENAI_API_KEY: 'o' })).aiProvider, 'Groq');
});

test('wordsFromSegments reparte las palabras dentro de los tiempos reales de cada frase', () => {
  const w = wordsFromSegments([{ start: 2, end: 4, text: 'hola mundo' }]);
  assert.equal(w.length, 2);
  assert.equal(w[0].start, 2);
  assert.equal(w[1].end, 4);
  assert.ok(w[0].end <= w[1].start + 0.01);
});

test('Groq: transcripción, momentos con IA, clip con subtítulos y texto para publicar', async () => {
  const c = client(ctx.base);
  await c.register('groq@example.com');
  const up = await c.upload(VID);
  assert.equal(up.status, 201);
  const p = await waitFor(async () => {
    const r = await c.get(`/api/projects/${up.body.project.id}`);
    return ['ready', 'error'].includes(r.body.project.status) && r.body;
  });
  assert.equal(p.project.status, 'ready', p.project.statusDetail);
  assert.equal(p.project.detectionMethod, 'ai');
  assert.equal(p.project.hasTranscript, true);
  assert.equal(seen.transcribe, 1);
  assert.match(seen.chat[0], /\[10\.0-15\.0\] Frase número 2/);
  assert.deepEqual(p.clips.map((k) => [k.start, k.end, k.title]), [[10, 70, 'Momento clave']]);

  const clip = p.clips[0];
  await c.post(`/api/clips/${clip.id}/render`, {});
  const k = await waitFor(async () => {
    const x = (await c.get(`/api/projects/${p.project.id}`)).body.clips.find((y) => y.id === clip.id);
    return ['done', 'error'].includes(x.status) && x;
  });
  assert.equal(k.status, 'done', k.statusDetail);
  assert.equal(k.subtitles, true);

  const cp = await c.post(`/api/clips/${clip.id}/copy`);
  assert.equal(cp.status, 200, JSON.stringify(cp.body));
  assert.deepEqual(cp.body.copy, { title: 'Lo que nadie te dice', description: 'Míralo hasta el final.', hashtags: ['tips', 'viral'] });
  assert.match(seen.chat[1], /<clip>\nFrase número 2 Frase número 3 .*Frase número 13\n<\/clip>/);
});

test('límite de uso de la IA: el proyecto no se pierde, usa audio y se puede reintentar con IA', async () => {
  const c = client(ctx.base);
  await c.register('limite@example.com');
  limit.on = true;
  const up = await c.upload(VID);
  assert.equal(up.status, 201);
  const ready = async () => waitFor(async () => {
    const r = await c.get(`/api/projects/${up.body.project.id}`);
    return ['ready', 'error'].includes(r.body.project.status) && r.body;
  });
  let p = await ready();
  assert.equal(p.project.status, 'ready');
  assert.equal(p.project.detectionMethod, 'audio');
  assert.equal(p.project.hasTranscript, false);
  assert.match(p.project.statusDetail, /límite de uso/);
  assert.doesNotMatch(p.project.statusDetail, /HTTP|Rate limit/); // sin detalles técnicos para el usuario
  assert.ok(p.clips.length > 0);
  const before = (await c.get('/api/me')).body.user.usage.videos;

  // Ya sin límite: reintentar con IA; no consume cupo mensual.
  limit.on = false;
  const re = await c.post(`/api/projects/${p.project.id}/reanalyze`);
  assert.equal(re.status, 200, JSON.stringify(re.body));
  p = await ready();
  assert.equal(p.project.detectionMethod, 'ai');
  assert.equal(p.project.hasTranscript, true);
  assert.deepEqual(p.clips.map((k) => k.title), ['Momento clave']);
  assert.equal((await c.get('/api/me')).body.user.usage.videos, before);
  assert.equal((await c.post(`/api/projects/${p.project.id}/reanalyze`)).status, 409); // ya es IA

  // Texto para publicar durante el límite: mensaje claro y no gasta el cupo diario.
  limit.on = true;
  const cp = await c.post(`/api/clips/${p.clips[0].id}/copy`);
  limit.on = false;
  assert.equal(cp.status, 503);
  assert.match(cp.body.error, /límite de uso/);
  const ok = await c.post(`/api/clips/${p.clips[0].id}/copy`);
  assert.equal(ok.body.remaining, 4);

  // Reanalizar un proyecto ajeno → 404.
  const otro = client(ctx.base); await otro.register('otro-re@example.com');
  assert.equal((await otro.post(`/api/projects/${p.project.id}/reanalyze`)).status, 404);
});
