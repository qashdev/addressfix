import { Merchant } from '../models.js';

export const UNIT_CENTS = 3; // $0.03 per address check

/**
 * Charges one address check:
 *   trialing         -> $0.00 (free trial)
 *   prepaid credit   -> deducted from the balance (Stripe credit grant)
 *   otherwise        -> $0.03 metered, billed monthly by Stripe
 */
export async function chargeCheck(m) {
  if (m.status === 'trialing') {
    return { unitCents: UNIT_CENTS, chargedCents: 0, balanceCents: m.creditCents || 0, note: 'Free trial' };
  }
  const updated = await Merchant.findOneAndUpdate(
    { _id: m._id, creditCents: { $gte: UNIT_CENTS } },
    { $inc: { creditCents: -UNIT_CENTS } },
    { new: true }
  );
  if (updated) return { unitCents: UNIT_CENTS, chargedCents: UNIT_CENTS, balanceCents: updated.creditCents, note: 'Prepaid credit' };
  return { unitCents: UNIT_CENTS, chargedCents: UNIT_CENTS, balanceCents: 0, note: 'Billed monthly' };
}
