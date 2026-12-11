// Creates (idempotently) the Billing Meter, metered Price and Webhook endpoint in Stripe TEST mode,
// then writes STRIPE_PRICE_ID and STRIPE_WEBHOOK_SECRET into server/.env automatically.
// Usage: npm run setup:stripe
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Stripe from 'stripe';

const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../.env');
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const EVENT = process.env.STRIPE_METER_EVENT || 'address_validation';
const WEB_URL = process.env.WEB_URL;

function setEnv(key, value) {
  let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const line = `${key}=${value}`;
  env = new RegExp(`^${key}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${key}=.*$`, 'm'), line) : env + `\n${line}\n`;
  fs.writeFileSync(envPath, env);
}

// 1. Meter
const meters = await stripe.billing.meters.list({ limit: 100 });
const meter =
  meters.data.find((m) => m.event_name === EVENT && m.status === 'active') ||
  (await stripe.billing.meters.create({
    display_name: 'Address validations',
    event_name: EVENT,
    default_aggregation: { formula: 'sum' },
    customer_mapping: { type: 'by_id', event_payload_key: 'stripe_customer_id' },
    value_settings: { event_payload_key: 'value' },
  }));

// 2. Price ($0.03 / validation)
let priceId = process.env.STRIPE_PRICE_ID;
if (!priceId?.startsWith('price_') || priceId === 'price_xxx') {
  const price = await stripe.prices.create({
    currency: 'usd',
    unit_amount_decimal: '3',
    recurring: { interval: 'month', usage_type: 'metered', meter: meter.id },
    product_data: { name: 'AddressFix — Address Validation API' },
  });
  priceId = price.id;
  setEnv('STRIPE_PRICE_ID', priceId);
}

// 3. Webhook endpoint
if (WEB_URL && !WEB_URL.includes('localhost')) {
  const url = `${WEB_URL}/api/webhooks/stripe`;
  const existing = (await stripe.webhookEndpoints.list({ limit: 100 })).data.filter((w) => w.url === url);
  for (const w of existing) await stripe.webhookEndpoints.del(w.id); // secret is only shown on create
  const wh = await stripe.webhookEndpoints.create({
    url,
    enabled_events: ['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted'],
    description: 'AddressFix',
  });
  setEnv('STRIPE_WEBHOOK_SECRET', wh.secret);
  console.log(`Webhook: ${url}`);
}

console.log(`Meter: ${meter.id}\nPrice: ${priceId}\n.env updated.`);
