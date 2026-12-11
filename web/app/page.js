'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/api';
import AddressForm from '../components/AddressForm';
import AddressResult from '../components/AddressResult';

const STATS = [
  ['8%', 'of first-time US deliveries fail'],
  ['$17.20', 'average cost of one failed delivery'],
  ['71%', 'of retailers blame bad address data'],
];

export default function Home() {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const check = async (body) => {
    setLoading(true); setError(''); setResult(null);
    try { setResult(await api('/demo/validate', { body })); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="space-y-16">
      <section className="grid items-start gap-10 md:grid-cols-2">
        <div className="space-y-5">
          <p className="text-sm font-medium text-brand">Address correction API · 240+ countries</p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">
            Stop shipping to addresses that don't exist.
          </h1>
          <p className="text-stone-600">
            AddressFix corrects and scores every delivery address at checkout — anywhere in the world.
            One API call tells you: <b>ship it</b>, <b>ask the customer to confirm</b>, or <b>fix it</b>.
          </p>
          <div className="flex gap-3">
            <Link href="/signup" className="btn">Start 1-month free trial</Link>
            <Link href="/demo" className="btn-ghost">See it in a checkout</Link>
          </div>
          <p className="text-xs text-stone-500">Then $0.03 per validated address. Billed by Stripe, cancel anytime.</p>
        </div>

        <div className="space-y-4">
          <div className="card">
            <p className="mb-3 text-sm font-medium">Try it — type a messy address</p>
            <AddressForm onSubmit={check} loading={loading} defaultValue="10 downing stret londn" />
            {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
          </div>
          <AddressResult result={result} />
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {STATS.map(([n, t]) => (
          <div key={n} className="card">
            <p className="text-3xl font-semibold text-brand">{n}</p>
            <p className="mt-1 text-sm text-stone-600">{t}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className="card space-y-2">
          <h3 className="font-semibold">Problem 1 · Bad delivery addresses</h3>
          <p className="text-sm text-stone-600">
            Google-grade validation plus our Ship-Readiness Score: every field marked verified, corrected,
            missing or suspicious — so merchants know <i>before</i> they ship.
          </p>
        </div>
        <div className="card space-y-2">
          <h3 className="font-semibold">Problem 2 · Free-trial abuse</h3>
          <p className="text-sm text-stone-600">
            Everyone gets a month free — once. TrialShield checks email aliases, disposable inboxes, device,
            IP, billing address and the Stripe card fingerprint before a trial is granted.
          </p>
        </div>
      </section>
    </div>
  );
}
