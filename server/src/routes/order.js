import { Router } from 'express';
import { stripe } from '../lib/stripe.js';
import { config } from '../config.js';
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

async function authorise(description, name = 'Demo Customer', country = 'GB') {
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
    // Indian Stripe accounts (RBI) require 3-D Secure: send the shopper to Stripe's auth page, then back to the demo
    return_url: `${config.webUrl}/demo`,
    shipping: { name: String(name).slice(0, 100) || 'Demo Customer', address: { line1: description.slice(0, 200), country: String(country || 'GB').toUpperCase() } },
  });
  return { id: pi.id, status: pi.status, redirectUrl: pi.next_action?.redirect_to_url?.url || null };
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

    let payment = await authorise(`Chai & Co order — ${result.formattedAddress || input}`, req.body.name, req.body.regionCode);
    // Card authorised without extra steps -> capture now if the address is ready to ship
    if (result.decision === 'ship' && payment.status === 'requires_capture') payment = await capture(payment.id);

    res.json({ ...result, validationId: log._id, mock, provider, payment: { ...payment, amount: AMOUNT, currency: 'gbp' } });
  } catch (e) {
    res.status(e.status || e.statusCode || 500).json({ error: e.message });
  }
});

r.get('/demo/order/:id', requireApiKey, async (req, res) => {
  try {
    if (!stripe || req.params.id.startsWith('pi_sim_')) return res.json({ id: req.params.id, status: fake.get(req.params.id) || 'requires_capture', simulated: true });
    const pi = await stripe.paymentIntents.retrieve(req.params.id);
    res.json({ id: pi.id, status: pi.status, amount: pi.amount, currency: pi.currency });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

r.post('/demo/order/:id/capture', requireApiKey, async (req, res) => {
  try { res.json(await capture(req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

r.post('/demo/order/:id/release', requireApiKey, async (req, res) => {
  try { res.json(await release(req.params.id)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

export { authorise, capture, release, AMOUNT, fake };
export default r;
