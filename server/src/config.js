import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/addressfix',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret',
  adminKey: process.env.ADMIN_KEY || 'dev-admin',
  webUrl: process.env.WEB_URL || 'http://localhost:3000',
  googleKey: process.env.GOOGLE_API_KEY || '',
  stripeKey: process.env.STRIPE_SECRET_KEY || '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  stripePriceId: process.env.STRIPE_PRICE_ID || '',
  meterEvent: process.env.STRIPE_METER_EVENT || 'address_validation',
  trialDays: Number(process.env.TRIAL_DAYS || 30),
};

export const stripeEnabled = () => config.stripeKey.startsWith('sk_');
