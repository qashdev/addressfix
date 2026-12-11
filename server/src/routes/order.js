import { Router } from 'express';
import { stripe } from '../lib/stripe.js';
import { requireApiKey } from '../middleware.js';
import { Merchant, Validation } from '../models.js';
import { recordUsage } from '../lib/stripe.js';
import { runValidation } from './validate.js';
import { reputationKey } from '../lib/score.js';

/**
 * Demo store checkout with "Address-gated capture":
 *   1. Card is AUTHORISED (money held, not taken) — Stripe manual capture
 *   2. AddressFix scores the address
 *   3. ship    -> capture immediately
 *      confirm -> hold until customer confirms the corrected address, then capture
 *      fix     -> hold; release (cancel) if the customer abandons
 */
const r = Router();
const AMOUNT = 3000; // £30.00
const fake = new Map(); // when Stripe isn't configured

async function authorise(description) {
  if (!stripe) {
    const id = 'pi_sim_' + Date.now();
    fake.set(id, 'requires_capture');
    return { id, status: 'requires_capture', simulated: true };
  }
  const pi = await stripe.paymentIntents.create({
    amount: AMOUNT,
    currency: 'gbp',
    capture_method: 'manual',
    payment_method: 'pm_card_visa', // test card
    payment_method_types: ['card'],
    confirm: true,
    description,
  });
  return { id: pi.id, status: pi.status };
}

async function capture(id) {
  if (!stripe || id.startsWith('pi_sim_')) return { id, status: 'succeeded', simulated: true };
  const pi = await stripe.paymentIntents.capture(id);
  return { id: pi.id, status: pi.status };
}

async function release(id) {
  if (!stripe || id.startsWith('pi_sim_')) return { id, status: 'canceled', simulated: true };
  const pi = await stripe.paymentIntents.cancel(id);
  return { id: pi.id, status: pi.status };
}

r.post('/demo/order', requireApiKey, async (req, res) => {
  try {
    const m = req.merchant;
    const { input, regionCode, result, mock, provider } = await runValidation(req.body);
    const log = await Validation.create({
      merchantId: m._id, input, regionCode, placeId: reputationKey(result),
      formattedAddress: result.formattedAddress, score: result.score, decision: result.decision,
    });
    await Merchant.updateOne({ _id: m._id }, { $inc: { usageCount: 1 } });
    recordUsage(m.stripeCustomerId);

    let payment = await authorise(`Chai & Co order — ${result.formattedAddress || input}`);
    if (result.decision === 'ship') payment = await capture(payment.id);

    res.json({ ...result, validationId: log._id, mock, provider, payment: { ...payment, amount: AMOUNT, currency: 'gbp' } });
  } catch (e) {
    res.status(e.status || e.statusCode || 500).json({ error: e.message });
  }
});

r.post('/demo/order/:id/capture', requireApiKey, async (req, res) => {
  try { res.json(await capture(req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

r.post('/demo/order/:id/release', requireApiKey, async (req, res) => {
  try { res.json(await release(req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export default r;
