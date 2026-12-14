import os from 'node:os';
// Configuración central. Todo se lee de variables de entorno (ver .env.example).
import fs from 'node:fs';
import path from 'node:path';

// Carga mínima de un archivo .env (sin dependencias). No sobrescribe variables ya definidas.
export function loadDotEnv(file = path.resolve('.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

export function getConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || './data');
  const paypalEnv = env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox';
  return {
    env: env.NODE_ENV || 'development',
    port: Number(env.PORT || 3000),
    // Programa para descargar videos de YouTube (https://github.com/yt-dlp/yt-dlp).
    ytdlpPath: env.YTDLP_PATH || 'yt-dlp',
    publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
    dataDir,
    dbFile: path.join(dataDir, 'viralclip.db'),
    storageDir: path.join(dataDir, 'storage'),
    backupDir: path.join(dataDir, 'backups'),
    backupKeep: Math.max(1, Number(env.BACKUP_KEEP || 14)),
    backupIntervalHours: Number(env.BACKUP_INTERVAL_HOURS ?? 24), // 0 = sin copias automáticas
    minFreeDiskMB: Number(env.MIN_FREE_DISK_MB ?? 1024),
    // Generar los clips automáticamente en cuanto termina el análisis (AUTO_RENDER=0 lo desactiva).
    autoRender: env.AUTO_RENDER !== '0',
    liveTiming: (() => { try { return env.LIVE_TIMING ? JSON.parse(env.LIVE_TIMING) : null; } catch { return null; } })(), // solo para pruebas: ritmo del radar de «Clips en vivo»
    adminEmails: (env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    trustProxy: env.TRUST_PROXY || 'loopback, uniquelocal',
    // Trabajos a la vez: al menos 2 en equipos de 4 núcleos o más (aprovecha mejor el procesador); WORKER_CONCURRENCY puede subirlo.
    workerConcurrency: Math.max(os.cpus().length >= 4 ? 2 : 1, Number(env.WORKER_CONCURRENCY) || 1),
    secureCookies: env.NODE_ENV === 'production',
    anthropic: {
      apiKey: env.ANTHROPIC_API_KEY || '',
      baseURL: env.ANTHROPIC_BASE_URL || undefined,
      model: env.ANTHROPIC_MODEL || 'claude-opus-5-5',
    },
    openai: {
      apiKey: env.OPENAI_API_KEY || '',
      baseURL: (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
      transcribeModel: env.OPENAI_TRANSCRIBE_MODEL || 'whisper-1',
    },
    // Groq: alternativa con nivel gratuito (Whisper para transcribir y un modelo abierto (gpt-oss) para elegir momentos y escribir textos).
    // Se usa solo para lo que no tenga configurado su proveedor principal (OpenAI / Anthropic).
    groq: {
      apiKey: env.GROQ_API_KEY || '',
      baseURL: (env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
      // whisper-large-v3 (no «turbo»): más preciso en español y con música de fondo.
      transcribeModel: env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3',
      chatModel: env.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b',
    },
    smtp: {
      host: env.SMTP_HOST || '',
      port: Number(env.SMTP_PORT || 587),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.MAIL_FROM || '',
    },
    legal: {
      name: env.LEGAL_NAME || 'VIRALCLIP AI',
      email: env.CONTACT_EMAIL || '',
      country: env.LEGAL_COUNTRY || '',
    },
    paypal: {
      env: paypalEnv,
      clientId: env.PAYPAL_CLIENT_ID || '',
      clientSecret: env.PAYPAL_CLIENT_SECRET || '',
      apiBase: (env.PAYPAL_API_BASE || (paypalEnv === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com')).replace(/\/$/, ''),
      planMonthly: env.PAYPAL_PLAN_MONTHLY || '',
      planYearly: env.PAYPAL_PLAN_YEARLY || '',
      webhookId: env.PAYPAL_WEBHOOK_ID || '',
    },
    // Publicar en redes sociales (ver docs/REDES-SOCIALES.md). Cada red se activa al poner sus claves.
    social: socialConfig(env, dataDir),
  };
}

function socialConfig(env, dataDir) {
  const v = env.META_GRAPH_VERSION || 'v23.0';
  // SOCIAL_TEST_BASE: solo para pruebas automáticas (envía todo a un servidor simulado).
  const t = (env.SOCIAL_TEST_BASE || '').replace(/\/$/, '');
  return {
    secret: env.SOCIAL_SECRET || '',
    keyFile: path.join(dataDir, 'social.key'),
    google: {
      clientId: env.GOOGLE_CLIENT_ID || '',
      clientSecret: env.GOOGLE_CLIENT_SECRET || '',
      authUrl: t ? `${t}/google/auth` : 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: t ? `${t}/google/token` : 'https://oauth2.googleapis.com/token',
      apiBase: t ? `${t}/google/api` : 'https://www.googleapis.com/youtube/v3',
      uploadBase: t ? `${t}/google/upload` : 'https://www.googleapis.com/upload/youtube/v3',
    },
    meta: {
      appId: env.META_APP_ID || '',
      appSecret: env.META_APP_SECRET || '',
      version: v,
      dialogUrl: t ? `${t}/meta/dialog` : `https://www.facebook.com/${v}/dialog/oauth`,
      graph: t ? `${t}/meta/graph/${v}` : `https://graph.facebook.com/${v}`,
      graphVideo: t ? `${t}/meta/graph-video/${v}` : `https://graph-video.facebook.com/${v}`,
      rupload: t ? `${t}/meta/rupload` : 'https://rupload.facebook.com',
    },
    tiktok: {
      clientKey: env.TIKTOK_CLIENT_KEY || '',
      clientSecret: env.TIKTOK_CLIENT_SECRET || '',
      authUrl: t ? `${t}/tiktok/auth` : 'https://www.tiktok.com/v2/auth/authorize/',
      apiBase: t ? `${t}/tiktok/api` : 'https://open.tiktokapis.com',
    },
  };
}

// Proveedor de transcripción: OpenAI si hay clave; si no, Groq (API compatible con la de OpenAI).
export function transcriber(cfg) {
  if (cfg.openai.apiKey) return { name: 'OpenAI', apiKey: cfg.openai.apiKey, baseURL: cfg.openai.baseURL, model: cfg.openai.transcribeModel };
  if (cfg.groq.apiKey) return { name: 'Groq', apiKey: cfg.groq.apiKey, baseURL: cfg.groq.baseURL, model: cfg.groq.transcribeModel };
  return null;
}
// Proveedor del modelo de lenguaje: Claude si hay clave; si no, un modelo abierto vía Groq.
export function llm(cfg) {
  if (cfg.anthropic.apiKey) return { name: 'Claude', kind: 'anthropic', model: cfg.anthropic.model };
  if (cfg.groq.apiKey) return { name: 'Groq', kind: 'openai-chat', apiKey: cfg.groq.apiKey, baseURL: cfg.groq.baseURL, model: cfg.groq.chatModel };
  return null;
}

export const aiStatus = (cfg) => ({
  transcription: Boolean(transcriber(cfg)),
  momentsAI: Boolean(llm(cfg)),
  transcriptionProvider: transcriber(cfg)?.name || null,
  aiProvider: llm(cfg)?.name || null,
});

export const paypalReady = (cfg) =>
  Boolean(cfg.paypal.clientId && cfg.paypal.clientSecret && cfg.paypal.planMonthly && cfg.paypal.planYearly);
