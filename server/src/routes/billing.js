import { Router } from 'express';
import express from 'express';
import { config } from '../config.js';
import { Merchant } from '../models.js';
import { stripe } from '../lib/stripe.js';
import { requireUser } from '../middleware.js';
import { collectThresholdInvoice, saveInvoice, startSubscription } from '../lib/billing.js';

const r = Router();

async function ensureCustomer(m) {
  if (m.stripeCustomerId) return m.stripeCustomerId;
  const c = await stripe.customers.create({ email: m.email, name: m.company, metadata: { merchantId: String(m._id) } });
  m.stripeCustomerId = c.id;
  await m.save();
  return c.id;
}

/* ---------- Stripe Checkout in SETUP mode: save the card, charge nothing ---------- */
r.post('/billing/setup', express.json(), requireUser, async (req, res) => {
  if (!stripe) return res.status(400).json({ error: 'Stripe not configured' });
  const m = req.merchant;
  const session = await stripe.checkout.sessions.create({
    mode: 'setup',
    customer: await ensureCustomer(m),
    payment_method_types: ['card'],
    currency: 'usd',
    billing_address_collection: 'required', // Indian Stripe accounts: export invoices need customer name + address
    customer_update: { address: 'auto', name: 'auto' },
    metadata: { merchantId: String(m._id) },
    setup_intent_data: { metadata: { merchantId: String(m._id) }, description: 'AddressFix pay-as-you-go: $0.20 per address check, charged every $1' },
    success_url: `${config.webUrl}/dashboard?setup={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.webUrl}/dashboard?setup_cancelled=1`,
  });
  res.json({ url: session.url });
});

/* ---------- Called by the dashboard after Checkout (works even before the webhook arrives) ---------- */
r.post('/billing/confirm', express.json(), requireUser, async (req, res) => {
  if (!stripe) return res.json({ ok: true });
  const session = await stripe.checkout.sessions.retrieve(req.body.sessionId);
  if (session.metadata?.merchantId !== String(req.merchant._id)) return res.status(403).json({ error: 'Forbidden' });
  res.json(await finalizeSetup(session));
});

/* ---------- Stripe webhook ---------- */
r.post('/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], config.stripeWebhookSecret);
  } catch (e) {
    return res.status(400).send(`Webhook Error: ${e.message}`);
  }
  try {
    const obj = event.data.object;
    if (event.type === 'checkout.session.completed' && obj.mode === 'setup') await finalizeSetup(obj);
    if (event.type === 'invoice.created') await saveInvoice(await collectThresholdInvoice(obj)); // charge the card right away
    else if (event.type.startsWith('invoice.')) await saveInvoice(obj); // auto-charges show up live in the Dashboard
    if (['customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type)) {
      await Merchant.updateOne({ subscriptionId: obj.id }, { status: mapStatus(obj.status) });
    }
  } catch (e) {
    console.error('[webhook]', e);
  }
  res.json({ received: true });
});

export async function finalizeSetup(session) {
  const m = await Merchant.findById(session.metadata?.merchantId);
  if (!m || session.status !== 'complete') return { ok: false };
  const si = await stripe.setupIntents.retrieve(session.setup_intent);
  if (si.status !== 'succeeded' || !si.payment_method) return { ok: false, error: 'Card was not saved' };
  if (m.paymentMethodId === si.payment_method && m.status === 'active') return { ok: true, status: m.status };
  const sub = await startSubscription(m, si.payment_method);
  return { ok: true, status: m.status, subscription: sub.id, card: { brand: m.cardBrand, last4: m.cardLast4 } };
}

const mapStatus = (s) => ({ active: 'active', past_due: 'past_due', unpaid: 'past_due', canceled: 'canceled', incomplete_expired: 'canceled' })[s] || 'pending';

export default r;
