// Videos desde un enlace de YouTube, con yt-dlp (programa gratuito que se instala aparte).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const bin = (cfg) => cfg.ytdlpPath || 'yt-dlp';

// Solo enlaces de YouTube (videos, shorts y directos, terminados o en curso).
export function youtubeId(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com') {
    id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/) || [])[1];
  }
  return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}
export const youtubeUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

function runYt(cfg, args, { timeoutMs = 60e3, onLine } = {}) {
  return new Promise((resolve, reject) => {
    let p;
    try { p = spawn(bin(cfg), args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { reject(e); return; }
    let out = '', err = '', buf = '';
    p.stdout.on('data', (d) => {
      if (!onLine) { out += d; return; }
      buf += d;
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop();
      lines.forEach(onLine);
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => { clearTimeout(t); reject(e.code === 'ENOENT' ? new Error('yt-dlp no está instalado en el servidor.') : e); });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve(out);
      else reject(new Error(friendlyYtError(err) || `yt-dlp terminó con código ${code}`));
    });
  });
}

function friendlyYtError(err) {
  const line = err.split('\n').reverse().find((l) => /ERROR/.test(l)) || '';
  if (/private video|Private video/i.test(line)) return 'El video es privado.';
  if (/Sign in to confirm your age|age/i.test(line)) return 'YouTube pide confirmar la edad para este video; no se puede descargar.';
  if (/members-only|Join this channel/i.test(line)) return 'El video es solo para miembros del canal.';
  if (/Requested format is not available|No video formats found/i.test(line)) return 'YouTube no ofreció ningún formato de video que se pueda grabar. Actualiza yt-dlp (en PowerShell: yt-dlp -U) y vuelve a intentarlo.';
  if (/Video unavailable|This video is not available|is not available in your country/i.test(line)) return 'El video no está disponible.';
  if (/live event will begin|Premieres in/i.test(line)) return 'El directo todavía no ha empezado. Vuelve cuando esté en vivo.';
  if (/Sign in to confirm you.re not a bot/i.test(line)) return 'YouTube bloqueó la descarga temporalmente. Inténtalo más tarde o sube el archivo.';
  return line.replace(/^.*ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?/, '').slice(0, 200);
}

let available = null;
export async function ytAvailable(cfg) {
  if (available !== null) return available;
  try { await runYt(cfg, ['--version'], { timeoutMs: 15e3 }); available = true; } catch { available = false; }
  return available;
}
export const resetYtCache = () => { available = null; };

export async function ytInfo(cfg, id) {
  const out = await runYt(cfg, ['--dump-single-json', '--no-playlist', '--no-warnings', '--skip-download', youtubeUrl(id)], { timeoutMs: 90e3 });
  let j;
  try { j = JSON.parse(out); } catch { throw new Error('No se pudo leer la información del video.'); }
  if (j.live_status === 'is_upcoming') throw new Error('El directo todavía no ha empezado. Vuelve cuando esté en vivo.');
  const live = Boolean(j.is_live || j.live_status === 'is_live');
  return {
    id, title: String(j.title || 'Video de YouTube').slice(0, 120), duration: live ? 0 : Number(j.duration) || 0, live,
    channel: j.channel || j.uploader || null, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

// Directo en curso: graba desde ahora durante `seconds` segundos (o hasta que termine el directo) con ffmpeg.
export const LIVE_MINUTES = [5, 10, 15, 30, 60];
export const LIVE_CHUNK_MINUTES = [3, 5, 10];

// Dirección de la señal (HLS) del directo.
// Señal del directo: una URL (video y audio juntos) o dos (video y audio por separado).
export async function ytLiveSource(cfg, id) {
  const urls = (await runYt(cfg, ['-g', '--no-playlist', '--no-warnings',
    '-f', 'b[height<=1080]/bv*[height<=1080]+ba/b/bv*+ba/bv*', youtubeUrl(id)], { timeoutMs: 90e3 }))
    .split(/\r?\n/).map((l) => l.trim()).filter((l) => /^https?:\/\//.test(l) || fs.existsSync(l));
  if (!urls.length) throw new Error('No se encontró la señal del directo.');
  return urls.slice(0, 2);
}
// Argumentos de entrada de ffmpeg para la señal del directo.
function liveInputArgs(src) {
  const urls = Array.isArray(src) ? src : [src];
  return [...urls.flatMap((u) => ['-i', u]), '-map', '0:v:0', '-map', urls.length > 1 ? '1:a:0?' : '0:a:0?'];
}

// Clips en vivo: graba el directo sin cortes en tramos (chunk_000.mp4, chunk_001.mp4…). El primero dura `firstSec`
// (corto, para que el primer clip llegue pronto) y los demás `chunkSec`. Cada tramo terminado se apunta en list.csv.
// stop() termina la grabación limpiamente (cierra el último tramo). recorded() = segundos grabados hasta ahora.
export function liveCuts(firstSec, chunkSec, maxSec) {
  const cuts = [];
  for (let t = firstSec; t < maxSec && cuts.length < 2000; t += chunkSec) cuts.push(t);
  return cuts;
}
export function startLiveRecording(src, dir, { chunkSec, maxSec, firstSec = chunkSec }) {
  fs.mkdirSync(dir, { recursive: true });
  const listFile = path.join(dir, 'list.csv');
  const cuts = liveCuts(firstSec, chunkSec, maxSec);
  const p = spawn('ffmpeg', ['-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', ...liveInputArgs(src), '-t', String(maxSec), '-c', 'copy', '-bsf:a', 'aac_adtstoasc',
    '-f', 'segment', ...(cuts.length ? ['-segment_times', cuts.join(',')] : ['-segment_time', String(chunkSec)]),
    '-reset_timestamps', '1', '-segment_format', 'mp4',
    '-segment_list', listFile, '-segment_list_type', 'csv', path.join(dir, 'chunk_%03d.mp4')], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let err = '', stopping = false, recorded = 0;
  p.stdout.on('data', (d) => {
    const m = String(d).match(/out_time_us=(\d+)/g);
    if (m) recorded = Math.max(recorded, Number(m[m.length - 1].split('=')[1]) / 1e6 || 0);
  });
  p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  const done = new Promise((resolve) => {
    p.on('error', (e) => resolve({ ok: false, error: e.message }));
    p.on('close', (code) => resolve({ ok: code === 0 || stopping, error: err.split('\n').filter(Boolean).pop() || `código ${code}` }));
  });
  const stop = () => {
    if (stopping) return;
    stopping = true;
    try { p.stdin.write('q'); p.stdin.end(); } catch { /* ya terminó */ }
    setTimeout(() => { try { p.kill('SIGKILL'); } catch { /* ya terminó */ } }, 20e3).unref();
  };
  // Tramos ya cerrados, en orden.
  const chunks = () => {
    try { return fs.readFileSync(listFile, 'utf8').split(/\r?\n/).map((l) => l.split(',')[0]).filter(Boolean).map((f) => path.join(dir, f)); } catch { return []; }
  };
  return { done, stop, chunks, cuts, recorded: () => recorded };
}

export async function ytRecordLive(cfg, id, out, seconds, { onProgress } = {}) {
  const src = await ytLiveSource(cfg, id);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', ...liveInputArgs(src), '-t', String(seconds), '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', out], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let err = '';
    p.stdout.on('data', (d) => {
      const m = String(d).match(/out_time_us=(\d+)/g);
      if (m && onProgress) onProgress(Math.min(seconds, Number(m[m.length - 1].split('=')[1]) / 1e6));
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    const t = setTimeout(() => p.kill('SIGKILL'), (seconds + 600) * 1000);
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    // Si el directo termina antes, ffmpeg sale bien con lo grabado hasta entonces.
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0 || (fs.existsSync(out) && fs.statSync(out).size > 100e3)) resolve();
      else reject(new Error(`no se pudo grabar el directo (${err.split('\n').filter(Boolean).pop() || `código ${code}`})`));
    });
  });
  return out;
}

// Descarga en MP4 (hasta 1080p) dentro de dir y devuelve la ruta del archivo.
export async function ytDownload(cfg, id, dir, { onProgress } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const tpl = path.join(dir, 'youtube.%(ext)s');
  await runYt(cfg, ['--no-playlist', '--no-warnings', '--newline', '--no-part', '--no-mtime',
    '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b',
    '--merge-output-format', 'mp4', '-o', tpl, youtubeUrl(id)], {
    timeoutMs: 3 * 3600e3,
    onLine: (l) => { const m = l.match(/\[download\]\s+([\d.]+)%/); if (m && onProgress) onProgress(Number(m[1])); },
  });
  const file = fs.readdirSync(dir).find((f) => /^youtube\.(mp4|mkv|webm|mov)$/.test(f));
  if (!file) throw new Error('La descarga terminó pero no se encontró el video.');
  return path.join(dir, file);
}
