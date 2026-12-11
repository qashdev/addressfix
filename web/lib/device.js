// Lightweight device fingerprint for TrialShield.
// Combines stable browser traits + canvas rendering hash (survives clearing cookies / incognito).
// Fallback hash for plain-HTTP pages (crypto.subtle only exists on HTTPS / localhost)
function fnvHex(str) {
  let out = '';
  for (let seed = 0; seed < 4; seed++) {
    let h = 0x811c9dc5 ^ seed;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
    out += (h >>> 0).toString(16).padStart(8, '0');
  }
  return out;
}

async function sha256(str) {
  if (!globalThis.crypto?.subtle) return fnvHex(str);
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function canvasHash() {
  try {
    const c = document.createElement('canvas');
    c.width = 240;
    c.height = 60;
    const x = c.getContext('2d');
    x.textBaseline = 'top';
    x.font = "16px 'Arial'";
    x.fillStyle = '#f60';
    x.fillRect(100, 1, 62, 20);
    x.fillStyle = '#069';
    x.fillText('AddressFix 🚚 TrialShield', 2, 15);
    x.fillStyle = 'rgba(102,204,0,0.7)';
    x.fillText('AddressFix 🚚 TrialShield', 4, 17);
    return c.toDataURL();
  } catch {
    return '';
  }
}

export async function getDeviceId() {
  const traits = [
    navigator.userAgent,
    navigator.language,
    navigator.hardwareConcurrency,
    navigator.deviceMemory,
    navigator.platform,
    screen.width + 'x' + screen.height + 'x' + screen.colorDepth,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    canvasHash(),
  ].join('|');
  return sha256(traits);
}
