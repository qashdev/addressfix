'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, setToken } from '../../lib/api';
import { getDeviceId } from '../../lib/device';
import { COUNTRIES } from '../../components/AddressForm';

const VERDICT = {
  trial: { cls: 'border-emerald-300 bg-emerald-50', title: '✅ 1-month free trial approved' },
  no_trial: { cls: 'border-amber-300 bg-amber-50', title: '⚠️ Free trial not available — you can still subscribe' },
  blocked: { cls: 'border-rose-300 bg-rose-50', title: '⛔ Signup blocked by TrialShield' },
};

export default function Signup() {
  const router = useRouter();
  const [f, setF] = useState({ email: '', password: '', company: '', billingAddress: '', regionCode: 'GB' });
  const [risk, setRisk] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true); setError(''); setRisk(null);
    try {
      const deviceId = await getDeviceId();
      const r = await api('/auth/signup', { body: { ...f, deviceId } });
      setToken(r.token);
      setRisk(r.risk);
      if (r.needsCheckout) {
        const { url } = await api('/billing/checkout', { body: {} });
        setTimeout(() => (window.location.href = url), 1800); // show verdict, then go to Stripe
      } else {
        setTimeout(() => router.push('/dashboard'), 1800);
      }
    } catch (err) {
      if (err.data?.risk) setRisk({ ...err.data.risk, decision: 'blocked' });
      else setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const v = risk && VERDICT[risk.decision];

  return (
    <div className="mx-auto grid max-w-4xl gap-8 md:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <h1 className="text-2xl font-semibold">Sign up — start your free month</h1>
          <p className="text-sm text-stone-500">Card required — you won't be charged for 30 days.</p>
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

      <aside className="space-y-4">
        {v ? (
          <div className={`rounded-2xl border p-5 ${v.cls}`}>
            <p className="font-semibold">{v.title}</p>
            <p className="mt-1 text-sm">Risk score: <b>{risk.score}/100</b></p>
            {risk.reasons?.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">{risk.reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
            )}
            {risk.decision !== 'blocked' && <p className="mt-3 text-xs opacity-70">Redirecting…</p>}
          </div>
        ) : (
          <div className="card text-sm text-stone-600">
            <p className="font-medium text-stone-900">Protected by TrialShield</p>
            <p className="mt-1">One free trial per person. We check email aliases, disposable inboxes, device,
              network, billing address and card fingerprint.</p>
          </div>
        )}
      </aside>
    </div>
  );
}
