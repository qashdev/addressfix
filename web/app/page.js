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
            <Link href="/signup" className="btn">Get your API key</Link>
            <Link href="/demo" className="btn-ghost">See it in a checkout</Link>
          </div>
          <p className="text-xs text-stone-500">Pay as you go: $0.20 per address check. Add a card (nothing charged), Stripe auto-charges every $1 of usage.</p>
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

      <section className="grid gap-6 md:grid-cols-3">
        {[
          ['1 · Advise, never block', 'Every field is checked: verified, corrected, missing or suspicious. The shopper gets plain advice and a one-click fix, and decides.'],
          ['2 · Works the way your country writes addresses', 'UK streets, US ZIPs, Indian pockets, sectors, PIN codes and states, building names like "Platina Tower". Cities are checked so "MG Road" lands in the right city.'],
          ['3 · Pay only for what you use', 'Add a card with Stripe Checkout (setup mode, nothing charged). Each check is one Stripe Billing Meter event at $0.20; a billing threshold auto-charges every $1.'],
        ].map(([h, p]) => (
          <div key={h} className="card space-y-2">
            <h3 className="font-semibold">{h}</h3>
            <p className="text-sm text-stone-600">{p}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
