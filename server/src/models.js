import mongoose from 'mongoose';

const merchantSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    emailNormalized: { type: String, index: true },
    passwordHash: { type: String, required: true },
    company: String,
    apiKey: { type: String, unique: true, index: true },

    // Billing
    stripeCustomerId: String,
    subscriptionId: String,
    status: {
      type: String,
      enum: ['pending', 'trialing', 'active', 'past_due', 'canceled', 'blocked'],
      default: 'pending',
    },
    trialEnd: Date,

    // TrialShield signals
    trialEligible: { type: Boolean, default: false },
    hadTrial: { type: Boolean, default: false },
    riskScore: { type: Number, default: 0 },
    riskReasons: [String],
    decision: { type: String, enum: ['trial', 'no_trial', 'blocked'] },
    signupIp: { type: String, index: true },
    deviceId: { type: String, index: true },
    billingPlaceId: { type: String, index: true },
    billingAddress: String,
    cardFingerprint: { type: String, index: true },

    usageCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const validationSchema = new mongoose.Schema(
  {
    merchantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Merchant', index: true },
    input: String,
    formattedAddress: String,
    regionCode: String,
    score: Number,
    decision: String,
    placeId: String,
    outcome: { type: String, enum: ['delivered', 'failed', null], default: null },
  },
  { timestamps: true }
);

// Cross-merchant delivery outcomes per address ("Radar for addresses")
const reputationSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, index: true }, // Google placeId or normalized address
    delivered: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    merchants: [{ type: mongoose.Schema.Types.ObjectId }],
    lastReason: String,
  },
  { timestamps: true }
);

export const Reputation = mongoose.model('Reputation', reputationSchema);

// Small key/value store (e.g. Stripe webhook secret created at boot)
export const Setting = mongoose.model(
  'Setting',
  new mongoose.Schema({ key: { type: String, unique: true }, value: mongoose.Schema.Types.Mixed })
);

export const Merchant = mongoose.model('Merchant', merchantSchema);
export const Validation = mongoose.model('Validation', validationSchema);
