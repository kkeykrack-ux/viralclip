// Servicios de IA reales vía API:
//  - Transcripción con marcas de tiempo por palabra: OpenAI (whisper-1) o, como alternativa gratuita, Groq (Whisper).
//  - Selección de los mejores momentos y texto para publicar: Claude (Anthropic) o, como alternativa, un modelo abierto vía Groq (gpt-oss).
// Si falta una clave, la función correspondiente lanza un error explícito: nunca se simula.
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { extractAudio } from './media.js';
import { transcriber, llm } from './config.js';

export class NotConfiguredError extends Error {}

// Error de un proveedor de IA, con el código HTTP para poder explicarlo al usuario.
export class ProviderError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// Mensaje para el usuario (los detalles técnicos van al registro del servidor).
export function friendlyAiError(e) {
  const st = e?.status;
  if (st === 429) return 'El servicio de IA alcanzó su límite de uso por ahora. Inténtalo de nuevo más tarde.';
  if (st === 401 || st === 403) return 'El servicio de IA rechazó la clave configurada en el servidor.';
  if (st === 413) return 'El audio es demasiado grande para el servicio de IA.';
  if (st >= 500 || !st) return 'El servicio de IA no respondió correctamente. Inténtalo de nuevo en unos minutos.';
  return 'El servicio de IA no pudo procesar este video.';
}

const CHUNK_SEC = 600; // 10 min por petición: mantiene cada archivo muy por debajo del límite de 25 MB.

async function transcribeFile(prov, file, language) {
  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(file)], { type: 'audio/mpeg' }), path.basename(file));
  form.append('model', prov.model);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (language) form.append('language', language);
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(`${prov.baseURL}/audio/transcriptions`, {
      method: 'POST', headers: { Authorization: `Bearer ${prov.apiKey}` }, body: form,
    });
    if (r.ok) return r.json();
    lastErr = new ProviderError(`Transcripción (${prov.name}) falló (HTTP ${r.status}): ${(await r.text()).slice(0, 300)}`, r.status);
    if (r.status < 500 && r.status !== 429) break;
    if (attempt < 2) await new Promise((res) => setTimeout(res, retryDelay(r, attempt)));
  }
  throw lastErr;
}

// Espera antes de reintentar: respeta Retry-After (límites del nivel gratuito) hasta 20 s.
function retryDelay(r, attempt) {
  const ra = Number(r.headers.get('retry-after'));
  return Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 20e3) : 1500 * (attempt + 1);
}

// Si el proveedor no devuelve tiempos por palabra, se reparten dentro de cada frase según su longitud.
// Los tiempos de las frases sí son los reales de la transcripción.
export function wordsFromSegments(segments) {
  const out = [];
  for (const s of segments) {
    const toks = s.text.split(/\s+/).filter(Boolean);
    const total = toks.reduce((n, t) => n + t.length + 1, 0);
    let t = s.start;
    for (const tok of toks) {
      const d = ((s.end - s.start) * (tok.length + 1)) / total;
      out.push({ word: tok, start: +t.toFixed(2), end: +(t + d).toFixed(2) });
      t += d;
    }
  }
  return out;
}

export async function transcribe(cfg, videoFile, duration, workDir, language) {
  const prov = transcriber(cfg);
  if (!prov) throw new NotConfiguredError('Transcripción no configurada (falta OPENAI_API_KEY o GROQ_API_KEY).');
  const words = [], segments = [];
  let lang = language || null;
  for (let off = 0; off < duration; off += CHUNK_SEC) {
    const part = path.join(workDir, `audio_${off}.mp3`);
    await extractAudio(videoFile, part, { start: off, duration: Math.min(CHUNK_SEC, duration - off) });
    try {
      const res = await transcribeFile(prov, part, language);
      lang = lang || res.language || null;
      const segs = (res.segments || []).map((s) => ({ start: +(s.start + off).toFixed(2), end: +(s.end + off).toFixed(2), text: String(s.text).trim() }));
      segments.push(...segs);
      if (res.words?.length) {
        for (const w of res.words) words.push({ word: String(w.word), start: +(w.start + off).toFixed(2), end: +(w.end + off).toFixed(2) });
      } else {
        words.push(...wordsFromSegments(segs));
      }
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

// Llama al modelo de lenguaje configurado y devuelve el JSON que responde.
//  - Claude: salida estructurada con json_schema (la API garantiza el formato).
//  - Groq (API compatible con OpenAI): modo JSON, con el esquema descrito en las instrucciones.
// En ambos casos el resultado se valida después en el servidor.
async function llmJson(cfg, { system, user, schema, effort, maxTokens }) {
  const prov = llm(cfg);
  if (!prov) throw new NotConfiguredError('La IA no está configurada (falta ANTHROPIC_API_KEY o GROQ_API_KEY).');
  let text;
  if (prov.kind === 'anthropic') {
    const client = new Anthropic({ apiKey: cfg.anthropic.apiKey, baseURL: cfg.anthropic.baseURL });
    const response = await client.beta.messages.create({
      model: prov.model,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      output_config: { effort, format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: user }],
    });
    if (response.stop_reason === 'refusal') throw new Error('El modelo rechazó procesar este contenido.');
    if (response.stop_reason === 'max_tokens') throw new Error('La respuesta del modelo quedó incompleta.');
    text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  } else {
    const body = {
      model: prov.model,
      temperature: 0.4,
      max_tokens: Math.min(maxTokens, 8000),
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: `${system}\n\nResponde SOLO con un objeto JSON válido que cumpla este JSON Schema, sin texto adicional:\n${JSON.stringify(schema)}` },
        { role: 'user', content: user },
      ],
    };
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`${prov.baseURL}/chat/completions`, {
        method: 'POST', headers: { Authorization: `Bearer ${prov.apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (r.ok) {
        const data = await r.json();
        const choice = data.choices?.[0];
        if (choice?.finish_reason === 'length') throw new Error('La respuesta del modelo quedó incompleta.');
        text = choice?.message?.content || '';
        lastErr = null;
        break;
      }
      lastErr = new ProviderError(`IA (${prov.name}) falló (HTTP ${r.status}): ${(await r.text()).slice(0, 300)}`, r.status);
      if (r.status < 500 && r.status !== 429) break;
      if (attempt < 2) await new Promise((res) => setTimeout(res, retryDelay(r, attempt)));
    }
    if (lastErr) throw lastErr;
  }
  try { return JSON.parse(text); } catch { throw new Error('La IA devolvió una respuesta no válida.'); }
}

export async function selectMoments(cfg, transcript, duration, count) {
  if (!llm(cfg)) throw new NotConfiguredError('Detección con IA no configurada (falta ANTHROPIC_API_KEY o GROQ_API_KEY).');
  if (!transcript.segments.length) throw new Error('La transcripción está vacía: el video no tiene voz reconocible.');
  const lines = transcript.segments.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n');
  const data = await llmJson(cfg, {
    system: SYSTEM, schema: MOMENTS_SCHEMA, effort: 'medium', maxTokens: 16000,
    user: `Duración total: ${duration.toFixed(1)} s. Elige hasta ${count} clips.\n\n<transcripcion>\n${lines}\n</transcripcion>`,
  });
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
Escribe siempre en español (título, descripción y hashtags), igual que los títulos de los momentos, aunque en el clip se hable otro idioma. No uses comillas alrededor del título.`;

export async function writePostCopy(cfg, { text, title }) {
  if (!llm(cfg)) throw new NotConfiguredError('La IA no está configurada (falta ANTHROPIC_API_KEY o GROQ_API_KEY).');
  if (!text.trim()) throw new Error('El clip no tiene voz transcrita.');
  const data = await llmJson(cfg, {
    system: COPY_SYSTEM, schema: COPY_SCHEMA, effort: 'low', maxTokens: 4000,
    user: `Título provisional: ${title}\n\n<clip>\n${text.slice(0, 6000)}\n</clip>`,
  });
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
