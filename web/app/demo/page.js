'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, getToken } from '../../lib/api';
import { LEVEL, money } from '../../components/LiveCalls';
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
const START = { name: 'Jane Smith', line1: '221b baker stret', line2: '', city: 'london', postcode: 'NW1 6XE', regionCode: 'GB' };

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

export default function StoreDemo() {
  const [me, setMe] = useState(undefined);
  const [last, setLast] = useState(null);
  useEffect(() => {
    if (!getToken()) { setMe(null); return; }
    api('/auth/me').then(setMe).catch(() => setMe(null));
  }, []);
  const refresh = useCallback(() => { if (getToken()) api('/auth/me').then(setMe).catch(() => {}); }, []);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs uppercase tracking-wider text-stone-500">Store demo · Stripe test mode</p>
        <h1 className="text-2xl font-semibold">Chai &amp; Co, a store using AddressFix at checkout</h1>
        <p className="text-sm text-stone-600">Shop as a customer. Every address check runs through the real API{me ? ' on your account' : ''}, and each call shows up in the store owner's Dashboard.</p>
      </div>

      {me === null && (
        <div className="rounded-xl border border-sky-300 bg-sky-50 p-4 text-sm">
          You're not logged in, so this runs on a shared demo account.{' '}
          <Link href="/login" className="font-medium text-brand underline">Log in</Link> or{' '}
          <Link href="/signup" className="font-medium text-brand underline">sign up</Link> to run it on your own account and watch the charges in your Dashboard.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Checkout onChecked={(r) => { setLast(r); refresh(); }} />
        <div className="space-y-4">
          <div className="card space-y-2 text-sm">
            <p className="font-semibold">🏪 Store owner view</p>
            {me ? (
              <>
                <p className="text-stone-600">Running on <b>{me.company || me.email}</b></p>
                <div className="flex justify-between"><span>API balance</span><b>{money(me.balanceCents)}</b></div>
                <div className="flex justify-between"><span>Price per check</span><b>{money(me.unitCents)}</b></div>
              </>
            ) : <p className="text-stone-600">Shared demo account · $0.03 per check</p>}
            {last?.billing && (
              <div className="rounded-lg bg-stone-50 p-2 text-xs">
                Last check: <b className={last.billing.chargedCents ? 'text-rose-700' : 'text-emerald-700'}>{last.billing.chargedCents ? `−${money(last.billing.chargedCents)}` : '$0.00'}</b>{' '}
                ({last.billing.note}{last.billing.note === 'Deducted from balance' ? `, ${money(last.billing.balanceCents)} left` : ''})
              </div>
            )}
            {me ? (
              <Link href="/dashboard" className="btn block text-center">Open Dashboard: live API calls →</Link>
            ) : (
              <Link href="/signup" className="btn block text-center">Get your API key</Link>
            )}
          </div>
          <div className="card space-y-1 text-xs text-stone-600">
            <p className="font-semibold text-stone-800">Try these</p>
            <p>• <code>221b baker stret</code>: typo, so we suggest the fix</p>
            <p>• <code>221b bjhfgyr stret</code>: street doesn't exist</p>
            <p>• <code>baker street</code>: missing house number</p>
            <p>• <code>10 Downing Street, SW1A 2AA</code>: looks good</p>
          </div>
        </div>
      </div>
    </div>
  );
}
