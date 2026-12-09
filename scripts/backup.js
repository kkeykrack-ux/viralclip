#!/usr/bin/env node
// Copia de seguridad manual de la base de datos: npm run backup
// (el servidor también hace una automática cada BACKUP_INTERVAL_HOURS horas).
import { loadDotEnv, getConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { backupDb } from '../src/backup.js';

loadDotEnv();
const cfg = getConfig();
const db = openDb(cfg.dbFile);
try {
  const file = await backupDb(db, cfg.backupDir, cfg.backupKeep);
  console.log(`Copia creada: ${file}`);
  console.log('Recuerda copiar también la carpeta data/storage (videos) y guardar las copias fuera del servidor.');
} finally {
  db.close();
}
