/**
 * OpenStreetMap Nominatim provider — free, no API key.
 * Returns a Google-Address-Validation-shaped `result` so scoreAddress() works unchanged.
 * Usage policy: max 1 req/sec, identify with a User-Agent. We cache + serialize requests.
 */
const BASE = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org';
const UA = 'AddressFix/1.0 (hackathon demo; contact: qasirkhan9852@gmail.com)';
const cache = new Map();
let queue = Promise.resolve();
let last = 0;

const norm = (s = '') => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

function throttled(url) {
  const run = async () => {
    const wait = Math.max(0, 1100 - (Date.now() - last));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' } });
    if (!res.ok) throw Object.assign(new Error(`OpenStreetMap error ${res.status}`), { status: 502 });
    return res.json();
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

// Photon (komoot) — OSM data, fuzzy matching, friendlier to cloud IPs than Nominatim
const PHOTON = (process.env.PHOTON_URL || 'https://photon.komoot.io').replace(/\/$/, '');
const OSM_TYPE = { N: 'node', W: 'way', R: 'relation' };

async function photonSearch(q, cc) {
  const params = new URLSearchParams({ q, limit: '5', lang: 'en' });
  const res = await fetch(`${PHOTON}/api/?${params}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw Object.assign(new Error(`Photon ${res.status} ${body.slice(0, 80)}`), { status: 502 });
  }
  const data = await res.json();
  const feats = (data?.features || []).filter((f) => !cc || f.properties?.countrycode?.toUpperCase() === cc.toUpperCase());
  return feats.map(mapPhoton);
}

function mapPhoton(f) {
  const p = f.properties;
  const isArea = ['locality', 'district', 'neighbourhood', 'suburb'].includes(p.type) || ['city_block', 'neighbourhood', 'quarter', 'suburb', 'residential'].includes(p.osm_value);
  const area = isArea ? [p.name, p.district !== p.name ? p.district : null].filter(Boolean).join(', ') : p.street ? null : p.district || p.locality;
  return {
    osm_type: OSM_TYPE[p.osm_type] || p.osm_type,
    osm_id: p.osm_id,
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    address: {
      house_number: p.housenumber,
      road: p.street || (p.type === 'street' ? p.name : undefined),
      area: area || undefined,
      areaName: isArea ? p.name : undefined,
      building: p.type === 'house' && p.name && !p.housenumber && !LANDMARK.test(p.name) &&
        !['railway', 'public_transport', 'highway', 'landuse', 'leisure', 'natural', 'place', 'boundary', 'waterway', 'junction'].includes(p.osm_key) ? p.name : undefined,
      sublocality: !isArea ? [p.locality, p.district].filter(Boolean).join(', ') || undefined : undefined,
      city: p.city || (['city', 'town', 'village'].includes(p.type) ? p.name : undefined) || p.county || (isArea ? p.state : p.district),
      places: [p.city, p.county, p.district, p.locality, p.state, p.name].filter(Boolean),
      state: p.state,
      postcode: p.postcode,
      country: p.country,
      country_code: p.countrycode?.toLowerCase(),
    },
  };
}

async function nominatimSearch(q, cc) {
  return [await nominatimOne(q, cc)].filter(Boolean);
}
async function nominatimOne(q, cc) {
  const params = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', limit: '1' });
  if (cc) params.set('countrycodes', cc.toLowerCase());
  const data = await throttled(`${BASE}/search?${params}`);
  const h = data?.[0];
  if (h?.address && !h.address.road) h.address.area = [h.address.neighbourhood || h.address.quarter, h.address.suburb].filter(Boolean).join(', ') || undefined;
  return h || null;
}

async function search(q, cc, allowFallback = true) {
  const key = `${cc}|${q}`;
  if (cache.has(key)) return cache.get(key);
  let hit;
  try {
    hit = await photonSearch(q, cc);
  } catch (e1) {
    console.error('[photon]', e1.message, e1.cause?.code || '');
    if (!allowFallback) throw e1; // only the first search may use the slow (1 req/s) Nominatim backup
    try {
      hit = await nominatimSearch(q, cc);
    } catch (e2) {
      throw Object.assign(
        new Error(`Address lookup unavailable (photon: ${e1.message}${e1.cause?.code ? ' ' + e1.cause.code : ''}; nominatim: ${e2.message})`),
        { status: 502 }
      );
    }
  }
  cache.set(key, hit);
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return hit;
}

// Fuzzy "did the customer mean this street?" check (handles typos like stret/streat, baker/bakr)
const GENERIC = new Set(['street', 'st', 'road', 'rd', 'avenue', 'ave', 'lane', 'ln', 'drive', 'dr', 'way', 'place', 'pl', 'court', 'ct', 'close', 'square', 'sq', 'boulevard', 'blvd', 'the', 'north', 'south', 'east', 'west', 'nw', 'ne', 'sw', 'se', 'northwest', 'northeast', 'southwest', 'southeast', 'n', 's', 'e', 'w', 'marg', 'layout', 'extension', 'extn', 'main', 'cross', 'strasse', 'straße', 'rue', 'calle', 'via']);
function lev(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
const words = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
export function streetLooksTyped(road, input) {
  const typed = words(input);
  const nums = words(road).filter((w) => /^\d{1,4}[a-z]?$/.test(w));
  if (nums.length && /\d/.test(input) && !nums.some((n) => typed.includes(n))) return false;
  // block / pocket / sector letters: "Pocket K" must not match "k-pocket ... Pocket N"
  const rw = words(road);
  for (let i = 0; i < rw.length; i++)
    if (rw[i].length === 1 && /^(pocket|block|sector|phase|blk|pkt|tower|wing)$/.test(rw[i - 1] || rw[i + 1] || '') && !typed.includes(rw[i])) return false;
  const core = rw.filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w));
  if (!core.length) return rw.some((w) => /[a-z]{3,}/.test(w)) && rw.every((w) => /^\d+$/.test(w) || typed.includes(w)); // "17" alone never matches
  return core.every((c) => typed.some((t) => t === c || (c.length >= 4 && 1 - lev(c, t) / Math.max(c.length, t.length) >= 0.7)));
}

// Address parts worth searching for: skip house numbers, floors and landmarks ("opposite Reliance Fresh")
const NOISE = /^(?:#?\s*[a-z]?-?\d+[a-z]?(?:\/\d+)?|(?:\d+(?:st|nd|rd|th)?|ground|first|second|third|top)\s+floor|floor\s*\d+|(?:opp(?:osite)?|near|nr|behind|next to|beside|above|below|landmark)\b.*|(?:flat|house|h\.?\s*no|plot|unit|apt|door|shop)\b.*)$/i;
function usefulVariants(segs, postcode, city) {
  const useful = segs.map((x) => x.trim())
    .filter((x, i) => /[a-z]{3,}/i.test(x) && !NOISE.test(segs[i].trim()) && !(city && norm(x) === norm(city)));
  const tail = postcode || city;
  if (!tail) return [];
  const out = [];
  for (let i = 0; i + 1 < useful.length && out.length < 3; i++) out.push(`${useful[i]}, ${useful[i + 1]}, ${tail}`);
  for (const u of useful.slice(0, 6)) out.push(`${u}, ${tail}`);
  if (postcode && city) for (const u of useful.slice(0, 3)) out.push(`${u}, ${city}`);
  return out;
}

export function extractHouseNumber(text = '') {
  const pats = [
    /\b(?:house|h|plot|flat|apt|apartment|door|unit|shop)\s*\.?\s*(?:no|number|num)?\s*\.?\s*[:#-]?\s*([a-z]?\s?-?\s?\d+[a-z]?(?:\/\d+[a-z]?)?)\b/i,
    /(?:^|[\s,])([a-z]{1,2}\s?-\s?\d+[a-z]?(?:\/\d+)?)\b/i,
    /#\s*(\d+[a-z]?(?:\/\d+)?)\b/i,
    /^\s*(\d+[a-z]?(?:\/\d+)?)\b/i,
  ];
  for (const re of pats) {
    const m = text.match(re);
    if (m) return m[1].replace(/\s+/g, '').toUpperCase().replace(/^(\d+)([A-Z])$/, (_, n, l) => n + l.toLowerCase());
  }
  return null;
}

const US_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const IN_STATES = { AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam', BR: 'Bihar', CG: 'Chhattisgarh', CT: 'Chhattisgarh', GA: 'Goa', GJ: 'Gujarat', HR: 'Haryana', HP: 'Himachal Pradesh', JH: 'Jharkhand', KA: 'Karnataka', KL: 'Kerala', MP: 'Madhya Pradesh', MH: 'Maharashtra', MN: 'Manipur', ML: 'Meghalaya', MZ: 'Mizoram', NL: 'Nagaland', OD: 'Odisha', OR: 'Odisha', PB: 'Punjab', RJ: 'Rajasthan', SK: 'Sikkim', TN: 'Tamil Nadu', TG: 'Telangana', TS: 'Telangana', TR: 'Tripura', UP: 'Uttar Pradesh', UK: 'Uttarakhand', UT: 'Uttarakhand', WB: 'West Bengal', DL: 'Delhi', JK: 'Jammu and Kashmir', LA: 'Ladakh', CH: 'Chandigarh', PY: 'Puducherry', AN: 'Andaman and Nicobar Islands', DN: 'Dadra and Nagar Haveli and Daman and Diu', LD: 'Lakshadweep' };
export function expandState(s, cc) {
  const t = String(s).trim();
  const map = String(cc || '').toUpperCase() === 'IN' ? IN_STATES : String(cc || '').toUpperCase() === 'US' ? US_STATES : null;
  return (map && map[t.toUpperCase()]) || t;
}
const STATE_ALIASES = [['orissa', 'odisha'], ['nctofdelhi', 'delhi'], ['newdelhi', 'delhi'], ['pondicherry', 'puducherry'], ['uttaranchal', 'uttarakhand']];
const stateKey = (x) => { const n = norm(x).replace(/^(state|stateof)/, ''); const a = STATE_ALIASES.find((g) => g.some((y) => n === y)); return a ? a[1] : n; };
export const sameState = (a, b) => { const x = stateKey(a), y = stateKey(b); return x === y || x.includes(y) || y.includes(x); };

// "Ave NW" and "Avenue Northwest" are the same street: abbreviations are not typos
const ABBR = { st: 'street', rd: 'road', ave: 'avenue', av: 'avenue', blvd: 'boulevard', ln: 'lane', dr: 'drive', ct: 'court', pl: 'place', sq: 'square',
  hwy: 'highway', pkwy: 'parkway', ter: 'terrace', cres: 'crescent', nw: 'northwest', ne: 'northeast', sw: 'southwest', se: 'southeast',
  n: 'north', s: 'south', e: 'east', w: 'west', mg: 'mahatmagandhi', nagar: 'nagar', sec: 'sector', ph: 'phase' };
const abbrNorm = (x = '') => String(x).toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).map((w) => ABBR[w] || w).join('');
const toks = (x = '') => String(x).toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).map((w) => ABBR[w] || w);
const typedHas = (input, value) => {
  if (norm(input).includes(norm(value)) || abbrNorm(input).includes(abbrNorm(value))) return true;
  const have = new Set(toks(input));
  const all = toks(value);
  const need = all.filter((w) => !GENERIC.has(w)); // "BTM 1st Stage" == "BTM Layout 1st Stage"
  if (!need.length || !need.every((w) => have.has(w))) return false;
  // a generic word left out is fine (Layout), a misspelled one is a typo ("stret" -> Street)
  for (const g of all.filter((w) => GENERIC.has(w) && !have.has(w)))
    for (const t of have) if (!GENERIC.has(t) && !need.includes(t) && t.length > 2 && 1 - lev(t, g) / Math.max(t.length, g.length) >= 0.6) return false;
  return true;
};

// Junctions and landmarks are where you *are near*, not where a parcel is delivered
const LANDMARK = /\b(chowk|chauraha|circle|junction|crossing|roundabout|metro|station|stop|flyover|signal|toll|gate|chowraha|tiraha|bus stand|depot)\b/i;

// "MG" or "17" is not a building name; need at least 4 letters
const realName = (n) => !!n && words(n).filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w)).join('').replace(/[^a-z]/g, '').length >= 4; // "MG road" -> "mg" -> no

const CITY_ALIASES = [['gurgaon', 'gurugram'], ['bangalore', 'bengaluru'], ['bombay', 'mumbai'], ['calcutta', 'kolkata'],
  ['madras', 'chennai'], ['poona', 'pune'], ['newdelhi', 'delhi'], ['trivandrum', 'thiruvananthapuram'], ['mysore', 'mysuru'], ['baroda', 'vadodara']];
const cityKey = (c) => { const n = norm(c); const hit = CITY_ALIASES.find((g) => g.some((x) => n.includes(x))); return hit ? hit[1] : n; };
// Same postal area: identical, or a neighbouring code (IN 122001 vs 122002, US 20500 vs 20501)
export const nearPostcode = (a = '', b = '') => { const x = norm(a), y = norm(b); return x === y || (x.length >= 5 && x.length === y.length && x.slice(0, -1) === y.slice(0, -1)); };
function inTypedArea(h, typedCity, typedPostcode, inputText) {
  const a = h.address || {};
  if (typedPostcode && a.postcode && norm(a.postcode).slice(0, 3) === norm(typedPostcode).slice(0, 3)) return true;
  const places = [...(a.places || []), a.city, a.town, a.village, a.county, a.state_district, a.suburb, a.state].filter(Boolean);
  if (!places.length) return true;
  if (typedCity) {
    const want = cityKey(typedCity);
    return places.some((pl) => { const k = cityKey(pl); return k.includes(want) || want.includes(k); });
  }
  if (!typedPostcode) return true;
  // city only written inside the address lines: one of the result's place names must appear there
  const text = cityKey(inputText);
  return places.some((pl) => text.includes(cityKey(pl)));
}

const POSTCODE_RE = /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}|\d{5}(?:-\d{4})?|\d{6}|[A-Z]\d[A-Z]\s?\d[A-Z]\d|\d{4})\b/i;

export async function osmValidate(address) {
  const lines = address.addressLines || [];
  const typedState = address.administrativeArea ? expandState(address.administrativeArea, address.regionCode) : null;
  const input = [...lines, address.locality, typedState, address.postalCode].filter(Boolean).join(', ');
  const cc = address.regionCode;
  const inputNumber = extractHouseNumber(lines[0] || '') || extractHouseNumber(lines[1] || '');
  const afterNumber = inputNumber ? input.replace(/^\s*\d+[a-z]?\b/i, '') : input;
  const pcMatches = [...afterNumber.matchAll(new RegExp(POSTCODE_RE.source, 'gi'))].map((m) => m[0]);
  const inputPostcode = pcMatches.at(-1) || null;

  // Try progressively looser queries (OSM has no spell-correction)
  const segments = input.split(',').map((s) => s.trim()).filter(Boolean);
  const withoutPostcode = inputPostcode ? input.replace(inputPostcode, '').replace(/[,\s]+$/, '').trim() : null;
  const linesText = lines.join(', ');
  const lineSegs = linesText.split(',').map((x) => x.trim()).filter(Boolean);
  const city = address.locality;
  const variants = [...new Set([
    input,
    withoutPostcode,
    ...usefulVariants(lineSegs, inputPostcode, city),
    inputPostcode && segments.length > 1 ? `${segments[0]}, ${inputPostcode}` : null,
    segments.slice(0, 2).join(', '),
    inputPostcode,
    segments.slice(1).join(', '),
  ].filter(Boolean))];

  // Prefer a hit whose street actually resembles what the customer typed;
  // a different street that merely shares the postcode is not a "correction".
  let hit = null;
  let fallback = null;
  let stateFallback = null;
  // Rank candidates: same postcode as typed > neighbouring postcode > no postcode > different postcode
  const pcRank = (h) => {
    const pc = h.address?.postcode;
    if (!inputPostcode || !pc) return 1;
    if (norm(pc) === norm(inputPostcode)) return 3;
    return nearPostcode(pc, inputPostcode) ? 2 : 0;
  };
  let bestRank = -1;
  // All searches run in parallel (was one after another: up to ~16 round trips), then ranked in order
  const settled = await Promise.all(variants.slice(0, 14).map((v, i) => search(v, cc, i === 0).catch((e) => e)));
  if (settled.length && settled.every((r) => r instanceof Error)) throw settled[0];
  outer: for (const res of settled) {
    if (res instanceof Error) continue;
    for (const h of res || []) {
      // compare names against what's in the address lines (not the City field: "Gurugram Road" != "Gurugram")
      const b = h.address?.building;
      const place = h.address?.road || h.address?.areaName || h.address?.area;
      const bOk = realName(b) && streetLooksTyped(b, lines[0] || input); // the delivery building must be in address line 1
      const nameOk = bOk || (!!place && streetLooksTyped(place, linesText || input));
      if (typedState && h.address?.state && !sameState(h.address.state, typedState)) { if (nameOk) stateFallback ||= h; continue; } // same place, other state
      if (!inTypedArea(h, address.locality, inputPostcode, input)) continue; // MG Road in Vijayawada != MG Road in Gurugram
      const ok = nameOk || !place;
      if (!ok) { fallback ||= h; continue; }
      const rank = pcRank(h) + (bOk ? 4 : 0); // a matched building beats a same-pincode road
      if (rank > bestRank) { hit = h; bestRank = rank; }
      if (rank >= 5 || (rank === 3 && !bOk) || (!inputPostcode && hit)) break outer;
    }
  }
  const stateWrong = !hit && !fallback && !!stateFallback; // the place exists, but in another state
  const streetMismatch = !hit && !!fallback;
  hit ||= fallback || stateFallback;

  if (!hit) {
    return {
      _provider: 'osm',
      verdict: { validationGranularity: 'OTHER', addressComplete: false, possibleNextAction: 'FIX' },
      address: {
        formattedAddress: input,
        addressComponents: [],
        missingComponentTypes: ['street_number', 'route', 'postal_code'],
        unresolvedTokens: segments.slice(0, 3),
      },
      geocode: null,
    };
  }

  const a = hit.address || {};
  const inNorm = norm(input);
  let locality = a.city || a.town || a.village || a.hamlet || a.municipality || a.suburb || '';
  if (locality && !inNorm.includes(norm(locality)) && a.state && inNorm.includes(norm(a.state))) locality = a.state;
  const comps = [];
  const add = (type, text, opts = {}) => {
    if (!text) return;
    const seen = inNorm.includes(norm(text));
    comps.push({
      componentType: type,
      componentName: { text },
      // A value OSM matched is real: confirmed. If the customer typed it differently, it's a correction.
      confirmationLevel: opts.level || (seen || opts.corrected ? 'CONFIRMED' : 'UNCONFIRMED_BUT_PLAUSIBLE'),
      ...(((!seen && !opts.level && !opts.corrected) || opts.added) && { inferred: true }),
      ...(opts.corrected && { spellCorrected: true }),
    });
  };

  // House number: OSM often lacks UK/IN house numbers -> keep the customer's, mark plausible
  let granularity = 'OTHER';
  const buildingMatched = realName(a.building) && streetLooksTyped(a.building, lines[0] || input);
  if (buildingMatched) {
    add('premise', a.building, { corrected: !typedHas(input, a.building) });
    if (inputNumber) add('street_number', inputNumber, { level: 'UNCONFIRMED_BUT_PLAUSIBLE' });
    granularity = 'PREMISE';
  } else if (a.house_number) {
    add('street_number', a.house_number);
    granularity = 'PREMISE';
  } else if (inputNumber && (a.road || a.area)) {
    add('street_number', inputNumber, { level: 'UNCONFIRMED_BUT_PLAUSIBLE' });
    granularity = 'PREMISE_PROXIMITY';
  } else if (a.road) granularity = 'ROUTE';
  else if (a.area) granularity = 'BLOCK';
  else if (locality) granularity = 'OTHER';

  // Road: if the customer's text didn't contain it exactly -> it's a correction
  if (buildingMatched && a.road) add('route', a.road, { level: 'CONFIRMED', added: !inNorm.includes(norm(a.road)) });
  else if (a.road && streetMismatch) add('route', a.road, { level: 'UNCONFIRMED_AND_SUSPICIOUS' });
  else if (a.road) add('route', a.road, { corrected: !typedHas(input, a.road) });
  // Area-based addressing (India "Pocket K, Sarita Vihar", Japan blocks, etc.): the area replaces the street
  if (!a.road && a.area) {
    const areaName = a.areaName || a.area.split(',')[0];
    if (streetMismatch) add('sublocality_level_1', areaName, { level: 'UNCONFIRMED_AND_SUSPICIOUS' });
    else add('sublocality_level_1', areaName, { corrected: !typedHas(input, areaName) });
  }
  // The typed city must be where this place really is ("Pocket L, Sarita Vihar" is in Delhi, not Gurugram)
  const placeNames = [...(a.places || []), a.city, a.town, a.village, a.county, a.state_district, a.suburb, a.state, locality].filter(Boolean);
  const wantCity = address.locality ? cityKey(address.locality) : null;
  const cityConflict = !!wantCity && placeNames.length > 0 &&
    !placeNames.some((pl) => { const k = cityKey(pl); return k.includes(wantCity) || wantCity.includes(k); });
  if (cityConflict) add('locality', locality || a.state, { level: 'UNCONFIRMED_AND_SUSPICIOUS' });
  else add('locality', locality, { corrected: locality && !inNorm.includes(norm(locality)) });

  // Address line 1 must point at this place too: if nothing in line 1 matches it, the match came only from line 2
  const LINE1_STOP = new Set(['house', 'flat', 'floor', 'near', 'opposite', 'behind', 'next', 'plot', 'shop', 'unit', 'apartment', 'building', 'tower', 'block', 'pocket', 'sector', 'phase', 'number', 'gali', 'lane', 'road', 'street', 'colony', 'nagar', 'apartments', 'residency', 'society', 'enclave', 'heights', 'towers', 'complex', 'manzil', 'bhawan', 'niwas', 'villa', 'floor', 'ground', 'first', 'second', 'third']);
  const hitWords = words([a.building, a.road, a.area, a.areaName, a.sublocality, ...placeNames].filter(Boolean).join(' '));
  const line1Words = lines.length > 1 ? words(lines[0]).filter((w) => /^[a-z]{4,}$/.test(w) && !LINE1_STOP.has(w) && !GENERIC.has(w)) : [];
  const near = (w) => hitWords.some((h) => h === w || (h.length > 3 && 1 - lev(w, h) / Math.max(w.length, h.length) >= 0.75));
  if (line1Words.length && !line1Words.some(near))
    add('line1_unmatched', line1Words.map((w) => (lines[0].match(new RegExp(w, 'i')) || [w])[0]).join(' '), { level: 'UNCONFIRMED_AND_SUSPICIOUS' });
  // Sector numbers must agree: "Platina Tower, Sector 528" -> the tower is in Sector 28
  const SECTOR_RE = /\bsec(?:tor)?[\s.-]*(\d{1,3}[a-z]?)\b/gi;
  const typedSectors = [...linesText.matchAll(SECTOR_RE)].map((m) => m[1].toLowerCase());
  const placeText = [a.sublocality, a.area, a.road, ...(a.places || [])].filter(Boolean).join(' ');
  const realSectors = [...placeText.matchAll(SECTOR_RE)].map((m) => m[1].toLowerCase());
  if (typedSectors.length && realSectors.length && !typedSectors.some((t) => realSectors.includes(t)))
    add('sublocality_level_2', `Sector ${realSectors[0].toUpperCase()}`, { level: 'UNCONFIRMED_AND_SUSPICIOUS' });

  if (stateWrong) add('administrative_area_level_1', a.state, { level: 'UNCONFIRMED_AND_SUSPICIOUS' });
  else add('administrative_area_level_1', a.state, { level: 'CONFIRMED', added: !typedState });

  // Postcode: conflict with customer's postcode = suspicious
  if (a.postcode) {
    if (inputPostcode && norm(inputPostcode) !== norm(a.postcode) && nearPostcode(inputPostcode, a.postcode)) {
      add('postal_code', inputPostcode.toUpperCase(), { level: 'UNCONFIRMED_BUT_PLAUSIBLE' }); // neighbouring code: keep the customer's
    } else if (inputPostcode && norm(inputPostcode) !== norm(a.postcode)) {
      add('postal_code', a.postcode, { level: 'UNCONFIRMED_AND_SUSPICIOUS' });
    } else add('postal_code', a.postcode);
  } else if (inputPostcode) {
    add('postal_code', inputPostcode.toUpperCase(), { level: 'UNCONFIRMED_BUT_PLAUSIBLE' });
  }
  add('country', a.country, { level: 'CONFIRMED', added: true });

  const missing = [];
  if (!a.house_number && !inputNumber && !buildingMatched) missing.push('street_number');
  if (!a.road && !a.area && !buildingMatched) missing.push('route');
  if (!a.postcode && !inputPostcode) missing.push('postal_code');

  const number = a.house_number || (a.road || a.area ? inputNumber : null);
  let street = a.road ? [number, a.road].filter(Boolean).join(' ') : [number, a.area].filter(Boolean).join(', ');
  if (buildingMatched) street = [number, a.building, a.road, a.sublocality].filter(Boolean).join(', ');
  const pcOut = inputPostcode && a.postcode && nearPostcode(inputPostcode, a.postcode) ? inputPostcode.toUpperCase() : a.postcode || inputPostcode?.toUpperCase();
  const formatted = [street, locality, a.state && a.state !== locality ? a.state : null, pcOut, a.country]
    .filter(Boolean)
    .join(', ');

  return {
    _provider: 'osm',
    verdict: {
      validationGranularity: granularity,
      addressComplete: missing.length === 0,
      possibleNextAction: missing.length ? 'FIX' : granularity === 'PREMISE' ? 'ACCEPT' : 'CONFIRM',
    },
    address: { formattedAddress: formatted, addressComponents: comps, missingComponentTypes: missing },
    geocode: {
      location: { latitude: Number(hit.lat), longitude: Number(hit.lon) },
      placeId: `osm_${hit.osm_type}_${hit.osm_id}${number && !a.house_number ? '_' + norm(number) : ''}`,
    },
  };
}
