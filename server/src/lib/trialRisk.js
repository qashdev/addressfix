import { Merchant, Trust } from '../models.js';
import { isDisposable } from './email.js';

/**
 * TrialShield v2 — "verify, don't block".
 *   score < 40  -> trial   (1 month free, instantly)
 *   score >= 40 -> verify  (one quick check: bank-verified £1 hold, or ask for a human review)
 * Nobody is called an abuser at signup. Reasons are shown in plain, non-accusing words.
 * Signals that an admin has approved (shared office, family device) are trusted and ignored next time.
 */
export const RULES = {
  disposableEmail: { points: 45, reason: 'You used a temporary email address' },
  emailAlias: { points: 45, reason: 'This inbox has started a free trial before' },
  deviceReuse: { points: 40, reason: 'This device was used to start another free trial' },
  addressReuse: { points: 40, reason: 'This billing address already has a free trial' },
  ipBurst: { points: 20, reason: 'Several signups came from your network today' },
  ipFlood: { points: 35, reason: 'Many signups came from your network today' },
  badAddress: { points: 15, reason: "We couldn't verify your billing address" },
  linkedAbuser: { points: 50, reason: 'Linked to an account that broke the trial terms' },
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
  if (f.linkedAbuser) hits.push(RULES.linkedAbuser);

  const score = Math.min(100, hits.reduce((s, h) => s + h.points, 0));
  const decision = score >= 40 ? 'verify' : 'trial';
  return { score, decision, reasons: hits.map((h) => h.reason) };
}

async function trusted(type, value) {
  if (!value) return false;
  return !!(await Trust.exists({ type, value }));
}

export async function assessSignup({ email, emailNormalized, deviceId, ip, billingPlaceId, addressScore }) {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const [aliasHit, deviceHit, addressHit, ipCount24h, abuserHit, tDevice, tAddress, tIp] = await Promise.all([
    Merchant.exists({ emailNormalized, email: { $ne: email }, hadTrial: true }),
    deviceId ? Merchant.exists({ deviceId, hadTrial: true }) : null,
    billingPlaceId ? Merchant.exists({ billingPlaceId, hadTrial: true }) : null,
    ip ? Merchant.countDocuments({ signupIp: ip, createdAt: { $gte: since } }) : 0,
    Merchant.exists({
      abuser: true,
      $or: [{ emailNormalized }, ...(deviceId ? [{ deviceId }] : []), ...(billingPlaceId ? [{ billingPlaceId }] : [])],
    }),
    trusted('device', deviceId),
    trusted('address', billingPlaceId),
    trusted('ip', ip),
  ]);

  return computeRisk({
    disposable: isDisposable(email),
    emailAlias: !!aliasHit,
    deviceReuse: !!deviceHit && !tDevice,
    addressReuse: !!addressHit && !tAddress,
    ipCount24h: tIp ? 0 : ipCount24h,
    addressScore,
    linkedAbuser: !!abuserHit,
  });
}

/** Accounts sharing any identity attribute with `m`, and which attributes they share. */
export async function linkedAccounts(m) {
  const or = [
    m.emailNormalized && { emailNormalized: m.emailNormalized },
    m.deviceId && { deviceId: m.deviceId },
    m.billingPlaceId && { billingPlaceId: m.billingPlaceId },
    m.cardFingerprint && { cardFingerprint: m.cardFingerprint },
    m.signupIp && { signupIp: m.signupIp },
  ].filter(Boolean);
  if (!or.length) return [];
  const others = await Merchant.find({ _id: { $ne: m._id }, $or: or })
    .select('email emailNormalized deviceId billingPlaceId cardFingerprint signupIp abuser decision')
    .lean();
  return others.map((o) => ({
    id: String(o._id),
    email: o.email,
    abuser: !!o.abuser,
    shared: [
      o.emailNormalized === m.emailNormalized && 'inbox',
      m.deviceId && o.deviceId === m.deviceId && 'device',
      m.billingPlaceId && o.billingPlaceId === m.billingPlaceId && 'address',
      m.cardFingerprint && o.cardFingerprint === m.cardFingerprint && 'card',
      m.signupIp && o.signupIp === m.signupIp && 'network',
    ].filter(Boolean),
  }));
}
