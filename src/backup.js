// Copias de seguridad en caliente de la base de datos SQLite (API de backup de SQLite: consistente
// aunque la app esté escribiendo). Conserva las últimas N copias.
import fs from 'node:fs';
import path from 'node:path';

export async function backupDb(db, dir, keep = 14, now = new Date()) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `viralclip-${stamp}.db`);
  await db.backup(file);
  const old = fs.readdirSync(dir).filter((f) => /^viralclip-.*\.db$/.test(f)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}

// Espacio libre (MB) del disco donde se guardan los videos.
export function freeDiskMB(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const s = fs.statfsSync(dir);
  return Math.floor((s.bavail * s.bsize) / 1048576);
}
