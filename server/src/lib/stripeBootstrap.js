// Runs on server start: makes sure the Stripe Meter, metered Price and Webhook endpoint exist.
// Zero manual Stripe setup — only STRIPE_SECRET_KEY is needed.
import { config } from '../config.js';
import { stripe } from './stripe.js';
import { Setting } from '../models.js';

const LOOKUP_KEY = `addressfix_check_${config.unitCents}c`;
const EVENTS = ['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted',
  'invoice.created', 'invoice.finalized', 'invoice.paid', 'invoice.payment_failed', 'invoice.payment_succeeded'];

export async function bootstrapStripe() {
  if (!stripe) return;

  // 1. Meter
  const meters = await stripe.billing.meters.list({ limit: 100 });
  const meter =
    meters.data.find((m) => m.event_name === config.meterEvent && m.status === 'active') ||
    (await stripe.billing.meters.create({
      display_name: 'Address validations',
      event_name: config.meterEvent,
      default_aggregation: { formula: 'sum' },
      customer_mapping: { type: 'by_id', event_payload_key: 'stripe_customer_id' },
      value_settings: { event_payload_key: 'value' },
    }));

  // 2. Price ($0.20 per address check, metered)
  if (!config.stripePriceId?.startsWith('price_') || config.stripePriceId === 'price_xxx') {
    const found = await stripe.prices.list({ lookup_keys: [LOOKUP_KEY], limit: 1 });
    const price =
      found.data[0] ||
      (await stripe.prices.create({
        currency: 'usd',
        unit_amount_decimal: String(config.unitCents),
        lookup_key: LOOKUP_KEY,
        recurring: { interval: 'month', usage_type: 'metered', meter: meter.id },
        product_data: { name: 'AddressFix — Address Validation API' },
      }));
    config.stripePriceId = price.id;
  }

  // 3. Webhook (secret stored in Mongo, since it's only shown once on create)
  const publicUrl = process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL;
  if (!config.stripeWebhookSecret?.startsWith('whsec_') && publicUrl && !publicUrl.includes('localhost')) {
    const url = `${publicUrl.replace(/\/$/, '')}/webhooks/stripe`;
    const saved = await Setting.findOne({ key: 'stripeWebhook' }).lean();
    const existingSame = saved?.value?.url === url && (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((w) => w.url === url);
    if (existingSame) {
      config.stripeWebhookSecret = saved.value.secret;
      if (EVENTS.some((e) => !existingSame.enabled_events.includes(e)))
        await stripe.webhookEndpoints.update(existingSame.id, { enabled_events: EVENTS }); // add invoice events
    } else {
      const existing = (await stripe.webhookEndpoints.list({ limit: 100 })).data.filter((w) => w.url === url);
      for (const w of existing) await stripe.webhookEndpoints.del(w.id);
      const wh = await stripe.webhookEndpoints.create({ url, enabled_events: EVENTS, description: 'AddressFix' });
      await Setting.updateOne({ key: 'stripeWebhook' }, { value: { url, secret: wh.secret } }, { upsert: true });
      config.stripeWebhookSecret = wh.secret;
    }
  }

  // 4. One-time migration: the old free-trial model is gone -> trial accounts must add a card (setup mode)
  const { Merchant } = await import('../models.js');
  await Merchant.updateMany({ status: { $in: ['trialing', 'blocked'] }, isDemo: { $ne: true } }, { $set: { status: 'pending' } });

  console.log(`[stripe] meter ${meter.id} | price ${config.stripePriceId} | webhook ${config.stripeWebhookSecret ? 'ready' : 'off'}`);
}
