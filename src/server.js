import fs from 'node:fs';
import path from 'node:path';
import { loadDotEnv, getConfig, aiStatus, paypalReady } from './config.js';
import { openDb } from './db.js';
import { JobQueue } from './jobs.js';
import { PayPal } from './paypal.js';
import { createApp } from './app.js';
import { Social, providerReady } from './social.js';
import { run } from './media.js';
import { createMailer } from './mailer.js';
import { purgeExpired } from './retention.js';
import { backupDb } from './backup.js';

loadDotEnv();
const cfg = getConfig();

try {
  await run('ffmpeg', ['-version'], { timeoutMs: 10e3 });
  await run('ffprobe', ['-version'], { timeoutMs: 10e3 });
} catch {
  console.error('ffmpeg/ffprobe no están instalados o no están en el PATH. Instálalos antes de iniciar.');
  process.exit(1);
}

// Limpia subidas interrumpidas (archivos temporales de más de 1 día).
const tmpDir = path.join(cfg.storageDir, 'tmp');
if (fs.existsSync(tmpDir)) {
  for (const f of fs.readdirSync(tmpDir)) {
    const p = path.join(tmpDir, f);
    if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { force: true });
  }
}

const db = openDb(cfg.dbFile);
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
const queue = new JobQueue(db, cfg);
const paypal = new PayPal(cfg);
const mailer = createMailer(cfg);
const social = new Social(db, cfg);
const app = createApp({ cfg, db, queue, paypal, mailer, social });
queue.resume();
social.resume();
const purge = () => { try { purgeExpired(db, cfg); } catch (e) { console.error('[retención]', e); } };
purge();
setInterval(purge, 6 * 3600e3).unref();
if (cfg.backupIntervalHours > 0) {
  const backup = () => backupDb(db, cfg.backupDir, cfg.backupKeep)
    .then((f) => console.log(`[copia] ${f}`), (e) => console.error('[copia] falló:', e.message));
  setTimeout(backup, 60e3).unref();
  setInterval(backup, cfg.backupIntervalHours * 3600e3).unref();
}

const server = app.listen(cfg.port, () => {
  const ai = aiStatus(cfg);
  console.log(`VIRALCLIP AI escuchando en ${cfg.publicUrl} (puerto ${cfg.port})`);
  console.log(`  Transcripción/subtítulos: ${ai.transcription ? `activo (${ai.transcriptionProvider})` : 'NO configurado'}`);
  console.log(`  IA para momentos y textos: ${ai.momentsAI ? `activo (${ai.aiProvider})` : 'NO configurado → análisis de audio'}`);
  console.log(`  Correo (verificación y recuperar contraseña): ${mailer ? 'activo' : 'NO configurado → cuentas sin verificar correo'}`);
  const nets = [['google', 'YouTube'], ['meta', 'Facebook e Instagram'], ['tiktok', 'TikTok']].filter(([p]) => providerReady(cfg, p)).map(([, n]) => n);
  console.log(`  Publicar en redes: ${nets.length ? nets.join(', ') : 'NO configurado (ver docs/REDES-SOCIALES.md)'}`);
  console.log(`  Pagos PayPal (${cfg.paypal.env}): ${paypalReady(cfg) ? 'activo' : 'NO configurado'}`);
});
server.requestTimeout = 0; // subidas grandes desde conexiones lentas

// Apagado ordenado: deja de aceptar conexiones, espera a los renders en curso (máx. 25 s)
// y cierra la base de datos. Lo que quede en cola se retoma al volver a arrancar.
let stopping = false;
const stop = async (signal) => {
  if (stopping) return;
  stopping = true;
  console.log(`[${signal}] apagando: esperando trabajos en curso…`);
  server.close();
  server.closeIdleConnections?.();
  await Promise.race([social.stop(), new Promise((r) => setTimeout(r, 5e3))]);
  const finished = await queue.stop(Number(process.env.SHUTDOWN_TIMEOUT_MS || 25e3));
  if (!finished) console.log('Tiempo agotado: los trabajos pendientes se retomarán al reiniciar.');
  try { db.close(); } catch { /* ya cerrada */ }
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
