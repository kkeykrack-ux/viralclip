import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  pro_until INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  original_name TEXT NOT NULL,
  video_path TEXT NOT NULL,
  thumb_path TEXT,
  duration REAL NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL,           -- queued | analyzing | ready | error
  status_detail TEXT,
  detection_method TEXT,          -- ai | audio
  transcript_json TEXT,
  language TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  reason TEXT,
  score INTEGER,
  start_sec REAL NOT NULL,
  end_sec REAL NOT NULL,
  source TEXT NOT NULL,           -- ai | audio | manual
  status TEXT NOT NULL,           -- suggested | queued | rendering | done | error
  status_detail TEXT,
  layout TEXT NOT NULL DEFAULT 'track',
  subtitles INTEGER NOT NULL DEFAULT 1,
  output_path TEXT,
  created_at INTEGER NOT NULL,
  rendered_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_clips_project ON clips(project_id);
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,            -- id de suscripción de PayPal
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_key TEXT NOT NULL,         -- monthly | yearly
  paypal_plan_id TEXT NOT NULL,
  status TEXT NOT NULL,
  next_billing_time INTEGER,
  raw_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month_start INTEGER NOT NULL,
  videos INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month_start)
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS verify_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS social_accounts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,          -- google | meta | tiktok
  name TEXT NOT NULL,
  external_id TEXT,
  data_enc TEXT NOT NULL,          -- tokens cifrados (AES-256-GCM)
  needs_reconnect INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, provider)
);
CREATE TABLE IF NOT EXISTS publications (
  id TEXT PRIMARY KEY,
  clip_id TEXT NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  network TEXT NOT NULL,           -- youtube | facebook | instagram | tiktok
  target_id TEXT,
  target_name TEXT,
  status TEXT NOT NULL,            -- queued | uploading | done | error
  detail TEXT,
  url TEXT,
  external_id TEXT,
  options TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pub_clip ON publications(clip_id);
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at INTEGER NOT NULL
);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

// Migraciones aditivas: añaden columnas nuevas a bases de datos ya existentes.
const COLUMNS = [
  ['users', 'terms_accepted_at', 'INTEGER'],
  ['clips', 'caption_style', "TEXT NOT NULL DEFAULT 'karaoke'"],
  ['clips', 'caption_pos', "TEXT NOT NULL DEFAULT 'bottom'"],
  // Las cuentas que ya existían antes de la verificación de correo se dan por verificadas.
  ['users', 'email_verified_at', 'INTEGER', 'UPDATE users SET email_verified_at = created_at'],
  ['clips', 'post_copy', 'TEXT'],
  // Frase gancho, categoría y desglose de la puntuación de la IA (JSON).
  ['clips', 'ai_meta', 'TEXT'],
  // Ajustes elegidos antes de procesar (duración, tramo, subtítulos, encuadre…), en JSON.
  ['projects', 'settings', 'TEXT'],
  // Enlace de YouTube de donde vino el video (si no se subió un archivo).
  ['projects', 'source_url', 'TEXT'],
  ['projects', 'live_sec', 'INTEGER'],
  ['projects', 'live_mode', 'INTEGER'],
  ['projects', 'live_chunk', 'INTEGER'],
  ['projects', 'live_stop', 'INTEGER'],
  ['clips', 'framing_note', 'TEXT'],
  ['projects', 'live_file', 'TEXT'],
];
function migrate(db) {
  for (const [table, col, type, after] of COLUMNS) {
    const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
    if (!has) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
      if (after) db.exec(after);
    }
  }
}
