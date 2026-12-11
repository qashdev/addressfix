'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, getToken, logout } from '../../lib/api';
import { BillingCard, LiveCalls } from '../../components/LiveCalls';
import IntegrationDocs from '../../components/IntegrationDocs';

const STATUS_CLS = {
  trialing: 'bg-emerald-100 text-emerald-800', active: 'bg-sky-100 text-sky-800',
  pending: 'bg-stone-200 text-stone-700', past_due: 'bg-amber-100 text-amber-800',
  canceled: 'bg-stone-200 text-stone-700', blocked: 'bg-rose-100 text-rose-800',
};

export default function Dashboard() {
  const [me, setMe] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [ledger, setLedger] = useState(null);
  const [tab, setTab] = useState('calls');
  const loadLedger = useCallback(() => api('/me/ledger').then(setLedger).catch(() => {}), []);
  useEffect(() => {
    if (!getToken()) return;
    loadLedger();
    const t = setInterval(loadLedger, 4000);
    return () => clearInterval(t);
  }, [loadLedger]);

  useEffect(() => {
    if (!getToken()) { window.location.href = '/login'; return; }
    (async () => {
      try {
        const sessionId = new URLSearchParams(window.location.search).get('session_id');
        if (sessionId) {
          const r = await api('/billing/confirm', { body: { sessionId } });
          if (r.trialRevoked) setNotice('This card already used a free trial, so billing starts today. TrialShield caught it at checkout.');
          window.history.replaceState({}, '', '/dashboard');
        }
        setMe(await api('/auth/me'));
      } catch (e) { setError(e.message); }
    })();
  }, []);

  const feedback = async (id, outcome) => {
    await api(`/me/feedback/${id}`, { body: { outcome } });
    loadLedger();
  };
  const topup = async () => { await api('/me/topup', { body: {} }); loadLedger(); };

  const checkout = async () => { window.location.href = (await api('/billing/checkout', { body: {} })).url; };

  if (error) return <p className="text-rose-600">{error}</p>;
  if (!me) return <p className="text-stone-500">Loading…</p>;

  const daysLeft = me.trialEnd ? Math.max(0, Math.ceil((new Date(me.trialEnd) - Date.now()) / 864e5)) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{me.company || 'Your store'}</h1>
          <p className="text-sm text-stone-500">{me.email}</p>
        </div>
        <button className="btn-ghost" onClick={() => { logout(); window.location.href = '/'; }}>Log out</button>
      </div>

      {notice && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">{notice}</div>}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card">
          <p className="label">Plan status</p>
          <span className={`rounded-full px-2.5 py-1 text-sm font-medium ${STATUS_CLS[me.status]}`}>{me.status}</span>
          {daysLeft != null && me.status === 'trialing' && <p className="mt-2 text-sm text-stone-600">{daysLeft} days of free trial left</p>}
          {me.status === 'pending' && <button className="btn mt-3" onClick={checkout}>Complete checkout</button>}
        </div>
        <div className="card">
          <p className="label">Your API key</p>
          <code className="block break-all rounded-lg bg-stone-100 p-2 text-xs">{me.apiKey}</code>
          <button className="mt-2 text-xs text-brand underline" onClick={() => navigator.clipboard?.writeText(me.apiKey)}>Copy key</button>
        </div>
        <div className="card">
          <p className="label">Trial trust</p>
          {me.bankVerified ? (
            <p className="font-semibold text-emerald-700">✓ Verified by your bank</p>
          ) : me.review?.status === 'pending' ? (
            <p className="font-semibold text-amber-700">⏳ Review pending (within 24h)</p>
          ) : me.review?.status === 'approved' ? (
            <p className="font-semibold text-emerald-700">✓ Approved by our team</p>
          ) : me.decision === 'verify' ? (
            <Link href="/signup?verify_cancelled=1" className="font-semibold text-brand underline">Finish the quick check to unlock your free month →</Link>
          ) : (
            <p className="font-semibold text-emerald-700">✓ Trusted</p>
          )}
          <p className="mt-1 text-xs text-stone-500">Risk {me.riskScore}/100{me.riskReasons?.length ? ' · ' + me.riskReasons.join(' · ') : ''}</p>
        </div>
      </div>

      {ledger && <BillingCard ledger={ledger} onTopup={topup} />}

      <div className="flex flex-wrap items-center gap-2">
        {[['calls', 'Live API calls'], ['docs', 'Integration guide']].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 text-sm ${tab === k ? 'bg-stone-900 text-white' : 'border border-stone-300'}`}>{l}</button>
        ))}
        <Link href="/demo" className="ml-auto text-sm text-brand underline">Test it in the store demo →</Link>
      </div>

      {tab === 'calls'
        ? (ledger ? <LiveCalls ledger={ledger} onFeedback={feedback} /> : <p className="text-sm text-stone-500">Loading API calls…</p>)
        : <IntegrationDocs apiKey={me.apiKey} />}
    </div>
  );
}
