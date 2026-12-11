import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { Merchant, Validation } from '../models.js';
import { runValidation } from './validate.js';
import { reputationKey } from '../lib/score.js';
import { adviseCustomer } from '../lib/suggest.js';
import { chargeCheck, ensureTestCredit, buildLedger, TEST_CREDIT_CENTS } from '../lib/billing.js';
import { recordUsage, stripe } from '../lib/stripe.js';
import { getDemoMerchant, grantCredit } from '../lib/demoMerchant.js';
import { optionalUser, requireUser } from '../middleware.js';
import { authorise, capture, release, AMOUNT, fake } from './order.js';

/**
 * Demo storefront ("Chai & Co").
 * Logged in  -> runs on YOUR account: checks are charged to your balance and show up live in your Dashboard.
 * Logged out -> runs on a shared public demo account.
 */
const r = Router();
const limit = rateLimit({ windowMs: 60_000, limit: 60, message: { error: 'Too many checks in a minute. Wait a few seconds and try again.' } });

async function storeMerchant(req) {
  const user = await optionalUser(req);
  return user ? { m: await ensureTestCredit(user), own: true } : { m: await getDemoMerchant(), own: false };
}

r.post('/demo/store/check', limit, async (req, res) => {
  try {
    const { m, own } = await storeMerchant(req);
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

    res.json({ ...result, advice, billing, validationId: log._id, provider, account: { own, store: m.company } });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

/* Public demo account ledger (logged-out visitors) */
r.get('/demo/store/ledger', async (_req, res) => res.json(await buildLedger(await getDemoMerchant())));

/* Logged-in merchant: live API calls for the Dashboard */
r.get('/me/ledger', requireUser, async (req, res) => res.json(await buildLedger(await ensureTestCredit(req.merchant))));

/* Reset test balance to $50 (test mode only) */
async function topup(m) {
  const add = Math.max(0, TEST_CREDIT_CENTS - (m.creditCents || 0));
  await Merchant.updateOne({ _id: m._id }, { $set: { creditCents: TEST_CREDIT_CENTS } });
  if (add) grantCredit(m, add);
  return { ok: true, balanceCents: TEST_CREDIT_CENTS };
}
r.post('/me/topup', requireUser, async (req, res) => res.json(await topup(req.merchant)));
r.post('/demo/store/topup', async (_req, res) => res.json(await topup(await getDemoMerchant())));

/* Place the order: card authorised (3-D Secure); captured if the address looks good, otherwise held for the owner */
r.post('/demo/store/order', limit, async (req, res) => {
  try {
    const v = await Validation.findById(req.body.validationId);
    if (!v) return res.status(400).json({ error: 'Check the address first' });
    let payment = await authorise(`Chai & Co order — ${v.formattedAddress || v.input}`, req.body.name, v.regionCode);
    if (v.level === 'good' && payment.status === 'requires_capture') payment = await capture(payment.id);
    v.order = { id: payment.id, status: payment.status, amount: AMOUNT, currency: 'gbp' };
    await v.save();
    res.json({ payment: { ...payment, amount: AMOUNT, currency: 'gbp' }, level: v.level });
  } catch (e) {
    res.status(e.status || e.statusCode || 500).json({ error: e.message });
  }
});

const syncOrder = (id, status) => Validation.updateOne({ 'order.id': id }, { $set: { 'order.status': status } });

async function checkOwnOrder(id) {
  if (!stripe || id.startsWith('pi_sim_')) return;
  const pi = await stripe.paymentIntents.retrieve(id);
  if (!String(pi.description || '').startsWith('Chai & Co order')) throw Object.assign(new Error('Not found'), { status: 404 });
  return pi;
}

r.get('/demo/store/order/:id', async (req, res) => {
  try {
    const pi = await checkOwnOrder(req.params.id);
    const status = pi ? pi.status : fake.get(req.params.id) || 'requires_capture';
    await syncOrder(req.params.id, status);
    res.json({ id: req.params.id, status });
  } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
});

r.post('/demo/store/order/:id/:action(capture|release)', async (req, res) => {
  try {
    await checkOwnOrder(req.params.id);
    const p = req.params.action === 'capture' ? await capture(req.params.id) : await release(req.params.id);
    await syncOrder(req.params.id, p.status);
    res.json(p);
  } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
});

export default r;
