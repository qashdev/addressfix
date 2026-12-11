'use client';
import { useState } from 'react';

export const COUNTRIES = [
  ['GB', 'United Kingdom'], ['US', 'United States'], ['IN', 'India'], ['CA', 'Canada'],
  ['AU', 'Australia'], ['DE', 'Germany'], ['FR', 'France'], ['NL', 'Netherlands'], ['ES', 'Spain'], ['IT', 'Italy'],
];

export default function AddressForm({ onSubmit, loading, cta = 'Check address', defaultValue = '', defaultRegion = 'GB' }) {
  const [address, setAddress] = useState(defaultValue);
  const [regionCode, setRegion] = useState(defaultRegion);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSubmit({ address, regionCode }); }}>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div>
          <label className="label">Delivery address</label>
          <input className="input" value={address} onChange={(e) => setAddress(e.target.value)}
            placeholder="e.g. 10 downing st, londn sw1a" required />
        </div>
        <div>
          <label className="label">Country</label>
          <select className="input" value={regionCode} onChange={(e) => setRegion(e.target.value)}>
            {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        </div>
      </div>
      <button className="btn" disabled={loading}>{loading ? 'Checking…' : cta}</button>
    </form>
  );
}
