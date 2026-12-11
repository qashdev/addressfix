import { Router } from 'express';
import { Merchant, Validation } from '../models.js';
import { requireAdmin } from '../middleware.js';

const r = Router();

r.get('/admin/overview', requireAdmin, async (_req, res) => {
  const signups = await Merchant.find()
    .sort({ createdAt: -1 })
    .limit(100)
    .select('email company status decision riskScore riskReasons signupIp deviceId cardFingerprint usageCount trialEnd createdAt review abuser bankVerified')
    .lean();

  const [totals, validations] = await Promise.all([
    Merchant.aggregate([{ $group: { _id: '$decision', n: { $sum: 1 } } }]),
    Validation.aggregate([{ $group: { _id: '$decision', n: { $sum: 1 }, avg: { $avg: '$score' } } }]),
  ]);

  res.json({
    signups: signups.map((s) => ({ ...s, deviceId: s.deviceId?.slice(0, 10), cardFingerprint: s.cardFingerprint?.slice(0, 8) })),
    totals: Object.fromEntries(totals.map((t) => [t._id || 'unknown', t.n])),
    validations,
  });
});

export default r;
