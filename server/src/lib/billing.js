import { config } from '../config.js';
import { Charge, Merchant, Validation } from '../models.js';
import { stripe } from './stripe.js';

/**
 * Pay-as-you-go with Stripe Billing:
 *   - Checkout (setup mode) saves the card. Nothing is charged at signup.
 *   - Every address check = 1 event on the Stripe Billing Meter ($0.20 each).
 *   - Billing threshold: as soon as unbilled usage reaches $1, Stripe invoices and charges the saved card.
 */
const AVG_FAILED_DELIVERY_CENTS = 1720; // $17.20 average cost of a failed delivery

export function chargeCheck() {
  return { unitCents: config.unitCents, chargedCents: config.unitCents, note: 'Metered in Stripe' };
}

/** Creates (or reuses) the metered subscription with a billing threshold on the saved card. */
export async function startSubscription(m, paymentMethodId) {
  // Pure pay-as-you-go: remove old prepaid/test credits, otherwise they absorb usage before the threshold fires
  try {
    const grants = await stripe.billing.creditGrants.list({ customer: m.stripeCustomerId, limit: 100 });
    for (const g of grants.data) {
      if (g.voided_at || (g.expires_at && g.expires_at * 1000 < Date.now())) continue;
      await stripe.billing.creditGrants.voidGrant(g.id).catch(() => stripe.billing.creditGrants.expire(g.id).catch(() => {}));
    }
  } catch (e) {
    console.error('[credit grants]', e.message);
  }
  await stripe.customers.update(m.stripeCustomerId, { invoice_settings: { default_payment_method: paymentMethodId } });

  // One live subscription per customer (meter events bill every subscription that has the meter's price)
  const subs = await stripe.subscriptions.list({ customer: m.stripeCustomerId, status: 'all', limit: 20 });
  let sub = subs.data.find((s) => s.id === m.subscriptionId && s.status === 'active' && !s.trial_end);
  for (const s of subs.data) {
    if (s.id !== sub?.id && !['canceled', 'incomplete_expired'].includes(s.status)) await stripe.subscriptions.cancel(s.id);
  }
  if (sub) {
    sub = await stripe.subscriptions.update(sub.id, {
      default_payment_method: paymentMethodId,
      billing_thresholds: { amount_gte: config.thresholdCents, reset_billing_cycle_anchor: false },
    });
  } else {
    sub = await stripe.subscriptions.create({
      customer: m.stripeCustomerId,
      items: [{ price: config.stripePriceId }],
      default_payment_method: paymentMethodId,
      billing_thresholds: { amount_gte: config.thresholdCents, reset_billing_cycle_anchor: false },
      metadata: { merchantId: String(m._id) },
    });
  }
  const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
  await ensureCustomerAddress(m, pm);
  m.subscriptionId = sub.id;
  m.paymentMethodId = paymentMethodId;
  m.cardBrand = pm.card?.brand;
  m.cardLast4 = pm.card?.last4;
  m.status = sub.status === 'active' ? 'active' : 'pending';
  await m.save();
  return sub;
}

/** Indian Stripe accounts need a customer name + address on export (USD) invoices. Copy it from the card if missing. */
export async function ensureCustomerAddress(m, pm, fallback) {
  const c = await stripe.customers.retrieve(m.stripeCustomerId);
  if (c.address?.line1 && c.name) return;
  const bd = pm?.billing_details || {};
  const address = bd.address?.line1 ? bd.address : fallback?.address;
  if (!address?.line1) return;
  await stripe.customers.update(m.stripeCustomerId, {
    name: c.name || bd.name || fallback?.name || m.company || m.email,
    address: { line1: address.line1, line2: address.line2 || undefined, city: address.city || undefined, state: address.state || undefined, postal_code: address.postal_code || undefined, country: address.country },
  });
}

/** Mirrors a Stripe invoice into our Charge collection (from webhooks or a sync). */
export async function saveInvoice(inv) {
  if (!inv?.customer || !inv.amount_due) return null;
  const m = await Merchant.findOne({ stripeCustomerId: inv.customer }).lean();
  if (!m) return null;
  const status = inv.status === 'paid' ? 'paid' : inv.attempted && inv.status === 'open' ? 'payment_failed' : inv.status;
  return Charge.findOneAndUpdate(
    { invoiceId: inv.id },
    {
      merchantId: m._id,
      number: inv.number,
      amountCents: inv.amount_paid || inv.amount_due,
      currency: inv.currency,
      status,
      reason: inv.billing_reason,
      hostedUrl: inv.hosted_invoice_url,
      at: new Date((inv.status_transitions?.paid_at || inv.created) * 1000),
    },
    { upsert: true, new: true }
  );
}

/**
 * Stripe creates threshold invoices as drafts and would wait ~1 hour before charging.
 * We finalize and charge them immediately, so the card is charged the moment $1 of usage is reached.
 */
const AUTO_REASONS = ['subscription_threshold', 'subscription_update'];
export async function collectThresholdInvoice(inv) {
  if (!stripe || !AUTO_REASONS.includes(inv?.billing_reason) || !inv.amount_due) return inv;
  try {
    if (inv.status === 'draft') inv = await stripe.invoices.finalizeInvoice(inv.id, { auto_advance: true });
    if (inv.status === 'open') inv = await stripe.invoices.pay(inv.id, { off_session: true });
  } catch (e) {
    console.error('[threshold invoice]', inv.id, e.message);
    inv = await stripe.invoices.retrieve(inv.id).catch(() => inv);
  }
  return inv;
}

/** Pulls the merchant's latest invoices straight from Stripe (source of truth). */
export async function syncInvoices(m) {
  if (!stripe || !m.stripeCustomerId) return;
  const list = await stripe.invoices.list({ customer: m.stripeCustomerId, limit: 10 });
  await Promise.all(list.data.map(async (inv) => saveInvoice(await collectThresholdInvoice(inv))));
}

/** Unbilled usage according to Stripe (what the next invoice would charge right now). */
async function stripeUnbilled(m) {
  if (!stripe || !m.subscriptionId) return null;
  try {
    const inv = await stripe.invoices.createPreview({ customer: m.stripeCustomerId, subscription: m.subscriptionId });
    return inv.amount_due;
  } catch {
    return null;
  }
}

/**
 * Safety net: Stripe evaluates billing thresholds on its own schedule (we measured ~4 min to 10+ min).
 * If Stripe's own unbilled amount has stayed >= the threshold for 60s with no invoice, bill it now
 * (reset the billing cycle anchor -> Stripe invoices the metered usage immediately; we then charge it).
 */
const overSince = new Map();
async function enforceThreshold(m, unbilledCents) {
  const key = String(m._id);
  if (!stripe || !m.subscriptionId || unbilledCents == null || unbilledCents < config.thresholdCents) return overSince.delete(key);
  if (!overSince.has(key)) return overSince.set(key, Date.now());
  if (Date.now() - overSince.get(key) < 60000) return;
  overSince.set(key, Date.now() + 120000); // don't fire again for a while
  try {
    await stripe.subscriptions.update(m.subscriptionId, { billing_cycle_anchor: 'now', proration_behavior: 'none' });
    syncCache.delete(key);
    await syncInvoices(m);
  } catch (e) {
    console.error('[threshold safety net]', e.message);
  }
}

/** Live API-call ledger for a merchant: Stripe billing state, totals and the latest calls. */
export async function buildLedger(m, limit = 30) {
  const lastSync = syncCache.get(String(m._id)) || 0;
  if (Date.now() - lastSync > 8000) {
    syncCache.set(String(m._id), Date.now());
    await syncInvoices(m).catch(() => {});
  }
  const [rows, agg, charges, stripeUnbilledCents] = await Promise.all([
    Validation.find({ merchantId: m._id }).sort({ createdAt: -1 }).limit(limit).lean(),
    Validation.aggregate([
      { $match: { merchantId: m._id } },
      {
        $group: {
          _id: null,
          checks: { $sum: 1 },
          meteredCents: { $sum: { $ifNull: ['$chargedCents', 0] } },
          risky: { $sum: { $cond: [{ $in: ['$level', ['check', 'risky']] }, 1, 0] } },
          orders: { $sum: { $cond: [{ $ifNull: ['$order.id', false] }, 1, 0] } },
        },
      },
    ]),
    Charge.find({ merchantId: m._id }).sort({ at: -1 }).limit(10).lean(),
    stripeUnbilled(m),
  ]);
  enforceThreshold(m, stripeUnbilledCents).catch(() => {});
  const t = agg[0] || { checks: 0, meteredCents: 0, risky: 0, orders: 0 };
  delete t._id;
  const paidCents = charges.filter((c) => c.status === 'paid').reduce((s, c) => s + c.amountCents, 0);
  return {
    store: m.company,
    status: m.status,
    card: m.cardLast4 ? { brand: m.cardBrand, last4: m.cardLast4 } : null,
    unitCents: config.unitCents,
    thresholdCents: config.thresholdCents,
    unbilledCents: stripeUnbilledCents ?? Math.max(0, t.meteredCents - paidCents), // Stripe's number when available
    unbilledSource: stripeUnbilledCents == null ? 'local' : 'stripe',
    paidCents,
    charges: charges.map((c) => ({ id: c.invoiceId, number: c.number, amountCents: c.amountCents, status: c.status, reason: c.reason, url: c.hostedUrl, at: c.at })),
    totals: { ...t, savedCents: t.risky * AVG_FAILED_DELIVERY_CENTS },
    rows: rows.map((v) => ({
      id: v._id, at: v.createdAt, customer: v.customerName, typed: v.input, suggested: v.suggested,
      formatted: v.formattedAddress, score: v.score, level: v.level || (v.score >= 85 ? 'good' : v.score >= 60 ? 'check' : 'risky'),
      issues: v.issues || [], chargedCents: v.chargedCents || 0, note: v.billingNote || 'Metered in Stripe',
      source: v.source || 'api', outcome: v.outcome, order: v.order?.id ? v.order : null,
    })),
  };
}
const syncCache = new Map();
