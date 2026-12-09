// Crea en tu cuenta de PayPal el producto, los dos planes (US$9.99/mes y US$79.99/año)
// y, si PUBLIC_URL es HTTPS, el webhook. Imprime las variables que debes copiar al .env.
// Uso: npm run paypal:setup   (con PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET y PAYPAL_ENV en el .env)
import { loadDotEnv, getConfig } from '../src/config.js';
import { PayPal } from '../src/paypal.js';
import { BILLING } from '../src/plans.js';
import { fileURLToPath } from 'node:url';

export const WEBHOOK_EVENTS = [
  'BILLING.SUBSCRIPTION.ACTIVATED', 'BILLING.SUBSCRIPTION.UPDATED', 'BILLING.SUBSCRIPTION.CANCELLED',
  'BILLING.SUBSCRIPTION.SUSPENDED', 'BILLING.SUBSCRIPTION.EXPIRED', 'BILLING.SUBSCRIPTION.PAYMENT.FAILED',
  'PAYMENT.SALE.COMPLETED',
];

export async function setupPayPal(cfg) {
  const pp = new PayPal(cfg);
  const product = await pp.api('POST', '/v1/catalogs/products', {
    name: 'VIRALCLIP AI Pro', description: 'Suscripción Pro de VIRALCLIP AI', type: 'SERVICE', category: 'SOFTWARE',
  });
  const plan = (b) => pp.api('POST', '/v1/billing/plans', {
    product_id: product.id,
    name: `VIRALCLIP AI ${b.label}`,
    status: 'ACTIVE',
    billing_cycles: [{
      frequency: { interval_unit: b.interval, interval_count: 1 },
      tenure_type: 'REGULAR', sequence: 1, total_cycles: 0,
      pricing_scheme: { fixed_price: { value: b.price, currency_code: 'USD' } },
    }],
    payment_preferences: { auto_bill_outstanding: true, setup_fee_failure_action: 'CANCEL', payment_failure_threshold: 2 },
  }, { Prefer: 'return=representation' });
  const monthly = await plan(BILLING.monthly);
  const yearly = await plan(BILLING.yearly);
  let webhook = null;
  if (cfg.publicUrl.startsWith('https://')) {
    webhook = await pp.api('POST', '/v1/notifications/webhooks', {
      url: `${cfg.publicUrl}/api/paypal/webhook`,
      event_types: WEBHOOK_EVENTS.map((name) => ({ name })),
    });
  }
  return { productId: product.id, monthly: monthly.id, yearly: yearly.id, webhookId: webhook?.id || null };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  loadDotEnv();
  const cfg = getConfig();
  if (!cfg.paypal.clientId || !cfg.paypal.clientSecret) {
    console.error('Define PAYPAL_CLIENT_ID y PAYPAL_CLIENT_SECRET en .env primero.');
    process.exit(1);
  }
  console.log(`Creando producto y planes en PayPal (${cfg.paypal.env})…`);
  try {
    const r = await setupPayPal(cfg);
    console.log('\nListo. Copia estas líneas a tu .env y reinicia el servidor:\n');
    console.log(`PAYPAL_PLAN_MONTHLY=${r.monthly}`);
    console.log(`PAYPAL_PLAN_YEARLY=${r.yearly}`);
    if (r.webhookId) console.log(`PAYPAL_WEBHOOK_ID=${r.webhookId}`);
    else console.log(`\n# Webhook no creado: PUBLIC_URL (${cfg.publicUrl}) no es HTTPS. Cuando publiques el sitio con HTTPS,\n# vuelve a ejecutar este script o crea el webhook en developer.paypal.com apuntando a /api/paypal/webhook.`);
  } catch (e) {
    console.error('Error:', e.message);
    process.exit(1);
  }
}
