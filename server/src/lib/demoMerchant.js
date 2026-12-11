import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Merchant } from '../models.js';
import { stripe } from './stripe.js';

export const DEMO_CREDIT_CENTS = 5000; // $50 test balance
let cached = null;

/** Built-in "Chai & Co" store account so anyone (judges!) can try the storefront without signing up. */
export async function getDemoMerchant() {
  if (cached) return Merchant.findById(cached);
  let m = await Merchant.findOne({ isDemo: true });
  if (!m) {
    m = await Merchant.create({
      email: 'demo-store@addressfix.app',
      emailNormalized: 'demo-store@addressfix.app',
      passwordHash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
      company: 'Chai & Co (demo store)',
      apiKey: 'af_demo_' + crypto.randomBytes(12).toString('hex'),
      status: 'active',
      decision: 'trial',
      isDemo: true,
      creditCents: DEMO_CREDIT_CENTS,
      testCreditGranted: true,
    });
  }
  if (stripe && !m.stripeCustomerId) {
    try {
      const c = await stripe.customers.create({ email: m.email, name: m.company, metadata: { merchantId: String(m._id), demo: 'true' } });
      m.stripeCustomerId = c.id;
      await m.save();
      await grantCredit(m, DEMO_CREDIT_CENTS);
    } catch (e) {
      console.error('[demo merchant stripe]', e.message);
    }
  }
  cached = m._id;
  return m;
}

/** Mirrors the prepaid balance as a Stripe Billing credit grant (applies to metered usage). */
export async function grantCredit(m, cents) {
  if (!stripe || !m.stripeCustomerId) return null;
  try {
    return await stripe.billing.creditGrants.create({
      customer: m.stripeCustomerId,
      name: 'AddressFix prepaid credit',
      category: 'paid',
      amount: { type: 'monetary', monetary: { value: cents, currency: 'usd' } },
      applicability_config: { scope: { price_type: 'metered' } },
    });
  } catch (e) {
    console.error('[credit grant]', e.message);
    return null;
  }
}
