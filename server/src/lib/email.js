import { createRequire } from 'module';
const require = createRequire(import.meta.url);

let disposable = new Set(['mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'getnada.com', 'sharklasers.com', 'maildrop.cc', 'dispostable.com', 'fakeinbox.com', 'throwawaymail.com', 'mintemail.com', 'emailondeck.com']);
try {
  disposable = new Set([...disposable, ...require('disposable-email-domains')]);
} catch { /* fallback list only */ }

const GMAIL = new Set(['gmail.com', 'googlemail.com']);

/** john.doe+trial2@gmail.com -> johndoe@gmail.com ; anna+x@outlook.com -> anna@outlook.com */
export function normalizeEmail(email = '') {
  const [rawLocal = '', rawDomain = ''] = email.trim().toLowerCase().split('@');
  let local = rawLocal.split('+')[0];
  let domain = rawDomain;
  if (GMAIL.has(domain)) {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

export const isDisposable = (email = '') => disposable.has(email.split('@')[1]?.toLowerCase());
