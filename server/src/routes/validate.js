import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { googleValidate } from '../lib/google.js';
import { scoreAddress, applyReputation, reputationKey } from '../lib/score.js';
import { recordUsage } from '../lib/stripe.js';
import { Merchant, Validation, Reputation } from '../models.js';
import { requireApiKey, requireUser } from '../middleware.js';
import { chargeCheck } from '../lib/billing.js';
import { adviseCustomer } from '../lib/suggest.js';

const r = Router();

async function runValidation(body) {
  const { address, addressLines, regionCode, locality, postalCode, administrativeArea } = body || {};
  const lines = addressLines || address;
  if (!lines || (Array.isArray(lines) && !lines.length)) {
    const e = new Error('Provide `address` (string) or `addressLines` (array)');
    e.status = 400;
    throw e;
  }
  const raw = await googleValidate({ addressLines: lines, regionCode, locality, postalCode, administrativeArea });
  const scored = scoreAddress(raw);
  const key = reputationKey(scored);
  const rep = key ? await Reputation.findOne({ key }).lean() : null;
  return {
    input: Array.isArray(lines) ? lines.join(', ') : lines,
    regionCode,
    result: applyReputation(scored, rep),
    mock: !!raw._mock,
    provider: raw._provider || (raw._mock ? 'mock' : 'google'),
  };
}
export { runValidation };

/**
 * POST /v1/validate   (header: x-api-key)
 * body: { "address": "10 Downing St, London SW1A 2AA", "regionCode": "GB" }
 */
r.post('/v1/validate', requireApiKey, async (req, res) => {
  try {
    const { input, regionCode, result, mock, provider } = await runValidation(req.body);
    const m = req.merchant;

    const billing = chargeCheck();
    const advice = adviseCustomer(result, {});
    const [log] = await Promise.all([
      Validation.create({
        merchantId: m._id, input, regionCode, placeId: reputationKey(result),
        formattedAddress: result.formattedAddress, score: advice.score, decision: result.decision,
        chargedCents: billing.chargedCents, billingNote: billing.note,
        level: advice.level, issues: advice.issues.map((i) => i.text), source: 'api',
      }),
      Merchant.updateOne({ _id: m._id }, { $inc: { usageCount: 1 } }),
    ]);
    recordUsage(m.stripeCustomerId); // 1 event on the Stripe Billing Meter ($0.20)

    res.json({ ...result, score: advice.score, matchScore: result.score, advice, billing, validationId: log._id, mock, provider });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

/* ---------- Delivery outcome feedback -> shared reputation network ---------- */
async function recordOutcome(merchantId, validation, outcome, reason) {
  if (!['delivered', 'failed'].includes(outcome)) {
    const e = new Error('outcome must be "delivered" or "failed"');
    e.status = 400;
    throw e;
  }
  const key = validation.placeId;
  if (!key) return null;
  const prev = validation.outcome;
  if (prev === outcome) return Reputation.findOne({ key }).lean();
  const inc = { [outcome]: 1, ...(prev && { [prev]: -1 }) };
  validation.outcome = outcome;
  await validation.save();
  return Reputation.findOneAndUpdate(
    { key },
    { $inc: inc, $addToSet: { merchants: merchantId }, ...(reason && { lastReason: reason }) },
    { upsert: true, new: true }
  ).lean();
}

// API: POST /v1/feedback { validationId, outcome: "delivered"|"failed", reason? }
r.post('/v1/feedback', requireApiKey, async (req, res) => {
  try {
    const v = await Validation.findOne({ _id: req.body.validationId, merchantId: req.merchant._id });
    if (!v) return res.status(404).json({ error: 'validationId not found' });
    const rep = await recordOutcome(req.merchant._id, v, req.body.outcome, req.body.reason);
    res.json({ ok: true, reputation: rep && { delivered: rep.delivered, failed: rep.failed, merchants: rep.merchants.length } });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Dashboard buttons (JWT)
r.post('/me/feedback/:id', requireUser, async (req, res) => {
  try {
    const v = await Validation.findOne({ _id: req.params.id, merchantId: req.merchant._id });
    if (!v) return res.status(404).json({ error: 'Not found' });
    await recordOutcome(req.merchant._id, v, req.body.outcome, req.body.reason);
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

/* Public playground for the landing page — rate limited, not billed */
r.post('/demo/validate', rateLimit({ windowMs: 60_000, limit: 40, message: { error: 'Too many checks in a minute — wait a few seconds and try again.' } }), async (req, res) => {
  try {
    const { result, mock, provider } = await runValidation(req.body);
    res.json({ ...result, mock, provider });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

export default r;
