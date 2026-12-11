'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, API } from '../../lib/api';
import { COUNTRIES } from '../../components/AddressForm';
import { ScoreRing } from '../../components/AddressResult';

const LEVEL = {
  good: { box: 'border-emerald-300 bg-emerald-50', ring: '#059669', pill: 'bg-emerald-100 text-emerald-800', label: 'Looks good' },
  check: { box: 'border-amber-300 bg-amber-50', ring: '#d97706', pill: 'bg-amber-100 text-amber-800', label: 'Check' },
  risky: { box: 'border-rose-300 bg-rose-50', ring: '#e11d48', pill: 'bg-rose-100 text-rose-800', label: 'Risky' },
};
const ICON = { error: '✗', warn: '⚠', fix: '✎', tip: '💡' };
const ICON_CLS = { error: 'text-rose-600', warn: 'text-amber-600', fix: 'text-sky-700', tip: 'text-stone-500' };
const PAY = {
  requires_action: ['border-sky-300 bg-sky-50', '🔐 Redirecting to the bank for 3-D Secure…'],
  requires_capture: ['border-amber-300 bg-amber-50', '🔒 £30.00 authorised and held. The store owner will check the address before charging.'],
  succeeded: ['border-emerald-300 bg-emerald-50', '✅ Order placed: £30.00 charged.'],
  canceled: ['border-stone-300 bg-stone-100', '↩︎ Order cancelled. The hold was released and the customer was never charged.'],
  requires_payment_method: ['border-rose-300 bg-rose-50', '✗ Card verification failed. No money was taken.'],
};
const START = { name: 'Jane Smith', line1: '221b baker stret', line2: '', city: 'london', postcode: 'NW1 6XE', regionCode: 'GB' };
const money = (c) => `$${((c || 0) / 100).toFixed(2)}`;
const ago = (d) => {
  const s = Math.round((Date.now() - new Date(d)) / 1000);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : new Date(d).toLocaleTimeString();
};

/* ---------------- Customer side ---------------- */
function Checkout({ onChecked }) {
  const [f, setF] = useState(START);
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [payment, setPayment] = useState(null);
  const [paying, setPaying] = useState(false);
  const [confirmRisky, setConfirmRisky] = useState(false);
  const timer = useRef(null);
  const lastSent = useRef('');

  const runCheck = useCallback(async (form) => {
    const key = JSON.stringify(form);
    if (!form.line1.trim() || key === lastSent.current) return;
    lastSent.current = key;
    setChecking(true); setError(''); setPayment(null); setConfirmRisky(false);
    try {
      const r = await api('/demo/store/check', { body: form });
      setCheck(r);
      onChecked();
    } catch (e) { setError(e.message); }
    finally { setChecking(false); }
  }, [onChecked]);

  // Back from 3-D Secure?
  useEffect(() => {
    const pi = new URLSearchParams(window.location.search).get('payment_intent');
    const saved = sessionStorage.getItem('af_store');
    if (!pi || !saved) return;
    window.history.replaceState({}, '', '/demo');
    sessionStorage.removeItem('af_store');
    const s = JSON.parse(saved);
    setF(s.form); setCheck(s.check); lastSent.current = JSON.stringify(s.form);
    (async () => {
      try {
        let p = await api(`/demo/store/order/${pi}`);
        if (p.status === 'requires_capture' && s.check.advice.level === 'good') p = await api(`/demo/store/order/${pi}/capture`, { body: {} });
        setPayment(p);
      } catch (e) { setError(e.message); }
    })();
  }, []);

  const update = (k) => (e) => {
    const next = { ...f, [k]: e.target.value };
    setF(next);
    clearTimeout(timer.current);
    if (k !== 'name') timer.current = setTimeout(() => runCheck(next), 1100); // live check as they type
  };

  const applySuggestion = () => {
    const s = check.advice.suggested;
    const next = { ...f, line1: s.line1, city: s.city, postcode: s.postcode };
    setF(next);
    runCheck(next);
  };

  const placeOrder = async () => {
    if (check?.advice.level === 'risky' && !confirmRisky) { setConfirmRisky(true); return; }
    setPaying(true); setError('');
    try {
      const r = await api('/demo/store/order', { body: { validationId: check.validationId, name: f.name } });
      setPayment(r.payment);
      if (r.payment.redirectUrl) {
        sessionStorage.setItem('af_store', JSON.stringify({ form: f, check }));
        setTimeout(() => (window.location.href = r.payment.redirectUrl), 700);
      }
    } catch (e) { setError(e.message); }
    finally { setPaying(false); }
  };

  const ownerAct = async (action) => setPayment({ ...payment, ...(await api(`/demo/store/order/${payment.id}/${action}`, { body: {} })) });

  const a = check?.advice;
  const L = a && LEVEL[a.level];
  const p = payment && PAY[payment.status];

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <p className="font-semibold">Chai &amp; Co · Delivery address</p>
          <span className="text-xs text-stone-500">{checking ? 'Checking…' : 'Checked as you type'}</span>
        </div>
        <div><label className="label">Full name</label><input className="input" value={f.name} onChange={update('name')} /></div>
        <div><label className="label">Address line 1</label><input className="input" value={f.line1} onChange={update('line1')} placeholder="House number and street" /></div>
        <div><label className="label">Address line 2 <span className="text-stone-400">(optional)</span></label><input className="input" value={f.line2} onChange={update('line2')} placeholder="Flat, suite, building" /></div>
        <div className="grid grid-cols-3 gap-2">
          <div><label className="label">City</label><input className="input" value={f.city} onChange={update('city')} /></div>
          <div><label className="label">Postcode</label><input className="input" value={f.postcode} onChange={update('postcode')} /></div>
          <div><label className="label">Country</label>
            <select className="input" value={f.regionCode} onChange={update('regionCode')}>
              {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
          </div>
        </div>
        <button className="btn-ghost" onClick={() => { lastSent.current = ''; runCheck(f); }} disabled={checking}>
          {checking ? 'Checking…' : 'Check my address'}
        </button>
        {error && <p className="text-sm text-rose-600">{error}</p>}
      </div>

      {a && (
        <div className={`rounded-2xl border p-4 ${L.box}`}>
          <div className="flex items-center gap-3">
            <ScoreRing score={check.score} color={L.ring} />
            <div>
              <p className="font-semibold">{a.headline}</p>
              <p className="text-xs text-stone-600">Delivery confidence score</p>
            </div>
          </div>
          {a.issues.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {a.issues.map((i) => <li key={i.text} className="flex gap-2"><span className={ICON_CLS[i.kind]}>{ICON[i.kind]}</span><span>{i.text}</span></li>)}
            </ul>
          )}
          {a.suggested && (
            <div className="mt-3 rounded-lg bg-white/70 p-3 text-sm">
              <p className="text-xs text-stone-500">Suggested address</p>
              <p className="font-medium">{[a.suggested.line1, a.suggested.city, a.suggested.postcode].filter(Boolean).join(', ')}</p>
              <button className="btn mt-2" onClick={applySuggestion}>Use this address</button>
            </div>
          )}
        </div>
      )}

      <div className="card space-y-2">
        <div className="flex justify-between text-sm"><span>Masala Chai Gift Box ×1</span><span>£24.00</span></div>
        <div className="flex justify-between text-sm"><span>International shipping</span><span>£6.00</span></div>
        <div className="flex justify-between border-t border-stone-200 pt-2 font-semibold"><span>Total</span><span>£30.00</span></div>
        <p className="text-xs text-stone-500">Test card Visa •••• 4242 · 3-D Secure</p>
        {confirmRisky && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm">
            Our check says this address <b>may not be deliverable</b>. Fix it above, or place the order anyway?
          </div>
        )}
        <button className="btn w-full" onClick={placeOrder} disabled={!check || paying || checking}>
          {!check ? 'Enter your address to continue' : confirmRisky ? 'Place order anyway (£30.00)' : paying ? 'Processing…' : 'Place order (£30.00)'}
        </button>
      </div>

      {p && (
        <div className={`rounded-xl border p-4 text-sm ${p[0]}`}>
          <p className="font-medium">{p[1]}</p>
          <p className="mt-1 font-mono text-xs opacity-60">{payment.id}</p>
          {payment.status === 'requires_capture' && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-amber-200 pt-3">
              <span className="w-full text-xs font-semibold uppercase text-stone-500">Store owner action</span>
              <button className="btn" onClick={() => ownerAct('capture')}>Address confirmed: charge £30</button>
              <button className="btn-ghost" onClick={() => ownerAct('release')}>Cancel and release hold</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Store owner side ---------------- */
function OwnerConsole({ ledger, onTopup }) {
  if (!ledger) return <div className="card text-sm text-stone-500">Loading store console…</div>;
  const t = ledger.totals;
  return (
    <div className="space-y-4">
      <div className="card">
        <div className="flex items-start justify-between">
          <div>
            <p className="label">Prepaid API balance</p>
            <p className="text-3xl font-semibold">{money(ledger.balanceCents)}</p>
            <p className="text-xs text-stone-500">Test credit · Stripe Billing credit grant</p>
          </div>
          <div className="text-right">
            <p className="label">Price per check</p>
            <p className="text-xl font-semibold">{money(ledger.unitCents)}</p>
            <button className="mt-1 text-xs text-brand underline" onClick={onTopup}>Top up to $50</button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2 text-center">
          {[['Checks', t.checks], ['Spent', money(t.spentCents)], ['Risky caught', t.risky], ['Losses avoided*', money(t.savedCents)]].map(([l, v]) => (
            <div key={l} className="rounded-lg bg-stone-50 p-2"><p className="text-lg font-semibold">{v}</p><p className="text-[11px] text-stone-500">{l}</p></div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-stone-400">*Risky addresses caught × $17.20, the average cost of a failed delivery.</p>
      </div>

      <div className="card">
        <p className="mb-2 font-medium">Live API calls</p>
        <div className="max-h-[520px] space-y-2 overflow-y-auto pr-1">
          {ledger.rows.length === 0 && <p className="text-sm text-stone-500">No checks yet. Type an address on the left.</p>}
          {ledger.rows.map((r) => {
            const L = LEVEL[r.level] || LEVEL.check;
            return (
              <div key={r.id} className="rounded-lg border border-stone-200 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-stone-500">{ago(r.at)} · {r.customer || (r.source === 'api' ? 'API call' : 'Customer')}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${L.pill}`}>{r.score} · {L.label}</span>
                </div>
                <p className="mt-1 truncate"><span className="text-stone-500">Typed:</span> {r.typed}</p>
                {r.suggested && <p className="truncate text-sky-700"><span className="text-stone-500">Suggested:</span> {r.suggested}</p>}
                {r.issues?.[0] && <p className="truncate text-xs text-stone-600">{r.issues.join(' · ')}</p>}
                <div className="mt-1 flex justify-between text-xs">
                  <span className="font-medium text-rose-700">−{money(r.chargedCents)} <span className="font-normal text-stone-400">({r.note})</span></span>
                  <span className="text-stone-500">Balance {money(r.balanceAfterCents)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Integration ---------------- */
function Integrate() {
  const base = API.startsWith('/') && typeof window !== 'undefined' ? window.location.origin + API : API;
  const SNIPPETS = {
    'JavaScript (any website)': `<script src="${base}/sdk/addressfix.js"></script>
<script>
  const r = await AddressFix.validate({
    apiKey: 'YOUR_API_KEY',
    addressLines: ['221b baker stret'], regionCode: 'GB',
  });
  // r.score (0-100), r.advice.issues, r.advice.suggested
  showToCustomer(r.advice);
</script>`,
    cURL: `curl -X POST ${base}/v1/validate \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"addressLines":["221b baker stret"],"locality":"London","postalCode":"NW1 6XE","regionCode":"GB"}'`,
    'Node.js': `const r = await fetch('${base}/v1/validate', {
  method: 'POST',
  headers: { 'x-api-key': process.env.ADDRESSFIX_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ addressLines: [line1, line2], locality: city, postalCode: postcode, regionCode: 'GB' }),
}).then((res) => res.json());

if (r.advice.level !== 'good') askCustomerToConfirm(r.advice);`,
    'PHP / WooCommerce': `$r = wp_remote_post('${base}/v1/validate', [
  'headers' => ['x-api-key' => ADDRESSFIX_KEY, 'Content-Type' => 'application/json'],
  'body'    => json_encode(['addressLines' => [$line1], 'postalCode' => $postcode, 'regionCode' => 'GB']),
]);
$check = json_decode(wp_remote_retrieve_body($r), true);
if ($check['advice']['level'] !== 'good') wc_add_notice($check['advice']['headline'], 'notice');`,
  };
  const [tab, setTab] = useState(Object.keys(SNIPPETS)[0]);
  return (
    <div className="card space-y-3">
      <div>
        <p className="text-lg font-semibold">Add AddressFix to any website in 5 minutes</p>
        <p className="text-sm text-stone-600">One API call at checkout. Works with Shopify, WooCommerce, custom stores and mobile apps. You pay $0.03 per check from a prepaid balance or monthly through Stripe.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {Object.keys(SNIPPETS).map((k) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-sm ${tab === k ? 'bg-stone-900 text-white' : 'border border-stone-300'}`}>{k}</button>
        ))}
      </div>
      <pre className="overflow-x-auto rounded-lg bg-stone-900 p-4 text-xs text-stone-100">{SNIPPETS[tab]}</pre>
      <p className="text-xs text-stone-500">Response: <code>score</code>, <code>advice.level</code> (good · check · risky), <code>advice.issues</code>, <code>advice.suggested</code>, <code>billing.chargedCents</code>, <code>billing.balanceCents</code>.</p>
    </div>
  );
}

export default function StoreDemo() {
  const [ledger, setLedger] = useState(null);
  const load = useCallback(() => api('/demo/store/ledger').then(setLedger).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  const topup = async () => { await api('/demo/store/topup', { body: {} }); load(); };

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs uppercase tracking-wider text-stone-500">Live demo · Stripe test mode · no login needed</p>
        <h1 className="text-2xl font-semibold">See AddressFix inside a real checkout</h1>
        <p className="text-sm text-stone-600">Left: what the shopper sees. Right: what the store owner sees, including every API call and what it cost.</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-semibold text-stone-700">👤 Your customer at checkout</p>
          <Checkout onChecked={load} />
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-stone-700">🏪 You, the store owner</p>
          <OwnerConsole ledger={ledger} onTopup={topup} />
        </div>
      </div>
      <Integrate />
    </div>
  );
}
