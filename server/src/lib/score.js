export const reputationKey = (r) =>
  r.placeId || (r.formattedAddress || '').toLowerCase().replace(/[^a-z0-9]/g, '') || null;

/** Adjusts a scored result with real delivery outcomes reported by all merchants. */
export function applyReputation(result, rep) {
  if (!rep || rep.delivered + rep.failed === 0) return { ...result, history: null };
  const merchants = rep.merchants?.length || 1;
  const history = { delivered: rep.delivered, failed: rep.failed, merchants };
  let { score, decision } = result;
  const reasons = [...result.reasons];

  if (rep.failed > rep.delivered) {
    score = Math.max(0, score - 25 - Math.min(rep.failed - 1, 3) * 5);
    reasons.unshift(`⚠ ${rep.failed} past ${rep.failed > 1 ? 'deliveries' : 'delivery'} to this address failed (seen by ${merchants} merchant${merchants > 1 ? 's' : ''})`);
    decision = score < 60 ? 'fix' : 'confirm';
  } else if (rep.delivered > 0) {
    score = Math.min(100, score + Math.min(rep.delivered * 2, 8));
    reasons.unshift(`✓ Delivered successfully ${rep.delivered} time${rep.delivered > 1 ? 's' : ''} before`);
    if (score >= 85 && decision === 'confirm') decision = 'ship';
  }
  return { ...result, score, decision, reasons, history };
}

/**
 * Ship-Readiness Score: turns Google's raw verdict into a 0-100 score,
 * a decision (ship | confirm | fix) and human-readable reasons.
 */
const GRANULARITY_PENALTY = {
  SUB_PREMISE: 0,
  PREMISE: 0,
  PREMISE_PROXIMITY: 10,
  BLOCK: 20,
  ROUTE: 25,
  OTHER: 45,
  GRANULARITY_UNSPECIFIED: 50,
};

const LABELS = {
  street_number: 'House / street number',
  route: 'Street',
  subpremise: 'Flat / unit',
  premise: 'Building',
  locality: 'City / town',
  postal_town: 'Post town',
  postal_code: 'Postcode / ZIP',
  administrative_area_level_1: 'State / region',
  country: 'Country',
  sublocality_level_1: 'Area',
  neighborhood: 'Neighbourhood',
};
const label = (t) => LABELS[t] || t.replace(/_/g, ' ');

export function scoreAddress(result) {
  const v = result?.verdict || {};
  const a = result?.address || {};
  const comps = a.addressComponents || [];
  const reasons = [];
  let score = 100;

  const g = v.validationGranularity || 'GRANULARITY_UNSPECIFIED';
  const gp = GRANULARITY_PENALTY[g] ?? 40;
  if (gp) {
    score -= gp;
    reasons.push(`Only verified down to ${g.toLowerCase().replace(/_/g, ' ')} level`);
  }

  if (v.addressComplete === false) {
    score -= 10;
    reasons.push('Address is incomplete');
  }

  const missing = a.missingComponentTypes || [];
  missing.forEach((t) => reasons.push(`Missing: ${label(t)}`));
  score -= Math.min(missing.length * 10, 30);

  const components = comps.map((c) => {
    let status = 'verified';
    if (c.confirmationLevel === 'UNCONFIRMED_AND_SUSPICIOUS') {
      status = 'suspicious';
      score -= 15;
      reasons.push(`${label(c.componentType)} looks wrong`);
    } else if (c.confirmationLevel === 'UNCONFIRMED_BUT_PLAUSIBLE') {
      status = 'unconfirmed';
      score -= 4;
    }
    if (c.spellCorrected || c.replaced) status = status === 'verified' ? 'corrected' : status;
    if (c.inferred) {
      status = status === 'verified' ? 'added' : status;
      score -= 1;
    }
    return {
      type: c.componentType,
      label: label(c.componentType),
      value: c.componentName?.text || '',
      status,
    };
  });

  const unresolved = a.unresolvedTokens || [];
  if (unresolved.length) {
    score -= Math.min(unresolved.length * 5, 15);
    reasons.push(`Couldn't understand: ${unresolved.join(', ')}`);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let decision = score >= 85 ? 'ship' : score >= 60 ? 'confirm' : 'fix';
  if (v.possibleNextAction === 'FIX' && decision === 'ship') decision = 'confirm';
  if (decision === 'ship' && components.some((c) => c.status === 'suspicious')) decision = 'confirm';
  if (missing.includes('street_number') || missing.includes('route')) decision = 'fix';

  const corrected = components.filter((c) => c.status === 'corrected' || (c.status === 'added' && !['country', 'administrative_area_level_1'].includes(c.type)));

  return {
    score,
    decision,
    reasons,
    formattedAddress: a.formattedAddress || '',
    postalAddress: a.postalAddress || null,
    components,
    corrections: corrected.map((c) => `${c.label} → ${c.value}`),
    missing: missing.map(label),
    location: result?.geocode?.location || null,
    placeId: result?.geocode?.placeId || null,
    nextAction: v.possibleNextAction || null,
  };
}
