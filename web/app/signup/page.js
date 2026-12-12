'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api, setToken } from '../../lib/api';

export default function Signup() {
  const [f, setF] = useState({ email: '', password: '', company: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const r = await api('/auth/signup', { body: f });
      setToken(r.token);
      if (r.needsCard) {
        // Stripe Checkout in setup mode: save the card, charge nothing
        window.location.href = (await api('/billing/setup', { body: {} })).url;
      } else window.location.href = '/dashboard';
    } catch (e2) {
      setError(e2.message);
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-4xl gap-8 md:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <h1 className="text-2xl font-semibold">Get your AddressFix API key</h1>
          <p className="text-sm text-stone-500">Pay as you go. Add a card next: nothing is charged today.</p>
        </div>
        <div><label className="label">Work email</label><input className="input" type="email" required value={f.email} onChange={set('email')} /></div>
        <div><label className="label">Password</label><input className="input" type="password" required minLength={6} value={f.password} onChange={set('password')} /></div>
        <div><label className="label">Company / store name</label><input className="input" value={f.company} onChange={set('company')} /></div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button className="btn w-full" disabled={loading}>{loading ? 'Opening Stripe…' : 'Continue: add a card (₹0 / $0 today)'}</button>
        <p className="text-center text-sm text-stone-600">Already have an account? <Link href="/login" className="font-medium text-brand underline">Log in</Link></p>
      </form>

      <aside className="card h-fit space-y-3 text-sm text-stone-600">
        <p className="font-medium text-stone-900">How billing works</p>
        <ol className="list-decimal space-y-2 pl-4">
          <li><b>Add a card</b> with Stripe Checkout (setup mode). Nothing is charged.</li>
          <li><b>$0.20 per address check</b>, counted by a Stripe Billing Meter.</li>
          <li><b>Auto-charge every $1</b> of usage (a Stripe billing threshold), so you never get a big surprise bill.</li>
        </ol>
        <p className="text-xs text-stone-500">Stripe test mode: use card 4242 4242 4242 4242, any future date, any CVC.</p>
      </aside>
    </div>
  );
}
