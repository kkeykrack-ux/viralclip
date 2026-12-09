// Borra los proyectos caducados del plan gratis (video original y clips) para controlar el almacenamiento.
import fs from 'node:fs';
import { projectExpiry } from './plans.js';
import { projectDir } from './jobs.js';

export function purgeExpired(db, cfg, now = Date.now(), log = console) {
  const rows = db.prepare(`SELECT p.*, u.plan, u.pro_until FROM projects p JOIN users u ON u.id = p.user_id
                           WHERE p.status IN ('ready','error')`).all();
  let n = 0;
  for (const p of rows) {
    const exp = projectExpiry({ plan: p.plan, pro_until: p.pro_until }, p, now);
    if (exp === null || exp > now) continue;
    if (db.prepare("SELECT 1 FROM clips WHERE project_id=? AND status IN ('queued','rendering')").get(p.id)) continue;
    db.prepare('DELETE FROM projects WHERE id=?').run(p.id);
    fs.rmSync(projectDir(cfg, p.user_id, p.id), { recursive: true, force: true });
    n++;
  }
  if (n) log.info(`[retención] ${n} proyecto(s) caducado(s) eliminado(s)`);
  return n;
}
