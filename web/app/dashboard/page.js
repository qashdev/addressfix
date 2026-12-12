'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, getToken, logout } from '../../lib/api';
import { BillingCard, LiveCalls } from '../../components/LiveCalls';
import IntegrationDocs from '../../components/IntegrationDocs';

const STATUS = {
  active: ['bg-emerald-100 text-emerald-800', 'Active · pay as you go'],
  pending: ['bg-amber-100 text-amber-800', 'Add a card to start'],
  past_due: ['bg-rose-100 text-rose-800', 'Payment failed: update card'],
  canceled: ['bg-stone-200 text-stone-700', 'Canceled'],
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
        const q = new URLSearchParams(window.location.search);
        if (q.get('setup')) {
          const r = await api('/billing/confirm', { body: { sessionId: q.get('setup') } });
          if (r.ok) setNotice(`Card ${r.card ? '•••• ' + r.card.last4 + ' ' : ''}saved. Nothing was charged. You pay $0.20 per check, auto-charged every $1.`);
          window.history.replaceState({}, '', '/dashboard');
        }
        if (q.get('setup_cancelled')) { setNotice('No card added yet. Add one to start using the API.'); window.history.replaceState({}, '', '/dashboard'); }
        setMe(await api('/auth/me'));
      } catch (e) { setError(e.message); }
    })();
  }, []);

  const feedback = async (id, outcome) => {
    await api(`/me/feedback/${id}`, { body: { outcome } });
    loadLedger();
  };
  const addCard = async () => { window.location.href = (await api('/billing/setup', { body: {} })).url; };

  if (error) return <p className="text-rose-600">{error}</p>;
  if (!me) return <p className="text-stone-500">Loading…</p>;

  const st = STATUS[me.status] || STATUS.pending;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{me.company || 'Your store'}</h1>
          <p className="text-sm text-stone-500">{me.email}</p>
        </div>
        <button className="btn-ghost" onClick={() => { logout(); window.location.href = '/'; }}>Log out</button>
      </div>

      {notice && <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm">{notice}</div>}

      <div className="grid gap-4 md:grid-cols-[260px_1fr]">
        <div className="card">
          <p className="label">Account</p>
          <span className={`rounded-full px-2.5 py-1 text-sm font-medium ${st[0]}`}>{st[1]}</span>
          {me.status !== 'active' && <button className="btn mt-3 w-full" onClick={addCard}>Add a card ($0 today)</button>}
        </div>
        <div className="card">
          <p className="label">Your API key</p>
          <code className="block break-all rounded-lg bg-stone-100 p-2 text-xs">{me.apiKey}</code>
          <button className="mt-2 text-xs text-brand underline" onClick={() => navigator.clipboard?.writeText(me.apiKey)}>Copy key</button>
          {me.status !== 'active' && <p className="mt-1 text-xs text-amber-700">The key starts working once a card is added.</p>}
        </div>
      </div>

      {ledger && <BillingCard ledger={ledger} onAddCard={addCard} />}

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
