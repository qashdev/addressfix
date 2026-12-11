/**
 * Turns a technical score into friendly, customer-facing advice.
 * We never decide for the shopper — we explain the issue and offer a one-click fix.
 */
const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

export function adviseCustomer(result, typed = {}) {
  const comp = (type) => result.components?.find((c) => c.type === type);
  const num = comp('street_number');
  const road = comp('route');
  const area = comp('sublocality_level_1');
  const building = comp('premise');
  const city = comp('locality') || comp('postal_town');
  const pc = comp('postal_code');
  const missing = result.missing || [];
  const issues = [];

  if (missing.includes('Street')) issues.push({ kind: 'error', text: "We couldn't find this street. Please check the spelling." });
  if (road?.status === 'corrected') issues.push({ kind: 'fix', text: `Did you mean ${road.value}?` });
  if (road?.status === 'suspicious')
    issues.push({ kind: 'error', text: `We couldn't find this street${city?.value ? ' in ' + city.value : ''}. Please check the spelling.` });
  if (area?.status === 'suspicious')
    issues.push({ kind: 'error', text: "We couldn't find this area or locality. Please check the spelling." });
  if (missing.includes('House / street number')) issues.push({ kind: 'error', text: 'Add your house or flat number so the courier can find your door.' });
  else if (num?.status === 'unconfirmed') issues.push({ kind: 'tip', text: `We couldn't confirm house number ${num.value} on the map. Please double-check it.` });
  if (pc?.status === 'suspicious') issues.push({ kind: 'warn', text: `Your postcode doesn't match this street. Did you mean ${pc.value}?` });
  else if (missing.includes('Postcode / ZIP')) issues.push({ kind: 'error', text: 'Add your postcode / ZIP code.' });
  if (city?.status === 'corrected') issues.push({ kind: 'fix', text: `Did you mean ${city.value}?` });
  if (result.history?.failed > result.history?.delivered)
    issues.push({ kind: 'warn', text: 'Deliveries to this address have failed before. Please double-check the flat or house number.' });
  if (!issues.length && result.score < 85) issues.push({ kind: 'tip', text: 'We could only partly confirm this address. Please check it before paying.' });

  // One-click suggestion (only when we actually know a better version)
  let suggested = null;
  const place = building ? null : road || area;
  if (place && place.status !== 'suspicious') {
    const s = {
      line1: road ? [num?.value, road.value].filter(Boolean).join(' ') : [num?.value, area.value].filter(Boolean).join(', '),
      city: city?.value || typed.city || '',
      postcode: pc?.value || typed.postcode || '',
    };
    const changed = norm(s.line1) !== norm(typed.line1) || norm(s.postcode) !== norm(typed.postcode) || norm(s.city) !== norm(typed.city);
    if (changed) suggested = s;
  }

  const hasError = issues.some((i) => i.kind === 'error') || road?.status === 'suspicious' || area?.status === 'suspicious';
  const hasWarn = issues.some((i) => i.kind === 'warn' || i.kind === 'fix');
  const level = hasError || result.score < 60 ? 'risky' : hasWarn || result.score < 75 ? 'check' : 'good';
  const headline = {
    good: 'Your address looks good',
    check: 'Please check your address',
    risky: 'This address may not be deliverable',
  }[level];

  return { level, headline, issues, suggested };
}
