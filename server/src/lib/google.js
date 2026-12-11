import { config } from '../config.js';
import { osmValidate } from './osm.js';

const ENDPOINT = 'https://addressvalidation.googleapis.com/v1:validateAddress';

/**
 * input: { addressLines: string[] | string, regionCode?: 'GB'|'US'|..., locality?, postalCode?, administrativeArea? }
 * returns raw Google `result` object (verdict, address, geocode, ...)
 */
export async function googleValidate(input) {
  const address = toPostalAddress(input);
  // Provider: Google (if key) -> OpenStreetMap (free, default) -> mock (tests / offline)
  if (!config.googleKey) {
    return process.env.ADDRESS_PROVIDER === 'mock' ? mockValidate(address) : osmValidate(address);
  }

  const res = await fetch(`${ENDPOINT}?key=${config.googleKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, enableUspsCass: address.regionCode === 'US' }),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error?.message || 'Google validation failed');
    err.status = res.status === 400 ? 422 : 502;
    throw err;
  }
  return data.result;
}

export function toPostalAddress(input = {}) {
  const lines = Array.isArray(input.addressLines)
    ? input.addressLines
    : String(input.addressLines || input.address || '').split(/\n|,(?=\s*\S)/);
  const a = { addressLines: lines.map((l) => l.trim()).filter(Boolean) };
  if (input.regionCode) a.regionCode = String(input.regionCode).toUpperCase();
  if (input.locality) a.locality = input.locality;
  if (input.postalCode) a.postalCode = input.postalCode;
  if (input.administrativeArea) a.administrativeArea = input.administrativeArea;
  return a;
}

/* ---------- MOCK MODE (no Google key) — shaped like the real response ---------- */
function mockValidate(address) {
  const text = [...address.addressLines, address.locality, address.postalCode].filter(Boolean).join(', ');
  const hasNumber = /\b\d+[a-z]?\b/i.test(address.addressLines[0] || '');
  const hasPostal = /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}|\d{5,6})\b/i.test(text);
  const words = text.split(/[\s,]+/).filter(Boolean);
  const components = [
    comp('street_number', hasNumber ? (address.addressLines[0].match(/\d+[a-z]?/i) || [''])[0] : '', hasNumber ? 'CONFIRMED' : null),
    comp('route', words.slice(hasNumber ? 1 : 0, 3).join(' '), 'CONFIRMED'),
    comp('locality', address.locality || words.at(-2) || '', 'UNCONFIRMED_BUT_PLAUSIBLE'),
    comp('postal_code', hasPostal ? text.match(/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}|\d{5,6})\b/i)[0].toUpperCase() : '', hasPostal ? 'CONFIRMED' : null),
  ].filter((c) => c.confirmationLevel);
  const missing = [];
  if (!hasNumber) missing.push('street_number');
  if (!hasPostal) missing.push('postal_code');
  return {
    _mock: true,
    verdict: {
      inputGranularity: hasNumber ? 'PREMISE' : 'ROUTE',
      validationGranularity: hasNumber && hasPostal ? 'PREMISE' : hasPostal ? 'ROUTE' : 'LOCALITY',
      geocodeGranularity: 'PREMISE',
      addressComplete: missing.length === 0,
      hasUnconfirmedComponents: true,
      possibleNextAction: missing.length ? 'FIX' : 'CONFIRM',
    },
    address: {
      formattedAddress: text,
      addressComponents: components,
      missingComponentTypes: missing,
      unconfirmedComponentTypes: ['locality'],
    },
    geocode: { location: { latitude: 51.5, longitude: -0.12 }, placeId: 'mock_' + Buffer.from(text.toLowerCase()).toString('base64').slice(0, 24) },
  };
}
const comp = (type, text, level) => ({ componentType: type, componentName: { text }, confirmationLevel: level });
