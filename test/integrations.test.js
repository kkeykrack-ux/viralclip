// Prueba las integraciones externas contra servidores simulados que imitan las respuestas
// documentadas de OpenAI, Anthropic y PayPal. Los simuladores existen SOLO en las pruebas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { startApp, client, makeVideo, waitFor, mockServer } from './helpers.js';
import { sanitizeMoments, momentScore } from '../src/ai.js';
import { buildAss } from '../src/media.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-90s.mp4');

test('sanitizeMoments ajusta, recorta y descarta solapes', () => {
  const segs = [{ start: 0, end: 10 }, { start: 10, end: 20 }, { start: 20, end: 35 }, { start: 35, end: 50 }];
  const r = sanitizeMoments([
    { start: 9.6, end: 34.2, title: 'A', reason: 'r', score: 140 },
    { start: 12, end: 30, title: 'solapa', reason: '', score: 50 },
    { start: 35, end: 36, title: 'corto', reason: '', score: 50 },
    { start: 'x', end: 3, title: 'malo' },
  ], segs, 50, 5);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].start, r[0].end, r[0].score], [10, 35, 100]);
});

test('la puntuación sale de los criterios de la IA, con gancho, categoría y desglose', () => {
  const segs = [{ start: 0, end: 12 }, { start: 12, end: 40 }, { start: 40, end: 70 }];
  const r = sanitizeMoments([
    { start: 0, end: 40, title: 'Excelente', hook: '¿Sabías que solo uno vive aquí?', category: 'Revelación', reason: 'r', scores: { hook: 10, value: 9, standalone: 9, emotion: 8 } },
    { start: 40, end: 70, title: 'Flojo', hook: 'x', category: 'Inventada', reason: 'r', scores: { hook: 3, value: 4, standalone: 99, emotion: 'n' } },
  ], segs, 70, 5);
  assert.equal(r[0].score, momentScore({ hook: 10, value: 9, standalone: 9, emotion: 8 }));
  assert.equal(r[0].score, 92);
  assert.equal(r[0].hook, '¿Sabías que solo uno vive aquí?');
  assert.equal(r[0].category, 'Revelación');
  assert.deepEqual(r[0].breakdown, { hook: 10, value: 9, standalone: 9, emotion: 8 });
  // Valores fuera de rango se acotan a 1–10 y una categoría desconocida se descarta.
  assert.deepEqual(r[1].breakdown, { hook: 3, value: 4, standalone: 10, emotion: 5 });
  assert.equal(r[1].category, null);
  assert.ok(r[1].score < r[0].score);
});

test('buildAss genera eventos solo dentro del clip y con tiempos relativos', () => {
  const words = [{ word: 'antes', start: 8, end: 9 }, { word: 'hola', start: 9.8, end: 10.1 }, { word: ' mundo.', start: 10.2, end: 10.8 }, { word: ' fuera', start: 30, end: 31 }];
  const ass = buildAss(words, 10, 20, 720, 1280);
  assert.match(ass, /PlayResX: 720/);
  assert.match(ass, /Dialogue: 0,0:00:00\.00,.*HOLA.*MUNDO\./);
  assert.doesNotMatch(ass, /FUERA|ANTES/);
});

let openai, anthropic, paypal, ctx;
const paypalState = { subs: {}, verify: 'SUCCESS' };

before(async () => {
  await makeVideo(VID);
  openai = await mockServer((req) => {
    assert.equal(req.url, '/v1/audio/transcriptions');
    assert.equal(req.headers.authorization, 'Bearer sk-test-openai');
    const words = [], segments = [];
    for (let t = 0; t < 90; t += 5) {
      segments.push({ start: t, end: t + 5, text: `Frase número ${t / 5}` });
      words.push({ word: 'Frase', start: t, end: t + 1 }, { word: 'número', start: t + 1.2, end: t + 2 }, { word: `${t / 5}.`, start: t + 2.2, end: t + 3 });
    }
    return { body: { language: 'spanish', duration: 90, text: '…', words, segments } };
  });
  anthropic = await mockServer((req, body) => {
    assert.ok(req.url.startsWith('/v1/messages'));
    assert.ok(req.headers['x-api-key'] === 'sk-ant-test' || req.headers.authorization === 'Bearer sk-ant-test');
    assert.equal(body.model, 'claude-opus-5-5');
    assert.equal(body.fallbacks, 'default');
    assert.equal(body.output_config.format.type, 'json_schema');
    const reply = (obj) => ({ body: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 10, output_tokens: 10 } } });
    if (/community manager/.test(body.system)) {
      // Texto para publicar: solo recibe las palabras del clip (40–60 s → frases 8 a 11).
      assert.match(body.messages[0].content, /<clip>\nFrase número 8\. Frase número 9\./);
      assert.doesNotMatch(body.messages[0].content, /número 7\.|número 12\./);
      return reply({ title: '  El momento clave  ', description: 'Mira esto hasta el final.', hashtags: ['#viral', 'parati', 'parati', 'con espacio'] });
    }
    assert.match(body.messages[0].content, /\[40\.0-45\.0\] Frase número 8/);
    const clips = [
      { start: 39.7, end: 60.4, title: 'El momento clave', reason: 'Gancho fuerte.', score: 91 },
      { start: 50, end: 70, title: 'Solapado', reason: 'x', score: 60 },
      { start: 5, end: 25, title: 'Intro con humor', reason: 'Divertido.', score: 72 },
    ];
    return { body: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify({ clips }) }], usage: { input_tokens: 10, output_tokens: 10 } } };
  });
  paypal = await mockServer((req, body) => {
    const u = req.url;
    if (u === '/v1/oauth2/token') return { body: { access_token: 'tok', expires_in: 3600 } };
    if (req.method === 'POST' && u === '/v1/billing/subscriptions') {
      const id = `I-TEST${Object.keys(paypalState.subs).length + 1}AAAA`;
      paypalState.subs[id] = { id, plan_id: body.plan_id, custom_id: body.custom_id, status: 'APPROVAL_PENDING' };
      return { status: 201, body: { ...paypalState.subs[id], links: [{ rel: 'approve', href: 'https://paypal.example/approve' }] } };
    }
    let m = u.match(/^\/v1\/billing\/subscriptions\/(I-[A-Z0-9]+)$/);
    if (m) return paypalState.subs[m[1]] ? { body: paypalState.subs[m[1]] } : { status: 404, body: { name: 'RESOURCE_NOT_FOUND' } };
    m = u.match(/^\/v1\/billing\/subscriptions\/(I-[A-Z0-9]+)\/cancel$/);
    if (m) { paypalState.subs[m[1]].status = 'CANCELLED'; return { status: 204 }; }
    if (u === '/v1/notifications/verify-webhook-signature') return { body: { verification_status: paypalState.verify } };
    if (u === '/v1/catalogs/products') return { status: 201, body: { id: 'PROD-1', ...body } };
    if (u === '/v1/billing/plans') {
      paypalState.plans = [...(paypalState.plans || []), body];
      return { status: 201, body: { id: `P-${body.billing_cycles[0].frequency.interval_unit}`, ...body } };
    }
    if (u === '/v1/notifications/webhooks') { paypalState.webhook = body; return { status: 201, body: { id: 'WH-NEW', ...body } }; }
    return { status: 404, body: {} };
  });
  ctx = await startApp({
    OPENAI_API_KEY: 'sk-test-openai', OPENAI_BASE_URL: `${openai.url}/v1`,
    ANTHROPIC_API_KEY: 'sk-ant-test', ANTHROPIC_BASE_URL: anthropic.url,
    PAYPAL_CLIENT_ID: 'cid', PAYPAL_CLIENT_SECRET: 'sec', PAYPAL_API_BASE: paypal.url,
    PAYPAL_PLAN_MONTHLY: 'P-MONTHLY', PAYPAL_PLAN_YEARLY: 'P-YEARLY', PAYPAL_WEBHOOK_ID: 'WH-1',
  });
});
after(async () => { await ctx.close(); openai.close(); anthropic.close(); paypal.close(); });

test('IA: transcripción + selección de momentos + clip con subtítulos', async () => {
  const c = client(ctx.base);
  await c.register('ia@example.com');
  const up = await c.upload(VID);
  assert.equal(up.status, 201);
  const p = await waitFor(async () => {
    const r = await c.get(`/api/projects/${up.body.project.id}`);
    return ['ready', 'error'].includes(r.body.project.status) && r.body;
  });
  assert.equal(p.project.status, 'ready', p.project.statusDetail);
  assert.equal(p.project.detectionMethod, 'ai');
  assert.equal(p.project.hasTranscript, true);
  assert.equal(p.project.language, 'spanish');
  assert.deepEqual(p.clips.map((k) => [k.start, k.end, k.title]), [[5, 25, 'Intro con humor'], [40, 60, 'El momento clave']]);
  assert.ok(p.clips.every((k) => k.subtitles && k.source === 'ai'));

  const clip = p.clips[1];
  await c.post(`/api/clips/${clip.id}/render`, {});
  const k = await waitFor(async () => {
    const x = (await c.get(`/api/projects/${p.project.id}`)).body.clips.find((y) => y.id === clip.id);
    return ['done', 'error'].includes(x.status) && x;
  });
  assert.equal(k.status, 'done', k.statusDetail);
  assert.equal(k.subtitles, true);

  // Texto para publicar generado con IA, guardado en el clip y con límite diario del plan.
  const cp = await c.post(`/api/clips/${clip.id}/copy`);
  assert.equal(cp.status, 200, JSON.stringify(cp.body));
  assert.deepEqual(cp.body.copy, { title: 'El momento clave', description: 'Mira esto hasta el final.', hashtags: ['viral', 'parati', 'conespacio'] });
  assert.equal(cp.body.remaining, 4);
  const again = (await c.get(`/api/projects/${p.project.id}`)).body.clips.find((y) => y.id === clip.id);
  assert.deepEqual(again.postCopy, cp.body.copy);
  assert.equal((await client(ctx.base).post(`/api/clips/${clip.id}/copy`)).status, 401);
  const intruso = client(ctx.base); await intruso.register('intruso-copy@example.com');
  assert.equal((await intruso.post(`/api/clips/${clip.id}/copy`)).status, 404);
  ctx.db.prepare('UPDATE ai_usage SET n=5').run();
  const lim = await c.post(`/api/clips/${clip.id}/copy`);
  assert.equal(lim.status, 429);
  assert.match(lim.body.error, /límite de 5/);
});

test('PayPal: el plan Pro solo se activa si PayPal confirma la suscripción', async () => {
  const c = client(ctx.base);
  const reg = await c.register('pago@example.com');
  const uid = reg.body.user.id;

  const s = await c.post('/api/billing/subscribe', { plan: 'yearly' });
  assert.equal(s.status, 200);
  const subId = s.body.id;
  assert.equal(paypalState.subs[subId].plan_id, 'P-YEARLY');
  assert.equal(paypalState.subs[subId].custom_id, uid);

  // Sin aprobar en PayPal → no se activa.
  let r = await c.post('/api/billing/confirm', { subscriptionId: subId });
  assert.equal(r.status, 402);
  assert.equal((await c.get('/api/me')).body.user.plan, 'free');

  // Id inventado / inexistente → error, sigue gratis.
  assert.notEqual((await c.post('/api/billing/confirm', { subscriptionId: 'I-NOEXISTE123' })).status, 200);
  assert.notEqual((await c.post('/api/billing/confirm', { subscriptionId: '../../x' })).status, 200);

  // Suscripción activa de OTRO usuario → rechazada.
  paypalState.subs['I-OTRAAAAAAA'] = { id: 'I-OTRAAAAAAA', plan_id: 'P-MONTHLY', custom_id: 'otro-usuario', status: 'ACTIVE' };
  assert.equal((await c.post('/api/billing/confirm', { subscriptionId: 'I-OTRAAAAAAA' })).status, 402);

  // Suscripción activa de un plan ajeno → rechazada.
  paypalState.subs['I-AJENOAAAAA'] = { id: 'I-AJENOAAAAA', plan_id: 'P-OTRO', custom_id: uid, status: 'ACTIVE' };
  assert.equal((await c.post('/api/billing/confirm', { subscriptionId: 'I-AJENOAAAAA' })).status, 402);
  assert.equal((await c.get('/api/me')).body.user.plan, 'free');

  // PayPal la marca como ACTIVE → Pro hasta el próximo cobro + gracia.
  const next = new Date(Date.now() + 365 * 864e5).toISOString();
  Object.assign(paypalState.subs[subId], { status: 'ACTIVE', billing_info: { next_billing_time: next } });
  r = await c.post('/api/billing/confirm', { subscriptionId: subId });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.plan, 'pro');
  assert.ok(r.body.user.proUntil > Date.parse(next));
  assert.equal(r.body.user.limits.watermark, false);

  // Webhook con firma no válida → ignorado.
  paypalState.verify = 'FAILURE';
  const ev = { id: 'WH-EVT-1', event_type: 'BILLING.SUBSCRIPTION.SUSPENDED', resource: { id: subId } };
  assert.equal((await c.post('/api/paypal/webhook', ev)).status, 400);
  assert.equal((await c.get('/api/me')).body.user.plan, 'pro');

  // Webhook válido de suspensión → se consulta PayPal y se retira el acceso.
  paypalState.verify = 'SUCCESS';
  paypalState.subs[subId].status = 'SUSPENDED';
  assert.equal((await c.post('/api/paypal/webhook', ev)).status, 200);
  assert.equal((await c.get('/api/me')).body.user.plan, 'free');
  assert.equal((await c.post('/api/paypal/webhook', ev)).body.duplicate, true);

  // Reactivación (pago completado) → vuelve a Pro.
  paypalState.subs[subId].status = 'ACTIVE';
  const ev2 = { id: 'WH-EVT-2', event_type: 'PAYMENT.SALE.COMPLETED', resource: { billing_agreement_id: subId } };
  assert.equal((await c.post('/api/paypal/webhook', ev2)).status, 200);
  assert.equal((await c.get('/api/me')).body.user.plan, 'pro');

  // Cancelación: se cancela en PayPal y se conserva el periodo pagado.
  r = await c.post('/api/billing/cancel');
  assert.equal(r.status, 200);
  assert.equal(paypalState.subs[subId].status, 'CANCELLED');
  assert.equal(r.body.user.plan, 'pro');
  assert.equal(r.body.user.subscription.status, 'CANCELLED');
});

test('script de PayPal crea producto, planes con precios correctos y webhook', async () => {
  const { setupPayPal, WEBHOOK_EVENTS } = await import('../scripts/paypal-setup.js');
  const cfg = { ...ctx.cfg, publicUrl: 'https://viralclip.example' };
  const r = await setupPayPal(cfg);
  assert.deepEqual(r, { productId: 'PROD-1', monthly: 'P-MONTH', yearly: 'P-YEAR', webhookId: 'WH-NEW' });
  const prices = paypalState.plans.map((p) => [p.billing_cycles[0].frequency.interval_unit, p.billing_cycles[0].pricing_scheme.fixed_price]);
  assert.deepEqual(prices, [['MONTH', { value: '9.99', currency_code: 'USD' }], ['YEAR', { value: '79.99', currency_code: 'USD' }]]);
  assert.equal(paypalState.webhook.url, 'https://viralclip.example/api/paypal/webhook');
  assert.equal(paypalState.webhook.event_types.length, WEBHOOK_EVENTS.length);
});
