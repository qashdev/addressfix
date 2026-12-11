'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, API, getToken, logout } from '../../lib/api';

const STATUS_CLS = {
  trialing: 'bg-emerald-100 text-emerald-800', active: 'bg-sky-100 text-sky-800',
  pending: 'bg-stone-200 text-stone-700', past_due: 'bg-amber-100 text-amber-800',
  canceled: 'bg-stone-200 text-stone-700', blocked: 'bg-rose-100 text-rose-800',
};

export default function Dashboard() {
  const [me, setMe] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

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
    setMe({ ...me, recent: me.recent.map((v) => (v._id === id ? { ...v, outcome } : v)) });
  };

  const checkout = async () => { window.location.href = (await api('/billing/checkout', { body: {} })).url; };

  if (error) return <p className="text-rose-600">{error}</p>;
  if (!me) return <p className="text-stone-500">Loading…</p>;

  const daysLeft = me.trialEnd ? Math.max(0, Math.ceil((new Date(me.trialEnd) - Date.now()) / 864e5)) : null;
  const base = API.startsWith('/') ? window.location.origin + API : API;
  const curl = `curl -X POST ${base}/v1/validate \\
  -H "x-api-key: ${me.apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"address":"10 downing st londn","regionCode":"GB"}'`;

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
          <p className="label">Addresses validated</p>
          <p className="text-3xl font-semibold">{me.usageCount}</p>
          <p className="text-xs text-stone-500">Metered in Stripe · free during trial</p>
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

      <div className="card space-y-3">
        <p className="font-medium">Your API key</p>
        <code className="block break-all rounded-lg bg-stone-100 p-3 text-sm">{me.apiKey}</code>
        <pre className="overflow-x-auto rounded-lg bg-stone-900 p-4 text-xs text-stone-100">{curl}</pre>
        <p className="text-sm text-stone-600">
          Or drop in the SDK: <code className="text-xs">{`<script src="${base}/sdk/addressfix.js"></script>`}</code> ·{' '}
          <Link href="/demo" className="text-brand underline">try it in the demo store</Link>
        </p>
      </div>

      <div className="card">
        <p className="mb-3 font-medium">Recent validations</p>
        {me.recent.length === 0 ? <p className="text-sm text-stone-500">No calls yet.</p> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-stone-500"><tr><th className="py-2">Input</th><th>Corrected</th><th>Score</th><th>Decision</th><th>Delivery outcome</th></tr></thead>
            <tbody>
              {me.recent.map((v) => (
                <tr key={v._id} className="border-t border-stone-100">
                  <td className="py-2 pr-3">{v.input}</td><td className="pr-3">{v.formattedAddress}</td>
                  <td>{v.score}</td><td>{v.decision}</td>
                  <td className="whitespace-nowrap">
                    {['delivered', 'failed'].map((o) => (
                      <button key={o} onClick={() => feedback(v._id, o)}
                        className={`mr-1 rounded-md border px-2 py-0.5 text-xs ${v.outcome === o
                          ? (o === 'delivered' ? 'border-emerald-400 bg-emerald-100' : 'border-rose-400 bg-rose-100')
                          : 'border-stone-300 hover:bg-stone-100'}`}>
                        {o === 'delivered' ? '✓ Delivered' : '✗ Failed'}
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
