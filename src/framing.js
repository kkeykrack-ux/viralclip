// "Seguir a la persona": encuadra a quien habla (o a quien se mueve si no se ven caras) con una cámara virtual suave.
import { Worker } from 'node:worker_threads';

// Ventana del video original que se muestra al seguir a alguien: vertical 9:16, a pantalla completa.
export const TRACK_ASPECT = 9 / 16;

export function analyzeFraming({ input, start, end, width, height, fps = 1, onProgress }) {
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

// Personas del plano: cada cara se une con las de las muestras cercanas que están en el mismo sitio.
// Una persona que no se mueve nada en todo el plano (un cartel, una foto, una pantalla) no cuenta.
function people(sc) {
  const tracks = [];
  for (const s of sc) {
    const taken = new Set();
    for (const f of s.faces) {
      // La persona más cercana que no se haya asignado ya en este instante (dos personas juntas no se mezclan).
      let tr = null, best = Infinity;
      for (const t of tracks) {
        if (taken.has(t) || s.t - t.lastT >= 3) continue;
        const dx = Math.abs(t.cx - f.cx), dy = Math.abs((t.cy ?? 0) - (f.cy ?? 0));
        if (dx < Math.max(0.03, f.w * 0.6) && dy < Math.max(0.08, f.h) && dx < best) { best = dx; tr = t; }
      }
      if (tr) { taken.add(tr); tr.items.push({ t: s.t, f }); tr.cx = f.cx; tr.cy = f.cy; tr.lastT = s.t; } else tracks.push({ cx: f.cx, cy: f.cy, lastT: s.t, items: [{ t: s.t, f }] });
    }
  }
  return tracks.filter((t) => {
    // Detección suelta y dudosa (una sola vez y con poca confianza): suele ser un falso positivo.
    if (t.items.length === 1 && (t.items[0].f.score ?? 1) < 0.5) return false;
    const st = t.items.map((i) => i.f.still).filter((v) => v !== undefined);
    return !(st.length >= 3 && st.reduce((a, v) => a + v, 0) / st.length < 0.6);
  });
}

// Quién habla: movimiento de boca y mandíbula, sobre todo si es mayor que el del resto de su cara y cuerpo.
const talkScore = (f) => (f.talk || 0) * Math.min(3, (f.talk || 0) / Math.max(0.5, f.still || 0));

// Personas visibles alrededor del instante t (±1,5 s: si una cara no se detecta en un fotograma, no desaparece).
function around(tracks, t) {
  const out = [];
  for (const tr of tracks) {
    const near = tr.items.filter((i) => Math.abs(i.t - t) <= 1.5);
    if (!near.length) continue;
    const f = near.reduce((a, i) => (Math.abs(i.t - t) < Math.abs(a.t - t) ? i : a)).f;
    const win = tr.items.filter((i) => Math.abs(i.t - t) <= 2.5);
    out.push({ ...f, talkS: win.reduce((a, i) => a + talkScore(i.f), 0) / win.length });
  }
  return out;
}

// A quién encuadrar: si todas las personas importantes caben, al grupo. Si no, a quien está hablando
// (si se nota claramente) y, si no, a la más grande y cercana a la cámara.
function target(faces, cam, win) {
  const maxA = Math.max(...faces.map((f) => f.w * f.h));
  const main = faces.filter((f) => f.w * f.h >= maxA * 0.2);
  const left = Math.min(...main.map((f) => f.cx - f.w / 2)), right = Math.max(...main.map((f) => f.cx + f.w / 2));
  if (right - left <= win * 0.9) return (left + right) / 2;
  const byTalk = [...main].sort((a, b) => b.talkS - a.talkS);
  if (byTalk.length > 1 && byTalk[0].talkS > 3 && byTalk[0].talkS > 1.15 * byTalk[1].talkS) {
    // Sin saltos: si la persona que ya está en cámara habla casi tanto, se queda en ella.
    const cur = cam === null || cam === undefined ? null : main.reduce((a, f) => (Math.abs(f.cx - cam) < Math.abs(a.cx - cam) ? f : a));
    if (cur && cur !== byTalk[0] && Math.abs(cur.cx - cam) < win / 2 && cur.talkS * 1.3 >= byTalk[0].talkS) return cur.cx;
    return byTalk[0].cx;
  }
  const best = main.reduce((a, f) => {
    const s = f.w * f.h * (1 - 0.5 * Math.min(1, Math.abs(f.cx - (cam ?? f.cx))));
    return s > a.s ? { s, cx: f.cx } : a;
  }, { s: -1, cx: 0.5 });
  return best.cx;
}

// Sin caras visibles (plano abierto, personas de espaldas): se sigue la zona donde hay movimiento, si está clara.
function motionTarget(sc, s, win) {
  const near = sc.filter((o) => Math.abs(o.t - s.t) <= 1.5 && o.motion);
  if (!near.length) return null;
  const bins = near[0].motion.length, acc = new Array(bins).fill(0);
  for (const o of near) o.motion.forEach((v, i) => { acc[i] += v; });
  const total = acc.reduce((a, v) => a + v, 0);
  if (total / near.length < 0.4) return null; // casi nada se mueve
  const wb = Math.max(1, Math.round(win * bins));
  let best = -1, at = 0;
  for (let i = 0; i + wb <= bins; i++) {
    const v = acc.slice(i, i + wb).reduce((a, x) => a + x, 0);
    if (v > best) { best = v; at = i; }
  }
  // Tiene que estar concentrado: si todo el plano se mueve (cámara en movimiento), mejor plano completo.
  if (best / total < Math.min(0.85, win * 1.7)) return null;
  return (at + wb / 2) / bins;
}

/**
 * samples: [{ t, faces: [{ cx, cy, w, h, talk, still }], motion: [...] }] (posiciones en fracción del ancho),
 * cuts: segundos con cambio de escena.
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
    const raw = samples.filter((s) => s.t >= a && s.t < b);
    const tracks = people(raw);
    const sc = raw.map((s) => ({ ...s, faces: around(tracks, s.t) }));
    const seen = raw.filter((s) => s.faces.some((f) => tracks.some((tr) => tr.items.some((i) => i.f === f))));
    const useFaces = seen.length && seen.length >= sc.length * 0.3;
    // Posición deseada en cada muestra: la persona (caras) o, si no hay caras, la zona con movimiento.
    const want = sc.map((s) => (useFaces ? (s.faces.length ? s : null) : motionTarget(sc, s, win) === null ? null : s));
    const pos = (s, cam) => (useFaces ? target(s.faces, cam, win) : motionTarget(sc, s, win));
    const first = sc.find((s, k) => want[k]);
    // Escena sin nadie a quien seguir: la cámara se queda quieta (donde estaba, o en el centro), siempre a pantalla completa.
    if (!first || (!useFaces && want.filter(Boolean).length < sc.length * 0.5)) {
      const hold = scenes.length && b - a < 2 ? scenes[scenes.length - 1].keys.at(-1)?.[1] ?? 0.5 : 0.5;
      scenes.push({ start: r3(a), end: r3(b), mode: 'track', keys: [[r3(a), clamp(hold)]] });
      continue;
    }
    let cam = clamp(pos(first, null));
    const keys = [[r3(a), cam]];
    let away = 0, last = cam;
    sc.forEach((s, k) => {
      if (!want[k]) { away = 0; return; }
      const x = clamp(pos(s, cam));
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
    });
    scenes.push({ start: r3(a), end: r3(b), mode: 'track', keys });
  }
  return { win: r3(win), scenes };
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

// Resumen para el usuario de lo que hizo el encuadre en un clip.
export function framingSummary(a, plan) {
  const counts = (a?.samples || []).map((s) => s.faces.length);
  const most = counts.length ? Math.max(...counts) : 0;
  if (!plan) return 'Video ya vertical: se usa a pantalla completa.';
  const moves = plan.scenes.reduce((n, s) => n + Math.max(0, s.keys.length - 1) / 2, 0);
  const centered = plan.scenes.every((s) => s.keys.length === 1 && s.keys[0][1] === 0.5);
  if (!most) return centered ? 'No se encontraron personas en este clip: se usó el centro del video.' : 'No se ven personas: la cámara sigue la zona con movimiento.';
  return `${most === 1 ? '1 persona detectada' : `Hasta ${most} personas detectadas`}: la cámara encuadra a quien habla${moves ? ` (${Math.round(moves)} ${Math.round(moves) === 1 ? 'cambio' : 'cambios'} de plano)` : ''}.`;
}
