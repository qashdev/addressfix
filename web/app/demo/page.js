'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, getToken } from '../../lib/api';
import { LEVEL, money } from '../../components/LiveCalls';
import { STATES, STATE_LABEL, postcodeLabel } from '../../lib/regions';
import { COUNTRIES } from '../../components/AddressForm';
import { ScoreRing } from '../../components/AddressResult';

const ICON = { error: '✗', warn: '⚠', fix: '✎', tip: '💡' };
const ICON_CLS = { error: 'text-rose-600', warn: 'text-amber-600', fix: 'text-sky-700', tip: 'text-stone-500' };
const PAY = {
  requires_action: ['border-sky-300 bg-sky-50', '🔐 Redirecting to the bank for 3-D Secure…'],
  requires_capture: ['border-amber-300 bg-amber-50', '🔒 £30.00 authorised and held. The store owner will check the address before charging.'],
  succeeded: ['border-emerald-300 bg-emerald-50', '✅ Order placed: £30.00 charged.'],
  canceled: ['border-stone-300 bg-stone-100', '↩︎ Order cancelled. The hold was released and the customer was never charged.'],
  requires_payment_method: ['border-rose-300 bg-rose-50', '✗ Card verification failed. No money was taken.'],
};
const START = { name: 'Qasir Khan', line1: 'Platina Tower, MG Road', line2: 'Bristol Chowk, Sector 28', city: 'Gurugram', state: 'Haryana', postcode: '122001', regionCode: 'IN' };
const PRESETS = [
  ['Hackathon venue (looks good)', START],
  ['Wrong state', { ...START, state: 'Karnataka' }],
  ['Indian pocket address', { name: 'Qasir Khan', line1: 'sarita vihar k-pocket k-83', line2: '', city: 'Delhi', state: 'Delhi', postcode: '110076', regionCode: 'IN' }],
  ['Missing house number', { name: 'Qasir Khan', line1: 'sarita vihar k-pocket', line2: '', city: 'Delhi', state: 'Delhi', postcode: '110076', regionCode: 'IN' }],
  ['UK typo', { name: 'Jane Smith', line1: '221b baker stret', line2: 'Flat 2', city: 'London', state: '', postcode: 'NW1 6XE', regionCode: 'GB' }],
  ['Street does not exist', { name: 'Jane Smith', line1: '221b bjhfgyr stret', line2: '', city: 'London', state: '', postcode: 'NW1 6XE', regionCode: 'GB' }],
  ['US address', { name: 'John Doe', line1: '1600 Pennsylvania Ave NW', line2: '', city: 'Washington', state: 'District of Columbia', postcode: '20500', regionCode: 'US' }],
];

/* ---------------- Customer side ---------------- */
function Checkout({ onChecked, preset }) {
  const [f, setF] = useState(START);
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [payment, setPayment] = useState(null);
  const [paying, setPaying] = useState(false);
  const [confirmRisky, setConfirmRisky] = useState(false);
  const timer = useRef(null);
  const lastSent = useRef('');
  useEffect(() => { if (preset) { setF(preset.form); lastSent.current = ''; runCheck(preset.form); } }, [preset]); // eslint-disable-line

  const runCheck = useCallback(async (form) => {
    const key = JSON.stringify(form);
    if (!form.line1.trim() || key === lastSent.current) return;
    lastSent.current = key;
    setChecking(true); setError(''); setPayment(null); setConfirmRisky(false); setCheck(null); // never show the previous address's result
    try {
      const r = await api('/demo/store/check', { body: form });
      setCheck(r);
      onChecked(r);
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
    const next = { ...f, [k]: e.target.value, ...(k === 'regionCode' && { state: '' }) };
    setF(next);
    clearTimeout(timer.current);
    if (k !== 'name') timer.current = setTimeout(() => runCheck(next), 1100); // live check as they type
  };

  const applySuggestion = () => {
    const s = check.advice.suggested;
    const next = { ...f, line1: s.line1, city: s.city, state: s.state ?? f.state, postcode: s.postcode };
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
        <div className={`grid gap-2 ${STATES[f.regionCode] ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-3'}`}>
          <div><label className="label">City</label><input className="input" value={f.city} onChange={update('city')} /></div>
          {STATES[f.regionCode] && (
            <div><label className="label">{STATE_LABEL[f.regionCode]}</label>
              <select className="input" value={f.state || ''} onChange={update('state')}>
                <option value="">Select…</option>
                {STATES[f.regionCode].map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </div>
          )}
          <div><label className="label">{postcodeLabel(f.regionCode)}</label><input className="input" value={f.postcode} onChange={update('postcode')} /></div>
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

      {checking && !a && (
        <div className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-600">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-brand" />
          Checking your address on the map…
        </div>
      )}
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
              <p className="font-medium">{[a.suggested.line1, a.suggested.city, a.suggested.state, a.suggested.postcode].filter(Boolean).join(', ')}</p>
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

export default function StoreDemo() {
  const [me, setMe] = useState(undefined);
  const [ledger, setLedger] = useState(null);
  const [preset, setPreset] = useState(null);
  useEffect(() => {
    if (!getToken()) { setMe(null); return; }
    api('/auth/me').then(setMe).catch(() => setMe(null));
  }, []);
  const loadLedger = useCallback(() => {
    if (me === undefined) return;
    api(me ? '/me/ledger' : '/demo/store/ledger').then(setLedger).catch(() => {});
  }, [me]);
  useEffect(() => { loadLedger(); const t = setInterval(loadLedger, 4000); return () => clearInterval(t); }, [loadLedger]);
  const addCard = async () => { window.location.href = (await api('/billing/setup', { body: {} })).url; };

  const pct = ledger ? Math.min(100, Math.round((ledger.unbilledCents / ledger.thresholdCents) * 100)) : 0;
  const lastCharge = ledger?.charges?.[0];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs uppercase tracking-wider text-stone-500">Store demo · Stripe test mode</p>
        <h1 className="text-2xl font-semibold">Chai &amp; Co, a store using AddressFix at checkout</h1>
        <p className="text-sm text-stone-600">Shop as a customer. Every address check runs through the real API{me ? ' on your account' : ''}: one Stripe meter event, $0.20.</p>
      </div>

      {me === null && (
        <div className="rounded-xl border border-sky-300 bg-sky-50 p-4 text-sm">
          You're not logged in, so this runs on a shared demo account.{' '}
          <Link href="/login" className="font-medium text-brand underline">Log in</Link> or{' '}
          <Link href="/signup" className="font-medium text-brand underline">sign up</Link> to run it on your own account and watch your card get charged every $1.
        </div>
      )}
      {me && me.status !== 'active' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <span>Add a card to use the API on your account. Nothing is charged until you use it.</span>
          <button className="btn" onClick={addCard}>Add a card ($0 today)</button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Checkout onChecked={loadLedger} preset={preset} />
        <div className="space-y-4">
          <div className="card space-y-3 text-sm">
            <p className="font-semibold">🏪 Store owner view: Stripe billing</p>
            <p className="text-stone-600">Running on <b>{me ? me.company || me.email : 'the shared demo account'}</b></p>
            {ledger && (
              <>
                <div className="flex justify-between"><span>Card on file</span><b className="capitalize">{ledger.card ? `${ledger.card.brand} •••• ${ledger.card.last4}` : 'none'}</b></div>
                <div className="flex justify-between"><span>Price per check (meter)</span><b>{money(ledger.unitCents)}</b></div>
                <div>
                  <div className="flex justify-between"><span>Unbilled usage</span><b>{money(ledger.unbilledCents)} / {money(ledger.thresholdCents)}</b></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-200"><div className="h-full rounded-full bg-brand transition-all" style={{ width: pct + '%' }} /></div>
                  <p className="mt-1 text-xs text-stone-500">At {money(ledger.thresholdCents)} Stripe auto-charges the card (billing threshold).</p>
                </div>
                {lastCharge && (
                  <div className="rounded-lg bg-emerald-50 p-2 text-xs">
                    Last auto-charge: <b>{money(lastCharge.amountCents)}</b> · {lastCharge.status} · {new Date(lastCharge.at).toLocaleTimeString()}
                    {lastCharge.url && <> · <a className="text-brand underline" href={lastCharge.url} target="_blank" rel="noreferrer">invoice</a></>}
                  </div>
                )}
              </>
            )}
            {me ? <Link href="/dashboard" className="btn block text-center">Open Dashboard →</Link> : <Link href="/signup" className="btn block text-center">Get your API key</Link>}
          </div>
          <div className="card space-y-1.5 text-xs text-stone-600">
            <p className="font-semibold text-stone-800">Try these (click to fill)</p>
            {PRESETS.map(([label, form]) => (
              <button key={label} onClick={() => setPreset({ form, t: Date.now() })} className="block w-full rounded-md border border-stone-200 px-2 py-1.5 text-left hover:bg-stone-50">{label}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
