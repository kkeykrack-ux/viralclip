// "Seguir a la persona": detecta caras y mueve una cámara virtual suave que las mantiene centradas.
import { Worker } from 'node:worker_threads';

// Ventana del video original que se muestra al seguir a alguien: ancho = 0,8 × alto (no tan cerca como 9:16).
export const TRACK_ASPECT = 0.8;

export function analyzeFraming({ input, start, end, width, height, fps = 1.5, onProgress }) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./framing-worker.js', import.meta.url),
      { workerData: { input, start, dur: end - start, width, height, fps } });
    w.on('message', (m) => {
      if (m.progress !== undefined) onProgress?.(m.progress);
      else if (m.error) reject(new Error(m.error));
      else if (m.result) resolve(m.result);
    });
    w.on('error', reject);
    w.on('exit', (code) => { if (code) reject(new Error(`análisis de encuadre terminó con código ${code}`)); });
  });
}

const r3 = (v) => Math.round(v * 1000) / 1000;

// A quién encuadrar: si todas las personas importantes caben, al grupo; si no, a la más grande y cercana a la cámara.
function target(faces, cam, win) {
  const maxA = Math.max(...faces.map((f) => f.w * f.h));
  const main = faces.filter((f) => f.w * f.h >= maxA * 0.25);
  const left = Math.min(...main.map((f) => f.cx - f.w / 2)), right = Math.max(...main.map((f) => f.cx + f.w / 2));
  if (right - left <= win * 0.9) return (left + right) / 2;
  const best = main.reduce((a, f) => {
    const s = f.w * f.h * (1 - 0.5 * Math.min(1, Math.abs(f.cx - (cam ?? f.cx))));
    return s > a.s ? { s, cx: f.cx } : a;
  }, { s: -1, cx: 0.5 });
  return best.cx;
}

/**
 * samples: [{ t, faces: [{ cx, w, h }] }] (posiciones en fracción del ancho), cuts: segundos con cambio de escena.
 * Devuelve null (mostrar plano completo) o las escenas: { start, end, mode: 'fit'|'track', keys: [[t, x]] }.
 */
export function planFraming({ samples, cuts, dur, srcW, srcH }) {
  const win = Math.min(1, (srcH * TRACK_ASPECT) / srcW);
  if (win >= 0.95 || !samples?.length) return null;
  const lo = win / 2, hi = 1 - win / 2, clamp = (x) => r3(Math.min(hi, Math.max(lo, x)));
  const dead = win * 0.25, PAN = 0.6;
  const bounds = [0, ...[...new Set(cuts)].sort((a, b) => a - b).filter((t) => t > 0 && t < dur), dur];
  const scenes = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i], b = bounds[i + 1];
    const sc = samples.filter((s) => s.t >= a && s.t < b);
    const seen = sc.filter((s) => s.faces.length);
    if (!seen.length || seen.length < sc.length * 0.3) { scenes.push({ start: r3(a), end: r3(b), mode: 'fit', keys: [] }); continue; }
    let cam = clamp(target(seen[0].faces, null, win));
    const keys = [[r3(a), cam]];
    let away = 0, last = cam;
    for (const s of sc) {
      if (!s.faces.length) { away = 0; continue; }
      const x = clamp(target(s.faces, cam, win));
      if (Math.abs(x - cam) > dead) {
        away++;
        // Se mueve solo si la persona sigue fuera de la zona central ~1 s: así la cámara no tiembla.
        if (away >= 2) {
          const to = clamp((x + last) / 2), t0 = Math.max(a, s.t - 0.25), t1 = Math.min(b, t0 + PAN);
          keys.push([r3(t0), cam], [r3(t1), to]);
          cam = to; away = 0;
        }
      } else away = 0;
      last = x;
    }
    scenes.push({ start: r3(a), end: r3(b), mode: 'track', keys });
  }
  return scenes.some((s) => s.mode === 'track') ? { win: r3(win), scenes } : null;
}

// Expresión de ffmpeg (en función de t) con el centro de la cámara, en fracción del ancho.
export function trackExpr(scenes) {
  const segs = [];
  let lastX = 0.5;
  for (const s of scenes) {
    if (s.mode !== 'track') { segs.push({ t1: s.end, v: String(lastX) }); continue; }
    const k = s.keys;
    for (let i = 0; i < k.length; i++) {
      const [t0, x0] = k[i];
      const [t1, x1] = k[i + 1] || [s.end, x0];
      if (t1 <= t0) continue;
      segs.push({ t1, v: x1 === x0 ? String(x0) : `${x0}+${r3(x1 - x0)}*(t-${t0})/${r3(t1 - t0)}` });
      lastX = x1;
    }
  }
  return segs.reverse().reduce((acc, s) => (acc === null ? s.v : `if(lt(t,${s.t1}),${s.v},${acc})`), null) ?? '0.5';
}

export function fitEnable(scenes) {
  const fit = scenes.filter((s) => s.mode === 'fit');
  return fit.length ? fit.map((s) => `between(t,${s.start},${s.end})`).join('+') : null;
}
