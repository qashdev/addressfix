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
  const sector = comp('sublocality_level_2');
  const line1Off = comp('line1_unmatched');
  const city = comp('locality') || comp('postal_town');
  const state = comp('administrative_area_level_1');
  const pc = comp('postal_code');
  const missing = result.missing || [];
  const issues = [];

  if (missing.includes('Street')) issues.push({ kind: 'error', text: "We couldn't find this street. Please check the spelling." });
  const typedSector = (typed.line1 || '').match(/\bsec(?:tor)?[\s.-]*\d{1,3}[a-z]?\b/i)?.[0];
  if (sector?.status === 'suspicious')
    issues.push({ kind: 'warn', text: `${building?.value || 'This address'} is in ${sector.value}${typedSector ? `, not ${typedSector}` : ''}. Please check the sector.` });
  const placeName = building?.value || area?.value || road?.value || 'this place';
  if (line1Off?.status === 'suspicious')
    issues.push({ kind: 'warn', text: `We couldn't find "${line1Off.value}" at ${placeName}. If it's your building or society name that's fine, otherwise please check address line 1.` });
  if (city?.status === 'suspicious' && typed.city)
    issues.push({ kind: 'warn', text: `${placeName === 'this place' ? 'This address' : placeName} is in ${city.value}, not ${typed.city}. Please check the city.` });
  if (area?.status === 'corrected') issues.push({ kind: 'fix', text: `Did you mean ${area.value}?` });
  if (building?.status === 'corrected') issues.push({ kind: 'fix', text: `Did you mean ${building.value}?` });
  if (road?.status === 'corrected') issues.push({ kind: 'fix', text: `Did you mean ${road.value}?` });
  if (road?.status === 'suspicious')
    issues.push({ kind: 'error', text: `We couldn't find this street${city?.value ? ' in ' + city.value : ''}. Please check the spelling.` });
  if (area?.status === 'suspicious')
    issues.push({ kind: 'error', text: "We couldn't find this area or locality. Please check the spelling." });
  if (missing.includes('House / street number')) issues.push({ kind: 'error', text: 'Add your house or flat number so the courier can find your door.' });
  else if (num?.status === 'unconfirmed') issues.push({ kind: 'tip', text: `We couldn't confirm house number ${num.value} on the map. Please double-check it.` });
  if (pc?.status === 'suspicious') issues.push({ kind: 'warn', text: `Your postcode doesn't match this street. Did you mean ${pc.value}?` });
  else if (missing.includes('Postcode / ZIP'))
    issues.push(typed.postcode
      ? { kind: 'warn', text: `We couldn't confirm ${typed.postcode} for this address. Please check the PIN / postcode.` }
      : { kind: 'error', text: 'Add your PIN / postcode.' });
  if (state?.status === 'suspicious' && typed.state)
    issues.push({ kind: 'warn', text: `This address is in ${state.value}, not ${typed.state}. Please check the state.` });
  if (city?.status === 'corrected') issues.push({ kind: 'fix', text: `Did you mean ${city.value}?` });
  if (result.history?.failed > result.history?.delivered)
    issues.push({ kind: 'warn', text: 'Deliveries to this address have failed before. Please double-check the flat or house number.' });
  if (!issues.length && result.score < 85) issues.push({ kind: 'tip', text: 'We could only partly confirm this address. Please check it before paying.' });

  // One-click suggestion: fix only the wrong words inside what the customer typed. Never drop their details.
  let suggested = null;
  const fixes = [];
  let line1 = typed.line1 || '';
  for (const c of [road, area, building]) {
    if (c?.status !== 'corrected') continue;
    const fixed = replaceFuzzy(line1, c.value);
    if (fixed && fixed !== line1) { line1 = fixed; fixes.push(c.value); }
  }
  if (sector?.status === 'suspicious' && typedSector) { line1 = line1.replace(typedSector, sector.value); fixes.push(sector.value); }
  const newPostcode = pc?.status === 'suspicious' ? pc.value : typed.postcode || '';
  const newCity = city?.status === 'corrected' || (city?.status === 'suspicious' && typed.city) ? city.value : typed.city || '';
  const newState = state?.status === 'suspicious' && typed.state ? state.value : typed.state || '';
  if (fixes.length || norm(newPostcode) !== norm(typed.postcode) || norm(newCity) !== norm(typed.city) || norm(newState) !== norm(typed.state)) {
    suggested = { line1, city: newCity, state: newState, postcode: newPostcode };
  }

  const hasError = issues.some((i) => i.kind === 'error') || road?.status === 'suspicious' || area?.status === 'suspicious';
  const hasWarn = issues.some((i) => i.kind === 'warn' || i.kind === 'fix');
  const level = hasError || result.score < 60 ? 'risky' : hasWarn || result.score < 75 ? 'check' : 'good';
  const headline = {
    good: 'Your address looks good',
    check: 'Please check your address',
    risky: 'This address may not be deliverable',
  }[level];

  // Delivery score shown to people: the map-match score minus what we found, kept inside the verdict's band
  const PENALTY = { error: 30, warn: 20, fix: 12, tip: 4 };
  const raw = (result.score ?? 0) - issues.reduce((t, i) => t + (PENALTY[i.kind] || 0), 0);
  const band = { good: [85, 100], check: [60, 84], risky: [5, 59] }[level];
  const score = Math.round(Math.min(band[1], Math.max(band[0], raw)));

  return { level, headline, issues, suggested, score };
}

/* Replace the words the customer misspelled with the corrected name, in place.
   "221b baker stret, Marylebone" + "Baker Street" -> "221b Baker Street, Marylebone". Returns null if not found. */
const sim = (a, b) => {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - dp[a.length][b.length] / Math.max(a.length, b.length);
};
export function replaceFuzzy(text, value) {
  const tokens = text.split(/(\s+)/); // keep spacing
  const idx = tokens.map((t, i) => (/\S/.test(t) ? i : -1)).filter((i) => i >= 0);
  const target = value.split(/\s+/).length;
  let best = null;
  for (const n of [target, target - 1, target + 1].filter((n) => n > 0)) {
    for (let s = 0; s + n <= idx.length; s++) {
      const words = idx.slice(s, s + n).map((i) => tokens[i]);
      const phrase = words.join(' ').replace(/[,.;]+$/, '');
      const score = sim(phrase, value);
      if (score >= 0.6 && (!best || score > best.score)) best = { s, n, score, trail: (words.at(-1).match(/[,.;]+$/) || [''])[0] };
    }
  }
  if (!best) return null;
  const first = idx[best.s], last = idx[best.s + best.n - 1];
  return [...tokens.slice(0, first), value + best.trail, ...tokens.slice(last + 1)].join('');
}
