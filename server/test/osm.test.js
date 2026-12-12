import test from 'node:test';
import assert from 'node:assert/strict';
import { osmValidate } from '../src/lib/osm.js';
import { scoreAddress } from '../src/lib/score.js';

const baker = [{ osm_type: 'way', osm_id: 4256045, lat: '51.5237', lon: '-0.1585',
  address: { road: 'Baker Street', suburb: 'Marylebone', city: 'London', state: 'England', postcode: 'NW1 6XE', country: 'United Kingdom', country_code: 'gb' } }];
const downing = [{ osm_type: 'node', osm_id: 1, lat: '51.5', lon: '-0.12',
  address: { house_number: '10', road: 'Downing Street', city: 'London', state: 'England', postcode: 'SW1A 2AA', country: 'United Kingdom' } }];

const toPhoton = (arr) => ({ features: arr.map((h) => ({ geometry: { coordinates: [Number(h.lon), Number(h.lat)] },
  properties: { osm_type: h.osm_type[0].toUpperCase(), osm_id: h.osm_id, housenumber: h.address.house_number, street: h.address.road,
    city: h.address.city, state: h.address.state, postcode: h.address.postcode, country: h.address.country, countrycode: 'GB' } })) });
function stub(responder) {
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(decodeURIComponent(String(url)));
    const out = responder(String(url));
    return { ok: true, json: async () => (String(url).includes('photon') ? toPhoton(out) : out) }; };
  return calls;
}

test('typo address: first query fails, looser query finds road -> corrected + confirm', async () => {
  const calls = stub((u) => (decodeURIComponent(u).includes('stret') ? [] : baker));
  const raw = await osmValidate({ addressLines: ['221b baker stret', 'london NW1 6XE'], regionCode: 'GB' });
  const r = scoreAddress(raw);
  assert.equal(raw._provider, 'osm');
  assert.ok(calls.length >= 2);
  assert.match(r.formattedAddress, /^221b Baker Street, London, England, NW1 6XE, United Kingdom$/);
  assert.ok(r.corrections.some((c) => c.includes('Baker Street')));
  assert.equal(r.decision, 'confirm');
});

test('exact house-level hit ships', async () => {
  stub(() => downing);
  const r = scoreAddress(await osmValidate({ addressLines: ['10 Downing Street, London SW1A 2AA'], regionCode: 'GB' }));
  assert.equal(r.decision, 'ship');
  assert.ok(r.score >= 85, String(r.score));
});

test('postcode conflict is suspicious', async () => {
  stub(() => downing);
  const r = scoreAddress(await osmValidate({ addressLines: ['10 Downing Street, London E1 6AN'], regionCode: 'GB' }));
  assert.notEqual(r.decision, 'ship');
  assert.ok(r.reasons.some((x) => /Postcode.*wrong/.test(x)));
});

test('nothing found -> fix', async () => {
  stub(() => []);
  const r = scoreAddress(await osmValidate({ addressLines: ['asdfgh qwerty'], regionCode: 'GB' }));
  assert.equal(r.decision, 'fix');
});

import { streetLooksTyped } from '../src/lib/osm.js';
test('street similarity: typos pass, gibberish fails', () => {
  assert.ok(streetLooksTyped('Baker Street', '221b baker stret london'));
  assert.ok(streetLooksTyped('Baker Street', '221b bakr st london'));
  assert.ok(streetLooksTyped('Downing Street', '10 downing stret'));
  assert.ok(!streetLooksTyped('Baker Street', '221b bjhfgyr stret, london NW1 6XE'));
  assert.ok(!streetLooksTyped('Brushfield Street', '10 downing street, london E1 6AN'));
});

test('gibberish street + valid postcode is NOT shipped as a correction', async () => {
  stub(() => baker); // lookup finds Baker Street by postcode
  const r = scoreAddress(await osmValidate({ addressLines: ['221b bjhfgyr stret, london NW1 6XE'], regionCode: 'GB' }));
  assert.notEqual(r.decision, 'ship');
  assert.ok(!r.corrections.some((c) => c.includes('Baker')));
  assert.ok(r.reasons.some((x) => /Street looks wrong/.test(x)));
});

test('wrong postcode: retries without it, finds real street, flags postcode', async () => {
  const brushfield = [{ osm_type: 'node', osm_id: 2, lat: '51.519', lon: '-0.079',
    address: { house_number: '8 10', road: 'Brushfield Street', city: 'London', postcode: 'E1 6AN', country: 'United Kingdom' } }];
  stub((u) => (decodeURIComponent(u).includes('E1 6AN') ? brushfield : downing));
  const r = scoreAddress(await osmValidate({ addressLines: ['10 downing street, london E1 6AN'], regionCode: 'GB' }));
  assert.match(r.formattedAddress, /Downing Street/);
  assert.notEqual(r.decision, 'ship');
  assert.ok(r.reasons.some((x) => /Postcode.*wrong/.test(x)));
});

test('US: house number is not a postcode; NW matches Northwest', async () => {
  const wh = [{ osm_type: 'way', osm_id: 3, lat: '38.897', lon: '-77.036',
    address: { house_number: '1600', road: 'Pennsylvania Avenue Northwest', city: 'Washington', state: 'District of Columbia', postcode: '20500', country: 'United States' } }];
  globalThis.fetch = async (u) => ({ ok: true, json: async () => (String(u).includes('photon') ? { features: wh.map((h) => ({ geometry: { coordinates: [Number(h.lon), Number(h.lat)] }, properties: { osm_type: 'W', osm_id: 3, housenumber: '1600', street: h.address.road, city: 'Washington', state: h.address.state, postcode: '20500', country: 'United States', countrycode: 'US' } })) } : wh) });
  const r = scoreAddress(await osmValidate({ addressLines: ['1600 pennsylvania ave nw, washington dc 20500'], regionCode: 'US' }));
  assert.equal(r.decision, 'ship');
  assert.match(r.formattedAddress, /^1600 Pennsylvania Avenue Northwest/);
  assert.ok(!r.corrections.some((c) => /Country|State/.test(c)));
});

import { adviseCustomer } from '../src/lib/suggest.js';
test('customer advice: suggests corrected street with one-click fix', async () => {
  stub(() => baker);
  const r = scoreAddress(await osmValidate({ addressLines: ['221b baker stret'], locality: 'london', postalCode: 'NW1 6XE', regionCode: 'GB' }));
  const a = adviseCustomer(r, { line1: '221b baker stret', city: 'london', postcode: 'NW1 6XE' });
  assert.ok(a.issues.some((i) => /Did you mean Baker Street/.test(i.text)));
  assert.equal(a.suggested.line1, '221b Baker Street');
});
test('customer advice: gibberish street is flagged, no fake suggestion', async () => {
  stub(() => baker);
  const r = scoreAddress(await osmValidate({ addressLines: ['221b bjhfgyr stret'], locality: 'london', postalCode: 'NW1 6XE', regionCode: 'GB' }));
  const a = adviseCustomer(r, { line1: '221b bjhfgyr stret', city: 'london', postcode: 'NW1 6XE' });
  assert.equal(a.level, 'risky');
  assert.ok(a.issues.some((i) => /couldn't find this street/.test(i.text)));
  assert.equal(a.suggested, null);
});

// Indian area-based address: Photon returns a city block ("Pocket K") in a district, no street
function stubRaw(features) {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features }) });
}
const pocketK = [{ geometry: { coordinates: [77.29, 28.53] }, properties: { osm_type: 'W', osm_id: 99, type: 'locality', osm_value: 'city_block',
  name: 'Pocket K', district: 'Sarita Vihar', state: 'Delhi', country: 'India', countrycode: 'IN' } }];

test('India: "sarita vihar k-pocket k-83" is found as an area with house number K-83', async () => {
  stubRaw(pocketK);
  const r = scoreAddress(await osmValidate({ addressLines: ['sarita vihar k-pocket  k-83, Delhi'], locality: 'delhi', postalCode: '110076', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1: 'sarita vihar k-pocket  k-83, Delhi', city: 'delhi', postcode: '110076' });
  assert.ok(r.score >= 75, `score ${r.score}`);
  assert.notEqual(a.level, 'risky');
  assert.ok(!a.issues.some((i) => /couldn't find|house or flat number/.test(i.text)), JSON.stringify(a.issues));
  assert.match(r.formattedAddress, /K-83, Pocket K, Sarita Vihar/);
});
test('India: gibberish locality is not matched to a random area', async () => {
  stubRaw(pocketK);
  const r = scoreAddress(await osmValidate({ addressLines: ['zzqx qwrty 12'], locality: 'delhi', postalCode: '110076', regionCode: 'IN' }));
  assert.ok(r.score < 60, `score ${r.score}`);
});
test('India: picks Pocket K (not Pocket N) and keeps the typed city Delhi', async () => {
  const mk = (name) => ({ geometry: { coordinates: [77.29, 28.53] }, properties: { osm_type: 'W', osm_id: name.length, type: 'locality', osm_value: 'city_block',
    name, district: 'Sarita Vihar', county: 'South East Delhi', state: 'Delhi', country: 'India', countrycode: 'IN' } });
  stubRaw([mk('Pocket N'), mk('Pocket K')]);
  const r = scoreAddress(await osmValidate({ addressLines: ['sarita vihar k-pocket, Delhi house no.83'], locality: 'delhi', postalCode: '110076', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1: 'sarita vihar k-pocket, Delhi house no.83', city: 'delhi', postcode: '110076' });
  assert.match(r.formattedAddress, /^83, Pocket K, Sarita Vihar, Delhi/);
  assert.ok(!a.issues.some((i) => /South East/.test(i.text)), JSON.stringify(a.issues));
  assert.equal(a.level, 'good');
});
test('India venue: MG Road in another city is rejected; Platina Tower building in Gurugram is matched', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.08, 28.48] }, properties: { osm_type: 'N', osm_id: props.name?.length || 1, country: 'India', countrycode: 'IN', ...props } });
  const vijayawada = f({ type: 'street', name: 'MG Road', city: 'Vijayawada', state: 'Andhra Pradesh', postcode: '520001' });
  const platina = f({ osm_key: 'building', type: 'house', name: 'Platina Tower', street: 'Link to Faridabad Road', locality: 'DLF Phase 1', district: 'Sector 28', county: 'Gurugram', state: 'Haryana', postcode: '122002' });
  globalThis.fetch = async (url) => ({ ok: true, json: async () => ({ features: /Platina/i.test(decodeURIComponent(String(url))) && /Gurugram/.test(decodeURIComponent(String(url))) && !/Bristol/.test(decodeURIComponent(String(url))) ? [platina] : [vijayawada] }) });
  const addr = { addressLines: ['Platina Tower, MG Road', 'Bristol Chowk, Near Sikandarpur Metro Station, Sector 28'], locality: 'Gurugram', postalCode: '122001', regionCode: 'IN' };
  const r = scoreAddress(await osmValidate(addr));
  const a = adviseCustomer(r, { line1: addr.addressLines[0], city: 'Gurugram', postcode: '122001' });
  assert.doesNotMatch(r.formattedAddress, /Vijayawada/);
  assert.match(r.formattedAddress, /Platina Tower/);
  assert.match(r.formattedAddress, /122001/);
  assert.equal(a.level, 'good', JSON.stringify(a.issues) + r.score);
});
test('Bangalore: long address never collapses to "17, 17"; matches BTM 1st Stage; no lossy suggestion', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.6, 12.9] }, properties: { osm_type: 'N', osm_id: 7, country: 'India', countrycode: 'IN', ...props } });
  const seventeen = f({ osm_key: 'landuse', osm_value: 'residential', type: 'locality', name: '17', city: 'Chogondahalli', state: 'Karnataka' });
  const btm = f({ osm_value: 'quarter', type: 'locality', name: 'BTM Layout 1st Stage', district: 'New Tavarekere', city: 'Bengaluru', state: 'Karnataka', postcode: '560029' });
  globalThis.fetch = async (url) => { const q = decodeURIComponent(String(url)).replace(/\+/g, " ");
    return { ok: true, json: async () => ({ features: /BTM 1st Stage, 560029/.test(q) ? [btm] : /q=17/.test(q) ? [seventeen] : [] }) }; };
  const line1 = '17, 2nd Floor, 100 Feet Ring Road, opposite Reliance Fresh, KEB Colony, New Gurappana Palya, BTM 1st Stage,';
  const r = scoreAddress(await osmValidate({ addressLines: [line1], locality: 'Karnataka', postalCode: '560029', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1, city: 'Karnataka', postcode: '560029' });
  assert.match(r.formattedAddress, /BTM Layout 1st Stage/);
  assert.doesNotMatch(r.formattedAddress, /^17, 17/);
  assert.equal(a.suggested, null);
  assert.notEqual(a.level, 'risky');
});
test('suggestion keeps the customer details and only fixes the typo', async () => {
  stub(() => baker);
  const line1 = '221b baker stret, Flat 2, near the park';
  const r = scoreAddress(await osmValidate({ addressLines: [line1], locality: 'london', postalCode: 'NW1 6XE', regionCode: 'GB' }));
  const a = adviseCustomer(r, { line1, city: 'london', postcode: 'NW1 6XE' });
  assert.equal(a.suggested.line1, '221b Baker Street, Flat 2, near the park');
});
test('Bangalore: prefers the candidate in the typed pincode (BTM 560029) over 100 Feet Road in 560008', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.6, 12.9] }, properties: { osm_type: 'N', osm_id: 8, country: 'India', countrycode: 'IN', ...props } });
  const indira = f({ type: 'street', name: '100 Feet Road', locality: 'Indiranagar', city: 'Bengaluru', state: 'Karnataka', postcode: '560008' });
  const metro = f({ osm_key: 'railway', osm_value: 'subway_entrance', type: 'house', name: 'F: BTM Layout 1st stage', street: 'Outer Ring Road', postcode: '560029', state: 'Karnataka' });
  const btm = f({ osm_value: 'quarter', type: 'locality', name: 'BTM Layout 1st Stage', district: 'New Tavarekere', city: 'Bengaluru', state: 'Karnataka', postcode: '560029' });
  globalThis.fetch = async (url) => { const q = decodeURIComponent(String(url)).replace(/\+/g, ' ');
    return { ok: true, json: async () => ({ features: /BTM 1st Stage/.test(q) ? [metro, btm] : /100 Feet/.test(q) ? [indira] : [] }) }; };
  const line1 = '17, 2nd Floor, 100 Feet Ring Road, opposite Reliance Fresh, KEB Colony, New Gurappana Palya, BTM 1st Stage,';
  const r = scoreAddress(await osmValidate({ addressLines: [line1], locality: 'Karnataka', postalCode: '560029', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1, city: 'Karnataka', postcode: '560029' });
  assert.match(r.formattedAddress, /BTM Layout 1st Stage/);
  assert.match(r.formattedAddress, /560029/);
  assert.equal(a.suggested, null, JSON.stringify(a.suggested));
  assert.equal(a.level, 'good', JSON.stringify(a.issues) + r.score);
});
test('venue: Platina Tower building (122002) beats "Gurugram Road" (122001) that only matches the city', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.08, 28.48] }, properties: { osm_type: 'N', osm_id: 3, country: 'India', countrycode: 'IN', ...props } });
  const gRoad = f({ type: 'street', name: 'Gurugram Road', city: 'Gurugram', state: 'Haryana', postcode: '122001' });
  const platina = f({ osm_key: 'building', type: 'house', name: 'Platina Tower', street: 'Link to Faridabad Road', locality: 'DLF Phase 1', district: 'Sector 28', county: 'Gurugram', state: 'Haryana', postcode: '122002' });
  globalThis.fetch = async (url) => { const q = decodeURIComponent(String(url)).replace(/\+/g, ' ');
    return { ok: true, json: async () => ({ features: /Platina Tower, Gurugram|Platina Tower, 122001/.test(q) ? [gRoad, platina] : [gRoad] }) }; };
  const addr = { addressLines: ['Platina Tower, MG Road', 'Bristol Chowk, Near Sikandarpur Metro Station, Sector 28'], locality: 'Gurugram', postalCode: '122001', regionCode: 'IN' };
  const r = scoreAddress(await osmValidate(addr));
  assert.match(r.formattedAddress, /Platina Tower/);
});
test('State: right state passes, wrong state is flagged with the real state', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.08, 28.48] }, properties: { osm_type: 'N', osm_id: 5, country: 'India', countrycode: 'IN', ...props } });
  const platina = f({ osm_key: 'building', type: 'house', name: 'Platina Tower', street: 'Link to Faridabad Road', locality: 'DLF Phase 1', district: 'Sector 28', county: 'Gurugram', state: 'Haryana', postcode: '122002' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [platina] }) });
  const base = { addressLines: ['Platina Tower, MG Road'], locality: 'Gurugram', postalCode: '122001', regionCode: 'IN' };
  const ok = scoreAddress(await osmValidate({ ...base, administrativeArea: 'Haryana' }));
  const okA = adviseCustomer(ok, { line1: 'Platina Tower, MG Road', city: 'Gurugram', state: 'Haryana', postcode: '122001' });
  assert.equal(okA.level, 'good', JSON.stringify(okA.issues));
  const codeOk = scoreAddress(await osmValidate({ ...base, administrativeArea: 'HR' }));
  assert.ok(codeOk.score >= 85);
  const bad = scoreAddress(await osmValidate({ ...base, administrativeArea: 'Karnataka' }));
  const badA = adviseCustomer(bad, { line1: 'Platina Tower, MG Road', city: 'Gurugram', state: 'Karnataka', postcode: '122001' });
  assert.ok(badA.issues.some((i) => /in Haryana, not Karnataka/.test(i.text)), JSON.stringify(badA.issues));
  assert.equal(badA.suggested.state, 'Haryana');
  assert.notEqual(badA.level, 'good');
});
test('abbreviations are not typos: "Ave NW" == "Avenue Northwest"', async () => {
  const wh = [{ osm_type: 'way', osm_id: 9, lat: '38.89', lon: '-77.03', address: { house_number: '1600', road: 'Pennsylvania Avenue Northwest', city: 'Washington', state: 'District of Columbia', postcode: '20500', country: 'United States' } }];
  stub(() => wh);
  const r = scoreAddress(await osmValidate({ addressLines: ['1600 Pennsylvania Ave NW'], locality: 'Washington', postalCode: '20500' }));
  const a = adviseCustomer(r, { line1: '1600 Pennsylvania Ave NW', city: 'Washington', postcode: '20500' });
  assert.ok(!a.issues.some((i) => /Did you mean/.test(i.text)), JSON.stringify(a.issues));
  assert.equal(a.level, 'good');
});
test('numbers matter: "Sector 18" never matches "Sector 78 Main Road"', async () => {
  const { streetLooksTyped } = await import('../src/lib/osm.js');
  assert.equal(streetLooksTyped('Sector 78 Main Road', 'Sector 18, Noida, 201301'), false);
  assert.equal(streetLooksTyped('Sector 18', 'Secter 18, Noida'), true);
  assert.equal(streetLooksTyped('100 Feet Road', '17, 100 Feet Ring Road, BTM'), true);
});
test('area typo is flagged with a fix; "Block A" == "A-Block" is not a typo', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.2, 28.63] }, properties: { osm_type: 'N', osm_id: 11, country: 'India', countrycode: 'IN', ...props } });
  const cp = f({ type: 'district', osm_value: 'suburb', name: 'Connaught Place', city: 'New Delhi', state: 'Delhi', postcode: '110001' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [cp] }) });
  const r = scoreAddress(await osmValidate({ addressLines: ['Conaught Plce, Block A'], locality: 'New Delhi', administrativeArea: 'Delhi', postalCode: '110001', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1: 'Conaught Plce, Block A', city: 'New Delhi', state: 'Delhi', postcode: '110001' });
  assert.ok(a.issues.some((i) => /Did you mean Connaught Place/.test(i.text)), JSON.stringify(a.issues));
  assert.equal(a.suggested.line1, 'Connaught Place, Block A');
  assert.ok(a.score < 85, 'score ' + a.score);
});
test('"MG" + "Bristol Chowk" in line 2 is NOT a complete address (landmark is not the delivery building)', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.08, 28.48] }, properties: { osm_type: 'N', osm_id: 21, country: 'India', countrycode: 'IN', ...props } });
  const chowk = f({ osm_key: 'amenity', type: 'house', name: 'Bristol Chowk', street: 'Link to Faridabad Road', district: 'Sector 26', county: 'Gurugram', state: 'Haryana', postcode: '122002' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [chowk] }) });
  const r = scoreAddress(await osmValidate({ addressLines: ['MG', 'Bristol Chowk, Sector 28'], locality: 'Gurugram', administrativeArea: 'Haryana', postalCode: '122001', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1: 'MG', city: 'Gurugram', state: 'Haryana', postcode: '122001' });
  assert.notEqual(a.level, 'good', JSON.stringify(a.issues) + ' ' + a.score);
});
test('a 2-letter place called "MG" is not a delivery building', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.08, 28.48] }, properties: { osm_type: 'N', osm_id: 22, country: 'India', countrycode: 'IN', ...props } });
  const mg = f({ osm_key: 'shop', type: 'house', name: 'MG', street: 'Galaxy Road', district: 'Sector 15-II', state: 'Haryana', postcode: '122001' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [mg] }) });
  const r = scoreAddress(await osmValidate({ addressLines: ['MG', 'Bristol Chowk, Sector 28'], locality: 'Gurugram', administrativeArea: 'Haryana', postalCode: '122001', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1: 'MG', city: 'Gurugram', state: 'Haryana', postcode: '122001' });
  assert.notEqual(a.level, 'good', JSON.stringify(a.issues) + ' ' + a.score);
});
test('a POI called "MG road" is not a delivery building for line 1 "MG"', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.08, 28.48] }, properties: { osm_type: 'N', osm_id: 23, country: 'India', countrycode: 'IN', ...props } });
  const mgr = f({ osm_key: 'tourism', osm_value: 'caravan_site', type: 'house', name: 'MG road', street: 'Mehrauli-Gurgaon Road', locality: 'HUDA', district: 'Sector 17', state: 'Haryana', postcode: '122001' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [mgr] }) });
  const r = scoreAddress(await osmValidate({ addressLines: ['MG', 'Bristol Chowk, Sector 28'], locality: 'Gurugram', administrativeArea: 'Haryana', postalCode: '122001', regionCode: 'IN' }));
  const a = adviseCustomer(r, { line1: 'MG', city: 'Gurugram', state: 'Haryana', postcode: '122001' });
  assert.notEqual(a.level, 'good', JSON.stringify(a.issues) + ' ' + a.score);
});
test('wrong-state fallback needs a name match: Sultanganj (Patna) never becomes a place in Surat', async () => {
  const f = (props) => ({ geometry: { coordinates: [72.8, 21.2] }, properties: { osm_type: 'N', osm_id: 31, country: 'India', countrycode: 'IN', ...props } });
  const surat = f({ type: 'house', osm_key: 'building', name: 'Pathanwada Tekra', street: 'Navapura', city: 'Surat', state: 'Gujarat', postcode: '395003', housenumber: '3/1025' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [surat] }) });
  const r = scoreAddress(await osmValidate({ addressLines: ['Sultanganj', 'Himayu Khan Manzil'], locality: 'Patna', administrativeArea: 'Bihar', postalCode: '122001', regionCode: 'IN' }));
  assert.doesNotMatch(r.formattedAddress || '', /Surat|Gujarat/);
});
test('sector must agree: "Platina Tower, Sector 528" is flagged and fixed to Sector 28', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.08, 28.48] }, properties: { osm_type: 'N', osm_id: 41, country: 'India', countrycode: 'IN', ...props } });
  const platina = f({ osm_key: 'building', type: 'house', name: 'Platina Tower', street: 'Link to Faridabad Road', locality: 'DLF Phase 1', district: 'Sector 28', county: 'Gurugram', state: 'Haryana', postcode: '122002' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [platina] }) });
  const addr = { addressLines: ['Platina Tower, Sector 528'], locality: 'Gurugram', administrativeArea: 'Haryana', postalCode: '122001', regionCode: 'IN' };
  const r = scoreAddress(await osmValidate(addr));
  const a = adviseCustomer(r, { line1: 'Platina Tower, Sector 528', city: 'Gurugram', state: 'Haryana', postcode: '122001' });
  assert.notEqual(a.level, 'good', JSON.stringify(a.issues) + ' ' + a.score);
  assert.ok(a.issues.some((i) => /Sector 28, not Sector 528/.test(i.text)), JSON.stringify(a.issues));
  assert.equal(a.suggested.line1, 'Platina Tower, Sector 28');
  const ok = adviseCustomer(scoreAddress(await osmValidate({ ...addr, addressLines: ['Platina Tower, Sector 28'] })), { line1: 'Platina Tower, Sector 28', city: 'Gurugram', state: 'Haryana', postcode: '122001' });
  assert.equal(ok.level, 'good', JSON.stringify(ok.issues));
});
test('"Sultanganj house no.23" + "Pocket L, Sarita Vihar" + city Gurugram is not good: line 1 and city conflict', async () => {
  const f = (props) => ({ geometry: { coordinates: [77.29, 28.53] }, properties: { osm_type: 'W', osm_id: 51, country: 'India', countrycode: 'IN', ...props } });
  const pocketL = f({ type: 'locality', osm_value: 'city_block', name: 'Pocket L', district: 'Sarita Vihar', county: 'South East Delhi', state: 'Delhi', postcode: '110076' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [pocketL] }) });
  const addr = { addressLines: ['Sultanganj house no.23', 'Pocket L, Sarita Vihar'], locality: 'Gurugram', administrativeArea: 'Delhi', postalCode: '110076', regionCode: 'IN' };
  const r = scoreAddress(await osmValidate(addr));
  const a = adviseCustomer(r, { line1: addr.addressLines[0], city: 'Gurugram', state: 'Delhi', postcode: '110076' });
  assert.notEqual(a.level, 'good', JSON.stringify(a.issues) + ' ' + a.score);
  assert.ok(a.issues.some((i) => /Sultanganj/.test(i.text)), JSON.stringify(a.issues));
  assert.ok(a.issues.some((i) => /not Gurugram/.test(i.text)), JSON.stringify(a.issues));
  // a real line 1 + line 2 pair stays good
  const ok = adviseCustomer(scoreAddress(await osmValidate({ ...addr, addressLines: ['House 23, Pocket L', 'Sarita Vihar'], locality: 'Delhi' })), { line1: 'House 23, Pocket L', city: 'Delhi', state: 'Delhi', postcode: '110076' });
  assert.equal(ok.level, 'good', JSON.stringify(ok.issues));
});
