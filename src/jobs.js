// Cola de trabajos en proceso. El estado vive en la base de datos, así que tras un reinicio
// los trabajos pendientes se vuelven a encolar.
import fs from 'node:fs';
import path from 'node:path';
import { probe, thumbnail, audioEnergy, momentsFromAudio, buildAss, renderClip, remuxFile } from './media.js';
import { transcribe, selectMoments, NotConfiguredError, friendlyAiError } from './ai.js';
import { transcriber, llm } from './config.js';
import { findSpikes, clipAround, sliceTranscript, overlapsAny, mmss } from './live.js';
import { PLANS, userPlan } from './plans.js';
import { analyzeFraming, planFraming, framingSummary } from './framing.js';
import { CLIP_LENGTHS, projectSettings } from './settings.js';
import { ytDownload, ytRecordLive, ytLiveSource, startLiveRecording } from './youtube.js';
import { newId } from './util.js';

export function projectDir(cfg, userId, projectId) {
  return path.join(cfg.storageDir, userId, projectId);
}

// Ritmo del radar de «Clips en vivo» (segundos del directo). En pruebas se puede acelerar con cfg.liveTiming.
export const LIVE_TIMING = {
  firstPlayerSec: 15, // primera copia para el reproductor de la página
  radarSec: 4, // cada cuánto se mide el sonido nuevo
  baselineSec: 30, // sonido mínimo escuchado antes de detectar picos (para saber qué es «normal»)
  spikeGapSec: 40, // dos picos más cerca que esto son el mismo momento
  transcribeSec: 25, // cada cuánto se transcribe lo nuevo
  afterSec: 20, // segundos tras un pico para ver la reacción antes de decidir
  maxWaitSec: 45, // como mucho se espera esto desde el inicio del pico (si el alboroto no para)
  spikeMinScore: 55, // puntuación mínima de la IA para un pico (el sonido ya indica que algo pasó)
  sweepSec: 120, // cada cuánto la IA repasa lo último
  sweepOverlapSec: 60,
  sweepMinScore: 70, // en el repaso solo entra lo realmente viral
  fallbackSec: 300, // sin IA: como mucho 5 min sin clip
  playerEverySec: 45, // copia para el reproductor: al principio a menudo, en directos largos cada vez menos (duración/8)
};
const MAX_LIVE_CLIPS = 200;

// Máximo de momentos sugeridos por video.
export const MAX_SUGGESTIONS = 40;

export class JobQueue {
  constructor(db, cfg, log = console) {
    this.db = db; this.cfg = cfg; this.log = log;
    this.queue = []; this.active = 0; this.idleWaiters = [];
    this.lives = new Map(); // directos que se están grabando ahora (corren fuera de la cola)
    this.liveReaders = new Map(); // grabación de un directo → clips que la están leyendo ahora
    this.liveCleanup = new Map(); // grabación → borrado pendiente (cuando terminen esos clips)
  }

  // Los trabajos de usuarios Pro se procesan antes que los del plan gratis (orden de llegada dentro de cada grupo).
  push(kind, id) {
    if (this.stopped) return; // apagándose: el trabajo queda 'queued' en la base y se retoma al arrancar
    if (kind === 'live') { this.#startLive(id); return; }
    if (this.queue.some((j) => j.kind === kind && j.id === id)) return;
    const owner = this.db.prepare(kind !== 'render'
      ? 'SELECT u.* FROM projects p JOIN users u ON u.id=p.user_id WHERE p.id=?'
      : 'SELECT u.* FROM clips c JOIN users u ON u.id=c.user_id WHERE c.id=?').get(id);
    const pro = Boolean(owner && userPlan(owner).key === 'pro');
    // Los clips de un directo en curso van primero: tienen que llegar mientras el directo sigue.
    const live = kind === 'render' && Boolean(this.db.prepare("SELECT 1 FROM clips c JOIN projects p ON p.id=c.project_id WHERE c.id=? AND p.status='live'").get(id));
    const job = { kind, id, pro, live };
    const i = live ? this.queue.findIndex((j) => !j.live) : pro ? this.queue.findIndex((j) => !j.pro && !j.live) : -1;
    if (i === -1) this.queue.push(job); else this.queue.splice(i, 0, job);
    this.#tick();
  }

  // Para pruebas y apagado limpio.
  idle() {
    if (!this.active && !this.queue.length && !this.lives.size) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  // Apagado ordenado: no empieza trabajos nuevos y espera a los que están en curso (con límite de tiempo).
  // Lo que quede pendiente sigue en la base de datos y resume() lo retoma en el siguiente arranque.
  async stop(timeoutMs = 25e3) {
    this.stopped = true;
    this.queue = [];
    for (const rec of this.lives.values()) rec.stop?.();
    if (!this.active) return true;
    let timer;
    const done = await Promise.race([
      new Promise((r) => this.idleWaiters.push(() => r(true))),
      new Promise((r) => { timer = setTimeout(() => r(false), timeoutMs); }),
    ]);
    clearTimeout(timer);
    return done;
  }

  stats() { return { active: this.active, waiting: this.queue.length, live: this.lives.size }; }

  #checkIdle() { if (!this.active && !this.queue.length && !this.lives.size) this.idleWaiters.splice(0).forEach((r) => r()); }

  // Pide parar la grabación de un directo (el último tramo se analiza igualmente).
  stopLive(projectId) {
    this.db.prepare('UPDATE projects SET live_stop=1 WHERE id=?').run(projectId);
    this.lives.get(projectId)?.stop?.();
  }

  resume() {
    // Un directo no se puede retomar tras un reinicio: se conserva lo que ya se había procesado.
    this.db.prepare(`UPDATE projects SET status = CASE WHEN video_path != '' THEN 'ready' ELSE 'error' END,
      status_detail='El directo se interrumpió porque el servidor se reinició. Se conservan los clips ya creados.' WHERE status='live'`).run();
    this.db.prepare("UPDATE projects SET status='queued' WHERE status='analyzing'").run();
    this.db.prepare("UPDATE clips SET status='queued' WHERE status='rendering'").run();
    for (const p of this.db.prepare("SELECT id, video_path FROM projects WHERE status='queued'").all()) this.push(p.video_path ? 'analyze' : 'download', p.id);
    for (const c of this.db.prepare("SELECT id FROM clips WHERE status='queued'").all()) this.push('render', c.id);
  }

  #tick() {
    while (!this.stopped && this.active < this.cfg.workerConcurrency && this.queue.length) {
      const job = this.queue.shift();
      this.active++;
      const fn = job.kind === 'analyze' ? this.analyze(job.id) : job.kind === 'download' ? this.download(job.id) : this.render(job.id);
      fn.catch((e) => this.log.error(`[job ${job.kind} ${job.id}]`, e))
        .finally(() => {
          this.active--;
          this.#tick();
          this.#checkIdle();
        });
    }
  }

  // Proyecto creado desde un enlace (YouTube u otra plataforma): descarga el video y después lo analiza.
  async download(projectId) {
    const db = this.db;
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
    if (!p || p.video_path) return p && this.analyze(projectId);
    const set = (status, detail) => db.prepare('UPDATE projects SET status=?, status_detail=? WHERE id=?').run(status, detail, projectId);
    const dir = projectDir(this.cfg, p.user_id, p.id);
    const tmp = path.join(dir, 'download');
    try {
      let last = -5, file;
      if (p.live_sec) {
        const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
        set('analyzing', `Grabando el directo… 0:00 de ${mmss(p.live_sec)}`);
        file = await ytRecordLive(this.cfg, p.source_url, path.join(tmp, 'live.mp4'), p.live_sec, {
          onProgress: (s) => { if (s - last >= 5) { last = s; set('analyzing', `Grabando el directo… ${mmss(s)} de ${mmss(p.live_sec)} (${Math.floor((s / p.live_sec) * 100)}%)`); } },
        });
      } else {
        set('analyzing', 'Descargando el video…');
        file = await ytDownload(this.cfg, p.source_url, tmp, {
          onProgress: (pct) => { if (pct - last >= 2 || pct >= 100) { last = pct; set('analyzing', `Descargando el video… ${Math.floor(pct)}%`); } },
        });
      }
      const dest = path.join(dir, `source${path.extname(file)}`);
      fs.renameSync(file, dest);
      const info = await probe(dest);
      const thumb = path.join(dir, 'thumb.jpg');
      await thumbnail(dest, thumb, Math.min(3, info.duration / 3)).catch(() => {});
      db.prepare('UPDATE projects SET video_path=?, thumb_path=?, duration=?, width=?, height=?, size_bytes=? WHERE id=?')
        .run(dest, fs.existsSync(thumb) ? thumb : null, info.duration, info.width, info.height, fs.statSync(dest).size, projectId);
    } catch (e) {
      set('error', `${p.live_sec ? 'No se pudo grabar el directo' : 'No se pudo descargar el video'}: ${e.message}`.slice(0, 500));
      return;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    await this.analyze(projectId);
  }

  async analyze(projectId) {
    const db = this.db;
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
    if (!p) return;
    if (!p.video_path) return this.download(projectId); // enlace de YouTube aún sin descargar
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
    const plan = userPlan(user);
    const set = (status, detail) => db.prepare('UPDATE projects SET status=?, status_detail=? WHERE id=?').run(status, detail, projectId);
    const dir = projectDir(this.cfg, p.user_id, p.id);
    const work = path.join(dir, 'work');
    fs.mkdirSync(work, { recursive: true });
    try {
      set('analyzing', 'Preparando video…');
      const info = await probe(p.video_path);
      const st = projectSettings(p);
      const lengths = CLIP_LENGTHS[st.length];
      // Tramo del video elegido por el usuario ("Marco de tiempo"); por defecto, el video completo.
      const from = st.from ?? 0, to = st.to ?? info.duration;
      const inRange = (m) => m.start >= from - 1 && m.end <= to + 1;
      // Se buscan momentos por todo el tramo (hasta MAX_SUGGESTIONS) para que el usuario elija los de más potencial;
      // cuántos se generan como video lo limita el plan.
      const count = Math.min(MAX_SUGGESTIONS, Math.max(3, Math.ceil((to - from) / ((lengths.min + lengths.max) / 2))));
      let moments = null, method = 'audio', transcript = null, note = null;

      if (info.hasAudio) {
        // Si el servicio de IA falla (límite de uso, caída…), el proyecto no se pierde: se usa el
        // análisis de audio y el usuario puede reintentar con IA más tarde desde el proyecto.
        const saved = p.transcript_json ? JSON.parse(p.transcript_json) : null;
        if (saved?.segments?.length) {
          transcript = saved; // reanálisis: se reutiliza la transcripción y no se gasta cupo de IA
        } else {
          try {
            set('analyzing', 'Transcribiendo audio con IA…');
            transcript = await transcribe(this.cfg, p.video_path, info.duration, work);
            db.prepare('UPDATE projects SET transcript_json=?, language=? WHERE id=?')
              .run(JSON.stringify(transcript), transcript.language, projectId);
          } catch (e) {
            if (e instanceof NotConfiguredError) {
              note = 'Subtítulos no disponibles: la transcripción no está configurada en el servidor.';
            } else {
              this.log.error(`[ia] transcripción ${projectId}:`, e.message);
              note = `Transcripción no disponible: ${friendlyAiError(e)} Se usó análisis de audio y no hay subtítulos; puedes reintentar con IA.`;
            }
          }
        }
        if (transcript?.segments.length) {
          try {
            set('analyzing', 'La IA está eligiendo los mejores momentos…');
            const part = { ...transcript, segments: transcript.segments.filter((s) => s.start >= from - 0.5 && s.end <= to + 0.5) };
            moments = await selectMoments(this.cfg, part.segments.length ? part : transcript, info.duration, count, lengths);
            method = 'ai';
          } catch (e) {
            if (e instanceof NotConfiguredError) {
              note = (note ? note + ' ' : '') + 'Detección con IA no configurada: se usó análisis de audio.';
            } else {
              this.log.error(`[ia] momentos ${projectId}:`, e.message);
              note = (note ? note + ' ' : '') + `Detección con IA no disponible: ${friendlyAiError(e)} Se usó análisis de audio; puedes reintentar con IA.`;
            }
          }
        }
        if (!moments?.length) {
          set('analyzing', 'Analizando la intensidad del audio…');
          const win = 0.5;
          const levels = (await audioEnergy(p.video_path, win)).map((db, i) => (i * win >= from && (i + 1) * win <= to ? db : -120));
          moments = momentsFromAudio(levels, info.duration, { count, clipLen: lengths.min, win });
          if (moments.some(inRange)) moments = moments.filter(inRange);
          method = 'audio';
        }
      } else {
        // Sin audio: tramos repartidos uniformemente (explicado al usuario como tal).
        const span = to - from, len = Math.min(lengths.min, span);
        const n = Math.min(count, Math.max(1, Math.floor(span / len)));
        moments = Array.from({ length: n }, (_, i) => {
          const start = +(from + i * (span / n)).toFixed(2);
          return { start, end: +Math.min(to, start + len).toFixed(2), title: `Fragmento ${i + 1}`, score: null,
            reason: 'El video no tiene audio: fragmento elegido a intervalos regulares.' };
        });
        method = 'interval';
        note = 'El video no tiene audio, así que no hay detección de momentos ni subtítulos.';
      }

      const ins = db.prepare(`INSERT INTO clips (id, project_id, user_id, title, reason, score, start_sec, end_sec, source, status, subtitles, created_at, ai_meta, layout, caption_style, caption_pos)
                              VALUES (?,?,?,?,?,?,?,?,?,'suggested',?,?,?,?,?,?)`);
      db.transaction(() => {
        db.prepare("DELETE FROM clips WHERE project_id=? AND status='suggested' AND source!='manual'").run(projectId);
        for (const m of moments) ins.run(newId(), projectId, p.user_id, m.title, m.reason, m.score, m.start, m.end, method, st.subtitles && transcript?.words.length ? 1 : 0, Date.now(),
          m.hook || m.category || m.breakdown ? JSON.stringify({ hook: m.hook, category: m.category, breakdown: m.breakdown }) : null,
          st.layout, st.captionStyle, st.captionPos);
        db.prepare("UPDATE projects SET status='ready', status_detail=?, detection_method=? WHERE id=?").run(note, method, projectId);
      })();
      if (this.cfg.autoRender && st.autoRender) this.queueSuggested(projectId, plan);
    } catch (e) {
      set('error', `No se pudo analizar el video: ${e.message}`.slice(0, 500));
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  // ---------- Clips en vivo ----------
  // Graba el directo en tramos y, en cuanto se cierra cada tramo, lo analiza y genera sus mejores clips
  // mientras el directo sigue. Corre fuera de la cola para no bloquear la generación de clips.
  #startLive(projectId) {
    if (this.lives.has(projectId)) return;
    this.lives.set(projectId, {});
    this.live(projectId)
      .catch((e) => {
        this.log.error(`[live ${projectId}]`, e);
        this.db.prepare("UPDATE projects SET status=CASE WHEN video_path != '' THEN 'ready' ELSE 'error' END, status_detail=? WHERE id=?")
          .run(`El directo se detuvo por un error: ${e.message}`.slice(0, 500), projectId);
      })
      .finally(() => { this.lives.get(projectId)?.stop?.(); this.lives.delete(projectId); this.#checkIdle(); });
  }

  // Clips en vivo «al instante»: el directo se graba sin parar en un solo archivo (full.ts) y un radar lo vigila:
  //  - cada pocos segundos mide el sonido: un pico (gritos, aplausos, risas, una pelea) es un posible momento épico;
  //  - cada ~30 s transcribe lo nuevo;
  //  - la IA revisa cada pico en cuanto tiene su reacción, y cada ~2 min repasa lo último por si hubo algo viral sin ruido;
  //  - cada momento aceptado se convierte en clip y se genera enseguida (con prioridad), directamente desde la grabación.
  // Corre fuera de la cola para no bloquear la generación de clips.
  async live(projectId) {
    const db = this.db;
    const get = () => db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
    let p = get();
    if (!p) return;
    const dir = projectDir(this.cfg, p.user_id, p.id), cdir = path.join(dir, 'live');
    const set = (detail) => db.prepare("UPDATE projects SET status='live', status_detail=? WHERE id=? AND status='live'").run(detail, projectId);
    set('Conectando con el directo…');
    let rec;
    try {
      const src = await ytLiveSource(this.cfg, p.source_url);
      rec = startLiveRecording(src, cdir, { chunkSec: 3600, maxSec: p.live_sec, firstSec: 3600 });
    } catch (e) {
      db.prepare("UPDATE projects SET status='error', status_detail=? WHERE id=?").run(`No se pudo conectar con el directo: ${e.message}`.slice(0, 500), projectId);
      return;
    }
    this.lives.set(projectId, rec);
    db.prepare('UPDATE projects SET live_file=? WHERE id=?').run(rec.file, projectId);
    const startedAt = Date.now();
    let ended = null;
    rec.done.then((r) => { ended = r; });
    const T = { ...LIVE_TIMING, ...(this.cfg.liveTiming || {}) };
    const st = projectSettings(p);
    const lengths = CLIP_LENGTHS[st.length];
    const ai = { transcribe: Boolean(transcriber(this.cfg)), llm: Boolean(llm(this.cfg)), trFails: 0, llmFails: 0 };
    const S = {
      levels: [], radarTo: 0, trTo: 0, sweepTo: 0, spikes: [], lastSpike: -1e9, remuxedTo: 0, lastRemuxWall: 0,
      lastClipAt: 0, lastFallback: 0, notes: new Set(), method: null, versions: 0, busyText: null, transcript: { segments: [], words: [], language: null },
    };
    const work = path.join(dir, 'work');
    const clipsNow = () => db.prepare('SELECT start_sec, end_sec FROM clips WHERE project_id=?').all(projectId);
    const status = () => {
      const r = rec.recorded();
      if (r <= 0) {
        const wait = (Date.now() - startedAt) / 1000;
        return set(wait > 60 ? 'En directo · esperando la señal del directo (aún no llega video)…' : 'En directo · conectado, empezando a grabar…');
      }
      const n = db.prepare('SELECT COUNT(*) n FROM clips WHERE project_id=?').get(projectId).n;
      set(`En directo · ${mmss(r)} grabados · ${S.busyText || 'vigilando momentos épicos'}${n ? ` · ${n} ${n === 1 ? 'clip' : 'clips'}` : ''}`);
    };
    const busy = async (text, fn) => { S.busyText = text; status(); try { return await fn(); } finally { S.busyText = null; } };

    // Copia la grabación a MP4 para el reproductor de la página (y al final, como video del proyecto).
    const remux = async () => {
      const n = ++S.versions;
      const full = path.join(dir, `source-${n}.mp4`);
      try { await remuxFile(rec.file, full); } catch (e) { this.log.warn?.(`[directo ${projectId}] no se pudo copiar la grabación: ${e.message}`); return false; }
      const info = await probe(full);
      const thumb = path.join(dir, 'thumb.jpg');
      if (!fs.existsSync(thumb)) await thumbnail(full, thumb, Math.min(3, info.duration / 3)).catch(() => {});
      const prev = get()?.video_path;
      db.prepare('UPDATE projects SET video_path=?, thumb_path=COALESCE(thumb_path, ?), duration=?, width=?, height=?, size_bytes=? WHERE id=?')
        .run(full, fs.existsSync(thumb) ? thumb : null, info.duration, info.width, info.height, fs.statSync(full).size, projectId);
      if (prev && prev !== full) setTimeout(() => { try { fs.rmSync(prev, { force: true }); } catch { /* aún en uso */ } }, 10 * 60e3).unref();
      S.remuxedTo = info.duration; S.lastRemuxWall = Date.now();
      return true;
    };

    // Guarda un momento como clip y lo genera ya (hasta el máximo del plan; el resto queda como sugerencia).
    const addClip = (m, method) => {
      p = get();
      if (!p || m.end - m.start < 5 || overlapsAny(m, clipsNow())) return false;
      const total = db.prepare('SELECT COUNT(*) n FROM clips WHERE project_id=?').get(projectId).n;
      if (total >= MAX_LIVE_CLIPS) return false;
      const plan = userPlan(db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id));
      const made = db.prepare("SELECT COUNT(*) n FROM clips WHERE project_id=? AND status IN ('done','queued','rendering')").get(projectId).n;
      const id = newId();
      const go = made < plan.maxClipsPerProject;
      db.prepare(`INSERT INTO clips (id, project_id, user_id, title, reason, score, start_sec, end_sec, source, status, status_detail, subtitles, created_at, ai_meta, layout, caption_style, caption_pos)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, projectId, p.user_id, m.title, m.reason, m.score ?? null, m.start, m.end, method, go ? 'queued' : 'suggested', go ? 'En cola…' : null,
          st.subtitles && S.transcript.words.some((w) => w.end > m.start && w.start < m.end) ? 1 : 0, Date.now(),
          m.hook || m.category || m.breakdown ? JSON.stringify({ hook: m.hook, category: m.category, breakdown: m.breakdown }) : null,
          st.layout, st.captionStyle, st.captionPos);
      if (method === 'ai' || !S.method) S.method = method;
      S.lastClipAt = m.end;
      if (go) this.push('render', id);
      return true;
    };
    const saveTranscript = () => db.prepare('UPDATE projects SET transcript_json=?, language=? WHERE id=?')
      .run(JSON.stringify(S.transcript), S.transcript.language, projectId);

    // La IA busca el mejor momento de un tramo. Devuelve los aceptados (puntuación mínima) o null si la IA falló.
    const askAI = async (from, to, count, minScore, hint) => {
      const part = sliceTranscript(S.transcript, from, to);
      if (!part.segments.length) return [];
      try {
        const ms = await selectMoments(this.cfg, part, to - from, count, lengths, { hint });
        ai.llmFails = 0;
        return ms.filter((m) => (m.score ?? 0) >= minScore).map((m) => ({ ...m, start: +(m.start + from).toFixed(2), end: +(m.end + from).toFixed(2) }));
      } catch (e) {
        if (e instanceof NotConfiguredError || ++ai.llmFails >= 3) {
          ai.llm = false;
          S.notes.add(e instanceof NotConfiguredError ? 'Momentos elegidos por análisis de audio.' : `La IA dejó de responder (${friendlyAiError(e)}): el resto de momentos se eligieron por el sonido.`);
        }
        return null;
      }
    };

    const step = async () => {
      const r = rec.recorded();
      const avail = ended ? r : Math.max(0, r - 1.5); // lo último puede no estar escrito del todo
      let did = false;
      // 0) Primera copia para el reproductor en cuanto hay unos segundos (la página deja de mostrar «conectando»).
      if (!S.versions && avail >= T.firstPlayerSec) { await busy('preparando el reproductor', remux); did = true; }
      // 1) Radar de sonido.
      if (avail - S.radarTo >= (ended ? 0.5 : T.radarSec)) {
        const lv = await audioEnergy(rec.file, 0.5, { start: S.radarTo, duration: avail - S.radarTo }).catch(() => []);
        if (lv.length) {
          const prev = S.radarTo;
          S.levels.push(...lv);
          S.radarTo = +(S.levels.length * 0.5).toFixed(2);
          for (const sp of findSpikes(S.levels, 0.5, { from: prev - 4, minBaseline: T.baselineSec })) {
            if (sp.t - S.lastSpike < T.spikeGapSec) continue;
            S.lastSpike = sp.t;
            S.spikes.push(sp);
          }
          did = true;
        } else if (ended) S.radarTo = avail;
      }
      // 2) Transcripción de lo nuevo.
      if (ai.transcribe && avail - S.trTo >= (ended ? 1 : T.transcribeSec)) {
        const from = S.trTo, dur = avail - from;
        fs.mkdirSync(work, { recursive: true });
        try {
          const tr = await busy('escuchando lo último', () => transcribe(this.cfg, rec.file, dur, work, S.transcript.language || undefined, { start: from }));
          const sh = (x) => ({ ...x, start: +(x.start + from).toFixed(2), end: +(x.end + from).toFixed(2) });
          S.transcript.segments.push(...tr.segments.map(sh));
          S.transcript.words.push(...tr.words.map(sh));
          S.transcript.language = S.transcript.language || tr.language;
          saveTranscript();
          ai.trFails = 0;
          S.trTo = avail;
        } catch (e) {
          if (e instanceof NotConfiguredError || ++ai.trFails >= 3) {
            ai.transcribe = false;
            S.notes.add(e instanceof NotConfiguredError ? 'Sin subtítulos: la transcripción no está configurada en el servidor.' : `Transcripción no disponible: ${friendlyAiError(e)}`);
          }
        } finally { fs.rmSync(work, { recursive: true, force: true }); }
        did = true;
      }
      const useAI = ai.transcribe && ai.llm;
      const heard = useAI ? S.trTo : S.radarTo;
      // 3) Picos de sonido: en cuanto se tiene la reacción (unos segundos después), se decide si es un clip.
      for (const sp of [...S.spikes]) {
        // Mientras el alboroto sigue, se espera (máx. 45 s) para incluir la reacción completa.
        const cur = findSpikes(S.levels, 0.5, { from: sp.t, minBaseline: T.baselineSec }).find((x) => Math.abs(x.t - sp.t) <= 3);
        if (cur) Object.assign(sp, { end: cur.end, ongoing: cur.ongoing, rise: Math.max(sp.rise, cur.rise) });
        const after = useAI ? T.afterSec : Math.round(lengths.min * 0.4);
        const need = Math.min(Math.max(sp.t + after, sp.end + (useAI ? 8 : 4)), sp.t + T.maxWaitSec);
        if ((heard < need || (sp.ongoing && heard < sp.t + T.maxWaitSec)) && !(ended && heard >= avail - 1)) continue;
        S.spikes.splice(S.spikes.indexOf(sp), 1);
        did = true;
        if (useAI) {
          const from = Math.max(0, sp.t - lengths.max), to = Math.min(heard, sp.t + T.afterSec + lengths.max * 0.4);
          const ms = await busy('la IA revisa un momento intenso', () => askAI(from, to, 1, T.spikeMinScore,
            `Atención: en el segundo ${(sp.t - from).toFixed(0)} de este fragmento el sonido sube de golpe ${sp.rise} dB (gritos, aplausos, risas, una pelea o un golpe de efecto). Si ahí hay un momento épico o viral, devuélvelo incluyendo lo que lo provoca y la reacción. Si no hay nada interesante, devuelve "clips": [].`));
          // La IA respondió: se hace caso a lo que dijo (si no vio nada viral, no se crea clip).
          if (ms) { ms.forEach((m) => addClip(m, 'ai')); continue; }
        }
        // Sin IA (o si falló): el clip se corta alrededor del pico de sonido.
        const { start, end } = clipAround(sp.t, lengths.min, heard, sp.end);
        addClip({ start, end, score: Math.min(95, Math.round(60 + sp.rise * 1.5)), title: `Momento épico del directo (${mmss(sp.t)})`,
          reason: `El sonido sube ${sp.rise} dB de golpe: gritos, aplausos, risas o una reacción fuerte.` }, 'audio');
      }
      // 4) Repaso con IA de lo último (momentos virales sin ruido: una confesión, una frase, una revelación…).
      if (useAI && S.trTo - S.sweepTo >= (ended ? 15 : T.sweepSec) && S.trTo >= Math.min(T.sweepSec, lengths.min)) {
        const from = Math.max(0, S.sweepTo - T.sweepOverlapSec), to = S.trTo;
        const ms = await busy('la IA busca momentos virales', () => askAI(from, to, 2, T.sweepMinScore, ''));
        if (ms) for (const m of ms) addClip(m, 'ai');
        S.sweepTo = to;
        did = true;
      }
      // 5) Sin IA y sin picos durante un buen rato: el tramo con más energía, para que siempre lleguen clips.
      if (!useAI && S.radarTo - Math.max(S.lastClipAt, S.lastFallback) >= T.fallbackSec) {
        const from = S.radarTo - T.fallbackSec, lv = S.levels.slice(Math.floor(from / 0.5));
        const [m] = momentsFromAudio(lv, T.fallbackSec, { count: 1, clipLen: Math.min(lengths.min, T.fallbackSec - 2), win: 0.5 });
        if (m) addClip({ ...m, start: +(m.start + from).toFixed(2), end: +(m.end + from).toFixed(2), title: `Momento del directo (${mmss(m.start + from)})` }, 'audio');
        S.lastFallback = S.radarTo;
        did = true;
      }
      // 6) Reproductor de la página al día (cada vez menos a menudo en directos largos: copiar cuesta).
      if (!ended && S.versions && Date.now() - S.lastRemuxWall >= Math.max(T.playerEverySec, avail / 8) * 1000) { await busy('actualizando el reproductor', remux); did = true; }
      return did;
    };

    status();
    const watch = setInterval(() => {
      if (this.stopped || get()?.live_stop) rec.stop();
      if (!ended && get()?.status === 'live') status();
    }, 2000);
    try {
      for (;;) {
        if (!get()) { rec.stop(); return; } // proyecto borrado
        let did = false;
        try { did = await step(); } catch (e) { this.log.error(`[directo ${projectId}]`, e); }
        if (ended && !did) break;
        if (!did) await new Promise((r) => setTimeout(r, 1000));
      }
    } finally { clearInterval(watch); }
    if (!ended) { rec.stop(); await rec.done; }
    p = get();
    if (!p) return;
    const got = rec.recorded() > 1 && (await remux().catch(() => false));
    p = get();
    if (!got || !p?.video_path) {
      db.prepare("UPDATE projects SET status='error', status_detail=?, live_file=NULL WHERE id=?").run(`No se pudo grabar el directo: ${ended?.error || 'no llegó video'}`.slice(0, 500), projectId);
    } else {
      const n = db.prepare('SELECT COUNT(*) n FROM clips WHERE project_id=?').get(projectId).n;
      db.prepare("UPDATE projects SET status='ready', status_detail=?, detection_method=?, live_file=NULL WHERE id=?")
        .run([`Directo terminado: ${mmss(p.duration)} grabados y ${n} ${n === 1 ? 'clip' : 'clips'}.`, ...S.notes].join(' '), S.method || 'audio', projectId);
    }
    // Limpieza: versiones anteriores del video y la grabación (los clips que falten se generan desde el MP4 final).
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (/^source-\d+\.mp4$/.test(f) && path.join(dir, f) !== p.video_path) try { fs.rmSync(path.join(dir, f), { force: true }); } catch { /* en uso */ }
    }
    // La grabación se borra cuando ningún clip la esté leyendo (los que empezaron durante el directo la usan hasta el final).
    const clean = () => {
      if (this.liveReaders.get(rec.file)) { this.liveCleanup.set(rec.file, clean); return; }
      this.liveCleanup.delete(rec.file);
      try { fs.rmSync(cdir, { recursive: true, force: true }); } catch { setTimeout(clean, 60e3).unref(); }
    };
    clean();
  }

  // Genera sin esperar al usuario los momentos sugeridos, del mejor al peor, hasta el máximo del plan.
  queueSuggested(projectId, plan) {
    const db = this.db;
    const busy = db.prepare("SELECT COUNT(*) n FROM clips WHERE project_id=? AND status IN ('done','queued','rendering')").get(projectId).n;
    const ids = db.prepare("SELECT id FROM clips WHERE project_id=? AND status='suggested' ORDER BY score DESC, start_sec")
      .all(projectId).slice(0, Math.max(0, plan.maxClipsPerProject - busy)).map((c) => c.id);
    const q = db.prepare("UPDATE clips SET status='queued', status_detail='En cola…' WHERE id=?");
    db.transaction(() => ids.forEach((id) => q.run(id)))();
    for (const id of ids) this.push('render', id);
  }

  async render(clipId) {
    const db = this.db;
    const c = db.prepare('SELECT * FROM clips WHERE id=?').get(clipId);
    if (!c) return;
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(c.project_id);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(c.user_id);
    const plan = userPlan(user) || PLANS.free;
    const set = (status, detail) => db.prepare('UPDATE clips SET status=?, status_detail=? WHERE id=?').run(status, detail, clipId);
    const dir = projectDir(this.cfg, p.user_id, p.id);
    const out = path.join(dir, 'clips', `${c.id}.mp4`);
    const ass = path.join(dir, 'clips', `${c.id}.ass`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    let input = null;
    try {
      set('rendering', 'Generando clip vertical…');
      // Durante un directo el clip se corta directamente de la grabación en curso (no hay que esperar a copiarla).
      input = p.status === 'live' && p.live_file && fs.existsSync(p.live_file) ? p.live_file : p.video_path;
      if (input === p.live_file) this.liveReaders.set(input, (this.liveReaders.get(input) || 0) + 1);
      const info = await probe(input);
      let assFile = null;
      const words = p.transcript_json ? JSON.parse(p.transcript_json).words : [];
      if (c.subtitles && words.length) {
        const W = plan.resolution === 1080 ? 1080 : 720, H = plan.resolution === 1080 ? 1920 : 1280;
        fs.writeFileSync(ass, buildAss(words, c.start_sec, c.end_sec, W, H, { style: c.caption_style, position: c.caption_pos }));
        assFile = ass;
      }
      let track = null, note = null;
      if (c.layout === 'track') {
        set('rendering', 'Buscando a quien habla…');
        try {
          const a = await analyzeFraming({ input, start: c.start_sec, end: c.end_sec, width: info.width, height: info.height,
            onProgress: (f) => set('rendering', `Buscando a quien habla… ${Math.floor(f * 100)}%`) });
          track = planFraming({ ...a, dur: c.end_sec - c.start_sec, srcW: info.width, srcH: info.height });
          note = framingSummary(a, track);
        } catch (e) {
          console.warn(`[encuadre] no se pudo analizar el encuadre, se usa el centro: ${e.message}`);
          note = `No se pudo analizar el encuadre (${String(e.message).slice(0, 160)}); se usó el centro del video.`;
        }
      }
      db.prepare('UPDATE clips SET framing_note=? WHERE id=?').run(note, clipId);
      await renderClip({ input, out, start: c.start_sec, end: c.end_sec, resolution: plan.resolution,
        layout: c.layout, track, assFile, watermark: plan.watermark, hasAudio: info.hasAudio,
        onProgress: (pct) => set('rendering', `Generando clip vertical… ${pct}%`) });
      db.prepare("UPDATE clips SET status='done', status_detail=NULL, output_path=?, rendered_at=? WHERE id=?").run(out, Date.now(), clipId);
    } catch (e) {
      set('error', `No se pudo generar el clip: ${e.message}`.slice(0, 500));
    } finally {
      fs.rmSync(ass, { force: true });
      // Último clip que leía la grabación de un directo ya terminado: ahora sí se puede borrar.
      if (input && this.liveReaders.has(input)) {
        const n = this.liveReaders.get(input) - 1;
        if (n > 0) this.liveReaders.set(input, n);
        else { this.liveReaders.delete(input); this.liveCleanup.get(input)?.(); }
      }
    }
  }
}

export async function ingestVideo(cfg, { tmpPath, userId, projectId, originalName }) {
  const dir = projectDir(cfg, userId, projectId);
  fs.mkdirSync(dir, { recursive: true });
  const ext = (path.extname(originalName).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || ['.mp4'])[0];
  const dest = path.join(dir, `source${ext}`);
  fs.renameSync(tmpPath, dest);
  const info = await probe(dest);
  const thumb = path.join(dir, 'thumb.jpg');
  await thumbnail(dest, thumb, Math.min(3, info.duration / 3)).catch(() => {});
  return { dest, info, thumb: fs.existsSync(thumb) ? thumb : null };
}
