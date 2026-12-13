import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { JobQueue } from '../src/jobs.js';
import { PayPal } from '../src/paypal.js';
import { createApp } from '../src/app.js';
import { run } from '../src/media.js';

export const quietLog = { info() {}, warn() {}, error: (...a) => console.error(...a) };

// Video de prueba real: patrón de color + tono con ráfagas fuertes en 40–55 s (para que el análisis de audio las encuentre).
export async function makeVideo(file, { seconds = 90, audio = true, w = 1280, h = 720 } = {}) {
  if (fs.existsSync(file)) return file;
  const args = ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=25:duration=${seconds}`];
  if (audio) {
    args.push('-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=44100:duration=${seconds}`,
      '-af', "volume='if(between(t,40,55),1.0,0.05)':eval=frame", '-c:a', 'aac', '-shortest');
  }
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file);
  await run('ffmpeg', args);
  return file;
}

export async function startApp(envOverrides = {}, { mailer = null } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-test-'));
  const cfg = getConfig({ DATA_DIR: dataDir, PORT: '0', MIN_FREE_DISK_MB: '0', AUTO_RENDER: '0', ...envOverrides });
  const db = openDb(cfg.dbFile);
  const queue = new JobQueue(db, cfg, quietLog);
  const paypal = new PayPal(cfg);
  const app = createApp({ cfg, db, queue, paypal, mailer, log: quietLog });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  cfg.publicUrl = base;
  return {
    cfg, db, queue, base,
    app, social: app.locals.social,
    async close() { await queue.idle(); await app.locals.social.idle(); server.close(); db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); },
  };
}

// Cliente HTTP con cookie de sesión.
export function client(base) {
  let cookie = '';
  const req = async (method, url, body, headers = {}) => {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    let payload = body;
    if (body && !(body instanceof FormData)) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(base + url, { method, headers: h, body: payload });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
  };
  return {
    get: (u, h) => req('GET', u, undefined, h), post: (u, b, h) => req('POST', u, b, h),
    patch: (u, b) => req('PATCH', u, b), put: (u, b) => req('PUT', u, b), del: (u, b) => req('DELETE', u, b),
    async upload(file, name = 'video.mp4', fields = {}) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
      fd.append('video', new Blob([fs.readFileSync(file)], { type: 'video/mp4' }), name);
      return req('POST', '/api/projects', fd);
    },
    async register(email, password = 'clave-segura-123', name = 'Prueba') {
      return req('POST', '/api/auth/register', { email, password, name, acceptTerms: true });
    },
  };
}

export async function waitFor(fn, { timeoutMs = 120e3, every = 300 } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error('Tiempo de espera agotado');
    await new Promise((r) => setTimeout(r, every));
  }
}

// Servidor HTTP simulado para APIs externas (solo en pruebas).
export async function mockServer(handler) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    calls.push({ method: req.method, url: req.url, headers: req.headers, raw });
    let json = null;
    try { json = JSON.parse(raw.toString()); } catch { /* multipart u otro */ }
    let out;
    try { out = await handler(req, json, raw); } catch (e) {
      console.error('[mock] aserción fallida:', e.message);
      out = { status: 418, body: { error: e.message } };
    }
    res.writeHead(out.status || 200, { 'content-type': 'application/json', ...(out.headers || {}) });
    res.end(JSON.stringify(out.body ?? {}));
  });
  await new Promise((r) => server.listen(0, r));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, close: () => server.close() };
}
