import mongoose from 'mongoose';

const merchantSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    company: String,
    apiKey: { type: String, unique: true, index: true },

    // Billing
    stripeCustomerId: String,
    subscriptionId: String,
    status: {
      type: String,
      enum: ['pending', 'active', 'past_due', 'canceled'],
      default: 'pending',
    },
    // Card saved with Checkout in setup mode (nothing charged at signup)
    paymentMethodId: String,
    cardBrand: String,
    cardLast4: String,

    usageCount: { type: Number, default: 0 },
    isDemo: { type: Boolean, default: false },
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

// Invoices Stripe raised for a merchant (threshold auto-charges + month-end), mirrored from webhooks
export const Charge = mongoose.model(
  'Charge',
  new mongoose.Schema(
    {
      merchantId: { type: mongoose.Schema.Types.ObjectId, index: true },
      invoiceId: { type: String, unique: true },
      number: String,
      amountCents: Number,
      currency: String,
      status: String, // paid | open | payment_failed
      reason: String, // subscription_threshold | subscription_cycle
      hostedUrl: String,
      at: Date,
    },
    { timestamps: true }
  )
);

// Small key/value store (e.g. Stripe webhook secret created at boot)
export const Setting = mongoose.model(
  'Setting',
  new mongoose.Schema({ key: { type: String, unique: true }, value: mongoose.Schema.Types.Mixed })
);

export const Merchant = mongoose.model('Merchant', merchantSchema);
export const Validation = mongoose.model('Validation', validationSchema);
