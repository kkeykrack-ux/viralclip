// Integración con PayPal Subscriptions (API REST v1). Toda verificación se hace en el servidor
// consultando a PayPal: nunca se confía en lo que diga el navegador.
export class PayPal {
  constructor(cfg) { this.cfg = cfg.paypal; this.token = null; this.tokenExp = 0; }

  async accessToken() {
    if (this.token && Date.now() < this.tokenExp - 60e3) return this.token;
    const basic = Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString('base64');
    const r = await fetch(`${this.cfg.apiBase}/v1/oauth2/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    });
    if (!r.ok) throw new Error(`PayPal: no se pudo autenticar (HTTP ${r.status}).`);
    const j = await r.json();
    this.token = j.access_token;
    this.tokenExp = Date.now() + j.expires_in * 1000;
    return this.token;
  }

  async api(method, url, body, extraHeaders = {}) {
    const r = await fetch(`${this.cfg.apiBase}${url}`, {
      method,
      headers: { Authorization: `Bearer ${await this.accessToken()}`, 'Content-Type': 'application/json', ...extraHeaders },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    const data = text ? JSON.parse(text) : null;
    if (!r.ok) {
      const err = new Error(`PayPal ${method} ${url} → HTTP ${r.status}: ${data?.message || data?.name || text.slice(0, 200)}`);
      err.status = r.status;
      throw err;
    }
    return data;
  }

  planKeyFor(planId) {
    if (planId && planId === this.cfg.planMonthly) return 'monthly';
    if (planId && planId === this.cfg.planYearly) return 'yearly';
    return null;
  }

  createSubscription({ planKey, userId, returnUrl, cancelUrl }) {
    const plan_id = planKey === 'yearly' ? this.cfg.planYearly : this.cfg.planMonthly;
    return this.api('POST', '/v1/billing/subscriptions', {
      plan_id,
      custom_id: userId,
      application_context: {
        brand_name: 'VIRALCLIP AI', locale: 'es-ES', user_action: 'SUBSCRIBE_NOW',
        shipping_preference: 'NO_SHIPPING', return_url: returnUrl, cancel_url: cancelUrl,
      },
    }, { Prefer: 'return=representation' });
  }

  getSubscription(id) {
    if (!/^I-[A-Z0-9]{6,40}$/.test(id)) throw Object.assign(new Error('Identificador de suscripción no válido.'), { status: 400 });
    return this.api('GET', `/v1/billing/subscriptions/${id}`).catch((e) => {
      if (e.status === 404) throw Object.assign(new Error('Suscripción no encontrada en PayPal.'), { status: 404 });
      throw e;
    });
  }

  cancelSubscription(id, reason = 'Cancelada por el usuario') {
    return this.api('POST', `/v1/billing/subscriptions/${id}/cancel`, { reason });
  }

  // Verificación oficial de la firma del webhook.
  async verifyWebhook(headers, event) {
    if (!this.cfg.webhookId) return false;
    const h = (k) => headers[k] || headers[k.toLowerCase()];
    const res = await this.api('POST', '/v1/notifications/verify-webhook-signature', {
      auth_algo: h('paypal-auth-algo'),
      cert_url: h('paypal-cert-url'),
      transmission_id: h('paypal-transmission-id'),
      transmission_sig: h('paypal-transmission-sig'),
      transmission_time: h('paypal-transmission-time'),
      webhook_id: this.cfg.webhookId,
      webhook_event: event,
    });
    return res?.verification_status === 'SUCCESS';
  }
}

const DAY = 864e5;

// Aplica el estado REAL de una suscripción (obtenido de PayPal) al usuario.
// Devuelve { ok, reason }.
export function applySubscription(db, paypal, sub, expectedUserId = null) {
  const planKey = paypal.planKeyFor(sub.plan_id);
  if (!planKey) return { ok: false, reason: 'La suscripción no corresponde a un plan de VIRALCLIP AI.' };
  const userId = sub.custom_id;
  if (!userId || (expectedUserId && userId !== expectedUserId)) return { ok: false, reason: 'La suscripción pertenece a otra cuenta.' };
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!user) return { ok: false, reason: 'Usuario no encontrado.' };

  const now = Date.now();
  const next = sub.billing_info?.next_billing_time ? Date.parse(sub.billing_info.next_billing_time) : null;
  const lastPay = sub.billing_info?.last_payment?.time ? Date.parse(sub.billing_info.last_payment.time) : null;
  db.prepare(`INSERT INTO subscriptions (id, user_id, plan_key, paypal_plan_id, status, next_billing_time, raw_json, created_at, updated_at)
              VALUES (?,?,?,?,?,?,?,?,?)
              ON CONFLICT(id) DO UPDATE SET status=excluded.status, next_billing_time=excluded.next_billing_time,
                raw_json=excluded.raw_json, updated_at=excluded.updated_at`)
    .run(sub.id, userId, planKey, sub.plan_id, sub.status, next, JSON.stringify(sub), now, now);

  if (sub.status === 'ACTIVE') {
    // Acceso Pro hasta el próximo cobro + 3 días de gracia por reintentos de pago.
    const periodEnd = next || (lastPay ? lastPay + (planKey === 'yearly' ? 366 : 31) * DAY : now + DAY);
    const until = Math.max(user.pro_until || 0, periodEnd + 3 * DAY);
    db.prepare("UPDATE users SET plan='pro', pro_until=? WHERE id=?").run(until, userId);
    return { ok: true, active: true, planKey, until };
  }
  if (sub.status === 'CANCELLED' || sub.status === 'EXPIRED') {
    // Se respeta el periodo ya pagado: pro_until no se amplía, simplemente vence.
    return { ok: true, active: false };
  }
  if (sub.status === 'SUSPENDED') {
    db.prepare('UPDATE users SET pro_until=? WHERE id=? AND pro_until > ?').run(now, userId, now);
    return { ok: true, active: false };
  }
  return { ok: false, reason: `La suscripción aún no está activa (estado: ${sub.status}).` };
}
