import { Merchant, Validation } from '../models.js';

export const UNIT_CENTS = 3; // $0.03 per address check
export const TEST_CREDIT_CENTS = 5000; // $50 test balance every new account gets
const AVG_FAILED_DELIVERY_CENTS = 1720; // $17.20 average cost of a failed delivery

/**
 * Charges one address check, in this order:
 *   1. prepaid / test credit  -> $0.03 deducted from the balance (mirrored as a Stripe credit grant)
 *   2. free trial             -> $0.00
 *   3. otherwise              -> $0.03 metered, billed monthly by Stripe
 */
export async function chargeCheck(m) {
  const updated = await Merchant.findOneAndUpdate(
    { _id: m._id, creditCents: { $gte: UNIT_CENTS } },
    { $inc: { creditCents: -UNIT_CENTS } },
    { new: true }
  );
  if (updated) return { unitCents: UNIT_CENTS, chargedCents: UNIT_CENTS, balanceCents: updated.creditCents, note: 'Deducted from balance' };
  if (m.status === 'trialing') return { unitCents: UNIT_CENTS, chargedCents: 0, balanceCents: 0, note: 'Free trial' };
  return { unitCents: UNIT_CENTS, chargedCents: UNIT_CENTS, balanceCents: 0, note: 'Billed monthly via Stripe' };
}

/** Every account starts with $50 of test credit so it can try the API right away. */
export async function ensureTestCredit(m) {
  if (m.testCreditGranted) return m;
  const updated = await Merchant.findOneAndUpdate(
    { _id: m._id, testCreditGranted: { $ne: true } },
    { $inc: { creditCents: TEST_CREDIT_CENTS }, $set: { testCreditGranted: true } },
    { new: true }
  );
  if (updated) {
    const { grantCredit } = await import('./demoMerchant.js');
    grantCredit(updated, TEST_CREDIT_CENTS);
    return updated;
  }
  return Merchant.findById(m._id);
}

/** Live API-call ledger for a merchant: balance, totals and the latest calls. */
export async function buildLedger(m, limit = 30) {
  const [rows, agg] = await Promise.all([
    Validation.find({ merchantId: m._id }).sort({ createdAt: -1 }).limit(limit).lean(),
    Validation.aggregate([
      { $match: { merchantId: m._id } },
      {
        $group: {
          _id: null,
          checks: { $sum: 1 },
          spentCents: { $sum: { $ifNull: ['$chargedCents', 0] } },
          risky: { $sum: { $cond: [{ $in: ['$level', ['check', 'risky']] }, 1, 0] } },
          orders: { $sum: { $cond: [{ $ifNull: ['$order.id', false] }, 1, 0] } },
        },
      },
    ]),
  ]);
  const t = agg[0] || { checks: 0, spentCents: 0, risky: 0, orders: 0 };
  delete t._id;
  return {
    store: m.company,
    status: m.status,
    unitCents: UNIT_CENTS,
    balanceCents: m.creditCents || 0,
    totals: { ...t, savedCents: t.risky * AVG_FAILED_DELIVERY_CENTS },
    rows: rows.map((v) => ({
      id: v._id, at: v.createdAt, customer: v.customerName, typed: v.input, suggested: v.suggested,
      formatted: v.formattedAddress, score: v.score, level: v.level || (v.score >= 85 ? 'good' : v.score >= 60 ? 'check' : 'risky'),
      issues: v.issues || [], chargedCents: v.chargedCents || 0, balanceAfterCents: v.balanceAfterCents,
      note: v.billingNote || 'Free trial', source: v.source || 'api', outcome: v.outcome, order: v.order?.id ? v.order : null,
    })),
  };
}
