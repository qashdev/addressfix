import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Merchant } from '../models.js';
import { requireUser, signToken } from '../middleware.js';
import { config, stripeEnabled } from '../config.js';

const r = Router();
const newApiKey = () => 'af_live_' + crypto.randomBytes(18).toString('hex');

r.post('/signup', async (req, res) => {
  const { email, password, company } = req.body || {};
  if (!email || !password || password.length < 6)
    return res.status(400).json({ error: 'Email and a 6+ character password are required' });
  if (await Merchant.exists({ email: email.toLowerCase() }))
    return res.status(409).json({ error: 'Account already exists. Log in instead.' });
  const m = await Merchant.create({
    email,
    passwordHash: await bcrypt.hash(password, 10),
    company,
    apiKey: newApiKey(),
    status: stripeEnabled() ? 'pending' : 'active', // dev mode without Stripe: usable right away
  });
  res.json({ token: signToken(m), needsCard: stripeEnabled() });
});

r.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const m = await Merchant.findOne({ email: String(email || '').toLowerCase() });
  if (!m || !(await bcrypt.compare(password || '', m.passwordHash)))
    return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ token: signToken(m) });
});

r.get('/me', requireUser, async (req, res) => {
  const m = req.merchant;
  res.json({
    email: m.email,
    company: m.company,
    apiKey: m.apiKey,
    status: m.status,
    card: m.cardLast4 ? { brand: m.cardBrand, last4: m.cardLast4 } : null,
    usageCount: m.usageCount,
    unitCents: config.unitCents,
    thresholdCents: config.thresholdCents,
  });
});

export default r;
