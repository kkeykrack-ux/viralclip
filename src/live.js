// Radar de momentos épicos para «Clips en vivo»: funciones puras (sin ffmpeg ni red), fáciles de probar.

// Picos de sonido: gritos, aplausos, risas, peleas, golazos… Un pico es un tramo de al menos `minSec` segundos en el
// que el volumen medio (suavizado en `smoothSec`) supera claramente lo normal del directo hasta ese momento.
// `levels` son dB por ventana de `win` segundos desde el inicio del directo. Devuelve [{ t, end, rise, ongoing }]
// con t = segundo donde empieza el pico, solo para picos que terminan (o siguen) a partir de `from`.
export function findSpikes(levels, win = 0.5, { from = 0, minBaseline = 30, smoothSec = 3, minRise = 6, k = 2.5, minSec = 1 } = {}) {
  const n = levels.length;
  if (n * win < minBaseline) return [];
  const vals = levels.map((v) => Math.max(-90, Number.isFinite(v) ? v : -90));
  const S = Math.max(1, Math.round(smoothSec / win));
  const smooth = new Array(n).fill(-90);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += vals[i];
    if (i >= S) acc -= vals[i - S];
    smooth[i] = acc / Math.min(i + 1, S);
  }
  // Lo «normal» del directo: mediana y dispersión robusta (MAD) de todo lo oído hasta ahora.
  const sorted = [...vals].sort((a, b) => a - b);
  const med = sorted[Math.floor(n / 2)];
  const mad = [...vals.map((v) => Math.abs(v - med))].sort((a, b) => a - b)[Math.floor(n / 2)];
  const thr = med + Math.max(minRise, k * 1.4826 * mad);
  const out = [];
  const startIdx = Math.max(S, Math.floor(from / win) - Math.round(30 / win));
  let i = startIdx;
  while (i < n) {
    if (smooth[i] <= thr) { i++; continue; }
    let j = i, peak = i;
    while (j < n && smooth[j] > thr) { if (smooth[j] > smooth[peak]) peak = j; j++; }
    const len = (j - i) * win;
    // El suavizado retrasa el pico: el momento empieza unos segundos antes de cruzar el umbral.
    const t = Math.max(0, (i - S + 1) * win);
    if (len >= minSec && j * win >= from) out.push({ t: +t.toFixed(1), end: +(j * win).toFixed(1), rise: +(smooth[peak] - med).toFixed(1), ongoing: j >= n });
    i = j;
  }
  return out;
}

// Tramo de un clip alrededor de un pico sin IA: un poco de contexto antes (lo que lo provoca) y la reacción después.
// Si se sabe cuándo termina el alboroto (`until`), el clip lo incluye entero más unos segundos de reacción.
export function clipAround(t, len, total, until = null) {
  const before = Math.round(len * 0.6);
  let start = Math.max(0, t - before);
  if (until !== null && until + 4 > start + len) start = Math.max(0, Math.min(t - 3, until + 4 - len));
  let end = Math.min(total, start + len);
  if (end - start < len) start = Math.max(0, end - len);
  return { start: +start.toFixed(2), end: +end.toFixed(2) };
}

// Parte de una transcripción completa (tiempos del directo) en [from, to], con tiempos relativos a `from`.
export function sliceTranscript(t, from, to) {
  const rel = (x) => ({ ...x, start: +(x.start - from).toFixed(2), end: +(x.end - from).toFixed(2) });
  return {
    language: t.language,
    segments: (t.segments || []).filter((s) => s.end > from && s.start < to).map(rel),
    words: (t.words || []).filter((w) => w.end > from && w.start < to).map(rel),
  };
}

// ¿Este tramo ya está (casi) cubierto por otro clip? Se evita repetir el mismo momento.
export function overlapsAny(m, clips, maxShare = 0.4) {
  return clips.some((c) => {
    const o = Math.min(m.end, c.end_sec) - Math.max(m.start, c.start_sec);
    return o > 0 && o / Math.min(m.end - m.start, c.end_sec - c.start_sec) > maxShare;
  });
}

export const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
