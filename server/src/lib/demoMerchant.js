import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Merchant } from '../models.js';
import { stripe } from './stripe.js';
import { ensureCustomerAddress, startSubscription } from './billing.js';

let cached = null;

/**
 * Built-in "Chai & Co" store account for logged-out visitors.
 * Same billing as a real merchant: Stripe test card on file, $0.20 metered checks, $1 threshold.
 */
export async function getDemoMerchant() {
  if (cached) return Merchant.findById(cached);
  let m = await Merchant.findOne({ isDemo: true });
  if (!m) {
    m = await Merchant.create({
      email: 'demo-store@addressfix.app',
      passwordHash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
      company: 'Chai & Co (demo store)',
      apiKey: 'af_demo_' + crypto.randomBytes(12).toString('hex'),
      status: 'active',
      isDemo: true,
    });
  }
  if (stripe && (!m.paymentMethodId || !m.subscriptionId)) {
    try {
      if (!m.stripeCustomerId || !m.paymentMethodId) { // fresh customer under the pay-as-you-go model
        const c = await stripe.customers.create({ email: m.email, name: m.company, metadata: { merchantId: String(m._id), demo: 'true' } });
        m.stripeCustomerId = c.id;
        await m.save();
      }
      const pm = await stripe.paymentMethods.attach('pm_card_visa', { customer: m.stripeCustomerId }); // Stripe test card
      await startSubscription(m, pm.id);
      m.status = 'active';
      await m.save();
    } catch (e) {
      console.error('[demo merchant stripe]', e.message);
    }
  }
  // Demo store's billing details (required on export invoices from an Indian Stripe account)
  if (stripe && m.stripeCustomerId) {
    await ensureCustomerAddress(m, null, {
      name: 'Chai & Co (demo store)',
      address: { line1: '221B Baker Street', city: 'London', postal_code: 'NW1 6XE', country: 'GB' },
    }).catch((e) => console.error('[demo address]', e.message));
  }
  cached = m._id;
  return m;
}
