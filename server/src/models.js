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
    decision: { type: String, enum: ['trial', 'verify', 'no_trial', 'blocked'] },
    // Verify-don't-block
    bankVerified: { type: Boolean, default: false },
    review: {
      status: { type: String, enum: ['none', 'pending', 'approved', 'denied'], default: 'none' },
      message: String,
      at: Date,
    },
    abuser: { type: Boolean, default: false },
    signupIp: { type: String, index: true },
    deviceId: { type: String, index: true },
    billingPlaceId: { type: String, index: true },
    billingAddress: String,
    cardFingerprint: { type: String, index: true },

    usageCount: { type: Number, default: 0 },
    creditCents: { type: Number, default: 0 },
    isDemo: { type: Boolean, default: false },
    testCreditGranted: { type: Boolean, default: false },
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
    // billing + customer-facing advice (store owner console)
    chargedCents: { type: Number, default: 0 },
    balanceAfterCents: Number,
    billingNote: String,
    level: String,
    issues: [String],
    suggested: String,
    customerName: String,
    source: String,
    order: { id: String, status: String, amount: Number, currency: String },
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

// Signals an admin approved as legitimately shared (office network, family device, shared building)
export const Trust = mongoose.model(
  'Trust',
  new mongoose.Schema({ type: String, value: { type: String, index: true }, note: String }, { timestamps: true })
);

// Small key/value store (e.g. Stripe webhook secret created at boot)
export const Setting = mongoose.model(
  'Setting',
  new mongoose.Schema({ key: { type: String, unique: true }, value: mongoose.Schema.Types.Mixed })
);

export const Merchant = mongoose.model('Merchant', merchantSchema);
export const Validation = mongoose.model('Validation', validationSchema);
