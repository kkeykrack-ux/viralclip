// Videos desde un enlace de YouTube, con yt-dlp (programa gratuito que se instala aparte).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const bin = (cfg) => cfg.ytdlpPath || 'yt-dlp';

// Solo enlaces de YouTube (videos, shorts y directos ya terminados).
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
  if (/Video unavailable|not available/i.test(line)) return 'El video no está disponible.';
  if (/live event will begin|is live/i.test(line)) return 'Es un directo en curso; espera a que termine.';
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
  if (j.is_live || j.live_status === 'is_live' || j.live_status === 'is_upcoming') throw new Error('Es un directo en curso; espera a que termine.');
  return {
    id, title: String(j.title || 'Video de YouTube').slice(0, 120), duration: Number(j.duration) || 0,
    channel: j.channel || j.uploader || null, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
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
