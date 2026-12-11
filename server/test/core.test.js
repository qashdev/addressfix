import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreAddress } from '../src/lib/score.js';
import { normalizeEmail, isDisposable } from '../src/lib/email.js';
import { computeRisk } from '../src/lib/trialRisk.js';
import { googleValidate } from '../src/lib/google.js';

const good = {
  verdict: { validationGranularity: 'PREMISE', addressComplete: true, possibleNextAction: 'ACCEPT' },
  address: {
    formattedAddress: '10 Downing Street, London SW1A 2AA, UK',
    addressComponents: [
      { componentType: 'street_number', componentName: { text: '10' }, confirmationLevel: 'CONFIRMED' },
      { componentType: 'route', componentName: { text: 'Downing Street' }, confirmationLevel: 'CONFIRMED', spellCorrected: true },
      { componentType: 'postal_code', componentName: { text: 'SW1A 2AA' }, confirmationLevel: 'CONFIRMED', inferred: true },
    ],
  },
  geocode: { placeId: 'abc' },
};

test('verified premise address ships', () => {
  const r = scoreAddress(good);
  assert.equal(r.decision, 'ship');
  assert.ok(r.score >= 95);
  assert.deepEqual(r.corrections, ['Street → Downing Street', 'Postcode / ZIP → SW1A 2AA']);
});

test('route-level address with missing number must be fixed', () => {
  const r = scoreAddress({
    verdict: { validationGranularity: 'ROUTE', addressComplete: false, possibleNextAction: 'FIX' },
    address: { missingComponentTypes: ['street_number'], addressComponents: [], unresolvedTokens: ['flatx'] },
  });
  assert.equal(r.decision, 'fix');
  assert.ok(r.score < 60, String(r.score));
  assert.ok(r.reasons.includes('Missing: House / street number'));
});

test('email aliases collapse to the same inbox', () => {
  assert.equal(normalizeEmail('Qasir.Khan+trial3@gmail.com'), 'qasirkhan@gmail.com');
  assert.equal(normalizeEmail('q.k@googlemail.com'), 'qk@gmail.com');
  assert.equal(normalizeEmail('anna+x@outlook.com'), 'anna@outlook.com');
  assert.ok(isDisposable('a@mailinator.com'));
  assert.ok(!isDisposable('a@himotechglobal.com'));
});

test('TrialShield decisions', () => {
  assert.equal(computeRisk({ ipCount24h: 0 }).decision, 'trial');
  assert.equal(computeRisk({ deviceReuse: true, ipCount24h: 0 }).decision, 'verify');
  assert.equal(computeRisk({ disposable: true, ipCount24h: 2 }).decision, 'verify');
  assert.equal(computeRisk({ ipCount24h: 2 }).decision, 'trial'); // a shared office alone is fine
  assert.ok(!JSON.stringify(computeRisk({ emailAlias: true, deviceReuse: true, ipCount24h: 0 })).match(/abus|fraud/i)); // never accusing
});

test('mock mode returns a google-shaped result', async () => {
  const raw = await googleValidate({ addressLines: 'Baker Street, London', regionCode: 'GB' });
  const r = scoreAddress(raw);
  assert.ok(raw._mock);
  assert.equal(r.decision, 'fix');
  const ok = scoreAddress(await googleValidate({ addressLines: '221B Baker Street, London NW1 6XE' }));
  assert.notEqual(ok.decision, 'fix');
});

import { applyReputation } from '../src/lib/score.js';
test('failed delivery history downgrades a shippable address', () => {
  const base = scoreAddress(good);
  const bad = applyReputation(base, { delivered: 0, failed: 2, merchants: ['a', 'b'] });
  assert.notEqual(bad.decision, 'ship');
  assert.match(bad.reasons[0], /2 past deliveries .* 2 merchants/);
  const ok = applyReputation(base, { delivered: 3, failed: 0, merchants: ['a'] });
  assert.equal(ok.decision, 'ship');
  assert.equal(applyReputation(base, null).history, null);
});
