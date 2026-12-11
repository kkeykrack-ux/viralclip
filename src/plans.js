// Planes y límites. Lo que cambia entre planes se aplica de verdad en el servidor.
export const PLANS = {
  free: {
    key: 'free', name: 'Gratis', price: 0,
    videosPerMonth: 3, maxDurationSec: 10 * 60, maxUploadBytes: 300 * 1024 * 1024,
    maxClipsPerProject: 3, resolution: 720, watermark: true, retentionDays: 30, aiCopyPerDay: 5,
  },
  pro: {
    key: 'pro', name: 'Pro',
    videosPerMonth: 60, maxDurationSec: 120 * 60, maxUploadBytes: 4 * 1024 * 1024 * 1024,
    maxClipsPerProject: 20, resolution: 1080, watermark: false, retentionDays: null, aiCopyPerDay: 100,
  },
};

export const BILLING = {
  monthly: { key: 'monthly', label: 'Pro mensual', price: '9.99', interval: 'MONTH' },
  yearly: { key: 'yearly', label: 'Pro anual', price: '79.99', interval: 'YEAR' },
};

// Los dueños de la plataforma (ADMIN_EMAILS) usan siempre Pro, sin pagar.
const owners = new Set();
export function setOwnerEmails(emails = []) {
  owners.clear();
  for (const e of emails) owners.add(String(e).trim().toLowerCase());
}

export function userPlan(user, now = Date.now()) {
  if (user?.email && owners.has(String(user.email).toLowerCase())) return PLANS.pro;
  if (user.plan === 'pro' && user.pro_until && user.pro_until > now) return PLANS.pro;
  return PLANS.free;
}

export function monthStart(now = new Date()) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
}

// Días de gracia tras terminar Pro antes de aplicar la caducidad del plan gratis.
export const PRO_GRACE_DAYS = 30;

// Fecha en que se borrará un proyecto (null = se conserva).
export function projectExpiry(user, project, now = Date.now()) {
  if (userPlan(user, now).retentionDays === null) return null;
  const base = project.created_at + PLANS.free.retentionDays * 864e5;
  const afterPro = user.pro_until ? user.pro_until + PRO_GRACE_DAYS * 864e5 : 0;
  return Math.max(base, afterPro);
}
