// Publicar clips en YouTube (Shorts), Facebook (Reels de páginas), Instagram (Reels) y TikTok.
// Cada usuario conecta sus cuentas con el inicio de sesión oficial de cada red (OAuth): nunca vemos su contraseña.
// Los tokens se guardan cifrados (AES-256-GCM). Las subidas se hacen en segundo plano y su estado queda en «publications».
import crypto from 'node:crypto';
import fs from 'node:fs';
import { newId } from './util.js';

export const NETWORKS = {
  youtube: { name: 'YouTube', provider: 'google' },
  facebook: { name: 'Facebook', provider: 'meta' },
  instagram: { name: 'Instagram', provider: 'meta' },
  tiktok: { name: 'TikTok', provider: 'tiktok' },
};
export const PROVIDERS = {
  google: { name: 'YouTube', networks: ['youtube'] },
  meta: { name: 'Facebook e Instagram', networks: ['facebook', 'instagram'] },
  tiktok: { name: 'TikTok', networks: ['tiktok'] },
};

const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
const META_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'business_management', 'instagram_basic', 'instagram_content_publish'];
const TIKTOK_SCOPES = ['user.info.basic', 'video.publish'];
const FB_REEL_MAX_SEC = 90; // Facebook acepta Reels de hasta 90 s; si es más largo se publica como video de la página.

export class SocialError extends Error {
  constructor(msg, { reconnect = false, status } = {}) { super(msg); this.reconnect = reconnect; this.status = status; }
}

export const providerReady = (cfg, provider) => {
  const s = cfg.social;
  if (provider === 'google') return Boolean(s.google.clientId && s.google.clientSecret);
  if (provider === 'meta') return Boolean(s.meta.appId && s.meta.appSecret);
  if (provider === 'tiktok') return Boolean(s.tiktok.clientKey && s.tiktok.clientSecret);
  return false;
};

// ---------- Cifrado de tokens ----------
function loadKey(cfg) {
  if (cfg.social.secret) return crypto.createHash('sha256').update(cfg.social.secret).digest();
  const f = cfg.social.keyFile;
  if (fs.existsSync(f)) return Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
  const k = crypto.randomBytes(32);
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  fs.writeFileSync(f, k.toString('hex'), { mode: 0o600 });
  return k;
}
export function sealer(cfg) {
  let key = null;
  const k = () => (key ??= loadKey(cfg));
  return {
    seal(obj) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', k(), iv);
      const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
    },
    open(s) {
      const b = Buffer.from(s, 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', k(), b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    },
  };
}

// ---------- HTTP ----------
async function http(url, { method = 'GET', headers = {}, body, form, json, timeoutMs = 60e3, raw = false } = {}) {
  const h = { ...headers };
  let payload = body;
  if (form) { h['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
  if (json) { h['Content-Type'] = 'application/json; charset=UTF-8'; payload = JSON.stringify(json); }
  let r;
  try {
    r = await fetch(url, { method, headers: h, body: payload, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
  } catch (e) {
    throw new SocialError(e.name === 'TimeoutError' ? 'La red social tardó demasiado en responder. Inténtalo de nuevo.' : 'No se pudo conectar con la red social. Revisa tu conexión a internet.');
  }
  if (raw) return r;
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 300) }; }
  return { ok: r.ok, status: r.status, data, headers: r.headers };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hashtagText = (tags) => tags.map((t) => `#${t}`).join(' ');

// Texto final de cada red a partir de título, descripción y hashtags.
export function composeText(network, { title, description, hashtags }) {
  const tags = hashtags.slice(0, network === 'instagram' ? 30 : 15);
  const ht = hashtagText(tags);
  if (network === 'youtube') {
    let t = title.replace(/[<>]/g, '').trim() || 'Clip';
    if (!/#shorts\b/i.test(t) && t.length <= 92) t = `${t} #Shorts`;
    return { title: t.slice(0, 100), description: [description, ht].filter(Boolean).join('\n\n').replace(/[<>]/g, '').slice(0, 4900), tags: tags.slice(0, 15) };
  }
  if (network === 'tiktok') return { caption: [title, description, ht].filter(Boolean).join('\n\n').slice(0, 2200) };
  return { caption: [title, description, ht].filter(Boolean).join('\n\n').slice(0, 2200) };
}

export class Social {
  constructor(db, cfg, log = console) {
    this.db = db; this.cfg = cfg; this.log = log;
    this.box = sealer(cfg);
    this.states = new Map(); // estado OAuth → { userId, provider, exp }
    this.running = 0; this.max = 2; this.active = new Set(); this.waiters = [];
    this.stopped = false;
    this.pollMs = 3000;
  }

  redirectUri(provider) { return `${this.cfg.publicUrl}/api/social/callback/${provider}`; }

  // ---------- Conexión de cuentas ----------
  authUrl(provider, userId) {
    if (!PROVIDERS[provider]) throw new SocialError('Red no válida.', { status: 404 });
    if (!providerReady(this.cfg, provider)) throw new SocialError(`${PROVIDERS[provider].name} todavía no está activado en este servidor.`, { status: 503 });
    const now = Date.now();
    for (const [k, v] of this.states) if (v.exp < now) this.states.delete(k);
    const state = crypto.randomBytes(24).toString('hex');
    this.states.set(state, { userId, provider, exp: now + 15 * 60e3 });
    const s = this.cfg.social;
    const redirect_uri = this.redirectUri(provider);
    let base, params;
    if (provider === 'google') {
      base = s.google.authUrl;
      params = { client_id: s.google.clientId, redirect_uri, response_type: 'code', scope: GOOGLE_SCOPES.join(' '), access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'true', state };
    } else if (provider === 'meta') {
      base = s.meta.dialogUrl;
      params = { client_id: s.meta.appId, redirect_uri, response_type: 'code', scope: META_SCOPES.join(','), state };
    } else {
      base = s.tiktok.authUrl;
      params = { client_key: s.tiktok.clientKey, redirect_uri, response_type: 'code', scope: TIKTOK_SCOPES.join(','), state, disable_auto_auth: '1' };
    }
    return `${base}?${new URLSearchParams(params)}`;
  }

  async callback(provider, query, userId) {
    const st = this.states.get(String(query.state || ''));
    if (!st || st.provider !== provider || st.exp < Date.now() || st.userId !== userId) {
      throw new SocialError('El enlace de conexión caducó o no es válido. Vuelve a pulsar «Conectar».');
    }
    this.states.delete(String(query.state));
    if (query.error || !query.code) {
      throw new SocialError(/denied|cancel/i.test(`${query.error} ${query.error_description || ''}`)
        ? 'Cancelaste el permiso. No se conectó la cuenta.'
        : `La red social no dio permiso: ${String(query.error_description || query.error || 'sin código').slice(0, 150)}`);
    }
    const acc = provider === 'google' ? await this.#googleConnect(query.code)
      : provider === 'meta' ? await this.#metaConnect(query.code) : await this.#tiktokConnect(query.code);
    const now = Date.now();
    this.db.prepare(`INSERT INTO social_accounts (user_id, provider, name, external_id, data_enc, needs_reconnect, created_at, updated_at)
      VALUES (?,?,?,?,?,0,?,?) ON CONFLICT(user_id, provider) DO UPDATE SET name=excluded.name, external_id=excluded.external_id,
      data_enc=excluded.data_enc, needs_reconnect=0, updated_at=excluded.updated_at`)
      .run(userId, provider, acc.name, acc.externalId, this.box.seal(acc.data), now, now);
    return acc;
  }

  disconnect(userId, provider) {
    return this.db.prepare('DELETE FROM social_accounts WHERE user_id=? AND provider=?').run(userId, provider).changes > 0;
  }

  #account(userId, provider) {
    const row = this.db.prepare('SELECT * FROM social_accounts WHERE user_id=? AND provider=?').get(userId, provider);
    if (!row) return null;
    let data;
    try { data = this.box.open(row.data_enc); } catch { data = null; }
    return { ...row, data };
  }
  #saveData(userId, provider, data) {
    this.db.prepare('UPDATE social_accounts SET data_enc=?, updated_at=? WHERE user_id=? AND provider=?').run(this.box.seal(data), Date.now(), userId, provider);
  }
  #needsReconnect(userId, provider) {
    this.db.prepare('UPDATE social_accounts SET needs_reconnect=1 WHERE user_id=? AND provider=?').run(userId, provider);
  }

  // Estado de las redes de un usuario (sin tokens): lo que ve la interfaz.
  status(userId) {
    const out = {};
    for (const [p, info] of Object.entries(PROVIDERS)) {
      const a = this.#account(userId, p);
      const o = { name: info.name, networks: info.networks, configured: providerReady(this.cfg, p), connected: Boolean(a?.data), account: a?.name || null, needsReconnect: Boolean(a?.needs_reconnect) || (a && !a.data) };
      if (p === 'meta' && a?.data) {
        o.pages = a.data.pages.map((pg) => ({ id: pg.id, name: pg.name }));
        o.instagram = a.data.pages.filter((pg) => pg.ig).map((pg) => ({ id: pg.ig.id, name: `@${pg.ig.username}`, page: pg.name }));
      }
      out[p] = o;
    }
    return out;
  }

  // Destinos donde se puede publicar ahora: [{ network, targetId, name }].
  targets(userId) {
    const st = this.status(userId), out = [];
    if (st.google.connected) out.push({ network: 'youtube', targetId: 'me', name: st.google.account });
    if (st.meta.connected) {
      for (const pg of st.meta.pages) out.push({ network: 'facebook', targetId: pg.id, name: pg.name });
      for (const ig of st.meta.instagram) out.push({ network: 'instagram', targetId: ig.id, name: ig.name });
    }
    if (st.tiktok.connected) out.push({ network: 'tiktok', targetId: 'me', name: st.tiktok.account });
    return out;
  }

  // ---------- Google / YouTube ----------
  async #googleToken(form) {
    const g = this.cfg.social.google;
    const r = await http(g.tokenUrl, { method: 'POST', form: { client_id: g.clientId, client_secret: g.clientSecret, ...form } });
    if (!r.ok || !r.data.access_token) {
      if (r.data.error === 'invalid_grant') throw new SocialError('El permiso de YouTube caducó o fue retirado. Vuelve a conectar YouTube en Cuenta.', { reconnect: true });
      if (r.data.error === 'invalid_client') throw new SocialError('Las claves de Google del servidor no son válidas (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).');
      throw new SocialError(`Google rechazó la conexión: ${r.data.error_description || r.data.error || `HTTP ${r.status}`}`);
    }
    return r.data;
  }
  async #googleConnect(code) {
    const t = await this.#googleToken({ code, grant_type: 'authorization_code', redirect_uri: this.redirectUri('google') });
    if (!t.refresh_token) throw new SocialError('Google no entregó permiso permanente. Quita el acceso de la app en myaccount.google.com/permissions y vuelve a conectar.');
    const r = await http(`${this.cfg.social.google.apiBase}/channels?part=snippet&mine=true`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    if (!r.ok) throw new SocialError(googleError(r));
    const ch = r.data.items?.[0];
    if (!ch) throw new SocialError('Esta cuenta de Google no tiene canal de YouTube. Crea tu canal en youtube.com y vuelve a conectar.');
    return { name: ch.snippet?.title || 'Mi canal', externalId: ch.id, data: { access: t.access_token, exp: Date.now() + (t.expires_in || 3600) * 1000, refresh: t.refresh_token } };
  }
  async #googleAccess(userId) {
    const a = this.#account(userId, 'google');
    if (!a?.data) throw new SocialError('Conecta tu canal de YouTube en Cuenta → Redes sociales.', { reconnect: true });
    if (a.data.exp > Date.now() + 120e3) return a.data.access;
    const t = await this.#googleToken({ grant_type: 'refresh_token', refresh_token: a.data.refresh });
    const data = { ...a.data, access: t.access_token, exp: Date.now() + (t.expires_in || 3600) * 1000, refresh: t.refresh_token || a.data.refresh };
    this.#saveData(userId, 'google', data);
    return data.access;
  }
  async #youtube(pub, ctx) {
    const token = await this.#googleAccess(pub.user_id);
    const g = this.cfg.social.google;
    const txt = composeText('youtube', ctx.opts);
    const privacy = ['public', 'unlisted', 'private'].includes(ctx.opts.privacy) ? ctx.opts.privacy : 'public';
    const init = await http(`${g.uploadBase}/videos?uploadType=resumable&part=snippet,status`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Upload-Content-Length': String(ctx.size), 'X-Upload-Content-Type': 'video/mp4' },
      json: {
        snippet: { title: txt.title, description: txt.description, tags: txt.tags, categoryId: '22' },
        status: { privacyStatus: privacy, selfDeclaredMadeForKids: false },
      },
    });
    const loc = init.headers.get('location');
    if (!init.ok || !loc) throw new SocialError(googleError(init));
    ctx.progress('Subiendo a YouTube…');
    const up = await http(loc, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'video/mp4' }, body: ctx.bytes(), timeoutMs: 30 * 60e3 });
    if (!up.ok || !up.data.id) throw new SocialError(googleError(up));
    const id = up.data.id;
    const st = up.data.status || {};
    const note = privacy !== 'public' ? ` (${privacy === 'private' ? 'privado' : 'oculto'})` : st.privacyStatus === 'private' ? ' (privado: Google mantiene privadas las subidas de apps sin verificar)' : '';
    return { externalId: id, url: `https://www.youtube.com/shorts/${id}`, detail: `Publicado en YouTube${note}.` };
  }

  // ---------- Meta: Facebook e Instagram ----------
  async #metaGet(pathAndQuery, token) {
    const sep = pathAndQuery.includes('?') ? '&' : '?';
    const r = await http(`${this.cfg.social.meta.graph}/${pathAndQuery}${sep}access_token=${encodeURIComponent(token)}`);
    if (!r.ok) throw metaError(r);
    return r.data;
  }
  async #metaPost(pathPart, form, base = this.cfg.social.meta.graph) {
    const r = await http(`${base}/${pathPart}`, { method: 'POST', form });
    if (!r.ok) throw metaError(r);
    return r.data;
  }
  async #metaConnect(code) {
    const m = this.cfg.social.meta;
    const q = (o) => new URLSearchParams(o).toString();
    let r = await http(`${m.graph}/oauth/access_token?${q({ client_id: m.appId, client_secret: m.appSecret, redirect_uri: this.redirectUri('meta'), code })}`);
    if (!r.ok || !r.data.access_token) throw metaError(r);
    // Token de larga duración (60 días); los tokens de página obtenidos con él no caducan.
    r = await http(`${m.graph}/oauth/access_token?${q({ grant_type: 'fb_exchange_token', client_id: m.appId, client_secret: m.appSecret, fb_exchange_token: r.data.access_token })}`);
    if (!r.ok || !r.data.access_token) throw metaError(r);
    const userToken = r.data.access_token;
    const me = await this.#metaGet('me?fields=id,name', userToken);
    const acc = await this.#metaGet('me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100', userToken);
    const pages = (acc.data || []).filter((p) => p.access_token).map((p) => ({
      id: String(p.id), name: p.name, token: p.access_token,
      ig: p.instagram_business_account ? { id: String(p.instagram_business_account.id), username: p.instagram_business_account.username || 'instagram' } : null,
    }));
    if (!pages.length) {
      throw new SocialError('Tu Facebook no tiene páginas que podamos usar. Para publicar necesitas una página de Facebook (y, para Instagram, una cuenta profesional vinculada a esa página). Al conectar, marca tus páginas cuando Facebook lo pida.');
    }
    return { name: me.name || 'Facebook', externalId: String(me.id), data: { userToken, pages } };
  }
  #metaPage(userId, pred) {
    const a = this.#account(userId, 'meta');
    if (!a?.data) throw new SocialError('Conecta Facebook e Instagram en Cuenta → Redes sociales.', { reconnect: true });
    const pg = a.data.pages.find(pred);
    if (!pg) throw new SocialError('Esa página o cuenta ya no está disponible. Vuelve a conectar Facebook e Instagram.', { reconnect: true });
    return pg;
  }
  async #ruploadTo(url, token, ctx) {
    const r = await http(url, {
      method: 'POST', body: ctx.bytes(), timeoutMs: 30 * 60e3,
      headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(ctx.size), 'Content-Type': 'application/octet-stream' },
    });
    if (!r.ok) throw metaError(r);
    return r.data;
  }
  async #facebook(pub, ctx) {
    const pg = this.#metaPage(pub.user_id, (p) => p.id === pub.target_id);
    const m = this.cfg.social.meta;
    const { caption } = composeText('facebook', ctx.opts);
    if (ctx.duration > FB_REEL_MAX_SEC) {
      // Más de 90 s: Facebook no lo acepta como Reel; se publica como video normal de la página.
      ctx.progress('Subiendo a Facebook…');
      const fd = new FormData();
      fd.append('access_token', pg.token);
      fd.append('description', caption);
      fd.append('title', ctx.opts.title.slice(0, 250));
      fd.append('source', new Blob([ctx.bytes()], { type: 'video/mp4' }), 'clip.mp4');
      const r = await http(`${m.graphVideo}/${pg.id}/videos`, { method: 'POST', body: fd, timeoutMs: 30 * 60e3 });
      if (!r.ok || !r.data.id) throw metaError(r);
      return { externalId: String(r.data.id), url: `https://www.facebook.com/${pg.id}/videos/${r.data.id}`, detail: `Publicado en Facebook (${pg.name}) como video: dura más de 90 s, el máximo de un Reel.` };
    }
    const start = await this.#metaPost(`${pg.id}/video_reels`, { upload_phase: 'start', access_token: pg.token });
    if (!start.video_id) throw new SocialError('Facebook no aceptó la subida del Reel.');
    ctx.progress('Subiendo a Facebook…');
    await this.#ruploadTo(start.upload_url || `${m.rupload}/video-upload/${m.version}/${start.video_id}`, pg.token, ctx);
    await this.#metaPost(`${pg.id}/video_reels`, { upload_phase: 'finish', video_id: start.video_id, video_state: 'PUBLISHED', description: caption, access_token: pg.token });
    ctx.progress('Facebook está procesando el Reel…');
    for (let i = 0; i < 100; i++) {
      const s = await this.#metaGet(`${start.video_id}?fields=status`, pg.token).catch(() => null);
      const st = s?.status;
      if (st?.video_status === 'error' || st?.processing_phase?.status === 'error' || st?.publishing_phase?.status === 'error') {
        throw new SocialError(`Facebook no pudo procesar el video: ${st.processing_phase?.error?.message || st.publishing_phase?.error?.message || 'formato no válido'}`);
      }
      if (!st || st.publishing_phase?.status === 'complete' || st.video_status === 'ready' || st.video_status === 'published') break;
      await sleep(this.pollMs);
    }
    return { externalId: String(start.video_id), url: `https://www.facebook.com/reel/${start.video_id}`, detail: `Publicado en Facebook (${pg.name}).` };
  }
  async #instagram(pub, ctx) {
    const pg = this.#metaPage(pub.user_id, (p) => p.ig?.id === pub.target_id);
    const m = this.cfg.social.meta;
    const { caption } = composeText('instagram', ctx.opts);
    const c = await this.#metaPost(`${pg.ig.id}/media`, { media_type: 'REELS', upload_type: 'resumable', caption, share_to_feed: 'true', access_token: pg.token });
    if (!c.id) throw new SocialError('Instagram no aceptó la subida del Reel.');
    ctx.progress('Subiendo a Instagram…');
    await this.#ruploadTo(c.uri || `${m.rupload}/ig-api-upload/${m.version}/${c.id}`, pg.token, ctx);
    ctx.progress('Instagram está procesando el Reel…');
    for (let i = 0; ; i++) {
      const s = await this.#metaGet(`${c.id}?fields=status_code,status`, pg.token);
      if (s.status_code === 'FINISHED') break;
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new SocialError(`Instagram no pudo procesar el video: ${s.status || s.status_code}`);
      if (i > 200) throw new SocialError('Instagram tardó demasiado en procesar el video. Inténtalo de nuevo más tarde.');
      await sleep(this.pollMs);
    }
    const pubd = await this.#metaPost(`${pg.ig.id}/media_publish`, { creation_id: c.id, access_token: pg.token });
    const link = await this.#metaGet(`${pubd.id}?fields=permalink`, pg.token).catch(() => ({}));
    return { externalId: String(pubd.id), url: link.permalink || `https://www.instagram.com/${pg.ig.username}/`, detail: `Publicado en Instagram (@${pg.ig.username}).` };
  }

  // ---------- TikTok ----------
  async #tiktokToken(form) {
    const t = this.cfg.social.tiktok;
    const r = await http(`${t.apiBase}/v2/oauth/token/`, { method: 'POST', form: { client_key: t.clientKey, client_secret: t.clientSecret, ...form } });
    if (!r.ok || !r.data.access_token) {
      if (form.grant_type === 'refresh_token') throw new SocialError('El permiso de TikTok caducó. Vuelve a conectar TikTok en Cuenta.', { reconnect: true });
      throw new SocialError(`TikTok rechazó la conexión: ${r.data.error_description || r.data.error || `HTTP ${r.status}`}`);
    }
    return r.data;
  }
  async #tiktokConnect(code) {
    const t = await this.#tiktokToken({ code, grant_type: 'authorization_code', redirect_uri: this.redirectUri('tiktok') });
    const r = await http(`${this.cfg.social.tiktok.apiBase}/v2/user/info/?fields=open_id,display_name`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    const name = r.ok ? r.data.data?.user?.display_name : null;
    return { name: name || 'Mi TikTok', externalId: t.open_id || null, data: { access: t.access_token, exp: Date.now() + (t.expires_in || 86400) * 1000, refresh: t.refresh_token } };
  }
  async #tiktokAccess(userId) {
    const a = this.#account(userId, 'tiktok');
    if (!a?.data) throw new SocialError('Conecta tu TikTok en Cuenta → Redes sociales.', { reconnect: true });
    if (a.data.exp > Date.now() + 120e3) return a.data.access;
    const t = await this.#tiktokToken({ grant_type: 'refresh_token', refresh_token: a.data.refresh });
    const data = { access: t.access_token, exp: Date.now() + (t.expires_in || 86400) * 1000, refresh: t.refresh_token || a.data.refresh };
    this.#saveData(userId, 'tiktok', data);
    return data.access;
  }
  async #tiktokApi(path, token, json) {
    const r = await http(`${this.cfg.social.tiktok.apiBase}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, json });
    const code = r.data?.error?.code;
    if (!r.ok || (code && code !== 'ok')) throw tiktokError(r);
    return r.data.data || {};
  }
  async #tiktok(pub, ctx) {
    const token = await this.#tiktokAccess(pub.user_id);
    const info = await this.#tiktokApi('/v2/post/publish/creator_info/query/', token, {});
    const opts = info.privacy_level_options || ['SELF_ONLY'];
    if (info.max_video_post_duration_sec && ctx.duration > info.max_video_post_duration_sec) {
      throw new SocialError(`Tu cuenta de TikTok permite videos de hasta ${info.max_video_post_duration_sec} s y este clip dura ${Math.round(ctx.duration)} s. Acórtalo y vuelve a publicar.`);
    }
    const want = ctx.opts.privacy === 'private' ? 'SELF_ONLY' : 'PUBLIC_TO_EVERYONE';
    const privacy = opts.includes(want) ? want : opts.includes('SELF_ONLY') ? 'SELF_ONLY' : opts[0];
    const { caption } = composeText('tiktok', ctx.opts);
    // Hasta 64 MB va en un solo trozo; si no, trozos de 10 MB (el último lleva el resto).
    const chunk = ctx.size <= 64 * 1048576 ? ctx.size : 10 * 1048576;
    const total = Math.max(1, Math.floor(ctx.size / chunk));
    const init = await this.#tiktokApi('/v2/post/publish/video/init/', token, {
      post_info: { title: caption, privacy_level: privacy, disable_comment: false, disable_duet: false, disable_stitch: false },
      source_info: { source: 'FILE_UPLOAD', video_size: ctx.size, chunk_size: chunk, total_chunk_count: total },
    });
    if (!init.upload_url || !init.publish_id) throw new SocialError('TikTok no aceptó la subida.');
    const bytes = ctx.bytes();
    for (let i = 0; i < total; i++) {
      const a = i * chunk, b = i === total - 1 ? ctx.size : a + chunk;
      ctx.progress(total > 1 ? `Subiendo a TikTok… ${Math.round((i / total) * 100)}%` : 'Subiendo a TikTok…');
      const r = await http(init.upload_url, {
        method: 'PUT', body: bytes.subarray(a, b), timeoutMs: 30 * 60e3,
        headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${a}-${b - 1}/${ctx.size}` },
      });
      if (!r.ok) throw new SocialError(`TikTok no aceptó el video (HTTP ${r.status}).`);
    }
    ctx.progress('TikTok está procesando el video…');
    for (let i = 0; ; i++) {
      const s = await this.#tiktokApi('/v2/post/publish/status/fetch/', token, { publish_id: init.publish_id });
      if (s.status === 'PUBLISH_COMPLETE' || s.status === 'SEND_TO_USER_INBOX') {
        const id = s.publicaly_available_post_id?.[0];
        const note = privacy === 'SELF_ONLY' && want !== 'SELF_ONLY' ? ' como «Solo yo»: TikTok solo permite publicar en público cuando aprueba la app' : privacy === 'SELF_ONLY' ? ' (Solo yo)' : '';
        return { externalId: String(id || init.publish_id), url: id ? `https://www.tiktok.com/video/${id}` : null, detail: `Publicado en TikTok${note}.` };
      }
      if (s.status === 'FAILED') throw new SocialError(`TikTok no pudo publicar el video: ${tiktokReason(s.fail_reason)}`);
      if (i > 200) throw new SocialError('TikTok tardó demasiado en procesar el video. Revisa tu perfil en unos minutos.');
      await sleep(this.pollMs);
    }
  }

  // ---------- Cola de publicaciones ----------
  publish(userId, clip, { targets, title, description, hashtags, privacy }) {
    const now = Date.now();
    const ids = [];
    const ins = this.db.prepare(`INSERT INTO publications (id, clip_id, user_id, network, target_id, target_name, status, detail, options, created_at, updated_at)
      VALUES (?,?,?,?,?,?,'queued','En cola…',?,?,?)`);
    const opts = JSON.stringify({ title, description, hashtags, privacy });
    for (const t of targets) {
      const id = newId();
      ins.run(id, clip.id, userId, t.network, t.targetId, t.name, opts, now, now);
      ids.push(id);
    }
    this.#pump();
    return ids;
  }
  list(clipIds) {
    if (!clipIds.length) return [];
    return this.db.prepare(`SELECT * FROM publications WHERE clip_id IN (${clipIds.map(() => '?').join(',')}) ORDER BY created_at`).all(...clipIds);
  }
  // Tras un reinicio: lo que estaba en cola sigue; lo que se estaba subiendo no se repite solo
  // (podría haberse publicado ya y saldría duplicado): se marca para que el usuario lo revise.
  resume() {
    this.db.prepare("UPDATE publications SET status='error', detail='Se interrumpió por un reinicio del servidor. Revisa tu perfil: si no aparece, vuelve a publicar.', updated_at=? WHERE status='uploading'").run(Date.now());
    this.#pump();
  }
  #pump() {
    if (this.stopped) return;
    while (this.running < this.max) {
      const busy = [...this.active];
      const next = this.db.prepare(`SELECT * FROM publications WHERE status='queued' ${busy.length ? `AND id NOT IN (${busy.map(() => '?').join(',')})` : ''} ORDER BY created_at LIMIT 1`).get(...busy);
      if (!next) break;
      this.running++; this.active.add(next.id);
      this.#run(next).finally(() => {
        this.running--; this.active.delete(next.id);
        if (!this.running) { const w = this.waiters; this.waiters = []; w.forEach((f) => f()); }
        this.#pump();
      });
    }
  }
  idle() { return this.running ? new Promise((r) => this.waiters.push(r)) : Promise.resolve(); }
  stop() { this.stopped = true; return this.idle(); }

  async #run(pub) {
    const set = (status, detail, extra = {}) => {
      try {
        this.db.prepare('UPDATE publications SET status=?, detail=?, url=COALESCE(?, url), external_id=COALESCE(?, external_id), updated_at=? WHERE id=?')
          .run(status, detail, extra.url ?? null, extra.externalId ?? null, Date.now(), pub.id);
      } catch { /* base de datos cerrada al apagar */ }
    };
    set('uploading', 'Preparando…');
    try {
      const clip = this.db.prepare('SELECT * FROM clips WHERE id=?').get(pub.clip_id);
      if (!clip || clip.status !== 'done' || !clip.output_path || !fs.existsSync(clip.output_path)) {
        throw new SocialError('El clip ya no está generado. Genéralo de nuevo y vuelve a publicar.');
      }
      let buf = null;
      const ctx = {
        opts: JSON.parse(pub.options), size: fs.statSync(clip.output_path).size, duration: clip.end_sec - clip.start_sec,
        bytes: () => (buf ??= fs.readFileSync(clip.output_path)),
        progress: (d) => set('uploading', d),
      };
      const fn = { youtube: this.#youtube, facebook: this.#facebook, instagram: this.#instagram, tiktok: this.#tiktok }[pub.network];
      if (!fn) throw new SocialError('Red no válida.');
      const r = await fn.call(this, pub, ctx);
      set('done', r.detail, r);
    } catch (e) {
      if (e.reconnect) this.#needsReconnect(pub.user_id, NETWORKS[pub.network]?.provider);
      if (!(e instanceof SocialError)) this.log.error('[redes]', pub.network, e);
      set('error', e instanceof SocialError ? e.message : 'Error inesperado al publicar. Inténtalo de nuevo.');
    }
  }
}

// ---------- Mensajes de error claros ----------
function googleError(r) {
  const e = r.data?.error;
  const reason = e?.errors?.[0]?.reason || '';
  if (r.status === 401) return 'El permiso de YouTube caducó. Vuelve a conectar YouTube en Cuenta.';
  if (reason === 'quotaExceeded' || reason === 'uploadLimitExceeded') return 'YouTube alcanzó el límite de subidas por hoy. Inténtalo mañana.';
  if (reason === 'youtubeSignupRequired') return 'Esta cuenta de Google no tiene canal de YouTube. Crea uno en youtube.com.';
  if (reason === 'forbidden' || r.status === 403) return `YouTube no permitió la subida: ${e?.message || 'sin permiso'}.`;
  return `YouTube rechazó la subida: ${e?.message || r.data?.raw || `HTTP ${r.status}`}`;
}
function metaError(r) {
  const e = r.data?.error || {};
  if (e.code === 190) return new SocialError('El permiso de Facebook caducó o fue retirado. Vuelve a conectar Facebook e Instagram en Cuenta.', { reconnect: true });
  if (e.code === 10 || e.code === 200 || e.code === 3) return new SocialError(`Facebook no dio permiso para publicar: ${e.message || 'falta un permiso'}. Vuelve a conectar y acepta todos los permisos.`, { reconnect: true });
  if (e.code === 9 || e.code === 4 || e.code === 32 || e.code === 17) return new SocialError('Facebook/Instagram alcanzó su límite de publicaciones. Inténtalo más tarde.');
  return new SocialError(`Facebook/Instagram rechazó la publicación: ${e.error_user_msg || e.message || r.data?.raw || `HTTP ${r.status}`}`);
}
function tiktokError(r) {
  const e = r.data?.error || {};
  const msgs = {
    access_token_invalid: ['El permiso de TikTok caducó. Vuelve a conectar TikTok en Cuenta.', true],
    scope_not_authorized: ['Falta el permiso para publicar en TikTok. Vuelve a conectar y acepta todos los permisos.', true],
    spam_risk_too_many_posts: ['TikTok alcanzó el límite de publicaciones de hoy. Inténtalo mañana.'],
    spam_risk_user_banned_from_posting: ['TikTok no permite publicar desde esta cuenta ahora mismo.'],
    reached_active_user_cap: ['La app alcanzó el límite diario de TikTok. Inténtalo mañana.'],
    unaudited_client_can_only_post_to_private_accounts: ['Mientras TikTok no apruebe la app, solo se puede publicar en cuentas privadas. Pon tu cuenta en privado o solicita la aprobación (ver la guía).'],
    privacy_level_option_mismatch: ['La privacidad elegida no está disponible para tu cuenta de TikTok.'],
  };
  const m = msgs[e.code];
  if (m) return new SocialError(m[0], { reconnect: Boolean(m[1]) });
  return new SocialError(`TikTok rechazó la publicación: ${e.message || e.code || `HTTP ${r.status}`}`);
}
function tiktokReason(code) {
  const m = {
    file_format_check_failed: 'el formato del video no es válido', duration_check_failed: 'la duración no está permitida',
    frame_rate_check_failed: 'la velocidad de imagen no es válida', picture_size_check_failed: 'la resolución no es válida',
    video_pull_failed: 'no pudo leer el video', internal: 'error interno de TikTok',
  };
  return m[code] || code || 'motivo desconocido';
}
