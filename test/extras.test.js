import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startApp, client, makeVideo, waitFor } from './helpers.js';
import { JobQueue } from '../src/jobs.js';
import { buildAss, CAPTION_STYLES, renderClip } from '../src/media.js';
import { openDb } from '../src/db.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-12s-noaudio.mp4');
let ctx;
before(async () => {
  await makeVideo(VID, { seconds: 12, audio: false, w: 640, h: 360 });
  ctx = await startApp();
});
after(async () => ctx.close());

test('estilos de subtítulos generan ASS distintos', () => {
  const w = [{ word: 'hola', start: 0, end: 0.5 }, { word: 'mundo', start: 0.6, end: 1 }];
  const k = buildAss(w, 0, 5, 720, 1280, { style: 'karaoke' });
  const c = buildAss(w, 0, 5, 720, 1280, { style: 'clasico', position: 'middle' });
  const b = buildAss(w, 0, 5, 720, 1280, { style: 'caja' });
  assert.match(k, /\{\\c&H003DE6FF&\}HOLA\{\\c&H00FFFFFF&\} MUNDO/); // palabra activa en amarillo
  assert.match(k, /HOLA \{\\c&H003DE6FF&\}MUNDO/);
  assert.match(buildAss(w, 0, 5, 720, 1280, { style: 'resalte' }), /\\3c&H00552DFF&\\bord\d+\\shad0\}HOLA/); // marcador detrás
  assert.doesNotMatch(buildAss(w, 0, 5, 720, 1280, { style: 'palabra' }), /HOLA MUNDO|HOLA \{/); // una palabra cada vez
  for (const key of Object.keys(CAPTION_STYLES)) { // todos los estilos generan un ASS válido con su fuente
    const a = buildAss(w, 0, 5, 720, 1280, { style: key });
    assert.match(a, new RegExp(`Style: Main,${CAPTION_STYLES[key].font},\\d+,&H[0-9A-F]{8},`), key);
    assert.match(a, /Dialogue: .*HOLA|Dialogue: .*hola/i, key);
  }
  assert.doesNotMatch(c, /\\k/);
  assert.match(c, /hola mundo/);
  assert.match(c, /,5,\d+,\d+,0,1$/m); // alineación central, margen 0
  assert.match(b, /,3,\d+,0,2,/); // BorderStyle 3 = caja
  assert.equal(buildAss(w, 0, 5, 720, 1280, { style: 'inexistente' }), k);
});

test('ZIP con todos los clips, estilos y progreso del render', async () => {
  const c = client(ctx.base);
  await c.register('zip@example.com');
  const up = await c.upload(VID, 'Mi Video Ñandú.mp4');
  const p = await waitFor(async () => {
    const r = await c.get(`/api/projects/${up.body.project.id}`);
    return r.body.project.status === 'ready' && r.body;
  });
  assert.equal((await c.get(`/api/projects/${p.project.id}/clips.zip`)).status, 404);

  const ids = [p.clips[0].id, (await c.post(`/api/projects/${p.project.id}/clips`, { start: 0, end: 4, title: 'Segundo' })).body.clip.id];
  for (const id of ids) {
    const r = await c.post(`/api/clips/${id}/render`, { captionStyle: 'caja', captionPos: 'middle' });
    assert.equal(r.body.clip.captionStyle, 'caja');
    assert.equal(r.body.clip.captionPos, 'middle');
  }
  const r3 = await waitFor(async () => {
    const x = (await c.get(`/api/projects/${p.project.id}`)).body.clips;
    return x.every((k) => !ids.includes(k.id) || k.status === 'done') && x;
  });
  assert.equal(r3.filter((k) => k.status === 'done').length, 2);
  assert.equal(p.project.title, 'Mi Video Ñandú');

  const z = await c.get(`/api/projects/${p.project.id}/clips.zip`);
  assert.equal(z.status, 200);
  assert.equal(z.headers.get('content-type'), 'application/zip');
  assert.match(z.headers.get('content-disposition'), /viralclip_Mi_Video_Nandu\.zip/);
  const zf = path.join(os.tmpdir(), `vc-${Date.now()}.zip`);
  fs.writeFileSync(zf, z.body);
  const check = execFileSync('python3', ['-I', '-c',
    'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print("|".join(i.filename+":"+str(i.file_size) for i in z.infolist()))', zf]).toString().trim();
  fs.rmSync(zf);
  const items = check.split('|');
  assert.equal(items.length, 2);
  assert.match(items[0], /^01_.+\.mp4:\d+$/);
  assert.match(items[1], /^02_Segundo\.mp4:\d+$/);

  // Un estilo no válido se ignora (se conserva el anterior).
  const bad = await c.post(`/api/clips/${ids[0]}/render`, { captionStyle: '<script>', captionPos: 'arriba' });
  assert.equal(bad.body.clip.captionStyle, 'caja');
  assert.equal(bad.body.clip.captionPos, 'middle');
  await ctx.queue.idle();

  // Otro usuario no descarga el ZIP.
  const x = client(ctx.base);
  await x.register('zip-ajeno@example.com');
  assert.equal((await x.get(`/api/projects/${p.project.id}/clips.zip`)).status, 404);
});

test('la cola atiende primero a los usuarios Pro', async () => {
  const db = openDb(':memory:');
  const now = Date.now();
  db.prepare("INSERT INTO users (id,email,name,password_hash,plan,pro_until,created_at) VALUES ('f','f@x.co','F','x','free',NULL,?)").run(now);
  db.prepare("INSERT INTO users (id,email,name,password_hash,plan,pro_until,created_at) VALUES ('p','p@x.co','P','x','pro',?,?)").run(now + 864e5, now);
  const proj = (id, u) => db.prepare(`INSERT INTO projects (id,user_id,title,original_name,video_path,duration,width,height,size_bytes,status,created_at)
    VALUES (?,?,'t','t','/x',1,1,1,1,'queued',?)`).run(id, u, now);
  ['a', 'b', 'c'].forEach((id) => proj(id, 'f'));
  proj('z', 'p');
  const order = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const q = new JobQueue(db, { workerConcurrency: 1 }, { error() {} });
  q.analyze = async (id) => { order.push(id); if (id === 'a') await gate; };
  q.push('analyze', 'a'); // ocupa el único worker
  q.push('analyze', 'b');
  q.push('analyze', 'c');
  q.push('analyze', 'z'); // Pro: pasa delante de b y c
  release();
  await q.idle();
  assert.deepEqual(order, ['a', 'z', 'b', 'c']);
});

test('renderClip informa el progreso real de ffmpeg', async () => {
  const out = path.join(os.tmpdir(), `vc-prog-${Date.now()}.mp4`);
  const seen = [];
  await renderClip({ input: VID, out, start: 0, end: 10, resolution: 720, layout: 'crop', watermark: false, hasAudio: false, onProgress: (p) => seen.push(p) });
  fs.rmSync(out);
  assert.ok(seen.length >= 1);
  assert.ok(seen.every((v, i) => i === 0 || v > seen[i - 1]), 'creciente');
  assert.ok(Math.max(...seen) <= 99);
});

test('sin correo configurado la cuenta queda verificada; la migración respeta cuentas antiguas', async () => {
  const c = client(ctx.base);
  const r = await c.register('sinmail@example.com', 'clave-sinmail-123');
  assert.equal(r.body.user.emailVerified, true);

  // Base de datos de una versión anterior (sin la columna email_verified_at).
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-mig-')), 'old.db');
  const { default: Database } = await import('better-sqlite3');
  const old = new Database(file);
  old.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    password_hash TEXT NOT NULL, created_at INTEGER NOT NULL, pro_until INTEGER)`);
  old.prepare("INSERT INTO users VALUES ('u1','vieja@example.com','Vieja','x',123,NULL)").run();
  old.close();
  const db = openDb(file);
  assert.equal(db.prepare("SELECT email_verified_at FROM users WHERE id='u1'").get().email_verified_at, 123);
  db.close();
});

test('healthz, disco lleno, copias de seguridad y apagado ordenado', async () => {
  const h = await client(ctx.base).get('/healthz');
  assert.equal(h.status, 200);
  assert.deepEqual([h.body.ok, h.body.db, h.body.ffmpeg, h.body.diskOk], [true, true, true, true]);

  // Con el disco "lleno" (umbral imposible) el servicio se marca no disponible y no acepta subidas.
  const full = await startApp({ MIN_FREE_DISK_MB: String(1e12) });
  try {
    assert.equal((await client(full.base).get('/healthz')).status, 503);
    const c = client(full.base);
    await c.register('lleno@example.com');
    assert.equal((await c.upload(VID)).status, 507);
  } finally { await full.close(); }

  // Copias: conserva solo las últimas N y son bases de datos válidas.
  const { backupDb } = await import('../src/backup.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-bk-'));
  for (let i = 0; i < 4; i++) await backupDb(ctx.db, dir, 2, new Date(Date.UTC(2026, 0, 1 + i)));
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['viralclip-2026-01-03T00-00-00-000Z.db', 'viralclip-2026-01-04T00-00-00-000Z.db']);
  const copy = openDb(path.join(dir, files[1]));
  assert.ok(copy.prepare("SELECT 1 FROM users WHERE email='sinmail@example.com'").get());
  copy.close();

  // stop(): no arranca trabajos nuevos; los pendientes quedan en cola para el próximo arranque.
  const db = openDb(':memory:');
  const q = new JobQueue(db, { workerConcurrency: 1 }, { error() {} });
  assert.equal(await q.stop(100), true);
  q.push('render', 'x');
  assert.deepEqual(q.stats(), { active: 0, waiting: 0, live: 0 });
  db.close();
});

test('SEO: etiquetas para compartir con URL absoluta, robots.txt y sitemap.xml', async () => {
  const site = await startApp({ PUBLIC_URL: 'https://viralclip.example' });
  try {
    for (const u of ['/', '/cualquier/ruta']) {
      const r = await fetch(site.base + u);
      const html = await r.text();
      assert.match(html, /<meta property="og:image" content="https:\/\/viralclip\.example\/og\.jpg">/);
      assert.match(html, /<link rel="canonical" href="https:\/\/viralclip\.example\/">/);
      assert.doesNotMatch(html, /%PUBLIC_URL%/);
    }
    const og = await fetch(`${site.base}/og.jpg`);
    assert.equal(og.headers.get('content-type'), 'image/jpeg');
    site.cfg.publicUrl = 'https://viralclip.example'; // el ayudante de pruebas la cambia a 127.0.0.1
    const robots = await (await fetch(`${site.base}/robots.txt`)).text();
    assert.match(robots, /Disallow: \/api\//);
    assert.match(robots, /Sitemap: https:\/\/viralclip\.example\/sitemap\.xml/);
    const sm = await (await fetch(`${site.base}/sitemap.xml`)).text();
    assert.match(sm, /<loc>https:\/\/viralclip\.example\/<\/loc>/);
  } finally { await site.close(); }
});

test('subtítulos: nunca dos frases a la vez, aunque la transcripción repita palabras o vuelva atrás', async () => {
  const { buildAss, cleanWords } = await import('../src/media.js');
  const w = (word, start, end) => ({ word, start, end });
  const words = [w('Hagas', 1, 1.4), w('de', 1.4, 1.6), w('baile.', 1.6, 2.4), w('Hagas', 1.5, 1.9), w('Este', 2.3, 2.6),
    w('corazón', 2.6, 3.1), w('corazón', 2.9, 3.3), w('tiene', 3.2, 3.6), w('dueño.', 3.6, 5)];
  const clean = cleanWords(words);
  assert.deepEqual(clean.map((x) => x.word), ['Hagas', 'de', 'Hagas', 'baile.', 'Este', 'corazón', 'tiene', 'dueño.']);
  for (const style of ['karaoke', 'palabra', 'clasico', 'resalte']) {
    const ass = buildAss(words, 0, 6, 720, 1280, { style });
    const ev = ass.split('\n').filter((l) => l.startsWith('Dialogue:')).map((l) => {
      const [, s, e] = l.split(',');
      const t = (x) => { const [h, m, sec] = x.split(':'); return +h * 3600 + +m * 60 + +sec; };
      return [t(s), t(e)];
    });
    ev.forEach(([s, e], i) => {
      assert.ok(e > s, `${style}: evento vacío`);
      if (i) assert.ok(s >= ev[i - 1][1] - 0.001, `${style}: dos subtítulos a la vez en ${s}`);
    });
  }
});

test('transcripción: descarta frases inventadas (sin voz o repetitivas)', async () => {
  const { hallucinated } = await import('../src/ai.js');
  assert.equal(hallucinated({ text: 'Hola a todos', no_speech_prob: 0.1, avg_logprob: -0.3, compression_ratio: 1.2 }), false);
  assert.equal(hallucinated({ text: 'Gracias por ver el video', no_speech_prob: 0.9, avg_logprob: -1.2, compression_ratio: 1.1 }), true);
  assert.equal(hallucinated({ text: 'de baile de baile de baile de baile', no_speech_prob: 0.2, avg_logprob: -0.5, compression_ratio: 3.1 }), true);
});

test('audio para transcribir: se conserva el hueco si el audio empieza después que el video', async () => {
  const { extractAudio, run } = await import('../src/media.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-sync-'));
  const src = path.join(dir, 'src.mp4'), out = path.join(dir, 'a.mp3');
  await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=f=600:duration=3',
    '-filter_complex', '[1]adelay=1000|1000[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', src]);
  // Mismo archivo con el audio desplazado en el contenedor (como en las grabaciones de directos).
  const shifted = path.join(dir, 'shift.mp4');
  await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=4', '-itsoffset', '0.8', '-f', 'lavfi', '-i', 'sine=f=600:duration=3',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', shifted]);
  await extractAudio(shifted, out);
  const { err } = await run('ffmpeg', ['-v', 'info', '-i', out, '-af', 'silencedetect=n=-30dB:d=0.2', '-f', 'null', '-']);
  const end = Number((err.match(/silence_end: ([\d.]+)/) || [])[1]);
  assert.ok(end > 0.6 && end < 1.0, `el audio debe empezar hacia 0,8 s (empieza en ${end})`);
});
