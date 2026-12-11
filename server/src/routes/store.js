import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { Merchant, Validation } from '../models.js';
import { runValidation } from './validate.js';
import { reputationKey } from '../lib/score.js';
import { adviseCustomer } from '../lib/suggest.js';
import { chargeCheck, UNIT_CENTS } from '../lib/billing.js';
import { recordUsage, stripe } from '../lib/stripe.js';
import { getDemoMerchant, grantCredit, DEMO_CREDIT_CENTS } from '../lib/demoMerchant.js';
import { authorise, capture, release, AMOUNT, fake } from './order.js';

/**
 * Public demo storefront ("Chai & Co") — no login needed.
 * Customer side: live address check with friendly suggestions.
 * Owner side: live ledger of every API call, price, and prepaid balance.
 */
const r = Router();
const limit = rateLimit({ windowMs: 60_000, limit: 60, message: { error: 'Too many checks in a minute. Wait a few seconds and try again.' } });
const AVG_FAILED_DELIVERY_CENTS = 1720; // $17.20 average cost of a failed delivery

r.post('/demo/store/check', limit, async (req, res) => {
  try {
    const m = await getDemoMerchant();
    const { name, line1, line2, city, postcode, regionCode } = req.body || {};
    if (!line1) return res.status(400).json({ error: 'Enter at least the first address line' });

    const { input, result, provider } = await runValidation({
      addressLines: [line1, line2].filter(Boolean),
      locality: city || undefined,
      postalCode: postcode || undefined,
      regionCode,
    });
    const advice = adviseCustomer(result, { line1, city, postcode });
    const billing = await chargeCheck(m);

    const log = await Validation.create({
      merchantId: m._id, input, regionCode, placeId: reputationKey(result),
      formattedAddress: result.formattedAddress, score: result.score, decision: result.decision,
      chargedCents: billing.chargedCents, balanceAfterCents: billing.balanceCents, billingNote: billing.note,
      level: advice.level, issues: advice.issues.map((i) => i.text),
      suggested: advice.suggested ? [advice.suggested.line1, advice.suggested.city, advice.suggested.postcode].filter(Boolean).join(', ') : null,
      customerName: String(name || '').slice(0, 80), source: 'storefront',
    });
    await Merchant.updateOne({ _id: m._id }, { $inc: { usageCount: 1 } });
    recordUsage(m.stripeCustomerId);

    res.json({ ...result, advice, billing, validationId: log._id, provider });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

r.get('/demo/store/ledger', async (_req, res) => {
  const m = await getDemoMerchant();
  const [rows, agg] = await Promise.all([
    Validation.find({ merchantId: m._id }).sort({ createdAt: -1 }).limit(25).lean(),
    Validation.aggregate([
      { $match: { merchantId: m._id } },
      {
        $group: {
          _id: null,
          checks: { $sum: 1 },
          spentCents: { $sum: '$chargedCents' },
          risky: { $sum: { $cond: [{ $in: ['$level', ['check', 'risky']] }, 1, 0] } },
        },
      },
    ]),
  ]);
  const t = agg[0] || { checks: 0, spentCents: 0, risky: 0 };
  res.json({
    store: m.company,
    unitCents: UNIT_CENTS,
    balanceCents: m.creditCents,
    totals: { ...t, savedCents: t.risky * AVG_FAILED_DELIVERY_CENTS },
    rows: rows.map((v) => ({
      id: v._id, at: v.createdAt, customer: v.customerName, typed: v.input, suggested: v.suggested,
      formatted: v.formattedAddress, score: v.score, level: v.level, issues: v.issues,
      chargedCents: v.chargedCents, balanceAfterCents: v.balanceAfterCents, note: v.billingNote, source: v.source,
    })),
  });
});

r.post('/demo/store/topup', async (_req, res) => {
  const m = await getDemoMerchant();
  const add = Math.max(0, DEMO_CREDIT_CENTS - (m.creditCents || 0));
  m.creditCents = DEMO_CREDIT_CENTS;
  await m.save();
  if (add) grantCredit(m, add);
  res.json({ ok: true, balanceCents: m.creditCents });
});

/* Place the order: card authorised (3-D Secure), captured if the address looks good, otherwise held for the owner */
r.post('/demo/store/order', limit, async (req, res) => {
  try {
    const v = await Validation.findById(req.body.validationId).lean();
    if (!v) return res.status(400).json({ error: 'Check the address first' });
    let payment = await authorise(`Chai & Co order — ${v.formattedAddress || v.input}`, req.body.name, v.regionCode);
    if (v.level === 'good' && payment.status === 'requires_capture') payment = await capture(payment.id);
    res.json({ payment: { ...payment, amount: AMOUNT, currency: 'gbp' }, level: v.level });
  } catch (e) {
    res.status(e.status || e.statusCode || 500).json({ error: e.message });
  }
});

r.get('/demo/store/order/:id', async (req, res) => {
  try {
    if (!stripe || req.params.id.startsWith('pi_sim_')) return res.json({ id: req.params.id, status: fake.get(req.params.id) || 'requires_capture', simulated: true });
    const pi = await stripe.paymentIntents.retrieve(req.params.id);
    if (!String(pi.description || '').startsWith('Chai & Co order')) return res.status(404).json({ error: 'Not found' });
    res.json({ id: pi.id, status: pi.status });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

r.post('/demo/store/order/:id/:action(capture|release)', async (req, res) => {
  try {
    if (stripe && !req.params.id.startsWith('pi_sim_')) {
      const pi = await stripe.paymentIntents.retrieve(req.params.id);
      if (!String(pi.description || '').startsWith('Chai & Co order')) return res.status(404).json({ error: 'Not found' });
    }
    res.json(req.params.action === 'capture' ? await capture(req.params.id) : await release(req.params.id));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

export default r;
