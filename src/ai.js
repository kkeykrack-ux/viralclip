// Servicios de IA reales vía API:
//  - Transcripción con marcas de tiempo por palabra: OpenAI (whisper-1).
//  - Selección de los mejores momentos: Claude (Anthropic) con salida JSON estructurada.
// Si falta una clave, la función correspondiente lanza un error explícito: nunca se simula.
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { extractAudio } from './media.js';

export class NotConfiguredError extends Error {}

const CHUNK_SEC = 600; // 10 min por petición: mantiene cada archivo muy por debajo del límite de 25 MB.

async function transcribeFile(cfg, file, language) {
  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(file)], { type: 'audio/mpeg' }), path.basename(file));
  form.append('model', cfg.openai.transcribeModel);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (language) form.append('language', language);
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(`${cfg.openai.baseURL}/audio/transcriptions`, {
      method: 'POST', headers: { Authorization: `Bearer ${cfg.openai.apiKey}` }, body: form,
    });
    if (r.ok) return r.json();
    lastErr = new Error(`Transcripción falló (HTTP ${r.status}): ${(await r.text()).slice(0, 300)}`);
    if (r.status < 500 && r.status !== 429) break;
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  throw lastErr;
}

export async function transcribe(cfg, videoFile, duration, workDir, language) {
  if (!cfg.openai.apiKey) throw new NotConfiguredError('Transcripción no configurada (falta OPENAI_API_KEY).');
  const words = [], segments = [];
  let lang = language || null;
  for (let off = 0; off < duration; off += CHUNK_SEC) {
    const part = path.join(workDir, `audio_${off}.mp3`);
    await extractAudio(videoFile, part, { start: off, duration: Math.min(CHUNK_SEC, duration - off) });
    try {
      const res = await transcribeFile(cfg, part, language);
      lang = lang || res.language || null;
      for (const w of res.words || []) words.push({ word: String(w.word), start: +(w.start + off).toFixed(2), end: +(w.end + off).toFixed(2) });
      for (const s of res.segments || []) segments.push({ start: +(s.start + off).toFixed(2), end: +(s.end + off).toFixed(2), text: String(s.text).trim() });
    } finally {
      fs.rmSync(part, { force: true });
    }
  }
  return { language: lang, words, segments };
}

const MOMENTS_SCHEMA = {
  type: 'object',
  properties: {
    clips: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start: { type: 'number', description: 'Segundo de inicio en el video original' },
          end: { type: 'number', description: 'Segundo de fin en el video original' },
          title: { type: 'string', description: 'Título corto y atractivo en español (máx. 60 caracteres)' },
          reason: { type: 'string', description: 'Por qué este momento puede funcionar como clip viral (una frase, en español)' },
          score: { type: 'integer', description: 'Potencial viral de 1 a 100' },
        },
        required: ['start', 'end', 'title', 'reason', 'score'],
        additionalProperties: false,
      },
    },
  },
  required: ['clips'],
  additionalProperties: false,
};

const SYSTEM = `Eres editor de video experto en contenido corto para TikTok, YouTube Shorts e Instagram Reels.
Recibes la transcripción con marcas de tiempo de un video largo. Elige los fragmentos con más potencial para funcionar solos como clip corto: un gancho fuerte en los primeros segundos, una idea completa, emoción, humor, una revelación, un consejo útil o una frase citable.
Reglas:
- Cada clip dura entre 15 y 60 segundos y empieza y termina en límites de frase (usa los tiempos de los segmentos).
- Los clips no se solapan.
- Usa solo tiempos que existan en la transcripción.
- Si el material no da para tantos clips buenos, devuelve menos.
- Títulos y razones en español.`;

export async function selectMoments(cfg, transcript, duration, count) {
  if (!cfg.anthropic.apiKey) throw new NotConfiguredError('Detección con IA no configurada (falta ANTHROPIC_API_KEY).');
  if (!transcript.segments.length) throw new Error('La transcripción está vacía: el video no tiene voz reconocible.');
  const client = new Anthropic({ apiKey: cfg.anthropic.apiKey, baseURL: cfg.anthropic.baseURL });
  const lines = transcript.segments.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n');
  const response = await client.beta.messages.create({
    model: cfg.anthropic.model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: MOMENTS_SCHEMA } },
    messages: [{
      role: 'user',
      content: `Duración total: ${duration.toFixed(1)} s. Elige hasta ${count} clips.\n\n<transcripcion>\n${lines}\n</transcripcion>`,
    }],
  });
  if (response.stop_reason === 'refusal') throw new Error('El modelo rechazó analizar este contenido.');
  if (response.stop_reason === 'max_tokens') throw new Error('La respuesta del modelo quedó incompleta.');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('La IA devolvió una respuesta no válida.'); }
  return sanitizeMoments(data.clips, transcript.segments, duration, count);
}

// ---------- Texto para publicar (título, descripción y hashtags) ----------
const COPY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Título o primera línea con gancho, máx. 90 caracteres' },
    description: { type: 'string', description: 'Descripción para la publicación, 1–3 frases, máx. 300 caracteres, con llamada a la acción' },
    hashtags: { type: 'array', items: { type: 'string' }, description: 'Entre 5 y 8 hashtags relevantes, sin el símbolo #' },
  },
  required: ['title', 'description', 'hashtags'],
  additionalProperties: false,
};
const COPY_SYSTEM = `Eres community manager experto en TikTok, YouTube Shorts e Instagram Reels.
Recibes lo que se dice en un clip corto. Escribe el texto para publicarlo: un título con gancho, una descripción breve con llamada a la acción y hashtags relevantes (mezcla de temáticos y de alcance, sin inventar datos que no estén en el clip).
Escribe en el mismo idioma en que se habla en el clip. No uses comillas alrededor del título.`;

export async function writePostCopy(cfg, { text, title }) {
  if (!cfg.anthropic.apiKey) throw new NotConfiguredError('La IA no está configurada (falta ANTHROPIC_API_KEY).');
  if (!text.trim()) throw new Error('El clip no tiene voz transcrita.');
  const client = new Anthropic({ apiKey: cfg.anthropic.apiKey, baseURL: cfg.anthropic.baseURL });
  const response = await client.beta.messages.create({
    model: cfg.anthropic.model,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: COPY_SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: COPY_SCHEMA } },
    messages: [{ role: 'user', content: `Título provisional: ${title}\n\n<clip>\n${text.slice(0, 6000)}\n</clip>` }],
  });
  if (response.stop_reason === 'refusal') throw new Error('El modelo rechazó escribir sobre este contenido.');
  if (response.stop_reason === 'max_tokens') throw new Error('La respuesta del modelo quedó incompleta.');
  let data;
  try { data = JSON.parse(response.content.filter((b) => b.type === 'text').map((b) => b.text).join('')); } catch {
    throw new Error('La IA devolvió una respuesta no válida.');
  }
  const tags = [...new Set((Array.isArray(data.hashtags) ? data.hashtags : [])
    .map((h) => String(h).replace(/^#+/, '').replace(/\s+/g, '').slice(0, 40)).filter(Boolean))].slice(0, 10);
  return {
    title: String(data.title || '').trim().slice(0, 100),
    description: String(data.description || '').trim().slice(0, 500),
    hashtags: tags,
  };
}

// Valida y ajusta lo que devuelve el modelo: dentro del video, 5–90 s, sin solapes, alineado a segmentos.
export function sanitizeMoments(clips, segments, duration, count) {
  if (!Array.isArray(clips)) return [];
  // Alinea al límite de frase más cercano si está a menos de 3 s.
  const snap = (t, key) => {
    let best = null;
    for (const s of segments) if (best === null || Math.abs(s[key] - t) < Math.abs(best - t)) best = s[key];
    return best !== null && Math.abs(best - t) <= 3 ? best : t;
  };
  const snapStart = (t) => snap(t, 'start');
  const snapEnd = (t) => snap(t, 'end');
  const out = [];
  for (const c of clips) {
    let start = Math.max(0, snapStart(Number(c.start)));
    let end = Math.min(duration, snapEnd(Number(c.end)));
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end - start > 90) end = start + 90;
    if (end - start < 5) continue;
    if (out.some((o) => start < o.end && end > o.start)) continue;
    out.push({
      start: +start.toFixed(2), end: +end.toFixed(2),
      title: String(c.title || 'Clip').slice(0, 80),
      reason: String(c.reason || '').slice(0, 300),
      score: Math.max(1, Math.min(100, Math.round(Number(c.score) || 50))),
    });
    if (out.length >= count) break;
  }
  return out.sort((a, b) => a.start - b.start);
}
