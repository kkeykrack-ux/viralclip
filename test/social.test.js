// Publicación en redes con servidores simulados de Google, Meta y TikTok (sin llamadas reales).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, client, makeVideo, mockServer, waitFor } from './helpers.js';
import { composeText, Social } from '../src/social.js';

const VID = path.join(os.tmpdir(), 'vc-fixture-social-4s.mp4');
let ctx, mock, c, uid, clipId, size;
const st = { igStatus: 'FINISHED', googleRefreshed: 0, ytInit: null, ttInit: null, fbFinish: null, igCreate: null };

before(async () => {
  await makeVideo(VID, { seconds: 4, audio: true, w: 360, h: 640 });
  size = fs.statSync(VID).size;
  mock = await mockServer(async (req, json, raw) => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    const form = Object.fromEntries(new URLSearchParams(raw.toString()));
    // --- Google ---
    if (p === '/google/token') {
      if (form.grant_type === 'refresh_token') { st.googleRefreshed++; assert.equal(form.refresh_token, 'g-refresh'); return { body: { access_token: 'g-access-2', expires_in: 3600 } }; }
      assert.equal(form.code, 'g-code'); assert.equal(form.client_secret, 'gsec');
      assert.match(form.redirect_uri, /\/api\/social\/callback\/google$/);
      return { body: { access_token: 'g-access', expires_in: 3600, refresh_token: 'g-refresh' } };
    }
    if (p === '/google/api/channels') return { body: { items: [{ id: 'UC123', snippet: { title: 'Mi Canal' } }] } };
    if (p === '/google/upload/videos') {
      st.ytInit = { json, auth: req.headers.authorization, len: req.headers['x-upload-content-length'] };
      return { headers: { location: `${mock.url}/google/session/1` }, body: {} };
    }
    if (p === '/google/session/1') { assert.equal(raw.length, size); return { body: { id: 'yt999', status: { privacyStatus: 'public' } } }; }
    // --- Meta ---
    if (p === '/meta/graph/v23.0/oauth/access_token') {
      if (u.searchParams.get('grant_type') === 'fb_exchange_token') return { body: { access_token: 'fb-long' } };
      assert.equal(u.searchParams.get('code'), 'm-code');
      return { body: { access_token: 'fb-short' } };
    }
    if (p === '/meta/graph/v23.0/me') return { body: { id: '1', name: 'Ana' } };
    if (p === '/meta/graph/v23.0/me/accounts') {
      assert.equal(u.searchParams.get('access_token'), 'fb-long');
      return { body: { data: [{ id: 'PAGE1', name: 'Mi Página', access_token: 'page-tok', instagram_business_account: { id: 'IG1', username: 'ana.ig' } }] } };
    }
    if (p === '/meta/graph/v23.0/PAGE1/video_reels') {
      if (form.upload_phase === 'start') return { body: { video_id: 'FBV1', upload_url: `${mock.url}/meta/rupload/video-upload/v23.0/FBV1` } };
      st.fbFinish = form; return { body: { success: true } };
    }
    if (p === '/meta/rupload/video-upload/v23.0/FBV1' || p === '/meta/rupload/ig-api-upload/v23.0/IGC1') {
      assert.equal(req.headers.authorization, 'OAuth page-tok');
      assert.equal(req.headers.offset, '0'); assert.equal(req.headers.file_size, String(size)); assert.equal(raw.length, size);
      return { body: { success: true } };
    }
    if (p === '/meta/graph-video/v23.0/PAGE1/videos') {
      const body = raw.toString('latin1');
      assert.match(body, /name="access_token"\r\n\r\npage-tok/); assert.match(body, /name="source"; filename="clip.mp4"/);
      return { body: { id: 'FBLONG' } };
    }
    if (p === '/meta/graph/v23.0/FBV1') return { body: { status: { video_status: 'ready' } } };
    if (p === '/meta/graph/v23.0/IG1/media') { st.igCreate = form; return { body: { id: 'IGC1', uri: `${mock.url}/meta/rupload/ig-api-upload/v23.0/IGC1` } }; }
    if (p === '/meta/graph/v23.0/IGC1') return { body: { status_code: st.igStatus, status: st.igStatus === 'ERROR' ? 'Error: formato' : '' } };
    if (p === '/meta/graph/v23.0/IG1/media_publish') { assert.equal(form.creation_id, 'IGC1'); return { body: { id: 'IGM1' } }; }
    if (p === '/meta/graph/v23.0/IGM1') return { body: { permalink: 'https://www.instagram.com/reel/abc/' } };
    // --- TikTok ---
    if (p === '/tiktok/api/v2/oauth/token/') return { body: { access_token: 't-access', expires_in: 86400, refresh_token: 't-refresh', open_id: 'OPEN1' } };
    if (p === '/tiktok/api/v2/user/info/') return { body: { data: { user: { display_name: 'ana_tt' } }, error: { code: 'ok' } } };
    if (p === '/tiktok/api/v2/post/publish/creator_info/query/') return { body: { data: { privacy_level_options: ['SELF_ONLY'], max_video_post_duration_sec: 600 }, error: { code: 'ok' } } };
    if (p === '/tiktok/api/v2/post/publish/video/init/') {
      st.ttInit = json;
      return { body: { data: { publish_id: 'PUB1', upload_url: `${mock.url}/tiktok/up/1` }, error: { code: 'ok' } } };
    }
    if (p === '/tiktok/up/1') { assert.equal(req.headers['content-range'], `bytes 0-${size - 1}/${size}`); assert.equal(raw.length, size); return { status: 201, body: {} }; }
    if (p === '/tiktok/api/v2/post/publish/status/fetch/') return { body: { data: { status: 'PUBLISH_COMPLETE' }, error: { code: 'ok' } } };
    return { status: 404, body: { error: `sin ruta ${p}` } };
  });
  ctx = await startApp({
    SOCIAL_TEST_BASE: mock.url, ADMIN_EMAILS: 'social@example.com',
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsec', META_APP_ID: 'mid', META_APP_SECRET: 'msec', TIKTOK_CLIENT_KEY: 'tk', TIKTOK_CLIENT_SECRET: 'tsec',
  });
  ctx.social.pollMs = 20;
  c = client(ctx.base);
  await c.register('social@example.com');
  uid = ctx.db.prepare('SELECT id FROM users').get().id;
  // Proyecto con un clip ya generado.
  const out = path.join(ctx.cfg.dataDir, 'clip.mp4');
  fs.copyFileSync(VID, out);
  ctx.db.prepare(`INSERT INTO projects (id,user_id,title,original_name,video_path,duration,width,height,size_bytes,status,created_at)
    VALUES ('P1',?,'Proyecto','v.mp4',?,4,360,640,1,'ready',?)`).run(uid, out, Date.now());
  ctx.db.prepare(`INSERT INTO clips (id,project_id,user_id,title,start_sec,end_sec,source,status,output_path,created_at,rendered_at)
    VALUES ('C1','P1',?,'Mi gran momento',0,4,'manual','done',?,?,?)`).run(uid, out, Date.now(), Date.now());
  clipId = 'C1';
});
after(async () => { await ctx.close(); mock.close(); });

// Sigue el flujo OAuth como lo haría el navegador: /connect → red social → /callback.
async function connect(provider, code) {
  const r = await fetch(`${ctx.base}/api/social/connect/${provider}`, { redirect: 'manual', headers: { cookie: await cookie() } });
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('location'));
  assert.ok(loc.href.startsWith(`${mock.url}/${provider}`), loc.href);
  const state = loc.searchParams.get('state');
  assert.equal(loc.searchParams.get('redirect_uri'), `${ctx.base}/api/social/callback/${provider}`);
  const cb = await fetch(`${ctx.base}/api/social/callback/${provider}?code=${code}&state=${state}`, { redirect: 'manual', headers: { cookie: await cookie() } });
  return decodeURIComponent(cb.headers.get('location'));
}
let ck;
async function cookie() {
  if (ck) return ck;
  const r = await fetch(`${ctx.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'social@example.com', password: 'clave-segura-123' }) });
  ck = r.headers.get('set-cookie').split(';')[0];
  return ck;
}

test('composeText adapta título y texto a cada red', () => {
  const yt = composeText('youtube', { title: 'Hola <mundo>', description: 'Texto', hashtags: ['viral', 'humor'] });
  assert.equal(yt.title, 'Hola mundo #Shorts');
  assert.match(yt.description, /#viral #humor/);
  const ig = composeText('instagram', { title: 'T', description: '', hashtags: Array.from({ length: 40 }, (_, i) => `h${i}`) });
  assert.equal(ig.caption.match(/#/g).length, 30);
});

test('sin conectar: estado de las redes y sin destinos', async () => {
  const r = await c.get('/api/social');
  assert.equal(r.status, 200);
  assert.equal(r.body.providers.google.configured, true);
  assert.equal(r.body.providers.google.connected, false);
  assert.deepEqual(r.body.targets, []);
  assert.match(r.body.redirectUris.tiktok, /\/api\/social\/callback\/tiktok$/);
  const p = await c.post(`/api/clips/${clipId}/publish`, { targets: [{ network: 'youtube', targetId: 'me' }], title: 'x' });
  assert.equal(p.status, 400);
});

test('un estado OAuth falso no conecta nada', async () => {
  const cb = await fetch(`${ctx.base}/api/social/callback/google?code=g-code&state=inventado`, { redirect: 'manual', headers: { cookie: await cookie() } });
  assert.match(decodeURIComponent(cb.headers.get('location')), /error=El enlace de conexión caducó/);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM social_accounts').get().n, 0);
});

test('conecta YouTube, Facebook/Instagram y TikTok; guarda los tokens cifrados', async () => {
  assert.match(await connect('google', 'g-code'), /#\/cuenta\?red=google&ok=Mi Canal/);
  assert.match(await connect('meta', 'm-code'), /ok=Ana/);
  assert.match(await connect('tiktok', 't-code'), /ok=ana_tt/);
  const rows = ctx.db.prepare('SELECT * FROM social_accounts').all();
  assert.equal(rows.length, 3);
  for (const r of rows) assert.ok(!/access|tok|refresh/.test(r.data_enc), 'los tokens no deben verse en la base de datos');
  const s = (await c.get('/api/social')).body;
  assert.deepEqual(s.targets.map((t) => `${t.network}:${t.targetId}:${t.name}`),
    ['youtube:me:Mi Canal', 'facebook:PAGE1:Mi Página', 'instagram:IG1:@ana.ig', 'tiktok:me:ana_tt']);
});

test('publica el clip en las 4 redes', async () => {
  const targets = (await c.get('/api/social')).body.targets.map((t) => ({ network: t.network, targetId: t.targetId }));
  const r = await c.post(`/api/clips/${clipId}/publish`, { targets, title: 'Mi título', description: 'Descripción', hashtags: '#viral #humor', privacy: 'public' });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  assert.equal(r.body.publications.length, 4);
  const pubs = await waitFor(async () => {
    const x = (await c.get(`/api/clips/${clipId}/publications`)).body.publications;
    return x.every((p) => p.status === 'done' || p.status === 'error') && x;
  }, { timeoutMs: 20e3 });
  for (const p of pubs) assert.equal(p.status, 'done', `${p.network}: ${p.detail}`);
  const by = Object.fromEntries(pubs.map((p) => [p.network, p]));
  assert.equal(by.youtube.url, 'https://www.youtube.com/shorts/yt999');
  assert.equal(by.facebook.url, 'https://www.facebook.com/reel/FBV1');
  assert.equal(by.instagram.url, 'https://www.instagram.com/reel/abc/');
  assert.match(by.tiktok.detail, /Solo yo/);
  assert.equal(st.ytInit.json.snippet.title, 'Mi título #Shorts');
  assert.deepEqual(st.ytInit.json.snippet.tags, ['viral', 'humor']);
  assert.equal(st.ytInit.json.status.privacyStatus, 'public');
  assert.equal(st.ytInit.len, String(size));
  assert.equal(st.fbFinish.video_state, 'PUBLISHED');
  assert.match(st.fbFinish.description, /Mi título\n\nDescripción\n\n#viral #humor/);
  assert.equal(st.igCreate.media_type, 'REELS');
  assert.equal(st.ttInit.post_info.privacy_level, 'SELF_ONLY');
  assert.equal(st.ttInit.source_info.video_size, size);
  assert.equal(st.ttInit.source_info.total_chunk_count, 1);
  // El proyecto devuelve las publicaciones de cada clip.
  const proj = await c.get('/api/projects/P1');
  assert.equal(proj.body.clips[0].publications.length, 4);
});

test('renueva el token de YouTube caducado y muestra errores claros', async () => {
  // Fuerza la caducidad del token de Google.
  const social = ctx.social;
  const row = ctx.db.prepare("SELECT data_enc FROM social_accounts WHERE provider='google'").get();
  const box = (await import('../src/social.js')).sealer(ctx.cfg);
  const data = box.open(row.data_enc);
  ctx.db.prepare("UPDATE social_accounts SET data_enc=? WHERE provider='google'").run(box.seal({ ...data, exp: Date.now() - 1000 }));
  st.igStatus = 'ERROR';
  const r = await c.post(`/api/clips/${clipId}/publish`, { targets: [{ network: 'youtube', targetId: 'me' }, { network: 'instagram', targetId: 'IG1' }], title: 'Otra' });
  assert.equal(r.status, 202);
  const pubs = await waitFor(async () => {
    const x = (await c.get(`/api/clips/${clipId}/publications`)).body.publications.slice(-2);
    return x.every((p) => p.status === 'done' || p.status === 'error') && x;
  }, { timeoutMs: 20e3 });
  assert.equal(st.googleRefreshed, 1);
  assert.equal(pubs.find((p) => p.network === 'youtube').status, 'done');
  const ig = pubs.find((p) => p.network === 'instagram');
  assert.equal(ig.status, 'error');
  assert.match(ig.detail, /Instagram no pudo procesar el video/);
  assert.ok(social);
});

test('Facebook: un clip de más de 90 s se publica como video de la página', async () => {
  ctx.db.prepare("UPDATE clips SET end_sec=100 WHERE id='C1'").run();
  const r = await c.post(`/api/clips/${clipId}/publish`, { targets: [{ network: 'facebook', targetId: 'PAGE1' }], title: 'Largo' });
  assert.equal(r.status, 202);
  const pub = await waitFor(async () => {
    const x = (await c.get(`/api/clips/${clipId}/publications`)).body.publications.at(-1);
    return x.status !== 'queued' && x.status !== 'uploading' && x;
  }, { timeoutMs: 20e3 });
  ctx.db.prepare("UPDATE clips SET end_sec=4 WHERE id='C1'").run();
  assert.equal(pub.status, 'done', pub.detail);
  assert.equal(pub.url, 'https://www.facebook.com/PAGE1/videos/FBLONG');
  assert.match(pub.detail, /más de 90 s/);
});

test('no publica en redes de otra persona ni clips sin generar', async () => {
  const bad = await c.post(`/api/clips/${clipId}/publish`, { targets: [{ network: 'facebook', targetId: 'OTRA' }], title: 'x' });
  assert.equal(bad.status, 400);
  const other = client(ctx.base);
  await other.register('otra@example.com');
  const r = await other.post(`/api/clips/${clipId}/publish`, { targets: [{ network: 'youtube', targetId: 'me' }], title: 'x' });
  assert.equal(r.status, 404);
});

test('mientras se publica no se puede volver a generar ni borrar el clip', async () => {
  ctx.db.prepare(`INSERT INTO publications (id, clip_id, user_id, network, target_id, target_name, status, detail, options, created_at, updated_at)
    VALUES ('B1','C1',?,'youtube','me','Mi Canal','uploading','Subiendo…','{}',?,?)`).run(uid, Date.now(), Date.now());
  assert.equal((await c.post(`/api/clips/${clipId}/render`, {})).status, 409);
  assert.equal((await c.del(`/api/clips/${clipId}`)).status, 409);
  const again = await c.post(`/api/clips/${clipId}/publish`, { targets: [{ network: 'youtube', targetId: 'me' }], title: 'x' });
  assert.equal(again.status, 409);
  ctx.db.prepare("DELETE FROM publications WHERE id='B1'").run();
});

test('tras un reinicio no repite subidas a medias (evita duplicados)', async () => {
  ctx.db.prepare(`INSERT INTO publications (id, clip_id, user_id, network, target_id, target_name, status, detail, options, created_at, updated_at)
    VALUES ('X1','C1',?,'youtube','me','Mi Canal','uploading','Subiendo…','{}',?,?)`).run(uid, Date.now(), Date.now());
  const s2 = new Social(ctx.db, ctx.cfg, { error() {} });
  s2.resume();
  await s2.idle();
  const x = ctx.db.prepare("SELECT status, detail FROM publications WHERE id='X1'").get();
  assert.equal(x.status, 'error');
  assert.match(x.detail, /reinicio/);
});

test('desconectar una red la quita de los destinos', async () => {
  const r = await c.del('/api/social/tiktok');
  assert.equal(r.status, 200);
  const s = (await c.get('/api/social')).body;
  assert.equal(s.providers.tiktok.connected, false);
  assert.ok(!s.targets.some((t) => t.network === 'tiktok'));
});
