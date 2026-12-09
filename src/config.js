// Configuración central. Todo se lee de variables de entorno (ver .env.example).
import fs from 'node:fs';
import path from 'node:path';

// Carga mínima de un archivo .env (sin dependencias). No sobrescribe variables ya definidas.
export function loadDotEnv(file = path.resolve('.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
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
    publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
    dataDir,
    dbFile: path.join(dataDir, 'viralclip.db'),
    storageDir: path.join(dataDir, 'storage'),
    backupDir: path.join(dataDir, 'backups'),
    backupKeep: Math.max(1, Number(env.BACKUP_KEEP || 14)),
    backupIntervalHours: Number(env.BACKUP_INTERVAL_HOURS ?? 24), // 0 = sin copias automáticas
    minFreeDiskMB: Number(env.MIN_FREE_DISK_MB ?? 1024),
    adminEmails: (env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    trustProxy: env.TRUST_PROXY || 'loopback, uniquelocal',
    workerConcurrency: Math.max(1, Number(env.WORKER_CONCURRENCY || 1)),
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
  };
}

export const aiStatus = (cfg) => ({
  transcription: Boolean(cfg.openai.apiKey),
  momentsAI: Boolean(cfg.anthropic.apiKey),
});

export const paypalReady = (cfg) =>
  Boolean(cfg.paypal.clientId && cfg.paypal.clientSecret && cfg.paypal.planMonthly && cfg.paypal.planYearly);
