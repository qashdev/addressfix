import { Router } from 'express';
import express from 'express';
import { config } from '../config.js';
import { Merchant } from '../models.js';
import { stripe } from '../lib/stripe.js';
import { requireUser } from '../middleware.js';

const r = Router();

/* ---------- Create Stripe Checkout (subscription, metered, optional 30-day trial) ---------- */
r.post('/billing/checkout', express.json(), requireUser, async (req, res) => {
  if (!stripe) return res.status(400).json({ error: 'Stripe not configured' });
  const m = req.merchant;
  if (m.status === 'blocked') return res.status(403).json({ error: 'Account blocked' });

  if (!m.stripeCustomerId) {
    const c = await stripe.customers.create({ email: m.email, name: m.company, metadata: { merchantId: String(m._id) } });
    m.stripeCustomerId = c.id;
    await m.save();
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: m.stripeCustomerId,
    line_items: [{ price: config.stripePriceId }],
    payment_method_collection: 'always', // card required even for the free trial
    subscription_data: {
      ...(m.trialEligible && {
        trial_period_days: config.trialDays,
        trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
      }),
      metadata: { merchantId: String(m._id) },
    },
    metadata: { merchantId: String(m._id) },
    success_url: `${config.webUrl}/dashboard?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.webUrl}/signup?canceled=1`,
  });
  res.json({ url: session.url });
});

/* ---------- Called by the success page (works locally even without webhooks) ---------- */
r.post('/billing/confirm', express.json(), requireUser, async (req, res) => {
  if (!stripe) return res.json({ ok: true });
  const session = await stripe.checkout.sessions.retrieve(req.body.sessionId);
  if (session.metadata?.merchantId !== String(req.merchant._id)) return res.status(403).json({ error: 'Forbidden' });
  const result = await finalizeCheckout(session);
  res.json(result);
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
    if (event.type === 'checkout.session.completed') await finalizeCheckout(obj);
    if (['customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type)) {
      await Merchant.updateOne(
        { subscriptionId: obj.id },
        { status: mapStatus(obj.status), trialEnd: obj.trial_end ? new Date(obj.trial_end * 1000) : null }
      );
    }
  } catch (e) {
    console.error('[webhook]', e);
  }
  res.json({ received: true });
});

/**
 * TrialShield step 2: card fingerprint.
 * Same physical card => same fingerprint, even across new emails/accounts.
 * If the card already got a trial, end this trial immediately (billing starts now).
 */
export async function finalizeCheckout(session) {
  const m = await Merchant.findById(session.metadata?.merchantId);
  if (!m || !session.subscription) return { ok: false };

  const sub = await stripe.subscriptions.retrieve(session.subscription, { expand: ['default_payment_method'] });
  const fp = sub.default_payment_method?.card?.fingerprint;

  m.subscriptionId = sub.id;
  m.cardFingerprint = fp || m.cardFingerprint;
  let trialRevoked = false;

  if (fp && sub.status === 'trialing') {
    const reused = await Merchant.exists({ _id: { $ne: m._id }, cardFingerprint: fp, hadTrial: true });
    if (reused) {
      await stripe.subscriptions.update(sub.id, { trial_end: 'now', proration_behavior: 'none' });
      trialRevoked = true;
      m.trialEligible = false;
      m.decision = 'no_trial';
      m.riskScore = Math.min(100, m.riskScore + 50);
      m.riskReasons = [...new Set([...(m.riskReasons || []), 'Card already used for a free trial'])];
      m.status = 'active';
      m.trialEnd = null;
    }
  }

  if (!trialRevoked) {
    m.status = mapStatus(sub.status);
    m.hadTrial = sub.status === 'trialing' || m.hadTrial;
    m.trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000) : null;
  }
  await m.save();
  return { ok: true, status: m.status, trialRevoked };
}

const mapStatus = (s) =>
  ({ trialing: 'trialing', active: 'active', past_due: 'past_due', unpaid: 'past_due', canceled: 'canceled', incomplete_expired: 'canceled' })[s] || 'pending';

export default r;
