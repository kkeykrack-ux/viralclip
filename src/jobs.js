// Cola de trabajos en proceso. El estado vive en la base de datos, así que tras un reinicio
// los trabajos pendientes se vuelven a encolar.
import fs from 'node:fs';
import path from 'node:path';
import { probe, thumbnail, audioEnergy, momentsFromAudio, buildAss, renderClip } from './media.js';
import { transcribe, selectMoments, NotConfiguredError, friendlyAiError } from './ai.js';
import { PLANS, userPlan } from './plans.js';
import { analyzeFraming, planFraming } from './framing.js';
import { CLIP_LENGTHS, projectSettings } from './settings.js';
import { ytDownload, ytRecordLive, youtubeId } from './youtube.js';
import { newId } from './util.js';

export function projectDir(cfg, userId, projectId) {
  return path.join(cfg.storageDir, userId, projectId);
}

// Máximo de momentos sugeridos por video.
export const MAX_SUGGESTIONS = 40;

export class JobQueue {
  constructor(db, cfg, log = console) {
    this.db = db; this.cfg = cfg; this.log = log;
    this.queue = []; this.active = 0; this.idleWaiters = [];
  }

  // Los trabajos de usuarios Pro se procesan antes que los del plan gratis (orden de llegada dentro de cada grupo).
  push(kind, id) {
    if (this.stopped) return; // apagándose: el trabajo queda 'queued' en la base y se retoma al arrancar
    if (this.queue.some((j) => j.kind === kind && j.id === id)) return;
    const owner = this.db.prepare(kind !== 'render'
      ? 'SELECT u.* FROM projects p JOIN users u ON u.id=p.user_id WHERE p.id=?'
      : 'SELECT u.* FROM clips c JOIN users u ON u.id=c.user_id WHERE c.id=?').get(id);
    const pro = Boolean(owner && userPlan(owner).key === 'pro');
    const job = { kind, id, pro };
    const i = pro ? this.queue.findIndex((j) => !j.pro) : -1;
    if (i === -1) this.queue.push(job); else this.queue.splice(i, 0, job);
    this.#tick();
  }

  // Para pruebas y apagado limpio.
  idle() {
    if (!this.active && !this.queue.length) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  // Apagado ordenado: no empieza trabajos nuevos y espera a los que están en curso (con límite de tiempo).
  // Lo que quede pendiente sigue en la base de datos y resume() lo retoma en el siguiente arranque.
  async stop(timeoutMs = 25e3) {
    this.stopped = true;
    this.queue = [];
    if (!this.active) return true;
    let timer;
    const done = await Promise.race([
      new Promise((r) => this.idleWaiters.push(() => r(true))),
      new Promise((r) => { timer = setTimeout(() => r(false), timeoutMs); }),
    ]);
    clearTimeout(timer);
    return done;
  }

  stats() { return { active: this.active, waiting: this.queue.length }; }

  resume() {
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
          if (!this.active && !this.queue.length) this.idleWaiters.splice(0).forEach((r) => r());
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
      let track = null;
      if (c.layout === 'track') {
        set('rendering', 'Buscando a las personas…');
        try {
          const a = await analyzeFraming({ input: p.video_path, start: c.start_sec, end: c.end_sec, width: info.width, height: info.height,
            onProgress: (f) => set('rendering', `Buscando a las personas… ${Math.floor(f * 100)}%`) });
          track = planFraming({ ...a, dur: c.end_sec - c.start_sec, srcW: info.width, srcH: info.height });
        } catch (e) {
          console.warn(`[encuadre] no se pudo seguir a la persona, se usa plano completo: ${e.message}`);
        }
      }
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
