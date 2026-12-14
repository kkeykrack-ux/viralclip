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

// start: segundo del archivo donde empieza el tramo (los tiempos devueltos son relativos a ese punto).
export async function transcribe(cfg, videoFile, duration, workDir, language, { start = 0 } = {}) {
  const prov = transcriber(cfg);
  if (!prov) throw new NotConfiguredError('Transcripción no configurada (falta OPENAI_API_KEY o GROQ_API_KEY).');
  const words = [], segments = [];
  let lang = language || null;
  for (let off = 0; off < duration; off += CHUNK_SEC) {
    const part = path.join(workDir, `audio_${off}.mp3`);
    await extractAudio(videoFile, part, { start: start + off, duration: Math.min(CHUNK_SEC, duration - off) });
    try {
      const res = await transcribeFile(prov, part, language);
      lang = lang || res.language || null;
      // Fuera las frases inventadas: con música o ruido, Whisper repite frases o escribe texto donde nadie habla.
      const fake = (res.segments || []).filter(hallucinated);
      const isFake = (t) => fake.some((s) => t >= s.start - 0.05 && t <= s.end + 0.05);
      const segs = (res.segments || []).filter((s) => !hallucinated(s))
        .map((s) => ({ start: +(s.start + off).toFixed(2), end: +(s.end + off).toFixed(2), text: String(s.text).trim() }));
      segments.push(...segs);
      if (res.words?.length) {
        for (const w of res.words) if (!isFake(w.start)) words.push({ word: String(w.word), start: +(w.start + off).toFixed(2), end: +(w.end + off).toFixed(2) });
      } else {
        words.push(...wordsFromSegments(segs));
      }
    } finally {
      fs.rmSync(part, { force: true });
    }
  }
  return { language: lang, words, segments };
}

// Frase que Whisper probablemente se ha inventado: casi seguro que no hay voz, o texto muy repetitivo.
export function hallucinated(s) {
  if (!String(s.text || '').trim()) return true;
  if (s.no_speech_prob > 0.6 && s.avg_logprob < -0.8) return true;
  if (s.compression_ratio > 2.6) return true;
  return false;
}

export const CATEGORIES = ['Humor', 'Drama', 'Momento clave', 'Se le escapó', 'Revelación', 'Historia', 'Consejo', 'Frase citable'];
const SCORE = (description) => ({ type: 'integer', description });
const MOMENTS_SCHEMA = {
  type: 'object',
  properties: {
    clips: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start: { type: 'number', description: 'Segundo de inicio en el video original: el inicio de la frase gancho' },
          end: { type: 'number', description: 'Segundo de fin en el video original: el final de la frase que cierra la idea' },
          title: { type: 'string', description: 'Titular con gancho en español, como portada de un Short (máx. 60 caracteres, sin comillas ni emojis)' },
          hook: { type: 'string', description: 'La frase exacta con la que empieza el clip, copiada de la transcripción (máx. 120 caracteres)' },
          category: { type: 'string', enum: CATEGORIES, description: 'Tipo de momento' },
          reason: { type: 'string', description: 'Por qué funciona, concreto y referido a lo que se dice (una frase, en español)' },
          scores: {
            type: 'object',
            properties: {
              hook: SCORE('1–10: ¿los primeros 3 segundos hacen que alguien deje de deslizar?'),
              value: SCORE('1–10: ¿aporta algo (enseña, sorprende, divierte o emociona)?'),
              standalone: SCORE('1–10: ¿se entiende sin haber visto el resto del video?'),
              emotion: SCORE('1–10: intensidad emocional o energía de quien habla'),
            },
            required: ['hook', 'value', 'standalone', 'emotion'],
            additionalProperties: false,
          },
        },
        required: ['start', 'end', 'title', 'hook', 'category', 'reason', 'scores'],
        additionalProperties: false,
      },
    },
  },
  required: ['clips'],
  additionalProperties: false,
};

const SYSTEM = `Eres editor jefe de una agencia que convierte videos largos en Shorts, TikToks y Reels que se vuelven virales.
Recibes la transcripción con marcas de tiempo de un video largo (puede estar en cualquier idioma). Tu trabajo es encontrar TODOS los momentos que funcionarían solos como clip corto, no solo unos pocos.

Busca sobre todo:
- Humor: bromas, chistes, comentarios graciosos, risas, situaciones absurdas.
- Drama: discusiones, tensión, desacuerdos, momentos incómodos, emoción fuerte.
- Momentos clave: la idea más importante, un dato que sorprende, una revelación.
- Lo que se le escapa a la persona: confesiones, comentarios sin filtro, algo que dice sin pensar, un error o una reacción espontánea.
- Lo épico en realities, programas en vivo, series, telenovelas y películas: peleas y gritos, eliminaciones y nominaciones, traiciones, romances, revelaciones, giros de guion, escenas de acción, frases legendarias y reacciones del público.
- También: historias personales, consejos muy útiles y frases que se pueden citar.

Cómo es un buen clip:
- Empieza directamente en el gancho: la frase que hace que alguien deje de deslizar. Nunca empieza con muletillas ni conectores ("y entonces", "bueno", "como decía") ni a mitad de una idea.
- Tiene una idea completa y termina en el remate, la reacción o la conclusión; no se corta a mitad de la explicación ni antes de la risa.
- Se entiende sin haber visto el resto del video.
- Dura lo que se pide en el mensaje (por defecto entre 60 y 95 segundos, de 1:00 a 1:35). Si el momento en sí es más corto, incluye el contexto justo antes y la reacción o explicación justo después para llegar a la duración mínima, siempre empezando en una frase que enganche.

Evita: presentaciones y saludos, despedidas, peticiones de suscripción, patrocinios y anuncios, y momentos que solo tienen sentido viendo la imagen.

Reglas:
- Usa solo tiempos de inicio y fin de segmentos de la transcripción.
- Los clips no se solapan. Recorre el video completo, del principio al final.
- Devuelve tantos clips buenos como haya, hasta el máximo pedido. No rellenes con momentos flojos solo para llegar al número.
- Puntúa con honestidad cada criterio de 1 a 10; reserva el 9–10 para momentos realmente excepcionales.
- El título es un titular que da ganas de verlo, no un resumen ("Solo un jugador del Mundial vive en Haití", no "Habla de los jugadores").
- Títulos, razones y categorías en español; la frase gancho, tal como se dice en el video.`;

// Puntuación final 1–100 calculada en el servidor a partir de los criterios, para que sea comparable entre videos.
export function momentScore(scores) {
  const v = (k) => Math.max(1, Math.min(10, Number(scores?.[k]) || 5));
  return Math.round(10 * (0.35 * v('hook') + 0.25 * v('value') + 0.2 * v('standalone') + 0.2 * v('emotion')));
}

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
      max_tokens: Math.min(maxTokens, 16000),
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

export async function selectMoments(cfg, transcript, duration, count, lengths = { min: CLIP_MIN_SEC, max: CLIP_MAX_SEC }, { hint = '' } = {}) {
  if (!llm(cfg)) throw new NotConfiguredError('Detección con IA no configurada (falta ANTHROPIC_API_KEY o GROQ_API_KEY).');
  if (!transcript.segments.length) throw new Error('La transcripción está vacía: el video no tiene voz reconocible.');
  const lines = transcript.segments.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n');
  const data = await llmJson(cfg, {
    system: SYSTEM, schema: MOMENTS_SCHEMA, effort: 'medium', maxTokens: 16000,
    user: `Duración total: ${duration.toFixed(1)} s. Encuentra hasta ${count} clips (los que de verdad valgan la pena), repartidos por todo el video. Cada clip debe durar entre ${lengths.min} y ${lengths.max} segundos.${hint ? `\n\n${hint}` : ''}\n\n<transcripcion>\n${lines}\n</transcripcion>`,
  });
  return sanitizeMoments(data.clips, transcript.segments, duration, count, lengths);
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

// Duración de cada clip: entre 1:00 y 1:35.
export const CLIP_MIN_SEC = 60;
export const CLIP_MAX_SEC = 95;

// Ajusta un tramo a la duración permitida usando finales e inicios de frase cuando los hay.
export function fitLength(start, end, segments, duration, { min = CLIP_MIN_SEC, max = CLIP_MAX_SEC } = {}) {
  if (duration <= min) return { start: 0, end: duration };
  if (end - start < min) {
    // Alarga hasta el primer final de frase que llegue al mínimo sin pasar del máximo.
    const e = segments.map((x) => x.end).filter((t) => t >= start + min && t <= Math.min(duration, start + max)).sort((x, y) => x - y)[0];
    end = e ?? Math.min(duration, start + min);
    if (end - start < min) {
      // Llegó al final del video: empieza antes, en un inicio de frase si lo hay.
      const target = end - min;
      const s0 = segments.map((x) => x.start).filter((t) => t <= target && t >= end - max).sort((x, y) => y - x)[0];
      start = Math.max(0, s0 ?? target);
    }
  }
  if (end - start > max) {
    const e = segments.map((x) => x.end).filter((t) => t >= start + min && t <= start + max).sort((x, y) => y - x)[0];
    end = e ?? start + max;
  }
  return { start, end };
}

// Valida y ajusta lo que devuelve el modelo: dentro del video, entre 1:00 y 1:35, sin solapes, alineado a frases.
// Si dos momentos chocan al ajustar su duración, se queda el de mejor puntuación.
export function sanitizeMoments(clips, segments, duration, count, lengths = {}) {
  if (!Array.isArray(clips)) return [];
  // Alinea al límite de frase más cercano si está a menos de 3 s.
  const snap = (t, key) => {
    let best = null;
    for (const s of segments) if (best === null || Math.abs(s[key] - t) < Math.abs(best - t)) best = s[key];
    return best !== null && Math.abs(best - t) <= 3 ? best : t;
  };
  const cands = [];
  for (const c of clips) {
    let start = Math.max(0, snap(Number(c.start), 'start'));
    let end = Math.min(duration, snap(Number(c.end), 'end'));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 3) continue;
    ({ start, end } = fitLength(start, end, segments, duration, lengths));
    const hasScores = c.scores && typeof c.scores === 'object';
    cands.push({
      start: +start.toFixed(2), end: +end.toFixed(2),
      title: String(c.title || 'Clip').slice(0, 80),
      reason: String(c.reason || '').slice(0, 300),
      hook: c.hook ? String(c.hook).slice(0, 160) : null,
      category: CATEGORIES.includes(c.category) ? c.category : null,
      breakdown: hasScores
        ? Object.fromEntries(['hook', 'value', 'standalone', 'emotion'].map((k) => [k, Math.max(1, Math.min(10, Math.round(Number(c.scores[k]) || 5)))]))
        : null,
      score: hasScores ? momentScore(c.scores) : Math.max(1, Math.min(100, Math.round(Number(c.score) || 50))),
    });
  }
  const out = [];
  for (const m of cands.sort((x, y) => y.score - x.score)) {
    if (out.length >= count) break;
    if (out.some((o) => m.start < o.end && m.end > o.start)) continue;
    out.push(m);
  }
  return out.sort((a, b) => a.start - b.start);
}
