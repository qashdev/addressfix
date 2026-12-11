import { Router } from 'express';
import { config } from '../config.js';
import { Merchant, Trust } from '../models.js';
import { stripe } from '../lib/stripe.js';
import { requireUser, requireAdmin } from '../middleware.js';
import { linkedAccounts } from '../lib/trialRisk.js';

/**
 * TrialShield v2 — verify, don't block.
 * A flagged signup can unlock its trial by (a) letting its bank vouch for it with a refundable £1 hold,
 * or (b) asking a human to review. Admins approve/deny, and can mark a confirmed abuser,
 * which re-scores every linked account (they must verify again; nobody is auto-banned).
 */
const r = Router();
const HOLD = 100; // £1.00, authorised then released — never captured

async function ensureCustomer(m) {
  if (m.stripeCustomerId) return m.stripeCustomerId;
  const c = await stripe.customers.create({ email: m.email, name: m.company, metadata: { merchantId: String(m._id) } });
  m.stripeCustomerId = c.id;
  await m.save();
  return c.id;
}

/* ---------- (a) Bank verification: refundable £1 hold via Stripe Checkout (3-D Secure in India) ---------- */
r.post('/trust/verify-bank', requireUser, async (req, res) => {
  if (!stripe) return res.status(400).json({ error: 'Stripe not configured' });
  const m = req.merchant;
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer: await ensureCustomer(m),
    billing_address_collection: 'required',
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'gbp',
        unit_amount: HOLD,
        product_data: { name: 'AddressFix bank verification', description: 'Refundable £1 hold — released immediately, never charged' },
      },
    }],
    payment_intent_data: { capture_method: 'manual', description: 'AddressFix trial verification hold (released)' },
    metadata: { merchantId: String(m._id), purpose: 'bank_verify' },
    success_url: `${config.webUrl}/signup?verified={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.webUrl}/signup?verify_cancelled=1`,
  });
  res.json({ url: session.url });
});

r.post('/trust/verify-bank/confirm', requireUser, async (req, res) => {
  try {
    const m = req.merchant;
    const s = await stripe.checkout.sessions.retrieve(req.body.sessionId, { expand: ['payment_intent.payment_method'] });
    if (s.metadata?.merchantId !== String(m._id) || s.metadata?.purpose !== 'bank_verify')
      return res.status(403).json({ error: 'Not your verification' });

    const pi = s.payment_intent;
    if (!pi || !['requires_capture', 'succeeded'].includes(pi.status))
      return res.json({ ok: false, reason: 'Your bank did not approve the verification. No money was taken.' });

    // Release the hold straight away — the customer is never charged
    if (pi.status === 'requires_capture') await stripe.paymentIntents.cancel(pi.id).catch(() => {});

    const fp = pi.payment_method?.card?.fingerprint;
    const cardHadTrial = fp && (await Merchant.exists({ _id: { $ne: m._id }, cardFingerprint: fp, hadTrial: true }));
    if (cardHadTrial) {
      m.riskReasons = [...new Set([...(m.riskReasons || []), 'This card has already been used for a free trial'])];
      await m.save();
      return res.json({ ok: false, reason: 'This card has already been used for a free trial. You can still ask for a review.' });
    }

    m.bankVerified = true;
    m.cardFingerprint = fp || m.cardFingerprint;
    m.trialEligible = true;
    m.decision = 'trial';
    m.riskReasons = [...(m.riskReasons || []), 'Verified by bank (3-D Secure), hold released'];
    await m.save();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/* ---------- (b) Ask a human ---------- */
r.post('/trust/review', requireUser, async (req, res) => {
  const m = req.merchant;
  const message = String(req.body.message || '').slice(0, 1000);
  if (message.length < 5) return res.status(400).json({ error: 'Tell us a little about your situation' });
  m.review = { status: 'pending', message, at: new Date() };
  await m.save();
  res.json({ ok: true });
});

/* ---------- Admin: review queue, graph, abuser chain ---------- */
r.get('/admin/graph', requireAdmin, async (_req, res) => {
  const all = await Merchant.find().sort({ createdAt: -1 }).limit(60).lean();
  const nodes = all.map((m) => ({ id: String(m._id), email: m.email, decision: m.decision, abuser: !!m.abuser, verified: !!m.bankVerified, status: m.status }));
  const edges = [];
  const keys = [['emailNormalized', 'inbox'], ['deviceId', 'device'], ['billingPlaceId', 'address'], ['cardFingerprint', 'card'], ['signupIp', 'network']];
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const shared = keys.filter(([k]) => all[i][k] && all[i][k] === all[j][k]).map(([, l]) => l);
      if (shared.length) edges.push({ a: nodes[i].id, b: nodes[j].id, shared });
    }
  res.json({ nodes, edges });
});

r.post('/admin/review/:id', requireAdmin, async (req, res) => {
  const m = await Merchant.findById(req.params.id);
  if (!m) return res.status(404).json({ error: 'Not found' });

  if (req.body.action === 'deny') {
    m.review = { ...m.review, status: 'denied', at: new Date() };
    await m.save();
    return res.json({ ok: true });
  }

  // Approve: grant the trial and trust this household's shared signals from now on
  m.review = { ...m.review, status: 'approved', at: new Date() };
  m.trialEligible = true;
  m.decision = 'trial';
  m.abuser = false;
  const note = `Approved by admin for ${m.email}`;
  await Promise.all(
    [['device', m.deviceId], ['address', m.billingPlaceId], ['ip', m.signupIp]]
      .filter(([, v]) => v)
      .map(([type, value]) => Trust.updateOne({ type, value }, { type, value, note }, { upsert: true }))
  );

  // Already paying without a trial? Give them the month now.
  if (stripe && m.subscriptionId && m.status === 'active' && !m.hadTrial) {
    const sub = await stripe.subscriptions.update(m.subscriptionId, {
      trial_end: Math.floor(Date.now() / 1000) + config.trialDays * 86400,
      proration_behavior: 'none',
    });
    m.status = 'trialing';
    m.hadTrial = true;
    m.trialEnd = new Date(sub.trial_end * 1000);
  }
  await m.save();
  res.json({ ok: true });
});

r.post('/admin/abuser/:id', requireAdmin, async (req, res) => {
  const m = await Merchant.findById(req.params.id);
  if (!m) return res.status(404).json({ error: 'Not found' });
  m.abuser = true;
  m.decision = 'blocked';
  await m.save();

  // Chain reaction: linked accounts must re-verify (not banned — they may be innocent)
  const links = await linkedAccounts(m);
  const affected = [];
  for (const l of links.filter((x) => !x.abuser)) {
    const o = await Merchant.findById(l.id);
    if (o.bankVerified || o.review?.status === 'approved') continue; // already proven genuine
    o.riskScore = Math.min(100, (o.riskScore || 0) + 50);
    o.riskReasons = [...new Set([...(o.riskReasons || []), `Linked to an account that broke the trial terms (shared ${l.shared.join(', ')})`])];
    o.decision = 'verify';
    o.trialEligible = false;
    await o.save();
    affected.push({ email: o.email, shared: l.shared });
  }
  res.json({ ok: true, affected });
});

export default r;
