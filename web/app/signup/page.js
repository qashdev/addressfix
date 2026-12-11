'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, setToken, getToken } from '../../lib/api';
import { getDeviceId } from '../../lib/device';
import { COUNTRIES } from '../../components/AddressForm';

async function goToCheckout() {
  const { url } = await api('/billing/checkout', { body: {} });
  window.location.href = url;
}

function VerifyPanel({ reasons, note }) {
  const [mode, setMode] = useState(null); // null | 'review' | 'sent'
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const verifyBank = async () => {
    setBusy(true); setError('');
    try { window.location.href = (await api('/trust/verify-bank', { body: {} })).url; }
    catch (e) { setError(e.message); setBusy(false); }
  };
  const sendReview = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await api('/trust/review', { body: { message: msg } }); setMode('sent'); }
    catch (e2) { setError(e2.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="card space-y-4">
      <div>
        <h2 className="text-xl font-semibold">One quick check to unlock your free month</h2>
        <p className="mt-1 text-sm text-stone-600">
          This happens to genuine customers too: shared offices, family laptops, new email addresses. It takes 30 seconds.
        </p>
      </div>

      {note && <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">{note}</div>}

      {reasons?.length > 0 && (
        <details className="rounded-lg bg-stone-50 p-3 text-sm">
          <summary className="cursor-pointer font-medium">Why am I seeing this?</summary>
          <ul className="mt-2 space-y-1 text-stone-600">{reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
        </details>
      )}

      {mode !== 'sent' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border-2 border-brand p-4">
            <p className="text-xs font-semibold uppercase text-brand">Instant · recommended</p>
            <p className="mt-1 font-medium">Let your bank vouch for you</p>
            <p className="mt-1 text-sm text-stone-600">
              We place a <b>refundable £1 hold</b> and release it straight away. You are never charged. Your bank confirms it's really you (OTP / 3-D Secure).
            </p>
            <button className="btn mt-3 w-full" disabled={busy} onClick={verifyBank}>Verify with my bank</button>
          </div>
          <div className="rounded-xl border border-stone-200 p-4">
            <p className="text-xs font-semibold uppercase text-stone-500">Within 24 hours</p>
            <p className="mt-1 font-medium">Ask a person to review</p>
            <p className="mt-1 text-sm text-stone-600">Tell us why. For example: shared office, family laptop, or this is my first account.</p>
            {mode === 'review' ? (
              <form onSubmit={sendReview} className="mt-3 space-y-2">
                <textarea className="input h-20" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="This is my first account. I work from a co-working space…" />
                <button className="btn-ghost w-full" disabled={busy}>Send for review</button>
              </form>
            ) : (
              <button className="btn-ghost mt-3 w-full" onClick={() => setMode('review')}>Request a review</button>
            )}
          </div>
        </div>
      )}

      {mode === 'sent' && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm">
          ✅ Thanks. A person will review your account within 24 hours, and if approved your free month is added automatically.
          You can start now on pay-as-you-go and nothing is lost.
        </div>
      )}

      {error && <p className="text-sm text-rose-600">{error}</p>}
      <button className="text-sm text-stone-500 underline" onClick={goToCheckout}>
        Skip and start on pay-as-you-go ($0.03 per address)
      </button>
    </div>
  );
}

export default function Signup() {
  const [f, setF] = useState({ email: '', password: '', company: '', billingAddress: '', regionCode: 'GB' });
  const [stage, setStage] = useState('form'); // form | approved | verify | verified
  const [risk, setRisk] = useState(null);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  // Back from the bank-verification checkout?
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const sessionId = q.get('verified');
    if (!getToken() || (!sessionId && !q.get('verify_cancelled'))) return;
    window.history.replaceState({}, '', '/signup');
    (async () => {
      const me = await api('/auth/me').catch(() => null);
      setRisk({ reasons: me?.riskReasons || [] });
      if (!sessionId) { setStage('verify'); return; }
      const r = await api('/trust/verify-bank/confirm', { body: { sessionId } }).catch((e) => ({ ok: false, reason: e.message }));
      if (r.ok) {
        setStage('verified');
        setTimeout(goToCheckout, 1800);
      } else {
        setNote(r.reason);
        setStage('verify');
      }
    })();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const deviceId = await getDeviceId();
      const r = await api('/auth/signup', { body: { ...f, deviceId } });
      setToken(r.token);
      setRisk(r.risk);
      if (r.risk.decision === 'trial') {
        setStage('approved');
        if (r.needsCheckout) setTimeout(goToCheckout, 1500);
        else setTimeout(() => (window.location.href = '/dashboard'), 1500);
      } else {
        setStage('verify');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (stage === 'verify') return <div className="mx-auto max-w-3xl"><VerifyPanel reasons={risk?.reasons} note={note} /></div>;

  if (stage === 'approved' || stage === 'verified')
    return (
      <div className="card mx-auto max-w-md text-center">
        <p className="text-3xl">✅</p>
        <p className="mt-2 text-lg font-semibold">{stage === 'verified' ? 'Verified by your bank. Hold released.' : 'Your free month is approved'}</p>
        <p className="mt-1 text-sm text-stone-600">Taking you to secure checkout. Card required, nothing charged for 30 days.</p>
      </div>
    );

  return (
    <div className="mx-auto grid max-w-4xl gap-8 md:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <h1 className="text-2xl font-semibold">Sign up: start your free month</h1>
          <p className="text-sm text-stone-500">Card required. You won't be charged for 30 days.</p>
        </div>
        <div><label className="label">Work email</label><input className="input" type="email" required value={f.email} onChange={set('email')} /></div>
        <div><label className="label">Password</label><input className="input" type="password" required minLength={6} value={f.password} onChange={set('password')} /></div>
        <div><label className="label">Company / store name</label><input className="input" value={f.company} onChange={set('company')} /></div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <div><label className="label">Billing address</label><input className="input" required value={f.billingAddress} onChange={set('billingAddress')} placeholder="Street, city, postcode" /></div>
          <div><label className="label">Country</label>
            <select className="input" value={f.regionCode} onChange={set('regionCode')}>
              {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
          </div>
        </div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button className="btn w-full" disabled={loading}>{loading ? 'Checking…' : 'Continue to secure checkout'}</button>
        <p className="text-center text-sm text-stone-600">Already have an account? <Link href="/login" className="font-medium text-brand underline">Log in</Link></p>
      </form>

      <aside className="card h-fit space-y-2 text-sm text-stone-600">
        <p className="font-medium text-stone-900">Fair trials, protected by TrialShield</p>
        <p>One free month per customer. We never accuse anyone. If something looks unusual, you can prove it's you in 30 seconds: your bank vouches with a refundable £1 hold, or a person reviews it.</p>
      </aside>
    </div>
  );
}
