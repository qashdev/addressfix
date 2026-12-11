import Stripe from 'stripe';
import { config, stripeEnabled } from '../config.js';

export const stripe = stripeEnabled() ? new Stripe(config.stripeKey) : null;

/** Records one billable validation on the Stripe meter (fire-and-forget). */
export function recordUsage(customerId, value = 1) {
  if (!stripe || !customerId) return;
  stripe.billing.meterEvents
    .create({
      event_name: config.meterEvent,
      payload: { stripe_customer_id: customerId, value: String(value) },
    })
    .catch((e) => console.error('[meter]', e.message));
}
