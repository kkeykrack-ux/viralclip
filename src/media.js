// Procesamiento de video real con ffmpeg/ffprobe.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

// Une tramos MP4 (misma codificación) en un solo archivo, sin recodificar.
// Copia una grabación (por ejemplo, el .ts de un directo que sigue creciendo) a MP4 sin recodificar.
export async function remuxFile(input, out) {
  const tmp = `${out}.part.mp4`;
  try {
    await run('ffmpeg', ['-y', '-v', 'error', '-fflags', '+genpts+discardcorrupt', '-i', input, '-map', '0:v:0', '-map', '0:a:0?',
      '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', tmp], { timeoutMs: 30 * 60e3 });
    fs.renameSync(tmp, out);
  } finally { fs.rmSync(tmp, { force: true }); }
  return out;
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
  // first_pts=0: si el audio empieza un poco después que el video, se conserva ese hueco (si no, todos los
  // tiempos de la transcripción saldrían adelantados y los subtítulos irían desfasados).
  args.push('-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-b:a', '32k', '-f', 'mp3', out);
  await run('ffmpeg', args);
}

// Energía RMS (dB) por ventanas de `win` segundos, leyendo PCM directamente de ffmpeg.
export function audioEnergy(input, win = 0.5, { start = 0, duration } = {}) {
  const rate = 8000;
  const per = Math.round(rate * win);
  return new Promise((resolve, reject) => {
    const range = [...(start ? ['-ss', String(start)] : []), '-i', input, ...(duration ? ['-t', String(duration)] : [])];
    const p = spawn('ffmpeg', ['-v', 'error', ...range, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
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
// Palabras en orden y sin duplicados: la transcripción a veces repite una palabra o vuelve atrás en el tiempo
// (sobre todo con música), y eso hacía que dos subtítulos salieran a la vez uno encima de otro.
export function cleanWords(words) {
  const out = [];
  for (const w of [...words].filter((x) => String(x.word || '').trim() && Number.isFinite(x.start)).sort((a, b) => a.start - b.start)) {
    const prev = out[out.length - 1];
    if (prev && w.start < prev.start + 0.02) continue; // misma posición: duplicado
    if (prev && w.word.trim().toLowerCase() === prev.word.trim().toLowerCase() && w.start < prev.end) continue; // repetida y solapada
    out.push(w);
  }
  return out;
}

export function groupLines(words, clipStart, clipEnd) {
  const lines = [];
  let cur = [];
  for (const w of cleanWords(words)) {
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

// Estilos de subtítulos. Fuentes libres (OFL) incluidas en public/fonts, así se ven igual en cualquier equipo.
// Colores ASS en formato &HAABBGGRR. size: alto de letra relativo al alto del video.
//  - mode 'color': la palabra que se dice cambia de color.  - mode 'marker': la palabra lleva un marcador detrás.
//  - mode 'word': una sola palabra cada vez, grande.         - mode 'plain': frase completa sin resaltar.
export const CAPTION_STYLES = {
  karaoke: { label: 'Karaoke amarillo', font: 'Montserrat Black', size: 0.06, upper: true, mode: 'color', hi: '&H003DE6FF&', words: 3 },
  verde: { label: 'Viral verde', font: 'Montserrat Black', size: 0.064, upper: true, mode: 'color', hi: '&H006BFF3D&', words: 2, shadow: 0.09 },
  resalte: { label: 'Marcador rosa', font: 'Montserrat ExtraBold', size: 0.056, upper: true, mode: 'marker', hi: '&H00552DFF&', words: 3 },
  morado: { label: 'Marcador morado', font: 'Montserrat ExtraBold', size: 0.056, upper: true, mode: 'marker', hi: '&H00F0408F&', words: 3 },
  palabra: { label: 'Palabra a palabra', font: 'Anton', size: 0.1, upper: true, mode: 'word', hi: '&H00FFFFFF&', words: 1 },
  titular: { label: 'Titular', font: 'Bebas Neue', size: 0.085, upper: true, mode: 'color', hi: '&H003DE6FF&', words: 3 },
  manuscrito: { label: 'Manuscrito', font: 'Caveat', bold: true, size: 0.075, upper: false, mode: 'color', hi: '&H003DE6FF&', words: 4, outline: 0.06 },
  clasico: { label: 'Simple blanco', font: 'Montserrat ExtraBold', size: 0.05, upper: false, mode: 'plain', words: 5 },
  caja: { label: 'Caja negra', font: 'Montserrat ExtraBold', size: 0.045, upper: false, mode: 'plain', box: true, words: 5 },
  comic: { label: 'Cómic', font: 'Bangers', size: 0.088, upper: true, mode: 'color', hi: '&H003DE6FF&', words: 3, outline: 0.1, shadow: 0.07 },
  bestia: { label: 'Bestia', font: 'Luckiest Guy', size: 0.068, upper: true, mode: 'color', hi: '&H006BFF3D&', words: 2, outline: 0.14, shadow: 0.1 },
  neon: { label: 'Neón', font: 'Poppins ExtraBold', size: 0.068, upper: true, mode: 'color', hi: '&H00D84FFF&', words: 3, outc: '&H00FFE500&', outline: 0.07, shadow: 0, glow: 9 },
  limpio: { label: 'Limpio', font: 'Poppins ExtraBold', size: 0.06, upper: false, mode: 'color', hi: '&H003DE6FF&', words: 4, outline: 0.05, shadow: 0.07, shc: '&H70000000&' },
  burbuja: { label: 'Burbuja amarilla', font: 'Lilita One', size: 0.068, upper: true, mode: 'marker', hi: '&H0000D7FF&', hiText: '&H00000000&', words: 3, outline: 0.1 },
  impacto: { label: 'Impacto rojo', font: 'Archivo Black', size: 0.06, upper: true, mode: 'marker', hi: '&H002300E6&', words: 3 },
  gamer: { label: 'Gamer', font: 'Russo One', size: 0.06, upper: true, mode: 'color', hi: '&H00FFE500&', words: 3, outc: '&H00400A1E&', outline: 0.13, shadow: 0.06 },
  rotulador: { label: 'Rotulador', font: 'Permanent Marker', size: 0.064, upper: true, mode: 'color', hi: '&H00008AFF&', words: 3, outline: 0.1 },
  pop3d: { label: 'Pop 3D', font: 'Titan One', size: 0.066, upper: true, mode: 'color', hi: '&H003DE6FF&', words: 3, outline: 0.09, shadow: 0.1, shc: '&H00F72F7B&' },
  elegante: { label: 'Elegante', font: 'DM Serif Display', italic: true, size: 0.078, upper: false, mode: 'color', hi: '&H0042C5F5&', words: 4, outline: 0.05, shadow: 0.06 },
};
export const CAPTION_POSITIONS = ['bottom', 'middle'];
export const FONTS_DIR = fileURLToPath(new URL('../public/fonts/', import.meta.url));

// Parte las frases en trozos cortos (como en TikTok/Reels): pocas palabras y pocas letras por línea.
function chunkLines(lines, maxWords, maxChars) {
  const out = [];
  for (const ln of lines) {
    let cur = [];
    for (const w of ln) {
      const len = cur.map((x) => x.word.trim()).join(' ').length + w.word.trim().length + 1;
      if (cur.length && (cur.length >= maxWords || len > maxChars)) { out.push(cur); cur = []; }
      cur.push(w);
    }
    if (cur.length) out.push(cur);
  }
  return out;
}

export function buildAss(words, clipStart, clipEnd, W, H, { style = 'karaoke', position = 'bottom' } = {}) {
  const st = CAPTION_STYLES[style] || CAPTION_STYLES.karaoke;
  const fs = Math.round(H * st.size);
  const lines = chunkLines(groupLines(words, clipStart, clipEnd), st.words, st.mode === 'word' ? 40 : st.upper ? 16 : 26);
  const align = position === 'middle' ? 5 : 2;
  const marginV = position === 'middle' ? 0 : Math.round(H * 0.2);
  const outW = st.box ? Math.round(fs / 3.5) : Math.max(3, Math.round(fs * (st.outline ?? 0.12)));
  const shad = st.box ? 0 : Math.round(fs * (st.shadow ?? 0.05));
  // Con caja (BorderStyle 3) el color de contorno es el fondo de la caja.
  const color = st.color || '&H00FFFFFF&', outc = st.outc || '&H00000000&';
  const sc = (c) => c.replace(/&$/, ''); // en la línea Style los colores van sin «&» final
  const style0 = `Style: Main,${st.font},${fs},${sc(color)},${sc(color)},${st.box ? '&H33000000' : sc(outc)},${sc(st.shc || '&H99000000')},${st.bold ? -1 : 0},${st.italic ? -1 : 0},0,0,100,100,${st.upper ? 1 : 0},0,${st.box ? 3 : 1},${outW},${shad},${align},${Math.round(W * 0.07)},${Math.round(W * 0.07)},${marginV},1`;
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${style0}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const T = (t) => Math.max(0, t - clipStart);
  const end = clipEnd - clipStart;
  const txt = (w) => assEscape(st.upper ? w.word.trim().toUpperCase() : w.word.trim());
  const glow = st.glow ? `{\\blur${Math.round(fs * st.glow / 100)}}` : ''; // brillo tipo neón
  const pop = (from) => `${glow}{\\fscx${from}\\fscy${from}\\t(0,110,\\fscx100\\fscy100)}`;
  const ev = [];
  const add = (s, e, text) => { if (e - s >= 0.05 && s < end) ev.push(`Dialogue: 0,${assTime(s)},${assTime(Math.min(e, end))},Main,,0,0,0,,${text}`); };
  lines.forEach((ln, i) => {
    const s = T(ln[0].start);
    const next = lines[i + 1] ? T(lines[i + 1][0].start) : Infinity;
    // Nunca dos frases a la vez: cada una termina, como muy tarde, cuando empieza la siguiente.
    const e = Math.min(next, Math.max(s + 0.3, T(ln[ln.length - 1].end) + 0.2));
    if (st.mode === 'plain') { add(s, e, pop(92) + ln.map(txt).join(' ')); return; }
    // Un evento por palabra: la que se está diciendo va resaltada (o sola, en «palabra a palabra»).
    ln.forEach((w, k) => {
      const ws = k === 0 ? s : Math.min(T(w.start), e);
      const we = k < ln.length - 1 ? Math.min(T(ln[k + 1].start), e) : e;
      if (st.mode === 'word') { add(ws, we, pop(70) + txt(w)); return; }
      const parts = ln.map((x, j) => {
        if (j !== k) return txt(x);
        return st.mode === 'marker'
          ? `\\h{\\3c${st.hi}${st.hiText ? `\\1c${st.hiText}` : ''}\\bord${Math.round(fs * 0.17)}\\shad0}${txt(x)}{\\3c${outc}\\1c${color}\\bord${outW}\\shad${shad}}\\h`
          : `{\\c${st.hi}}${txt(x)}{\\c${color}}`;
      });
      add(ws, we, (k === 0 ? pop(85) : glow) + parts.join(' '));
    });
  });
  return head + ev.join('\n') + '\n';
}

// Marca de agua con la fuente incluida (FONT_FILE permite elegir otra).
const fontArg = () => `fontfile='${filterPath(process.env.FONT_FILE || path.join(FONTS_DIR, 'Montserrat-ExtraBold.ttf'))}'`;
const filterPath = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

export function clipFilter({ W, H, layout, assFile, watermark, track }) {
  // Fondo desenfocado: se desenfoca a tamaño pequeño y se amplía (mismo aspecto, varias veces más rápido).
  const bw = Math.round(W / 12) * 2, bh = Math.round(H / 12) * 2;
  const bg = `scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},boxblur=3:2,scale=${W}:${H}:flags=bilinear,eq=brightness=-0.06`;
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
  if (assFile) g += `,ass=filename='${filterPath(assFile)}':fontsdir='${filterPath(FONTS_DIR)}'`;
  if (watermark) g += `,drawtext=${fontArg()}:text='VIRALCLIP AI':fontcolor=white@0.7:fontsize=${Math.round(H / 42)}:borderw=2:bordercolor=black@0.45:x=(w-text_w)/2:y=h*0.05`;
  return g + '[v]';
}

// Codificadores de video. Si el equipo tiene tarjeta gráfica (NVIDIA, Intel o AMD) se usa: es mucho más rápido.
const ENCODERS = {
  libx264: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p'],
  h264_nvenc: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0', '-pix_fmt', 'yuv420p'],
  h264_qsv: ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '23', '-pix_fmt', 'nv12'],
  h264_amf: ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '24', '-pix_fmt', 'yuv420p'],
  h264_videotoolbox: ['-c:v', 'h264_videotoolbox', '-q:v', '60', '-pix_fmt', 'yuv420p'],
};
let encoderPick = null;
// VIDEO_ENCODER=auto (por defecto) prueba los de tarjeta gráfica con un video diminuto y se queda con el primero que funciona.
export function videoEncoder() {
  if (encoderPick) return encoderPick;
  const want = (process.env.VIDEO_ENCODER || 'auto').trim();
  if (want !== 'auto') return (encoderPick = Promise.resolve(ENCODERS[want] ? want : 'libx264'));
  encoderPick = (async () => {
    const order = process.platform === 'darwin' ? ['h264_videotoolbox'] : ['h264_nvenc', 'h264_qsv', 'h264_amf'];
    for (const enc of order) {
      try {
        await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=0.5', ...ENCODERS[enc], '-f', 'null', '-'], { timeoutMs: 20e3 });
        console.log(`[render] usando la tarjeta gráfica para generar los clips (${enc})`);
        return enc;
      } catch { /* este equipo no lo tiene */ }
    }
    return 'libx264';
  })();
  return encoderPick;
}

export async function renderClip({ input, out, start, end, resolution, layout, assFile, watermark, hasAudio, onProgress, track }) {
  const H = resolution === 1080 ? 1920 : 1280;
  const W = resolution === 1080 ? 1080 : 720;
  const enc = await videoEncoder();
  const total = end - start;
  const attempt = (encoder) => {
    const args = ['-y', '-v', 'error', '-ss', String(start), '-i', input, '-t', String(total),
      '-filter_complex', clipFilter({ W, H, layout, assFile, watermark, track }), '-map', '[v]'];
    if (hasAudio) args.push('-map', '0:a:0', '-c:a', 'aac', '-b:a', '128k', '-ac', '2');
    args.push(...ENCODERS[encoder], '-r', '30', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', out);
    let last = -1;
    return run('ffmpeg', args, {
      onStdout: (chunk) => {
        const m = [...chunk.matchAll(/out_time_us=(\d+)/g)].pop();
        if (!m || !onProgress) return;
        const pct = Math.min(99, Math.floor((Number(m[1]) / 1e6 / total) * 100));
        if (pct > last) { last = pct; onProgress(pct); }
      },
    });
  };
  try {
    await attempt(enc);
  } catch (e) {
    if (enc === 'libx264') throw e;
    // La tarjeta gráfica falló con este clip: se genera con el procesador y no se vuelve a usar.
    console.warn(`[render] ${enc} falló (${String(e.message).slice(0, 200)}); se usa libx264`);
    encoderPick = Promise.resolve('libx264');
    await attempt('libx264');
  }
  if (!fs.existsSync(out) || fs.statSync(out).size < 1000) throw new Error('El render no produjo un archivo válido.');
}
