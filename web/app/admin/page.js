'use client';
import { useState } from 'react';
import { api } from '../../lib/api';

const DEC = { trial: 'bg-emerald-100 text-emerald-800', no_trial: 'bg-amber-100 text-amber-800', blocked: 'bg-rose-100 text-rose-800' };

export default function Admin() {
  const [key, setKey] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = async (e) => {
    e?.preventDefault();
    try { setData(await api('/admin/overview', { headers: { 'x-admin-key': key } })); setError(''); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">TrialShield — signup monitor</h1>
        <p className="text-sm text-stone-500">Every signup, its risk score and why.</p>
      </div>

      <form onSubmit={load} className="flex max-w-md gap-2">
        <input className="input" type="password" placeholder="Admin key" value={key} onChange={(e) => setKey(e.target.value)} />
        <button className="btn">Load</button>
      </form>
      {error && <p className="text-sm text-rose-600">{error}</p>}

      {data && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {['trial', 'no_trial', 'blocked'].map((d) => (
              <div key={d} className="card">
                <p className="label">{d.replace('_', ' ')}</p>
                <p className="text-3xl font-semibold">{data.totals[d] || 0}</p>
              </div>
            ))}
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr><th className="py-2">Email</th><th>Decision</th><th>Risk</th><th>Reasons</th><th>Status</th><th>IP</th><th>Device</th><th>Card</th></tr>
              </thead>
              <tbody>
                {data.signups.map((s) => (
                  <tr key={s._id} className="border-t border-stone-100 align-top">
                    <td className="py-2 pr-3">{s.email}</td>
                    <td className="pr-3"><span className={`rounded-full px-2 py-0.5 text-xs ${DEC[s.decision] || ''}`}>{s.decision}</span></td>
                    <td className="pr-3 font-medium">{s.riskScore}</td>
                    <td className="max-w-xs pr-3 text-xs text-stone-600">{s.riskReasons?.join(' · ') || '—'}</td>
                    <td className="pr-3">{s.status}</td>
                    <td className="pr-3 font-mono text-xs">{s.signupIp}</td>
                    <td className="pr-3 font-mono text-xs">{s.deviceId || '—'}</td>
                    <td className="font-mono text-xs">{s.cardFingerprint || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
