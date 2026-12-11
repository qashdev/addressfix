import { Merchant } from '../models.js';
import { isDisposable } from './email.js';

/**
 * TrialShield — decides whether a new signup gets the free trial.
 *   < 40  -> trial      (1 month free)
 *   40-69 -> no_trial   (can still sign up, pays from day one)
 *   >= 70 -> blocked
 * Card fingerprint is checked later, after Stripe Checkout (see webhook).
 */
export const RULES = {
  disposableEmail: { points: 60, reason: 'Disposable / temporary email domain' },
  emailAlias: { points: 50, reason: 'Same inbox already used a trial (email alias trick: dots or +tag)' },
  deviceReuse: { points: 40, reason: 'This device already used a free trial' },
  addressReuse: { points: 35, reason: 'Billing address already used for a free trial' },
  ipBurst: { points: 20, reason: 'Multiple signups from this IP in 24h' },
  ipFlood: { points: 35, reason: 'Many signups from this IP in 24h' },
  badAddress: { points: 15, reason: 'Billing address could not be verified' },
};

export function computeRisk(f) {
  const hits = [];
  if (f.disposable) hits.push(RULES.disposableEmail);
  if (f.emailAlias) hits.push(RULES.emailAlias);
  if (f.deviceReuse) hits.push(RULES.deviceReuse);
  if (f.addressReuse) hits.push(RULES.addressReuse);
  if (f.ipCount24h >= 4) hits.push(RULES.ipFlood);
  else if (f.ipCount24h >= 2) hits.push(RULES.ipBurst);
  if (f.addressScore != null && f.addressScore < 60) hits.push(RULES.badAddress);

  const score = Math.min(100, hits.reduce((s, h) => s + h.points, 0));
  const decision = score >= 70 ? 'blocked' : score >= 40 ? 'no_trial' : 'trial';
  return { score, decision, reasons: hits.map((h) => h.reason) };
}

export async function assessSignup({ email, emailNormalized, deviceId, ip, billingPlaceId, addressScore }) {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const [aliasHit, deviceHit, addressHit, ipCount24h] = await Promise.all([
    Merchant.exists({ emailNormalized, email: { $ne: email }, hadTrial: true }),
    deviceId ? Merchant.exists({ deviceId, hadTrial: true }) : null,
    billingPlaceId ? Merchant.exists({ billingPlaceId, hadTrial: true }) : null,
    ip ? Merchant.countDocuments({ signupIp: ip, createdAt: { $gte: since } }) : 0,
  ]);

  return computeRisk({
    disposable: isDisposable(email),
    emailAlias: !!aliasHit,
    deviceReuse: !!deviceHit,
    addressReuse: !!addressHit,
    ipCount24h,
    addressScore,
  });
}
