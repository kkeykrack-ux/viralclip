// Videos desde un enlace (YouTube y cualquier otra plataforma que soporte yt-dlp, programa gratuito que se instala aparte).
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

// Cualquier enlace de video público que yt-dlp sepa abrir: YouTube, TikTok, Facebook, Instagram, X, Twitch, Kick,
// Dailymotion, Vimeo… (más de 1000 sitios) y enlaces directos a .mp4/.m3u8. Devuelve la URL limpia o null.
// Los enlaces de YouTube se normalizan (así un mismo video siempre tiene la misma dirección).
export function sourceLink(raw) {
  const s = String(raw || '').trim();
  const yt = youtubeId(s);
  if (yt) return { url: youtubeUrl(yt), youtubeId: yt, site: 'YouTube' };
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || s.length > 2000) return null;
  if (!u.hostname.includes('.') || isPrivateHost(u.hostname)) return null;
  u.hash = '';
  return { url: u.toString(), youtubeId: null, site: siteName(u.hostname) };
}
const SITES = [
  [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/, 'Facebook'], [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)(twitter\.com|x\.com)$/, 'X'], [/(^|\.)twitch\.tv$/, 'Twitch'], [/(^|\.)kick\.com$/, 'Kick'], [/(^|\.)vimeo\.com$/, 'Vimeo'],
  [/(^|\.)dailymotion\.com$/, 'Dailymotion'], [/(^|\.)(vix\.com)$/, 'ViX'], [/(^|\.)rumble\.com$/, 'Rumble'], [/(^|\.)reddit\.com$/, 'Reddit'],
];
export function siteName(host) {
  const h = String(host).toLowerCase().replace(/^www\./, '');
  return (SITES.find(([re]) => re.test(h)) || [])[1] || h;
}
// Direcciones internas (el propio servidor o la red local): nunca se abren, aunque alguien pegue un enlace así.
export function isPrivateHost(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan')) return true;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (h.includes(':')) return h === '::' || h === '::1' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('::ffff:');
  return false;
}
// Comprueba también a qué IP apunta el nombre (para que un dominio no lleve a la red interna).
export async function publicHost(url) {
  const { lookup } = await import('node:dns/promises');
  const host = new URL(url).hostname;
  let addrs;
  // Si el nombre no se puede resolver, tampoco lleva a la red interna: yt-dlp dará su propio error («no se encontró»).
  try { addrs = await lookup(host, { all: true }); } catch { return true; }
  return addrs.every((a) => !isPrivateHost(a.address));
}
const target = (x) => (/^https?:\/\//.test(String(x)) ? String(x) : youtubeUrl(x));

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
  if (/DRM/i.test(line)) return 'Esta plataforma protege sus videos (DRM), por eso no se pueden descargar (pasa con Netflix, ViX Premium, Disney+, Prime Video, Peacock…). Usa un enlace público (YouTube, TikTok, Facebook, Instagram, Twitch, Kick…) o sube el archivo.';
  if (/Unsupported URL/i.test(line)) return 'Ese enlace no lleva a un video que se pueda abrir. Copia el enlace del video concreto (no el de la página principal) o sube el archivo.';
  if (/log ?in|login|cookies|authentication|registered users|rate-limit reached/i.test(line)) return 'La plataforma pide iniciar sesión para ver este video, así que no se puede descargar. Usa un video público o sube el archivo.';
  if (/geo|not available in your (country|region)/i.test(line)) return 'Este video no está disponible en el país del servidor.';
  if (/Unable to download webpage|HTTP Error 404|Not Found/i.test(line)) return 'No se encontró el video. Revisa que el enlace sea correcto y público.';
  return line.replace(/^.*ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?/, '').slice(0, 200);
}

let available = null;
export async function ytAvailable(cfg) {
  if (available !== null) return available;
  try { await runYt(cfg, ['--version'], { timeoutMs: 15e3 }); available = true; } catch { available = false; }
  return available;
}
export const resetYtCache = () => { available = null; };

// Información del video (título, duración, si es un directo) sin descargarlo. Acepta un enlace o un id de YouTube.
export async function ytInfo(cfg, src) {
  const url = target(src);
  const link = sourceLink(url);
  const out = await runYt(cfg, ['--dump-single-json', '--no-playlist', '--no-warnings', '--skip-download', url], { timeoutMs: 90e3 });
  let j;
  try { j = JSON.parse(out); } catch { throw new Error('No se pudo leer la información del video.'); }
  if (j._type === 'playlist') {
    j = (j.entries || []).find((e) => e && (e.duration || e.is_live)) || null;
    if (!j) throw new Error('Ese enlace es una lista o un perfil, no un video. Copia el enlace de un video concreto.');
  }
  if (j.live_status === 'is_upcoming') throw new Error('El directo todavía no ha empezado. Vuelve cuando esté en vivo.');
  const live = Boolean(j.is_live || j.live_status === 'is_live');
  const site = link?.youtubeId ? 'YouTube' : (j.extractor_key && j.extractor_key !== 'Generic' ? String(j.extractor_key).replace(/Live$|IE$/, '') : link?.site || 'Video');
  return {
    id: link?.youtubeId || null, url: link?.url || url, site,
    title: String(j.title || j.fulltitle || `Video de ${site}`).slice(0, 120), duration: live ? 0 : Number(j.duration) || 0, live,
    channel: j.channel || j.uploader || null,
    thumbnail: link?.youtubeId ? `https://i.ytimg.com/vi/${link.youtubeId}/hqdefault.jpg` : null,
  };
}

// Directo en curso: graba desde ahora durante `seconds` segundos (o hasta que termine el directo) con ffmpeg.
export const LIVE_MINUTES = [5, 10, 15, 30, 60];
export const LIVE_CHUNK_MINUTES = [3, 5, 10];

// Dirección de la señal (HLS) del directo.
// Señal del directo: una URL (video y audio juntos) o dos (video y audio por separado).
export async function ytLiveSource(cfg, src) {
  const urls = (await runYt(cfg, ['-g', '--no-playlist', '--no-warnings',
    '-f', 'b[height<=1080]/bv*[height<=1080]+ba/b/bv*+ba/bv*', target(src)], { timeoutMs: 90e3 }))
    .split(/\r?\n/).map((l) => l.trim()).filter((l) => /^https?:\/\//.test(l) || fs.existsSync(l));
  if (!urls.length) throw new Error('No se encontró la señal del directo.');
  return urls.slice(0, 2);
}
// Argumentos de entrada de ffmpeg para la señal del directo.
function liveInputArgs(src) {
  const urls = Array.isArray(src) ? src : [src];
  return [...urls.flatMap((u) => ['-i', u]), '-map', '0:v:0', '-map', urls.length > 1 ? '1:a:0?' : '0:a:0?'];
}

// Clips en vivo: graba el directo de forma continua en un único archivo (full.ts), sin cortarlo, para que el audio
// y el video nunca se desfasen. Los tramos son solo marcas de tiempo (`cuts`): el primero llega en `firstSec`
// (corto, para que el primer clip salga pronto) y los demás cada `chunkSec`. recorded() = segundos grabados.
export function liveCuts(firstSec, chunkSec, maxSec) {
  const cuts = [];
  for (let t = firstSec; t < maxSec && cuts.length < 2000; t += chunkSec) cuts.push(t);
  return cuts;
}
export function startLiveRecording(src, dir, { chunkSec, maxSec, firstSec = chunkSec }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'full.ts');
  const p = spawn('ffmpeg', ['-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', ...liveInputArgs(src), '-t', String(maxSec),
    '-c', 'copy', '-f', 'mpegts', '-flush_packets', '1', file], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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
  return { done, stop, file, cuts: liveCuts(firstSec, chunkSec, maxSec), recorded: () => recorded };
}

export async function ytRecordLive(cfg, link, out, seconds, { onProgress } = {}) {
  const src = await ytLiveSource(cfg, link);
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
export async function ytDownload(cfg, link, dir, { onProgress } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const tpl = path.join(dir, 'youtube.%(ext)s');
  await runYt(cfg, ['--no-playlist', '--no-warnings', '--newline', '--no-part', '--no-mtime',
    '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b',
    '--merge-output-format', 'mp4', '-o', tpl, target(link)], {
    timeoutMs: 3 * 3600e3,
    onLine: (l) => { const m = l.match(/\[download\]\s+([\d.]+)%/); if (m && onProgress) onProgress(Number(m[1])); },
  });
  const file = fs.readdirSync(dir).find((f) => /^youtube\.(mp4|mkv|webm|mov|m4v|flv|ts)$/.test(f));
  if (!file) throw new Error('La descarga terminó pero no se encontró el video.');
  return path.join(dir, file);
}
