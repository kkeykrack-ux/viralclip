// Procesamiento de video real con ffmpeg/ffprobe.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { TRACK_ASPECT, trackExpr, fitEnable } from './framing.js';

export function run(cmd, args, { timeoutMs = 6 * 3600e3, onStdout } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { if (onStdout) onStdout(String(d)); else out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${cmd} terminó con código ${code}: ${err.split('\n').slice(-6).join(' ')}`));
    });
  });
}

export async function probe(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { timeoutMs: 60e3 });
  const info = JSON.parse(out);
  const v = (info.streams || []).find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
  if (!v) throw new Error('El archivo no contiene una pista de video.');
  const a = (info.streams || []).find((s) => s.codec_type === 'audio');
  let width = Number(v.width), height = Number(v.height);
  const rot = Number(v.tags?.rotate || (v.side_data_list || []).find((d) => d.rotation !== undefined)?.rotation || 0);
  if (Math.abs(rot) % 180 === 90) [width, height] = [height, width];
  const duration = Number(info.format?.duration || v.duration || 0);
  if (!(duration > 0) || !width || !height) throw new Error('No se pudo leer la duración o el tamaño del video.');
  return { duration, width, height, hasAudio: Boolean(a) };
}

export async function thumbnail(input, out, atSec) {
  await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(Math.max(0, atSec)), '-i', input, '-frames:v', '1',
    '-vf', 'scale=480:-2', '-q:v', '4', out], { timeoutMs: 120e3 });
}

// Audio mono 16 kHz MP3 para transcripción (tamaño pequeño). Opcionalmente un tramo.
export async function extractAudio(input, out, { start = 0, duration } = {}) {
  const args = ['-y', '-v', 'error'];
  if (start) args.push('-ss', String(start));
  args.push('-i', input);
  if (duration) args.push('-t', String(duration));
  args.push('-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', '-f', 'mp3', out);
  await run('ffmpeg', args);
}

// Energía RMS (dB) por ventanas de `win` segundos, leyendo PCM directamente de ffmpeg.
export function audioEnergy(input, win = 0.5) {
  const rate = 8000;
  const per = Math.round(rate * win);
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', input, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const levels = [];
    let sum = 0, n = 0, carry = null, err = '';
    p.stdout.on('data', (chunk) => {
      let buf = carry ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % 2);
      for (let i = 0; i < usable; i += 2) {
        const s = buf.readInt16LE(i) / 32768;
        sum += s * s; n++;
        if (n === per) { levels.push(10 * Math.log10(sum / n + 1e-10)); sum = 0; n = 0; }
      }
      carry = usable < buf.length ? buf.subarray(usable) : null;
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg (audio) falló: ${err.slice(-400)}`));
      if (n > per / 4) levels.push(10 * Math.log10(sum / n + 1e-10));
      resolve(levels);
    });
  });
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Detección de momentos SIN IA: tramos con mayor intensidad y dinamismo de audio.
export function momentsFromAudio(levels, duration, { count = 3, clipLen = 30, win = 0.5 } = {}) {
  if (!levels.length || duration <= clipLen + 2) {
    return [{ start: 0, end: Math.min(duration, 60), title: 'Video completo', score: 50,
      reason: 'El video es corto: se usa completo.' }];
  }
  const L = Math.round(clipLen / win);
  const floor = Math.max(-90, Math.min(...levels));
  const vals = levels.map((v) => Math.max(v, floor));
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) || 1;
  const cands = [];
  const step = Math.max(1, Math.round(1 / win));
  for (let i = 0; i + L <= vals.length; i += step) {
    const seg = vals.slice(i, i + L);
    const m = seg.reduce((a, b) => a + b, 0) / L;
    const s = Math.sqrt(seg.reduce((a, b) => a + (b - m) ** 2, 0) / L);
    cands.push({ i, m, score: (m - mean) / sd + 0.5 * (s / sd) });
  }
  cands.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= count) break;
    if (picked.every((p) => Math.abs(p.i - c.i) >= L)) picked.push(c);
  }
  const best = cands[0].score, worst = cands[cands.length - 1].score;
  return picked.map((c, k) => {
    // Ajusta el inicio a la pausa más cercana (±2 s) para no cortar a mitad de frase.
    let start = c.i;
    const r = Math.round(2 / win);
    for (let j = Math.max(0, c.i - r); j <= Math.min(vals.length - L, c.i + r); j++) if (vals[j] < vals[start]) start = j;
    const s = +(start * win).toFixed(2);
    const e = +Math.min(duration, s + clipLen).toFixed(2);
    const pct = best === worst ? 70 : Math.round(40 + 59 * ((c.score - worst) / (best - worst)));
    return { start: s, end: e, score: pct, title: `Momento destacado ${k + 1} (${fmt(s)})`,
      reason: c.m - mean >= 0.5
        ? `Tramo con audio ${(c.m - mean).toFixed(1)} dB más intenso que la media del video y mucha variación.`
        : 'Tramo con la mayor variación de audio entre los restantes del video.' };
  }).sort((a, b) => a.start - b.start);
}

// ---- Subtítulos ASS (estilo de clips virales: frases cortas, grandes y con borde) ----
const assTime = (t) => {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), cs = Math.floor((t % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};
const assEscape = (s) => s.replace(/[{}\\]/g, '').replace(/\n/g, ' ');

// Agrupa las palabras de un tramo en frases cortas (las mismas que se ven en el video).
export function groupLines(words, clipStart, clipEnd) {
  const lines = [];
  let cur = [];
  for (const w of words) {
    if (!(w.end > clipStart && w.start < clipEnd)) continue;
    if (cur.length && w.start - cur[cur.length - 1].end > 0.8) { lines.push(cur); cur = []; }
    cur.push(w);
    const text = cur.map((x) => x.word.trim()).join(' ');
    if (cur.length >= 4 || text.length > 22 || /[.!?,;:]$/.test(w.word.trim())) { lines.push(cur); cur = []; }
  }
  if (cur.length) lines.push(cur);
  return lines;
}

// Sustituye el texto de las frases de un tramo conservando sus tiempos: cada frase editada se
// reparte uniformemente entre su inicio y su fin. Una frase vacía elimina ese subtítulo.
export function replaceLines(words, clipStart, clipEnd, texts) {
  const lines = groupLines(words, clipStart, clipEnd);
  if (texts.length !== lines.length) throw new Error('El número de frases no coincide.');
  const removed = new Set(lines.flat());
  const added = [];
  lines.forEach((ln, i) => {
    const tokens = String(texts[i]).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (!tokens.length) return;
    const t0 = ln[0].start, t1 = ln[ln.length - 1].end;
    const step = (t1 - t0) / tokens.length;
    tokens.forEach((tok, k) => added.push({ word: tok, start: +(t0 + k * step).toFixed(2), end: +(t0 + (k + 1) * step).toFixed(2) }));
  });
  return words.filter((w) => !removed.has(w)).concat(added).sort((a, b) => a.start - b.start);
}

// Estilos de subtítulos disponibles. Colores ASS en formato &HAABBGGRR.
export const CAPTION_STYLES = {
  karaoke: { label: 'Karaoke amarillo', primary: '&H003DE6FF', secondary: '&H00FFFFFF', karaoke: true, upper: true, box: false, size: 0.045 },
  resalte: { label: 'Resalte rosa', primary: '&H00552DFF', secondary: '&H00FFFFFF', karaoke: true, upper: true, box: false, size: 0.045 },
  clasico: { label: 'Clásico blanco', primary: '&H00FFFFFF', secondary: '&H00FFFFFF', karaoke: false, upper: false, box: false, size: 0.04 },
  caja: { label: 'Caja negra', primary: '&H00FFFFFF', secondary: '&H00FFFFFF', karaoke: false, upper: false, box: true, size: 0.036 },
};
export const CAPTION_POSITIONS = ['bottom', 'middle'];

export function buildAss(words, clipStart, clipEnd, W, H, { style = 'karaoke', position = 'bottom' } = {}) {
  const st = CAPTION_STYLES[style] || CAPTION_STYLES.karaoke;
  const lines = groupLines(words, clipStart, clipEnd);
  const fs = Math.round(H * st.size);
  const align = position === 'middle' ? 5 : 2;
  const marginV = position === 'middle' ? 0 : Math.round(H * 0.22);
  // Con caja (BorderStyle 3) el color de contorno es el fondo de la caja.
  const outline = st.box ? '&H40000000' : '&H00000000';
  const border = st.box ? 3 : 1;
  const outW = st.box ? Math.round(fs / 4) : Math.round(fs / 9);
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Main,${ASS_FONT},${fs},${st.primary},${st.secondary},${outline},&H80000000,-1,0,0,0,100,100,0,0,${border},${outW},${st.box ? 0 : Math.round(fs / 18)},${align},${Math.round(W * 0.08)},${Math.round(W * 0.08)},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const ev = lines.map((ln, i) => {
    const s = Math.max(ln[0].start, clipStart) - clipStart;
    const nextStart = lines[i + 1] ? lines[i + 1][0].start - clipStart : Infinity;
    const e = Math.min(ln[ln.length - 1].end - clipStart + 0.25, nextStart, clipEnd - clipStart);
    const txt = (w) => assEscape(st.upper ? w.word.trim().toUpperCase() : w.word.trim());
    // En estilos karaoke se resalta la palabra que se está diciendo.
    const parts = st.karaoke ? ln.map((w) => `{\\k${Math.max(1, Math.round((w.end - w.start) * 100))}}${txt(w)}`) : ln.map(txt);
    return `Dialogue: 0,${assTime(s)},${assTime(Math.max(e, s + 0.3))},Main,,0,0,0,,${parts.join(' ')}`;
  });
  return head + ev.join('\n') + '\n';
}

// Fuentes: DejaVu Sans en Linux/Docker; en Windows, Arial del sistema (FONT_FILE permite elegir otra).
const IS_WIN = process.platform === 'win32';
const ASS_FONT = IS_WIN ? 'Arial' : 'DejaVu Sans';
const fontArg = () => {
  const file = process.env.FONT_FILE || (IS_WIN ? `${process.env.WINDIR || 'C:\\Windows'}\\Fonts\\arialbd.ttf` : '');
  return file ? `fontfile='${filterPath(file)}'` : "font='DejaVu Sans'";
};
const filterPath = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

export function clipFilter({ W, H, layout, assFile, watermark, track }) {
  const bg = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2,eq=brightness=-0.06`;
  const FIT_ZOOM = 1.25; // "Plano completo": se ve ~80% del ancho de un video horizontal, centrado.
  let g;
  if (layout === 'crop') {
    g = `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
  } else if (layout === 'blur') {
    g = `[0:v]split=2[a][b];[a]${bg}[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`;
  } else {
    // Plano completo: la escena casi entera, un poco más grande, sin cortar a las personas.
    const fw = Math.round((W * FIT_ZOOM) / 2) * 2;
    const fit = `scale=${fw}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2,crop='min(iw,${W})':ih`;
    if (layout === 'track' && track) {
      // Seguir a la persona: ventana más estrecha que sigue a las caras; en escenas sin personas, plano completo.
      const cw = `trunc(min(iw,ih*${TRACK_ASPECT})/2)*2`;
      const trk = `crop=w='${cw}':h=ih:x='clip(iw*(${trackExpr(track.scenes)})-ow/2,0,iw-ow)':y=0,scale=${W}:-2`;
      const en = fitEnable(track.scenes);
      g = en
        ? `[0:v]split=3[a][b][c];[a]${bg}[bg];[b]${fit}[fit];[c]${trk}[trk];` +
          `[bg][fit]overlay=(W-w)/2:(H-h)/2:enable='${en}'[m];[m][trk]overlay=(W-w)/2:(H-h)/2:enable='lt(${en},1)',setsar=1`
        : `[0:v]split=2[a][c];[a]${bg}[bg];[c]${trk}[trk];[bg][trk]overlay=(W-w)/2:(H-h)/2,setsar=1`;
    } else {
      g = `[0:v]split=2[a][b];[a]${bg}[bg];[b]${fit}[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`;
    }
  }
  if (assFile) g += `,ass='${filterPath(assFile)}'`;
  if (watermark) g += `,drawtext=${fontArg()}:text='VIRALCLIP AI':fontcolor=white@0.7:fontsize=${Math.round(H / 42)}:borderw=2:bordercolor=black@0.45:x=(w-text_w)/2:y=h*0.05`;
  return g + '[v]';
}

export async function renderClip({ input, out, start, end, resolution, layout, assFile, watermark, hasAudio, onProgress, track }) {
  const H = resolution === 1080 ? 1920 : 1280;
  const W = resolution === 1080 ? 1080 : 720;
  const args = ['-y', '-v', 'error', '-ss', String(start), '-i', input, '-t', String(end - start),
    '-filter_complex', clipFilter({ W, H, layout, assFile, watermark, track }), '-map', '[v]'];
  if (hasAudio) args.push('-map', '0:a:0', '-c:a', 'aac', '-b:a', '128k', '-ac', '2');
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', '30',
    '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', out);
  const total = end - start;
  let last = -1;
  await run('ffmpeg', args, {
    onStdout: (chunk) => {
      const m = [...chunk.matchAll(/out_time_us=(\d+)/g)].pop();
      if (!m || !onProgress) return;
      const pct = Math.min(99, Math.floor((Number(m[1]) / 1e6 / total) * 100));
      if (pct > last) { last = pct; onProgress(pct); }
    },
  });
  if (!fs.existsSync(out) || fs.statSync(out).size < 1000) throw new Error('El render no produjo un archivo válido.');
}
