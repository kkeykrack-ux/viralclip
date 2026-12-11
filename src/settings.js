// Ajustes que el usuario elige antes de procesar un video (pantalla "Obtener clips").
import { CAPTION_STYLES, CAPTION_POSITIONS } from './media.js';

export const CLIP_LENGTHS = {
  auto: { min: 60, max: 95, label: '1:00 – 1:35 (recomendado)' },
  short: { min: 30, max: 60, label: '30 s – 1:00' },
  long: { min: 90, max: 180, label: '1:30 – 3:00' },
};
export const LAYOUTS = ['track', 'fit', 'blur', 'crop'];

export const DEFAULT_SETTINGS = {
  length: 'auto', layout: 'track', subtitles: true, captionStyle: 'karaoke', captionPos: 'bottom', autoRender: true, from: null, to: null,
};

const bool = (v, d) => (v === undefined || v === null || v === '' ? d : v === true || v === 'true' || v === '1' || v === 1 || v === 'on');
const num = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));

// Acepta lo que llega del formulario (texto) o del JSON guardado y devuelve ajustes válidos.
export function parseSettings(raw = {}, duration = Infinity) {
  const s = { ...DEFAULT_SETTINGS };
  if (CLIP_LENGTHS[raw.length]) s.length = raw.length;
  if (LAYOUTS.includes(raw.layout)) s.layout = raw.layout;
  if (CAPTION_STYLES[raw.captionStyle]) s.captionStyle = raw.captionStyle;
  if (CAPTION_POSITIONS.includes(raw.captionPos)) s.captionPos = raw.captionPos;
  s.subtitles = bool(raw.subtitles, true);
  s.autoRender = bool(raw.autoRender, true);
  let from = num(raw.from), to = num(raw.to);
  if (to !== null && Number.isFinite(duration)) to = Math.min(to, duration);
  if (from !== null && to !== null && to - from < 10) from = to = null; // tramo demasiado corto: se ignora
  if (from === 0) from = null;
  if (to !== null && Number.isFinite(duration) && to >= duration - 0.5) to = null;
  s.from = from; s.to = to;
  return s;
}

export function projectSettings(p) {
  try { return parseSettings(p.settings ? JSON.parse(p.settings) : {}, p.duration); } catch { return { ...DEFAULT_SETTINGS }; }
}
