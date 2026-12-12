import { stripe } from './stripe.js';
import { config } from '../config.js';

/* The demo shop's own £30 order payment (separate from AddressFix's metered API billing). */
export const AMOUNT = 3000; // £30.00
export const fake = new Map(); // when Stripe isn't configured

export async function authorise(description, name = 'Demo Customer', country = 'GB') {
  if (!stripe) {
    const id = 'pi_sim_' + Date.now();
    fake.set(id, 'requires_capture');
    return { id, status: 'requires_capture', simulated: true };
  }
  const pi = await stripe.paymentIntents.create({
    amount: AMOUNT,
    currency: 'gbp',
    capture_method: 'manual',
    payment_method: 'pm_card_visa', // test card
    payment_method_types: ['card'],
    confirm: true,
    description,
    // Indian Stripe accounts (RBI) require 3-D Secure: send the shopper to Stripe's auth page, then back to the demo
    return_url: `${config.webUrl}/demo`,
    shipping: { name: String(name).slice(0, 100) || 'Demo Customer', address: { line1: description.slice(0, 200), country: String(country || 'GB').toUpperCase() } },
  });
  return { id: pi.id, status: pi.status, redirectUrl: pi.next_action?.redirect_to_url?.url || null };
}

export async function capture(id) {
  if (!stripe || id.startsWith('pi_sim_')) return { id, status: 'succeeded', simulated: true };
  const pi = await stripe.paymentIntents.capture(id);
  return { id: pi.id, status: pi.status };
}

export async function release(id) {
  if (!stripe || id.startsWith('pi_sim_')) return { id, status: 'canceled', simulated: true };
  const pi = await stripe.paymentIntents.cancel(id);
  return { id: pi.id, status: pi.status };
}
