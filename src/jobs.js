// Cola de trabajos en proceso. El estado vive en la base de datos, así que tras un reinicio
// los trabajos pendientes se vuelven a encolar.
import fs from 'node:fs';
import path from 'node:path';
import { probe, thumbnail, audioEnergy, momentsFromAudio, buildAss, renderClip, remuxFile } from './media.js';
import { transcribe, selectMoments, NotConfiguredError, friendlyAiError } from './ai.js';
import { PLANS, userPlan } from './plans.js';
import { analyzeFraming, planFraming, framingSummary } from './framing.js';
import { CLIP_LENGTHS, projectSettings } from './settings.js';
import { ytDownload, ytRecordLive, ytLiveSource, startLiveRecording, youtubeId } from './youtube.js';
import { newId } from './util.js';

export function projectDir(cfg, userId, projectId) {
  return path.join(cfg.storageDir, userId, projectId);
}

const LIVE_FIRST_SEC = 90;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Máximo de momentos sugeridos por video.
export const MAX_SUGGESTIONS = 40;

export class JobQueue {
  constructor(db, cfg, log = console) {
    this.db = db; this.cfg = cfg; this.log = log;
    this.queue = []; this.active = 0; this.idleWaiters = [];
    this.lives = new Map(); // directos que se están grabando ahora (corren fuera de la cola)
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

  // Proyecto creado desde un enlace de YouTube: descarga el video y después lo analiza.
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
        file = await ytRecordLive(this.cfg, youtubeId(p.source_url), path.join(tmp, 'live.mp4'), p.live_sec, {
          onProgress: (s) => { if (s - last >= 5) { last = s; set('analyzing', `Grabando el directo… ${mmss(s)} de ${mmss(p.live_sec)} (${Math.floor((s / p.live_sec) * 100)}%)`); } },
        });
      } else {
        set('analyzing', 'Descargando de YouTube…');
        file = await ytDownload(this.cfg, youtubeId(p.source_url), tmp, {
          onProgress: (pct) => { if (pct - last >= 2 || pct >= 100) { last = pct; set('analyzing', `Descargando de YouTube… ${Math.floor(pct)}%`); } },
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
      set('error', `${p.live_sec ? 'No se pudo grabar el directo' : 'No se pudo descargar el video de YouTube'}: ${e.message}`.slice(0, 500));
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

  async live(projectId) {
    const db = this.db;
    const get = () => db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
    let p = get();
    if (!p) return;
    const dir = projectDir(this.cfg, p.user_id, p.id), cdir = path.join(dir, 'live');
    const set = (detail) => db.prepare("UPDATE projects SET status='live', status_detail=? WHERE id=?").run(detail, projectId);
    const chunkSec = Number(this.cfg.liveChunkSec) || p.live_chunk || 300;
    set('Conectando con el directo…');
    let rec;
    try {
      const src = await ytLiveSource(this.cfg, youtubeId(p.source_url));
      // El primer tramo es corto (máx. 90 s) para que el primer clip llegue enseguida.
      rec = startLiveRecording(src, cdir, { chunkSec, maxSec: p.live_sec, firstSec: Math.min(chunkSec, LIVE_FIRST_SEC) });
    } catch (e) {
      db.prepare("UPDATE projects SET status='error', status_detail=? WHERE id=?").run(`No se pudo conectar con el directo: ${e.message}`.slice(0, 500), projectId);
      return;
    }
    this.lives.set(projectId, rec);
    const startedAt = Date.now();
    let ended = null, busy = false, fails = 0;
    rec.done.then((r) => { ended = r; });
    const ctx = { done: 0, offset: 0, notes: new Set(), method: null };
    // Mientras graba, muestra cuánto lleva el tramo actual (así se ve que avanza).
    const progress = () => {
      const r = rec.recorded(), cuts = rec.cuts;
      if (r <= 0) {
        const wait = (Date.now() - startedAt) / 1000;
        return set(wait > 60 ? 'En directo · esperando la señal del directo (aún no llega video)…' : 'En directo · conectado, empezando a grabar…');
      }
      const i = cuts.filter((c) => c <= r).length, from = cuts[i - 1] || 0, to = cuts[i];
      const clips = db.prepare('SELECT COUNT(*) n FROM clips WHERE project_id=?').get(projectId).n;
      set(`En directo · grabando ${i === 0 ? 'el primer tramo' : `el tramo ${i + 1}`} · ${mmss(r - from)}${to ? ` de ${mmss(to - from)}` : ''}${clips ? ` · ${clips} ${clips === 1 ? 'clip' : 'clips'}` : ''}`);
    };
    progress();
    const watch = setInterval(() => {
      if (this.stopped || get()?.live_stop) rec.stop();
      if (!busy && !ended && get()?.status === 'live') progress();
    }, 2000);
    try {
      for (;;) {
        if (!get()) { rec.stop(); return; } // proyecto borrado
        // Un tramo está listo cuando la grabación lo ha pasado (con 3 s de margen) o cuando el directo terminó.
        const cut = rec.cuts.find((c) => c > ctx.offset + 1);
        const total = rec.recorded();
        const ready = ended ? total > ctx.offset + 1 : cut !== undefined && total >= cut + 3;
        if (ready) {
          busy = true;
          const before = ctx.offset;
          try { await this.#liveChunk(projectId, rec.file, ctx, cut !== undefined && cut < total - 1 ? cut : Infinity); } finally { busy = false; }
          if (ctx.offset <= before) { // no avanzó (archivo aún ilegible): espera y, si se repite mucho, termina
            if (++fails > 5) { rec.stop(); break; }
            await new Promise((r) => setTimeout(r, 5000));
          }
          continue;
        }
        if (ended) break;
        await new Promise((r) => setTimeout(r, 1500));
      }
    } finally { clearInterval(watch); }
    if (!ended) { rec.stop(); await rec.done; }
    p = get();
    if (!p) return;
    if (!ctx.done || !p.video_path) {
      db.prepare("UPDATE projects SET status='error', status_detail=? WHERE id=?").run(`No se pudo grabar el directo: ${ended?.error || 'no llegó video'}`.slice(0, 500), projectId);
    } else {
      const n = db.prepare('SELECT COUNT(*) n FROM clips WHERE project_id=?').get(projectId).n;
      db.prepare("UPDATE projects SET status='ready', status_detail=?, detection_method=? WHERE id=?")
        .run([`Directo terminado: ${mmss(ctx.offset)} grabados y ${n} ${n === 1 ? 'clip' : 'clips'}.`, ...ctx.notes].join(' '), ctx.method || 'audio', projectId);
    }
    // Limpieza: tramos y versiones anteriores del video completo.
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (/^source-\d+\.mp4$/.test(f) && path.join(dir, f) !== p.video_path) try { fs.rmSync(path.join(dir, f), { force: true }); } catch { /* en uso */ }
    }
    fs.rmSync(cdir, { recursive: true, force: true });
  }

  // Un tramo del directo: lo añade al video completo, lo transcribe, elige sus mejores momentos y los genera.
  async #liveChunk(projectId, file, ctx, until) {
    const db = this.db;
    let p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
    if (!p) return;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
    const plan = userPlan(user);
    const dir = projectDir(this.cfg, p.user_id, p.id);
    const set = (detail) => db.prepare("UPDATE projects SET status=CASE WHEN status='live' THEN 'live' ELSE status END, status_detail=? WHERE id=?").run(detail, projectId);
    const n = ctx.done + 1;
    ctx.done = n;
    const tag = `En directo · tramo ${n}`;

    // Video completo hasta ahora, copiado de la grabación continua (una versión nueva por tramo: los clips que se
    // están generando siguen usando la anterior). Audio y video quedan exactamente como en el directo.
    set(`${tag}: preparando el video…`);
    const full = path.join(dir, `source-${n}.mp4`);
    try {
      await remuxFile(file, full);
    } catch (e) {
      console.warn(`[directo ${projectId}] no se pudo preparar el tramo ${n}: ${e.message}`);
      return; // se reintenta con el siguiente tramo (el rango no avanza)
    }
    const whole = await probe(full);
    const offset = ctx.offset, end = Math.min(until, whole.duration), dur = Math.max(0, end - offset);
    ctx.offset = end;
    if (n === 1) await thumbnail(full, path.join(dir, 'thumb.jpg'), Math.min(3, whole.duration / 3)).catch(() => {});
    const prev = p.video_path;
    db.prepare('UPDATE projects SET video_path=?, thumb_path=COALESCE(thumb_path, ?), duration=?, width=?, height=?, size_bytes=? WHERE id=?')
      .run(full, fs.existsSync(path.join(dir, 'thumb.jpg')) ? path.join(dir, 'thumb.jpg') : null, whole.duration, whole.width, whole.height, fs.statSync(full).size, projectId);
    if (prev && prev !== full) setTimeout(() => { try { fs.rmSync(prev, { force: true }); } catch { /* aún en uso */ } }, 10 * 60e3).unref();
    const info = whole;
    if (dur < 15) return; // final muy corto: se guarda en el video, pero no da para un clip

    const st = projectSettings(p);
    const lengths = CLIP_LENGTHS[st.length];
    const count = Math.min(4, Math.max(1, Math.ceil(dur / ((lengths.min + lengths.max) / 2))));
    const work = path.join(dir, 'work');
    fs.mkdirSync(work, { recursive: true });
    let moments = null, method = 'audio', tr = null;
    try {
      if (info.hasAudio) {
        try {
          set(`${tag}: transcribiendo…`);
          tr = await transcribe(this.cfg, full, dur, work, undefined, { start: offset });
          const all = p.transcript_json ? JSON.parse(p.transcript_json) : { segments: [], words: [] };
          const sh = (x) => ({ ...x, start: +(x.start + offset).toFixed(2), end: +(x.end + offset).toFixed(2) });
          all.segments = [...(all.segments || []), ...tr.segments.map(sh)];
          all.words = [...(all.words || []), ...tr.words.map(sh)];
          all.language = all.language || tr.language;
          db.prepare('UPDATE projects SET transcript_json=?, language=? WHERE id=?').run(JSON.stringify(all), all.language, projectId);
        } catch (e) {
          ctx.notes.add(e instanceof NotConfiguredError ? 'Sin subtítulos: la transcripción no está configurada en el servidor.' : `Transcripción no disponible: ${friendlyAiError(e)}`);
        }
        if (tr?.segments.length) {
          try {
            set(`${tag}: la IA está eligiendo los mejores momentos…`);
            moments = await selectMoments(this.cfg, tr, dur, count, lengths);
            method = 'ai';
          } catch (e) {
            ctx.notes.add(e instanceof NotConfiguredError ? 'Momentos elegidos por análisis de audio.' : `Detección con IA no disponible: ${friendlyAiError(e)}`);
          }
        }
        if (!moments?.length) {
          set(`${tag}: analizando la intensidad del audio…`);
          moments = momentsFromAudio(await audioEnergy(full, 0.5, { start: offset, duration: dur }), dur, { count, clipLen: Math.min(lengths.min, Math.max(10, dur - 2)), win: 0.5 });
          method = 'audio';
        }
      } else {
        moments = [{ start: 0, end: Math.min(dur, lengths.min), title: `Tramo ${n}`, score: null, reason: 'El directo no tiene audio: inicio del tramo.' }];
        method = 'interval';
      }
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
    if (method === 'ai' || !ctx.method) ctx.method = method;

    p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
    if (!p) return;
    const ins = db.prepare(`INSERT INTO clips (id, project_id, user_id, title, reason, score, start_sec, end_sec, source, status, subtitles, created_at, ai_meta, layout, caption_style, caption_pos)
                            VALUES (?,?,?,?,?,?,?,?,?,'suggested',?,?,?,?,?,?)`);
    const ids = [];
    db.transaction(() => {
      for (const m of moments) {
        const id = newId();
        ids.push([id, m.score ?? 0]);
        // Sin IA, el título dice en qué minuto del directo está el momento (no «Video completo» ni el número del tramo).
        const title = method === 'ai' ? m.title : `Momento del directo (${mmss(m.start + offset)})`;
        ins.run(id, projectId, p.user_id, title, m.reason, m.score, +(m.start + offset).toFixed(2), +(m.end + offset).toFixed(2), method,
          st.subtitles && tr?.words.length ? 1 : 0, Date.now(),
          m.hook || m.category || m.breakdown ? JSON.stringify({ hook: m.hook, category: m.category, breakdown: m.breakdown }) : null,
          st.layout, st.captionStyle, st.captionPos);
      }
    })();
    // Los 2 mejores de cada tramo se generan ya (hasta el máximo de clips del plan).
    const busy = db.prepare("SELECT COUNT(*) n FROM clips WHERE project_id=? AND status IN ('done','queued','rendering')").get(projectId).n;
    const pick = ids.sort((a, b) => b[1] - a[1]).slice(0, Math.max(0, Math.min(2, plan.maxClipsPerProject - busy))).map(([id]) => id);
    const q = db.prepare("UPDATE clips SET status='queued', status_detail='En cola…' WHERE id=?");
    pick.forEach((id) => q.run(id));
    pick.forEach((id) => this.push('render', id));
    const total = db.prepare('SELECT COUNT(*) n FROM clips WHERE project_id=?').get(projectId).n;
    set(`En directo · ${mmss(ctx.offset)} grabados · ${total} ${total === 1 ? 'clip' : 'clips'}`);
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
    try {
      set('rendering', 'Generando clip vertical…');
      const info = await probe(p.video_path);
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
          const a = await analyzeFraming({ input: p.video_path, start: c.start_sec, end: c.end_sec, width: info.width, height: info.height,
            onProgress: (f) => set('rendering', `Buscando a quien habla… ${Math.floor(f * 100)}%`) });
          track = planFraming({ ...a, dur: c.end_sec - c.start_sec, srcW: info.width, srcH: info.height });
          note = framingSummary(a, track);
        } catch (e) {
          console.warn(`[encuadre] no se pudo analizar el encuadre, se usa el centro: ${e.message}`);
          note = `No se pudo analizar el encuadre (${String(e.message).slice(0, 160)}); se usó el centro del video.`;
        }
      }
      db.prepare('UPDATE clips SET framing_note=? WHERE id=?').run(note, clipId);
      await renderClip({ input: p.video_path, out, start: c.start_sec, end: c.end_sec, resolution: plan.resolution,
        layout: c.layout, track, assFile, watermark: plan.watermark, hasAudio: info.hasAudio,
        onProgress: (pct) => set('rendering', `Generando clip vertical… ${pct}%`) });
      db.prepare("UPDATE clips SET status='done', status_detail=NULL, output_path=?, rendered_at=? WHERE id=?").run(out, Date.now(), clipId);
    } catch (e) {
      set('error', `No se pudo generar el clip: ${e.message}`.slice(0, 500));
    } finally {
      fs.rmSync(ass, { force: true });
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
