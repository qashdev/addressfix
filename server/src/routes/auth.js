import { ensureTestCredit, UNIT_CENTS } from '../lib/billing.js';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Merchant, Validation } from '../models.js';
import { normalizeEmail } from '../lib/email.js';
import { assessSignup } from '../lib/trialRisk.js';
import { googleValidate } from '../lib/google.js';
import { scoreAddress } from '../lib/score.js';
import { requireUser, signToken, clientIp } from '../middleware.js';
import { stripeEnabled, config } from '../config.js';

const r = Router();
const newApiKey = () => 'af_live_' + crypto.randomBytes(18).toString('hex');

r.post('/signup', async (req, res) => {
  const { email, password, company, deviceId, billingAddress, regionCode } = req.body || {};
  if (!email || !password || password.length < 6)
    return res.status(400).json({ error: 'Email and a 6+ character password are required' });
  if (await Merchant.exists({ email: email.toLowerCase() }))
    return res.status(409).json({ error: 'Account already exists. Log in instead.' });

  // 1. Verify billing address with our own engine (also feeds TrialShield)
  let addr = null;
  if (billingAddress) {
    try {
      addr = scoreAddress(await googleValidate({ addressLines: billingAddress, regionCode }));
    } catch {
      addr = { score: 0, placeId: null, formattedAddress: billingAddress };
    }
  }

  // 2. TrialShield risk assessment
  const emailNormalized = normalizeEmail(email);
  const ip = clientIp(req);
  const risk = await assessSignup({
    email: email.toLowerCase(),
    emailNormalized,
    deviceId,
    ip,
    billingPlaceId: addr?.placeId,
    addressScore: addr?.score,
  });

  const m = await Merchant.create({
    email,
    emailNormalized,
    passwordHash: await bcrypt.hash(password, 10),
    company,
    apiKey: newApiKey(),
    signupIp: ip,
    deviceId,
    billingPlaceId: addr?.placeId,
    billingAddress: addr?.formattedAddress || billingAddress,
    riskScore: risk.score,
    riskReasons: risk.reasons,
    decision: risk.decision,
    trialEligible: risk.decision === 'trial',
    status: 'pending',
  });

  // Dev mode without Stripe: activate immediately so the demo still works
  if (!stripeEnabled() && risk.decision === 'trial') {
    m.status = m.trialEligible ? 'trialing' : 'active';
    m.hadTrial = m.trialEligible;
    if (m.trialEligible) m.trialEnd = new Date(Date.now() + config.trialDays * 864e5);
    await m.save();
  }

  res.json({ token: signToken(m), risk, address: addr, needsCheckout: stripeEnabled() });
});

r.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const m = await Merchant.findOne({ email: String(email || '').toLowerCase() });
  if (!m || !(await bcrypt.compare(password || '', m.passwordHash)))
    return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ token: signToken(m) });
});

r.get('/me', requireUser, async (req, res) => {
  const m = await ensureTestCredit(req.merchant);
  const recent = await Validation.find({ merchantId: m._id }).sort({ createdAt: -1 }).limit(20).lean();
  res.json({
    email: m.email,
    company: m.company,
    apiKey: m.apiKey,
    status: m.status,
    trialEnd: m.trialEnd,
    trialEligible: m.trialEligible,
    decision: m.decision,
    riskScore: m.riskScore,
    riskReasons: m.riskReasons,
    bankVerified: m.bankVerified,
    review: m.review,
    usageCount: m.usageCount,
    balanceCents: m.creditCents || 0,
    unitCents: UNIT_CENTS,
    recent,
  });
});

export default r;
