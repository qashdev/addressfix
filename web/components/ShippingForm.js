'use client';
import { useState } from 'react';
import { COUNTRIES } from './AddressForm';

export const EMPTY_SHIPPING = { name: '', line1: '', line2: '', city: '', postcode: '', regionCode: 'GB' };

// Full multi-line delivery address, like a real checkout.
export default function ShippingForm({ initial, onSubmit, loading, cta = 'Continue' }) {
  const [f, setF] = useState({ ...EMPTY_SHIPPING, ...initial });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    onSubmit(
      {
        name: f.name,
        addressLines: [f.line1, f.line2].filter((l) => l.trim()),
        locality: f.city || undefined,
        postalCode: f.postcode || undefined,
        regionCode: f.regionCode,
      },
      f
    );
  };

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div>
        <label className="label">Full name</label>
        <input className="input" value={f.name} onChange={set('name')} placeholder="Jane Smith" required />
      </div>
      <div>
        <label className="label">Address line 1</label>
        <input className="input" value={f.line1} onChange={set('line1')} placeholder="House number and street" required />
      </div>
      <div>
        <label className="label">Address line 2 <span className="text-stone-400">(optional)</span></label>
        <input className="input" value={f.line2} onChange={set('line2')} placeholder="Flat, suite, building, area" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label">City / town</label>
          <input className="input" value={f.city} onChange={set('city')} placeholder="London" />
        </div>
        <div>
          <label className="label">Postcode / ZIP</label>
          <input className="input" value={f.postcode} onChange={set('postcode')} placeholder="NW1 6XE" />
        </div>
        <div>
          <label className="label">Country</label>
          <select className="input" value={f.regionCode} onChange={set('regionCode')}>
            {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        </div>
      </div>
      <button className="btn" disabled={loading}>{loading ? 'Checking address…' : cta}</button>
    </form>
  );
}
