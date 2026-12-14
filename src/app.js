import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hashPassword, verifyPassword, createSession, destroySession, sessionCookie,
  loadUser, requireUser, sameOrigin, rateLimit, publicUser,
} from './auth.js';
import { PLANS, BILLING, userPlan, monthStart, projectExpiry, setOwnerEmails } from './plans.js';
import { groupLines, replaceLines, CAPTION_STYLES, CAPTION_POSITIONS } from './media.js';
import { aiStatus, paypalReady } from './config.js';
import { ingestVideo, projectDir } from './jobs.js';
import { applySubscription } from './paypal.js';
import { newId, asyncH } from './util.js';
import { resetEmail, verifyEmail } from './mailer.js';
import { writeZip } from './zip.js';
import { freeDiskMB } from './backup.js';
import { run } from './media.js';
import { writePostCopy, NotConfiguredError, friendlyAiError } from './ai.js';
import { LAYOUTS, CLIP_LENGTHS, parseSettings, projectSettings } from './settings.js';
import { LIVE_MINUTES, youtubeId, sourceLink, publicHost, ytAvailable, ytInfo } from './youtube.js';
import crypto from 'node:crypto';
import { Social, SocialError, NETWORKS, PROVIDERS } from './social.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, '..', 'public');

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };


export function createApp({ cfg, db, queue, paypal, mailer = null, log = console, social = null }) {
  setOwnerEmails(cfg.adminEmails);
  const app = express();
  social ??= new Social(db, cfg, log);
  app.locals.social = social;
  app.disable('x-powered-by');
  // Confía en proxies locales o de red privada (Caddy/nginx en el mismo host o en Docker) para obtener la IP real.
  app.set('trust proxy', cfg.trustProxy);
  fs.mkdirSync(path.join(cfg.storageDir, 'tmp'), { recursive: true });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self' https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com",
      "frame-src https://*.paypal.com https://www.sandbox.paypal.com",
      "img-src 'self' data: blob: https://i.ytimg.com https://*.paypal.com https://*.paypalobjects.com",
      "connect-src 'self' https://*.paypal.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "media-src 'self' blob:",
      "object-src 'none'", "base-uri 'self'", "form-action 'self'",
    ].join('; '));
    if (cfg.secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(loadUser(db));
  app.use(sameOrigin(cfg.publicUrl));

  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email=?'),
    project: db.prepare('SELECT * FROM projects WHERE id=? AND user_id=?'),
    clip: db.prepare('SELECT * FROM clips WHERE id=? AND user_id=?'),
    usage: db.prepare('SELECT videos FROM usage WHERE user_id=? AND month_start=?'),
  };
  const usageThisMonth = (uid) => q.usage.get(uid, monthStart())?.videos || 0;
  const me = (u) => {
    const plan = userPlan(u);
    const sub = db.prepare("SELECT id, plan_key, status, next_billing_time FROM subscriptions WHERE user_id=? ORDER BY updated_at DESC LIMIT 1").get(u.id);
    return { ...publicUser(u, plan), isAdmin: isAdmin(u), limits: plan, usage: { videos: usageThisMonth(u.id) }, subscription: sub || null };
  };

  // ---------- Configuración pública ----------
  app.get('/api/config', asyncH(async (_req, res) => {
    res.json({
      youtube: await ytAvailable(cfg),
      ai: aiStatus(cfg),
      paypal: paypalReady(cfg) ? { enabled: true, clientId: cfg.paypal.clientId, env: cfg.paypal.env } : { enabled: false },
      plans: { free: PLANS.free, pro: PLANS.pro }, billing: BILLING,
      mail: Boolean(mailer), legal: cfg.legal,
      captionStyles: Object.fromEntries(Object.entries(CAPTION_STYLES).map(([k, v]) => [k, v.label])),
      liveMinutes: LIVE_MINUTES,
      clipLengths: Object.fromEntries(Object.entries(CLIP_LENGTHS).map(([k, v]) => [k, v.label])),
    });
  }));

  // ---------- Autenticación ----------
  const authLimit = rateLimit({ windowMs: 15 * 60e3, max: 30 });
  app.post('/api/auth/register', authLimit, asyncH(async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (name.length < 2) fail(400, 'Escribe tu nombre.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) fail(400, 'Correo electrónico no válido.');
    if (password.length < 8 || password.length > 200) fail(400, 'La contraseña debe tener al menos 8 caracteres.');
    if (req.body?.acceptTerms !== true) fail(400, 'Debes aceptar los Términos y la Política de privacidad.');
    if (q.userByEmail.get(email)) fail(409, 'Ya existe una cuenta con ese correo.');
    const id = newId();
    // Sin correo configurado no se puede verificar: la cuenta queda verificada desde el inicio.
    db.prepare('INSERT INTO users (id, email, name, password_hash, created_at, terms_accepted_at, email_verified_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, email, name, await hashPassword(password), Date.now(), Date.now(), mailer ? null : Date.now());
    if (mailer) await sendVerification(db.prepare('SELECT * FROM users WHERE id=?').get(id)).catch((e) => log.error('[mail] verificación', e.message));
    res.setHeader('Set-Cookie', sessionCookie(createSession(db, id), cfg.secureCookies));
    res.status(201).json({ user: me(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
  }));

  app.post('/api/auth/login', authLimit, asyncH(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const u = q.userByEmail.get(email);
    const ok = u ? await verifyPassword(String(req.body?.password || ''), u.password_hash) : false;
    if (!ok) fail(401, 'Correo o contraseña incorrectos.');
    res.setHeader('Set-Cookie', sessionCookie(createSession(db, u.id), cfg.secureCookies));
    res.json({ user: me(u) });
  }));

  app.post('/api/auth/logout', (req, res) => {
    destroySession(db, req.sessionToken);
    res.setHeader('Set-Cookie', sessionCookie('', cfg.secureCookies, 0));
    res.json({ ok: true });
  });

  app.get('/api/me', requireUser, (req, res) => res.json({ user: me(req.user) }));
  // Igual que /api/me pero sin error si no hay sesión (la página lo usa al cargar, sin ensuciar la consola).
  app.get('/api/session', (req, res) => res.json({ user: req.user ? me(req.user) : null }));

  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

  // ---------- Estado del servicio (para el balanceador / monitorización) ----------
  let ffmpegCheck = { at: 0, ok: false };
  app.get('/healthz', asyncH(async (req, res) => {
    const out = { ok: true, db: false, ffmpeg: false, diskOk: false, queue: queue.stats() };
    try { out.db = db.prepare('SELECT 1 v').get().v === 1; } catch { /* db caída */ }
    if (Date.now() - ffmpegCheck.at > 60e3) {
      ffmpegCheck = { at: Date.now(), ok: await run('ffmpeg', ['-version'], { timeoutMs: 5e3 }).then(() => true, () => false) };
    }
    out.ffmpeg = ffmpegCheck.ok;
    try { out.diskOk = freeDiskMB(cfg.storageDir) >= cfg.minFreeDiskMB; } catch { /* sin acceso */ }
    out.ok = out.db && out.ffmpeg && out.diskOk;
    res.set('Cache-Control', 'no-store').status(out.ok ? 200 : 503).json(out);
  }));

  // ---------- Verificación de correo ----------
  async function sendVerification(u) {
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM verify_tokens WHERE user_id=?').run(u.id);
    db.prepare('INSERT INTO verify_tokens (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha(token), u.id, Date.now() + 864e5);
    await mailer.send({ to: u.email, ...verifyEmail({ name: u.name, link: `${cfg.publicUrl}/#/verificar/${token}` }) });
  }
  const verifyLimit = rateLimit({ windowMs: 60 * 60e3, max: 5 });
  app.post('/api/auth/verify/resend', requireUser, verifyLimit, asyncH(async (req, res) => {
    if (req.user.email_verified_at) return res.json({ ok: true, already: true });
    if (!mailer) fail(503, 'El correo no está configurado en este servidor.');
    try { await sendVerification(req.user); } catch (e) {
      log.error('[mail] verificación', e.message);
      fail(502, 'No se pudo enviar el correo. Inténtalo más tarde.');
    }
    res.json({ ok: true });
  }));
  app.post('/api/auth/verify', asyncH(async (req, res) => {
    const r = db.prepare('SELECT * FROM verify_tokens WHERE token_hash=?').get(sha(String(req.body?.token || '')));
    if (!r || r.expires_at < Date.now()) fail(400, 'El enlace no es válido o ya caducó. Pide uno nuevo desde tu panel.');
    db.transaction(() => {
      db.prepare('UPDATE users SET email_verified_at=? WHERE id=? AND email_verified_at IS NULL').run(Date.now(), r.user_id);
      db.prepare('DELETE FROM verify_tokens WHERE user_id=?').run(r.user_id);
    })();
    res.json({ ok: true });
  }));

  // ---------- Recuperación de contraseña ----------
  const resetLimit = rateLimit({ windowMs: 60 * 60e3, max: 10 });
  app.post('/api/auth/forgot', resetLimit, asyncH(async (req, res) => {
    if (!mailer) fail(503, 'La recuperación por correo no está configurada en este servidor.');
    const email = String(req.body?.email || '').trim().toLowerCase();
    const u = q.userByEmail.get(email);
    if (u) {
      const token = crypto.randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM password_resets WHERE user_id=?').run(u.id);
      db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha(token), u.id, Date.now() + 3600e3);
      try {
        await mailer.send({ to: u.email, ...resetEmail({ name: u.name, link: `${cfg.publicUrl}/#/restablecer/${token}` }) });
      } catch (e) {
        log.error('[mail] no se pudo enviar', e.message);
        fail(502, 'No se pudo enviar el correo. Inténtalo más tarde.');
      }
    }
    // Misma respuesta exista o no la cuenta (no revela qué correos están registrados).
    res.json({ ok: true });
  }));

  app.post('/api/auth/reset', resetLimit, asyncH(async (req, res) => {
    const token = String(req.body?.token || '');
    const password = String(req.body?.password || '');
    if (password.length < 8 || password.length > 200) fail(400, 'La contraseña debe tener al menos 8 caracteres.');
    const r = db.prepare('SELECT * FROM password_resets WHERE token_hash=?').get(sha(token));
    if (!r || r.used_at || r.expires_at < Date.now()) fail(400, 'El enlace no es válido o ya caducó. Solicita uno nuevo.');
    const hash = await hashPassword(password);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash=?, email_verified_at=COALESCE(email_verified_at, ?) WHERE id=?').run(hash, Date.now(), r.user_id);
      db.prepare('UPDATE password_resets SET used_at=? WHERE token_hash=?').run(Date.now(), r.token_hash);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(r.user_id);
    })();
    res.setHeader('Set-Cookie', sessionCookie(createSession(db, r.user_id), cfg.secureCookies));
    res.json({ user: me(db.prepare('SELECT * FROM users WHERE id=?').get(r.user_id)) });
  }));

  // ---------- Cuenta ----------
  app.post('/api/account/password', requireUser, authLimit, asyncH(async (req, res) => {
    const next = String(req.body?.newPassword || '');
    if (!(await verifyPassword(String(req.body?.currentPassword || ''), req.user.password_hash))) fail(400, 'La contraseña actual no es correcta.');
    if (next.length < 8 || next.length > 200) fail(400, 'La nueva contraseña debe tener al menos 8 caracteres.');
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(next), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id); // cierra las demás sesiones
    res.setHeader('Set-Cookie', sessionCookie(createSession(db, req.user.id), cfg.secureCookies));
    res.json({ ok: true });
  }));

  app.delete('/api/account', requireUser, authLimit, asyncH(async (req, res) => {
    if (!(await verifyPassword(String(req.body?.password || ''), req.user.password_hash))) fail(400, 'La contraseña no es correcta.');
    if (db.prepare("SELECT 1 FROM projects WHERE user_id=? AND status IN ('queued','analyzing')").get(req.user.id)
      || db.prepare("SELECT 1 FROM clips WHERE user_id=? AND status IN ('queued','rendering')").get(req.user.id)) {
      fail(409, 'Hay videos procesándose. Espera a que terminen para eliminar la cuenta.');
    }
    // Primero se cancela el cobro recurrente en PayPal: nunca se borra una cuenta que seguiría pagando.
    const active = db.prepare("SELECT id FROM subscriptions WHERE user_id=? AND status='ACTIVE'").all(req.user.id);
    if (active.length) {
      if (!paypalReady(cfg)) fail(409, 'Tienes una suscripción activa y los pagos no están disponibles ahora. Inténtalo más tarde.');
      for (const s of active) await paypal.cancelSubscription(s.id, 'Cuenta eliminada por el usuario');
    }
    db.prepare('DELETE FROM users WHERE id=?').run(req.user.id);
    fs.rmSync(path.join(cfg.storageDir, req.user.id), { recursive: true, force: true });
    res.setHeader('Set-Cookie', sessionCookie('', cfg.secureCookies, 0));
    res.json({ ok: true });
  }));

  // ---------- Proyectos ----------
  const projectOut = (p, u) => ({
    expiresAt: u ? projectExpiry(u, p) : null,
    id: p.id, title: p.title, originalName: p.original_name, duration: p.duration, width: p.width, height: p.height,
    sizeBytes: p.size_bytes, status: p.status, statusDetail: p.status_detail, detectionMethod: p.detection_method,
    hasTranscript: Boolean(p.transcript_json && JSON.parse(p.transcript_json).words?.length), language: p.language,
    createdAt: p.created_at, settings: projectSettings(p), sourceUrl: p.source_url || null, sourceSite: p.source_url ? sourceLink(p.source_url)?.site || 'Enlace' : null, live: Boolean(p.live_sec),
    liveMode: p.live_mode ? 'stream' : p.live_sec ? 'block' : null, liveChunk: p.live_chunk || null, liveStopping: Boolean(p.live_stop),
    thumb: p.thumb_path ? `/api/projects/${p.id}/thumb` : youtubeId(p.source_url) ? `https://i.ytimg.com/vi/${youtubeId(p.source_url)}/hqdefault.jpg` : null,
  });
  const clipOut = (c) => ({
    id: c.id, projectId: c.project_id, title: c.title, reason: c.reason, score: c.score, start: c.start_sec, end: c.end_sec,
    source: c.source, status: c.status, statusDetail: c.status_detail, layout: c.layout, subtitles: Boolean(c.subtitles), framingNote: c.framing_note || null,
    captionStyle: c.caption_style, captionPos: c.caption_pos, postCopy: c.post_copy ? JSON.parse(c.post_copy) : null,
    ai: c.ai_meta ? JSON.parse(c.ai_meta) : null,
    createdAt: c.created_at, renderedAt: c.rendered_at, file: c.status === 'done' ? `/api/clips/${c.id}/file` : null,
    publications: (c.pubs || []).map(pubOut),
  });
  const pubOut = (x) => ({ id: x.id, network: x.network, networkName: NETWORKS[x.network]?.name || x.network, target: x.target_name, status: x.status, detail: x.detail, url: x.url, createdAt: x.created_at });
  const withPubs = (clips) => {
    const pubs = social.list(clips.map((c) => c.id));
    return clips.map((c) => ({ ...c, pubs: pubs.filter((x) => x.clip_id === c.id) }));
  };

  app.get('/api/projects', requireUser, (req, res) => {
    const rows = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM clips c WHERE c.project_id=p.id) clip_count,
      (SELECT COUNT(*) FROM clips c WHERE c.project_id=p.id AND c.status='done') done_count,
      (SELECT MAX(score) FROM clips c WHERE c.project_id=p.id) best_score
      FROM projects p WHERE p.user_id=? ORDER BY p.created_at DESC`).all(req.user.id);
    res.json({ projects: rows.map((p) => ({ ...projectOut(p, req.user), clipCount: p.clip_count, doneCount: p.done_count, bestScore: p.best_score })) });
  });

  // Números del panel de Inicio: totales y lo de los últimos 7 días.
  app.get('/api/stats', requireUser, (req, res) => {
    const week = Date.now() - 7 * 864e5;
    const c = db.prepare(`SELECT COUNT(*) n, SUM(c.created_at>=?) nw, ROUND(AVG(c.score)) avg, SUM(c.status='done') done,
      SUM(c.status='done' AND c.rendered_at>=?) donew FROM clips c JOIN projects p ON p.id=c.project_id WHERE p.user_id=?`).get(week, week, req.user.id);
    const v = db.prepare(`SELECT SUM(duration) s, SUM(CASE WHEN created_at>=? THEN duration ELSE 0 END) sw FROM projects
      WHERE user_id=? AND status='ready'`).get(week, req.user.id);
    res.json({ clips: c.n || 0, clipsWeek: c.nw || 0, avgScore: c.avg ?? null, ready: c.done || 0, readyWeek: c.donew || 0,
      seconds: Math.round(v.s || 0), secondsWeek: Math.round(v.sw || 0) });
  });

  // Comprobaciones comunes antes de aceptar un video nuevo (archivo o enlace). Devuelve true si respondió con error.
  const rejectNewVideo = (req, res) => {
    if (!req.user.email_verified_at) {
      return res.status(403).json({ error: 'Confirma tu correo para subir videos. Revisa tu bandeja de entrada.', code: 'unverified' });
    }
    let free = Infinity;
    try { free = freeDiskMB(cfg.storageDir); } catch { /* si no se puede medir, no bloquea */ }
    if (free < cfg.minFreeDiskMB) {
      log.error(`[disco] solo quedan ${free} MB libres; subidas pausadas`);
      return res.status(507).json({ error: 'El servicio está al máximo de capacidad en este momento. Inténtalo de nuevo más tarde.' });
    }
    const plan = userPlan(req.user);
    if (usageThisMonth(req.user.id) >= plan.videosPerMonth) {
      return res.status(402).json({ error: `Alcanzaste el límite de ${plan.videosPerMonth} videos este mes en el plan ${plan.name}.`, code: 'quota' });
    }
    return false;
  };
  const upload = (req, res, next) => {
    if (rejectNewVideo(req, res) !== false) return;
    const plan = userPlan(req.user);
    multer({
      storage: multer.diskStorage({
        destination: path.join(cfg.storageDir, 'tmp'),
        filename: (_r, _f, cb) => cb(null, `${newId()}.upload`),
      }),
      limits: { fileSize: plan.maxUploadBytes, files: 1, fields: 20 },
    }).single('video')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `El archivo supera el máximo de ${Math.round(plan.maxUploadBytes / 1048576)} MB de tu plan.` });
      if (err) return next(err);
      next();
    });
  };

  app.post('/api/projects', requireUser, upload, asyncH(async (req, res) => {
    if (!req.file) fail(400, 'Selecciona un archivo de video.');
    // multer entrega el nombre como Latin-1; los navegadores lo envían en UTF-8 (acentos, ñ, emojis).
    const utf8 = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    if (!utf8.includes('\uFFFD')) req.file.originalname = utf8;
    const plan = userPlan(req.user);
    const id = newId();
    let ing;
    try {
      ing = await ingestVideo(cfg, { tmpPath: req.file.path, userId: req.user.id, projectId: id, originalName: req.file.originalname });
    } catch (e) {
      fs.rmSync(req.file.path, { force: true });
      fs.rmSync(projectDir(cfg, req.user.id, id), { recursive: true, force: true });
      fail(400, `No se pudo leer el video: ${e.message}`);
    }
    if (ing.info.duration > plan.maxDurationSec) {
      fs.rmSync(projectDir(cfg, req.user.id, id), { recursive: true, force: true });
      fail(413, `El video dura ${Math.ceil(ing.info.duration / 60)} min y tu plan permite hasta ${plan.maxDurationSec / 60} min.`);
    }
    const title = String(req.body?.title || req.file.originalname.replace(/\.[^.]+$/, '')).trim().slice(0, 120) || 'Proyecto';
    db.transaction(() => {
      db.prepare(`INSERT INTO projects (id, user_id, title, original_name, video_path, thumb_path, duration, width, height, size_bytes, status, status_detail, created_at, settings)
                  VALUES (?,?,?,?,?,?,?,?,?,?, 'queued', 'En cola para análisis…', ?, ?)`)
        .run(id, req.user.id, title, req.file.originalname.slice(0, 200), ing.dest, ing.thumb, ing.info.duration,
          ing.info.width, ing.info.height, req.file.size, Date.now(), JSON.stringify(parseSettings(req.body || {}, ing.info.duration)));
      db.prepare(`INSERT INTO usage (user_id, month_start, videos) VALUES (?,?,1)
                  ON CONFLICT(user_id, month_start) DO UPDATE SET videos = videos + 1`).run(req.user.id, monthStart());
    })();
    queue.push('analyze', id);
    res.status(201).json({ project: projectOut(q.project.get(id, req.user.id), req.user) });
  }));

  // ---------- Videos desde YouTube ----------
  const ytLimit = rateLimit({ windowMs: 60e3, max: 20 });
  const ytCheck = async (req, plan) => {
    const link = sourceLink(req.body?.url);
    if (!link) fail(400, 'Pega un enlace válido de un video (YouTube, TikTok, Facebook, Instagram, Twitch, Kick, X…).');
    if (!(await ytAvailable(cfg))) fail(501, 'Los enlaces de video no están activados en este servidor (falta instalar yt-dlp).');
    if (!link.youtubeId && !(await publicHost(link.url))) fail(400, 'No se puede abrir ese enlace: no lleva a una web pública.');
    let info;
    try { info = await ytInfo(cfg, link.url); } catch (e) { fail(400, `No se pudo abrir el video: ${e.message}`); }
    if (info.live) return info; // directo en curso: se graba el tiempo que elija el usuario
    if (!info.duration) fail(400, 'No se pudo saber la duración del video.');
    if (info.duration > plan.maxDurationSec) {
      fail(413, `El video dura ${Math.ceil(info.duration / 60)} min y tu plan permite hasta ${plan.maxDurationSec / 60} min.`);
    }
    return info;
  };
  app.post('/api/youtube/info', requireUser, ytLimit, asyncH(async (req, res) => {
    res.json({ video: await ytCheck(req, userPlan(req.user)) });
  }));
  app.post('/api/projects/link', requireUser, ytLimit, asyncH(async (req, res) => {
    if (rejectNewVideo(req, res) !== false) return;
    const plan = userPlan(req.user);
    const info = await ytCheck(req, plan);
    let liveSec = null, stream = false;
    if (info.live && req.body?.liveMode === 'stream') {
      // Clips en vivo: se graba hasta que termine el directo (máximo, lo que permite el plan) y los momentos
      // épicos se detectan al instante, en cuanto ocurren.
      stream = true;
      liveSec = plan.maxDurationSec;
      info.duration = 0;
    } else if (info.live) {
      const min = Number(req.body?.liveMinutes);
      if (!LIVE_MINUTES.includes(min)) fail(400, 'Elige cuántos minutos del directo quieres grabar.');
      if (min * 60 > plan.maxDurationSec) fail(413, `Tu plan permite grabar hasta ${plan.maxDurationSec / 60} min.`);
      liveSec = min * 60;
      info.duration = liveSec;
    }
    const id = newId();
    db.transaction(() => {
      db.prepare(`INSERT INTO projects (id, user_id, title, original_name, video_path, thumb_path, duration, width, height, size_bytes, status, status_detail, created_at, settings, source_url, live_sec, live_mode, live_chunk)
                  VALUES (?,?,?,?, '', NULL, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, NULL)`)
        .run(id, req.user.id, info.title, info.title, info.duration, stream ? 'live' : 'queued',
          stream ? 'Conectando con el directo…' : liveSec ? 'Grabando el directo…' : `Descargando de ${info.site}…`, Date.now(),
          JSON.stringify(parseSettings(liveSec ? { ...req.body, from: '', to: '' } : req.body || {}, info.duration || Infinity)), info.url, liveSec, stream ? 1 : null);
      db.prepare(`INSERT INTO usage (user_id, month_start, videos) VALUES (?,?,1)
                  ON CONFLICT(user_id, month_start) DO UPDATE SET videos = videos + 1`).run(req.user.id, monthStart());
    })();
    queue.push(stream ? 'live' : 'download', id);
    res.status(201).json({ project: projectOut(q.project.get(id, req.user.id), req.user) });
  }));
  app.post('/api/projects/:id/live/stop', requireUser, (req, res) => {
    const p = ownProject(req);
    if (p.status !== 'live') fail(409, 'Este directo ya no se está grabando.');
    queue.stopLive(p.id);
    res.json({ ok: true });
  });

  const ownProject = (req) => q.project.get(req.params.id, req.user.id) || fail(404, 'Proyecto no encontrado.');
  const ownClip = (req) => q.clip.get(req.params.id, req.user.id) || fail(404, 'Clip no encontrado.');

  app.get('/api/projects/:id', requireUser, (req, res) => {
    const p = ownProject(req);
    const clips = db.prepare('SELECT * FROM clips WHERE project_id=? ORDER BY start_sec').all(p.id);
    res.json({ project: projectOut(p, req.user), clips: withPubs(clips).map(clipOut) });
  });

  // Reintentar el análisis con IA (p. ej. tras un límite de uso del proveedor). No consume cupo mensual:
  // el video ya se contó al subirlo. Reutiliza la transcripción si ya existe.
  const reanalyzeLimit = rateLimit({ windowMs: 10 * 60e3, max: 5 });
  app.post('/api/projects/:id/reanalyze', requireUser, reanalyzeLimit, (req, res) => {
    const p = ownProject(req);
    // Directo que falló antes de grabar nada: se vuelve a conectar.
    if (p.live_sec && p.status === 'error' && !p.video_path) {
      if (p.live_mode) {
        db.prepare("UPDATE projects SET status='live', status_detail='Conectando con el directo…', live_stop=0 WHERE id=?").run(p.id);
        queue.push('live', p.id);
      } else {
        db.prepare("UPDATE projects SET status='queued', status_detail='En cola…' WHERE id=?").run(p.id);
        queue.push('download', p.id);
      }
      return res.json({ project: projectOut(db.prepare('SELECT * FROM projects WHERE id=?').get(p.id), req.user) });
    }
    if (!aiStatus(cfg).momentsAI && !aiStatus(cfg).transcription) fail(503, 'La IA no está configurada en este servidor.');
    if (p.status === 'queued' || p.status === 'analyzing') fail(409, 'Este video ya se está analizando.');
    if (p.status === 'ready' && p.detection_method === 'ai') fail(409, 'Los momentos de este video ya los eligió la IA.');
    if (db.prepare("SELECT 1 FROM clips WHERE project_id=? AND status IN ('queued','rendering')").get(p.id)) {
      fail(409, 'Espera a que terminen de generarse los clips.');
    }
    db.prepare("UPDATE projects SET status='queued', status_detail='En cola para reanalizar con IA…' WHERE id=?").run(p.id);
    queue.push('analyze', p.id);
    res.json({ project: projectOut(db.prepare('SELECT * FROM projects WHERE id=?').get(p.id), req.user) });
  });

  app.patch('/api/projects/:id', requireUser, (req, res) => {
    const p = ownProject(req);
    const title = String(req.body?.title || '').trim().slice(0, 120);
    if (!title) fail(400, 'Escribe un nombre.');
    db.prepare('UPDATE projects SET title=? WHERE id=?').run(title, p.id);
    res.json({ project: projectOut(q.project.get(p.id, req.user.id), req.user) });
  });

  app.delete('/api/projects/:id', requireUser, (req, res) => {
    const p = ownProject(req);
    if (p.status === 'live') fail(409, 'Detén primero la grabación del directo.');
    if (p.status === 'analyzing' || db.prepare("SELECT 1 FROM clips WHERE project_id=? AND status='rendering'").get(p.id)) {
      fail(409, 'Espera a que termine el procesamiento para borrar este proyecto.');
    }
    db.prepare('DELETE FROM projects WHERE id=?').run(p.id);
    fs.rmSync(projectDir(cfg, req.user.id, p.id), { recursive: true, force: true });
    res.json({ ok: true });
  });

  const safeName = (t) => (t || 'clip').normalize('NFD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'clip';

  app.get('/api/projects/:id/clips.zip', requireUser, asyncH(async (req, res) => {
    const p = ownProject(req);
    const done = db.prepare("SELECT * FROM clips WHERE project_id=? AND status='done' ORDER BY start_sec").all(p.id)
      .filter((c) => c.output_path && fs.existsSync(c.output_path));
    if (!done.length) fail(404, 'Este proyecto aún no tiene clips generados.');
    const used = new Set();
    const entries = done.map((c, i) => {
      let name = `${String(i + 1).padStart(2, '0')}_${safeName(c.title)}.mp4`;
      while (used.has(name)) name = name.replace(/\.mp4$/, '_.mp4');
      used.add(name);
      return { name, path: c.output_path };
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="viralclip_${safeName(p.title)}.zip"`);
    await writeZip(res, entries);
    res.end();
  }));

  app.get('/api/projects/:id/video', requireUser, (req, res) => res.sendFile(ownProject(req).video_path));
  app.get('/api/projects/:id/thumb', requireUser, (req, res) => {
    const p = ownProject(req);
    if (!p.thumb_path) fail(404, 'Sin miniatura.');
    res.sendFile(p.thumb_path);
  });

  // ---------- Clips ----------
  const readRange = (body, duration, fallback) => {
    const start = body.start !== undefined ? Number(body.start) : fallback?.start_sec;
    const end = body.end !== undefined ? Number(body.end) : fallback?.end_sec;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > duration + 0.01) fail(400, 'Tiempos fuera del video.');
    if (end - start < 3) fail(400, 'El clip debe durar al menos 3 segundos.');
    if (end - start > 180) fail(400, 'El clip puede durar como máximo 3 minutos.');
    return { start: +start.toFixed(2), end: +Math.min(end, duration).toFixed(2) };
  };

  app.post('/api/projects/:id/clips', requireUser, (req, res) => {
    const p = ownProject(req);
    if (p.status !== 'ready') fail(409, 'El proyecto aún se está analizando.');
    const plan = userPlan(req.user);
    const n = db.prepare("SELECT COUNT(*) n FROM clips WHERE project_id=? AND source='manual'").get(p.id).n;
    if (n >= plan.maxClipsPerProject + 5) fail(402, `Tu plan permite hasta ${plan.maxClipsPerProject + 5} clips manuales por proyecto.`);
    const { start, end } = readRange(req.body || {}, p.duration);
    const id = newId();
    const hasWords = Boolean(p.transcript_json && JSON.parse(p.transcript_json).words?.length);
    db.prepare(`INSERT INTO clips (id, project_id, user_id, title, reason, score, start_sec, end_sec, source, status, subtitles, created_at, layout)
                VALUES (?,?,?,?,NULL,NULL,?,?,'manual','suggested',?,?,'track')`)
      .run(id, p.id, req.user.id, String(req.body?.title || 'Clip manual').slice(0, 80), start, end, hasWords ? 1 : 0, Date.now());
    res.status(201).json({ clip: clipOut(db.prepare('SELECT * FROM clips WHERE id=?').get(id)) });
  });

  app.post('/api/clips/:id/render', requireUser, (req, res) => {
    const c = ownClip(req);
    if (c.status === 'queued' || c.status === 'rendering') fail(409, 'Este clip ya se está generando.');
    if (publishing(c.id)) fail(409, 'Este clip se está publicando en tus redes. Espera a que termine para volver a generarlo.');
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(c.project_id);
    const plan = userPlan(req.user);
    const rendered = db.prepare("SELECT COUNT(*) n FROM clips WHERE project_id=? AND status IN ('done','queued','rendering') AND id != ?").get(p.id, c.id).n;
    if (rendered >= plan.maxClipsPerProject) fail(402, `Tu plan ${plan.name} permite generar ${plan.maxClipsPerProject} clips por proyecto. Pásate a Pro para generar más.`);
    const { start, end } = readRange(req.body || {}, p.duration, c);
    const layout = LAYOUTS.includes(req.body?.layout) ? req.body.layout : c.layout;
    const hasWords = Boolean(p.transcript_json && JSON.parse(p.transcript_json).words?.length);
    const subtitles = req.body?.subtitles === undefined ? c.subtitles : (req.body.subtitles ? 1 : 0);
    const title = req.body?.title ? String(req.body.title).slice(0, 80) : c.title;
    const captionStyle = CAPTION_STYLES[req.body?.captionStyle] ? req.body.captionStyle : c.caption_style;
    const captionPos = CAPTION_POSITIONS.includes(req.body?.captionPos) ? req.body.captionPos : c.caption_pos;
    if (c.output_path) fs.rmSync(c.output_path, { force: true });
    db.prepare(`UPDATE clips SET start_sec=?, end_sec=?, layout=?, subtitles=?, title=?, caption_style=?, caption_pos=?,
                status='queued', status_detail='En cola…', output_path=NULL WHERE id=?`)
      .run(start, end, layout, hasWords ? subtitles : 0, title, captionStyle, captionPos, c.id);
    queue.push('render', c.id);
    res.json({ clip: clipOut(db.prepare('SELECT * FROM clips WHERE id=?').get(c.id)) });
  });

  // ---------- Edición de subtítulos ----------
  const captionCtx = (req, src) => {
    const c = ownClip(req);
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(c.project_id);
    const t = p.transcript_json ? JSON.parse(p.transcript_json) : null;
    if (!t?.words?.length) fail(409, 'Este video no tiene transcripción.');
    const { start, end } = readRange(src, p.duration, c);
    return { c, p, t, start, end };
  };
  app.get('/api/clips/:id/captions', requireUser, (req, res) => {
    const { t, start, end } = captionCtx(req, req.query);
    const lines = groupLines(t.words, start, end).map((ln) => ({
      start: ln[0].start, end: ln[ln.length - 1].end, text: ln.map((w) => w.word.trim()).join(' '),
    }));
    res.json({ lines });
  });
  app.put('/api/clips/:id/captions', requireUser, (req, res) => {
    const { p, t, start, end } = captionCtx(req, req.body || {});
    const texts = req.body?.texts;
    if (!Array.isArray(texts) || texts.length > 2000 || texts.some((x) => typeof x !== 'string' || x.length > 300)) fail(400, 'Subtítulos no válidos.');
    try { t.words = replaceLines(t.words, start, end, texts); } catch (e) { fail(409, `${e.message} Vuelve a abrir el editor.`); }
    db.prepare('UPDATE projects SET transcript_json=? WHERE id=?').run(JSON.stringify(t), p.id);
    res.json({ ok: true });
  });

  // ---------- Texto para publicar generado con IA ----------
  const aiLimit = rateLimit({ windowMs: 60e3, max: 10 });
  app.post('/api/clips/:id/copy', requireUser, aiLimit, asyncH(async (req, res) => {
    const c = ownClip(req);
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(c.project_id);
    if (!aiStatus(cfg).momentsAI) fail(503, 'La IA no está configurada en este servidor.');
    const t = p.transcript_json ? JSON.parse(p.transcript_json) : null;
    const text = (t?.words || []).filter((w) => w.end > c.start_sec && w.start < c.end_sec).map((w) => w.word.trim()).join(' ');
    if (!text) fail(409, 'Este clip no tiene voz transcrita: no hay contenido para escribir el texto.');
    const plan = userPlan(req.user);
    const day = Math.floor(Date.now() / 864e5);
    const used = db.prepare('SELECT n FROM ai_usage WHERE user_id=? AND day=?').get(req.user.id, day)?.n || 0;
    if (used >= plan.aiCopyPerDay) {
      fail(429, `Llegaste al límite de ${plan.aiCopyPerDay} textos con IA por día de tu plan ${plan.name}.${plan.key === 'free' ? ' Pásate a Pro para generar más.' : ''}`);
    }
    // Se cuenta antes de llamar para que peticiones simultáneas no superen el límite.
    db.prepare('INSERT INTO ai_usage (user_id, day, n) VALUES (?,?,1) ON CONFLICT(user_id, day) DO UPDATE SET n=n+1').run(req.user.id, day);
    let copy;
    try {
      copy = await writePostCopy(cfg, { text, title: c.title });
    } catch (e) {
      db.prepare('UPDATE ai_usage SET n=MAX(n-1,0) WHERE user_id=? AND day=?').run(req.user.id, day);
      if (e instanceof NotConfiguredError) fail(503, e.message);
      log.error('[ia] texto para publicar', e.message);
      fail(e.status === 429 ? 503 : 502, friendlyAiError(e));
    }
    db.prepare('UPDATE clips SET post_copy=? WHERE id=?').run(JSON.stringify(copy), c.id);
    res.json({ copy, remaining: plan.aiCopyPerDay - used - 1 });
  }));

  app.delete('/api/clips/:id', requireUser, (req, res) => {
    const c = ownClip(req);
    if (c.status === 'rendering') fail(409, 'Espera a que termine de generarse.');
    if (publishing(c.id)) fail(409, 'Este clip se está publicando en tus redes. Espera a que termine.');
    db.prepare('DELETE FROM clips WHERE id=?').run(c.id);
    if (c.output_path) fs.rmSync(c.output_path, { force: true });
    res.json({ ok: true });
  });

  app.get('/api/clips/:id/file', requireUser, (req, res) => {
    const c = ownClip(req);
    if (c.status !== 'done' || !c.output_path || !fs.existsSync(c.output_path)) fail(404, 'El clip no está listo.');
    if (req.query.download) {
      return res.download(c.output_path, `viralclip_${safeName(c.title)}.mp4`);
    }
    res.sendFile(c.output_path);
  });

  // ---------- Redes sociales: conectar cuentas y publicar ----------
  const publishing = (clipId) => Boolean(db.prepare("SELECT 1 FROM publications WHERE clip_id=? AND status IN ('queued','uploading')").get(clipId));
  const socialFail = (e) => { if (e instanceof SocialError) fail(e.status || 400, e.message); throw e; };
  app.get('/api/social', requireUser, (req, res) => {
    const out = { providers: social.status(req.user.id), targets: social.targets(req.user.id) };
    if (isAdmin(req.user)) out.redirectUris = Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, social.redirectUri(p)]));
    res.json(out);
  });
  const connectLimit = rateLimit({ windowMs: 10 * 60e3, max: 20 });
  app.get('/api/social/connect/:provider', connectLimit, (req, res) => {
    if (!req.user) return res.redirect('/#/entrar');
    try { res.redirect(social.authUrl(req.params.provider, req.user.id)); } catch (e) {
      if (!(e instanceof SocialError)) throw e;
      res.redirect(`/#/cuenta?red=${encodeURIComponent(req.params.provider)}&error=${encodeURIComponent(e.message)}`);
    }
  });
  app.get('/api/social/callback/:provider', asyncH(async (req, res) => {
    const provider = String(req.params.provider);
    const back = (q) => res.redirect(`/#/cuenta?red=${encodeURIComponent(provider)}&${q}`);
    if (!PROVIDERS[provider]) return back(`error=${encodeURIComponent('Red no válida.')}`);
    if (!req.user) return back(`error=${encodeURIComponent('Tu sesión se cerró. Entra de nuevo y vuelve a conectar.')}`);
    try {
      const acc = await social.callback(provider, req.query, req.user.id);
      back(`ok=${encodeURIComponent(acc.name)}`);
    } catch (e) {
      if (!(e instanceof SocialError)) log.error('[redes] conexión', provider, e);
      back(`error=${encodeURIComponent(e instanceof SocialError ? e.message : 'No se pudo conectar la cuenta. Inténtalo de nuevo.')}`);
    }
  }));
  app.delete('/api/social/:provider', requireUser, (req, res) => {
    if (!PROVIDERS[req.params.provider]) fail(404, 'Red no válida.');
    social.disconnect(req.user.id, req.params.provider);
    res.json({ ok: true });
  });
  const publishLimit = rateLimit({ windowMs: 60 * 60e3, max: 60 });
  app.post('/api/clips/:id/publish', requireUser, publishLimit, (req, res) => {
    const c = ownClip(req);
    if (c.status !== 'done' || !c.output_path || !fs.existsSync(c.output_path)) fail(409, 'Primero genera el clip.');
    if (publishing(c.id)) fail(409, 'Este clip ya se está publicando. Espera a que termine.');
    const b = req.body || {};
    const avail = social.targets(req.user.id);
    const wanted = Array.isArray(b.targets) ? b.targets.slice(0, 20) : [];
    const targets = [];
    for (const t of wanted) {
      const m = avail.find((a) => a.network === t?.network && a.targetId === String(t?.targetId));
      if (!m) fail(400, 'Una de las redes elegidas ya no está conectada. Recarga la página.');
      if (!targets.includes(m)) targets.push(m);
    }
    if (!targets.length) fail(400, 'Elige al menos una red donde publicar.');
    const title = String(b.title ?? c.title).trim().slice(0, 100);
    const description = String(b.description ?? '').trim().slice(0, 2000);
    const hashtags = [...new Set((Array.isArray(b.hashtags) ? b.hashtags : String(b.hashtags || '').split(/[\s,]+/))
      .map((h) => String(h).replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 40)).filter(Boolean))].slice(0, 30);
    if (!title) fail(400, 'Escribe un título.');
    const privacy = ['public', 'unlisted', 'private'].includes(b.privacy) ? b.privacy : 'public';
    try { social.publish(req.user.id, c, { targets, title, description, hashtags, privacy }); } catch (e) { socialFail(e); }
    res.status(202).json({ publications: social.list([c.id]).map(pubOut) });
  });
  app.get('/api/clips/:id/publications', requireUser, (req, res) => {
    const c = ownClip(req);
    res.json({ publications: social.list([c.id]).map(pubOut) });
  });

  // ---------- Administración (solo correos de ADMIN_EMAILS) ----------
  const isAdmin = (u) => Boolean(u && cfg.adminEmails.includes(u.email));
  const requireAdmin = (req, res, next) => (isAdmin(req.user) ? next() : res.status(404).json({ error: 'Ruta no encontrada.' }));
  const dirSize = (d) => {
    let total = 0;
    if (!fs.existsSync(d)) return 0;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      total += e.isDirectory() ? dirSize(f) : fs.statSync(f).size;
    }
    return total;
  };
  app.get('/api/admin/stats', requireUser, requireAdmin, (req, res) => {
    const now = Date.now();
    const one = (sql, ...a) => db.prepare(sql).get(...a);
    const subs = db.prepare("SELECT plan_key, COUNT(*) n FROM subscriptions WHERE status='ACTIVE' GROUP BY plan_key").all();
    const subCount = Object.fromEntries(subs.map((r) => [r.plan_key, r.n]));
    const mrr = (subCount.monthly || 0) * Number(BILLING.monthly.price) + (subCount.yearly || 0) * Number(BILLING.yearly.price) / 12;
    res.json({
      users: one('SELECT COUNT(*) n FROM users').n,
      newUsers7d: one('SELECT COUNT(*) n FROM users WHERE created_at > ?', now - 7 * 864e5).n,
      proUsers: one("SELECT COUNT(*) n FROM users WHERE plan='pro' AND pro_until > ?", now).n,
      activeSubscriptions: { monthly: subCount.monthly || 0, yearly: subCount.yearly || 0 },
      mrrUsd: Math.round(mrr * 100) / 100,
      videosThisMonth: one('SELECT COALESCE(SUM(videos),0) n FROM usage WHERE month_start=?', monthStart()).n,
      clipsRendered: one("SELECT COUNT(*) n FROM clips WHERE status='done'").n,
      queue: {
        analyzing: one("SELECT COUNT(*) n FROM projects WHERE status IN ('queued','analyzing')").n,
        rendering: one("SELECT COUNT(*) n FROM clips WHERE status IN ('queued','rendering')").n,
      },
      storageBytes: dirSize(cfg.storageDir),
      services: { ...aiStatus(cfg), paypal: paypalReady(cfg), mail: Boolean(mailer) },
      recentUsers: db.prepare(`SELECT u.email, u.name, u.created_at createdAt, u.plan, u.pro_until proUntil,
        (SELECT COUNT(*) FROM projects p WHERE p.user_id=u.id) projects FROM users u ORDER BY u.created_at DESC LIMIT 20`).all()
        .map((u) => ({ ...u, plan: u.plan === 'pro' && u.proUntil > now ? 'pro' : 'free' })),
      recentErrors: db.prepare(`SELECT 'proyecto' kind, title, status_detail detail, created_at at FROM projects WHERE status='error'
        UNION ALL SELECT 'clip', title, status_detail, created_at FROM clips WHERE status='error' ORDER BY at DESC LIMIT 20`).all(),
    });
  });

  // ---------- Pagos (PayPal) ----------
  const needPaypal = () => { if (!paypalReady(cfg)) fail(503, 'Los pagos aún no están configurados en este servidor.'); };

  app.post('/api/billing/subscribe', requireUser, asyncH(async (req, res) => {
    needPaypal();
    const planKey = req.body?.plan === 'yearly' ? 'yearly' : req.body?.plan === 'monthly' ? 'monthly' : fail(400, 'Plan no válido.');
    const sub = await paypal.createSubscription({
      planKey, userId: req.user.id,
      returnUrl: `${cfg.publicUrl}/#/planes?pago=ok`, cancelUrl: `${cfg.publicUrl}/#/planes?pago=cancelado`,
    });
    res.json({ id: sub.id, approveUrl: sub.links?.find((l) => l.rel === 'approve')?.href || null });
  }));

  app.post('/api/billing/confirm', requireUser, asyncH(async (req, res) => {
    needPaypal();
    const id = String(req.body?.subscriptionId || '');
    const sub = await paypal.getSubscription(id);
    // La aprobación puede tardar unos segundos en pasar a ACTIVE en PayPal.
    let current = sub;
    for (let i = 0; i < 4 && current.status === 'APPROVED'; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      current = await paypal.getSubscription(id);
    }
    const r = applySubscription(db, paypal, current, req.user.id);
    if (!r.ok || !r.active) fail(402, r.reason || `La suscripción no está activa (estado: ${current.status}).`);
    res.json({ ok: true, user: me(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
  }));

  app.post('/api/billing/cancel', requireUser, asyncH(async (req, res) => {
    needPaypal();
    const sub = db.prepare("SELECT * FROM subscriptions WHERE user_id=? AND status='ACTIVE' ORDER BY updated_at DESC LIMIT 1").get(req.user.id);
    if (!sub) fail(404, 'No tienes una suscripción activa.');
    await paypal.cancelSubscription(sub.id);
    applySubscription(db, paypal, await paypal.getSubscription(sub.id), req.user.id);
    res.json({ ok: true, user: me(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
  }));

  app.post('/api/paypal/webhook', asyncH(async (req, res) => {
    if (!paypalReady(cfg) || !cfg.paypal.webhookId) return res.status(503).json({ error: 'Webhook no configurado.' });
    const event = req.body;
    if (!event?.id || !event?.event_type) fail(400, 'Evento no válido.');
    if (!(await paypal.verifyWebhook(req.headers, event))) {
      log.warn('[paypal] webhook con firma no válida', event.id);
      return res.status(400).json({ error: 'Firma no válida.' });
    }
    if (db.prepare('SELECT 1 FROM webhook_events WHERE id=?').get(event.id)) return res.json({ ok: true, duplicate: true });
    let subId = null;
    if (event.event_type.startsWith('BILLING.SUBSCRIPTION.')) subId = event.resource?.id;
    else if (event.event_type.startsWith('PAYMENT.SALE.')) subId = event.resource?.billing_agreement_id;
    if (subId) {
      // No se confía en el contenido del evento: se consulta el estado real en PayPal.
      const sub = await paypal.getSubscription(subId);
      const r = applySubscription(db, paypal, sub);
      log.info(`[paypal] ${event.event_type} ${subId} → ${sub.status}`, r.ok ? '' : r.reason);
    }
    db.prepare('INSERT INTO webhook_events (id, event_type, received_at) VALUES (?,?,?)').run(event.id, event.event_type, Date.now());
    res.json({ ok: true });
  }));

  // ---------- Archivos estáticos y SPA ----------
  // index.html lleva la URL pública en las etiquetas para compartir (Open Graph necesita URLs absolutas).
  const indexHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replaceAll('%PUBLIC_URL%', cfg.publicUrl.replace(/["<>]/g, ''));
  const sendIndex = (_req, res) => res.type('html').set('Cache-Control', 'no-cache').send(indexHtml);
  app.get(['/', '/index.html'], sendIndex);
  app.get('/robots.txt', (_req, res) => res.type('text/plain').send(
    `User-agent: *\nDisallow: /api/\nSitemap: ${cfg.publicUrl}/sitemap.xml\n`));
  app.get('/sitemap.xml', (_req, res) => res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${cfg.publicUrl}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>\n</urlset>\n`));
  app.use(express.static(PUBLIC, { index: false, maxAge: cfg.env === 'production' ? '1h' : 0 }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
  app.get('*', sendIndex);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (res.headersSent) { log.error('[error tras empezar la respuesta]', req.path, err.message); return res.destroy(); }
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON no válido.' });
    const client4xx = err.status >= 400 && err.status < 500;
    if (!client4xx) log.error('[error]', req.method, req.path, err);
    res.status(client4xx ? err.status : 500).json({ error: client4xx ? err.message : 'Error interno del servidor.' });
  });

  return app;
}
