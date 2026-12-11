'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';

const DEC = {
  trial: 'bg-emerald-100 text-emerald-800',
  verify: 'bg-amber-100 text-amber-800',
  no_trial: 'bg-amber-100 text-amber-800',
  blocked: 'bg-rose-100 text-rose-800',
};
const EDGE = { inbox: '#7c3aed', device: '#2563eb', address: '#059669', card: '#dc2626', network: '#a8a29e' };

/* Circular link graph: accounts are dots, shared identity signals are lines */
function LinkGraph({ graph, onPick }) {
  const { nodes, edges } = graph;
  if (!nodes.length) return <p className="text-sm text-stone-500">No signups yet.</p>;
  const W = 720, H = 420, cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 60;
  const pos = Object.fromEntries(
    nodes.map((n, i) => {
      const a = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
      return [n.id, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), a }];
    })
  );
  const fill = (n) => (n.abuser ? '#dc2626' : n.verified ? '#059669' : n.decision === 'verify' ? '#d97706' : '#0f766e');
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-3xl">
        {edges.map((e, i) =>
          e.shared.map((s, k) => (
            <line key={`${i}${k}`} x1={pos[e.a].x} y1={pos[e.a].y + k * 3} x2={pos[e.b].x} y2={pos[e.b].y + k * 3}
              stroke={EDGE[s]} strokeWidth={s === 'network' ? 1 : 2.5} strokeOpacity={s === 'network' ? 0.5 : 0.85} />
          ))
        )}
        {nodes.map((n) => {
          const p = pos[n.id];
          const right = Math.cos(p.a) >= 0;
          return (
            <g key={n.id} onClick={() => onPick(n.id)} className="cursor-pointer">
              <circle cx={p.x} cy={p.y} r={9} fill={fill(n)} stroke="white" strokeWidth={2} />
              <text x={p.x + (right ? 14 : -14)} y={p.y + 4} fontSize="11" textAnchor={right ? 'start' : 'end'} fill="#44403c">
                {n.email.length > 26 ? n.email.slice(0, 24) + '…' : n.email}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-stone-600">
        {Object.entries(EDGE).map(([k, c]) => (
          <span key={k} className="flex items-center gap-1"><span className="inline-block h-1 w-5" style={{ background: c }} />shared {k}</span>
        ))}
        <span>● <span className="text-emerald-700">bank-verified</span> · <span className="text-amber-600">needs check</span> · <span className="text-rose-600">confirmed abuser</span></span>
      </div>
    </div>
  );
}

export default function Admin() {
  const [key, setKey] = useState('');
  const [data, setData] = useState(null);
  const [graph, setGraph] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [picked, setPicked] = useState(null);

  const h = { 'x-admin-key': key };
  const load = async (e) => {
    e?.preventDefault();
    try {
      const [d, g] = await Promise.all([api('/admin/overview', { headers: h }), api('/admin/graph', { headers: h })]);
      setData(d); setGraph(g); setError('');
      sessionStorage.setItem('af_admin', key);
    } catch (err) { setError(err.message); }
  };
  useEffect(() => { const k = sessionStorage.getItem('af_admin'); if (k) setKey(k); }, []);
  useEffect(() => { if (key && !data && sessionStorage.getItem('af_admin') === key) load(); }, [key]);

  const review = async (id, action) => {
    await api(`/admin/review/${id}`, { body: { action }, headers: h });
    setFlash(action === 'approve' ? 'Approved: free month granted, and this household is now trusted.' : 'Review denied.');
    load();
  };
  const markAbuser = async (id) => {
    const r = await api(`/admin/abuser/${id}`, { body: {}, headers: h });
    setFlash(r.affected.length
      ? `Marked as abuser. ${r.affected.length} linked account(s) must now re-verify: ${r.affected.map((a) => `${a.email} (shared ${a.shared.join(', ')})`).join('; ')}`
      : 'Marked as abuser. No linked accounts found.');
    load();
  };

  const queue = data?.signups.filter((s) => s.review?.status === 'pending') || [];
  const rows = data?.signups.filter((s) => !picked || s._id === picked || graph?.edges.some((e) => (e.a === picked && e.b === s._id) || (e.b === picked && e.a === s._id))) || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">TrialShield: fraud monitor</h1>
        <p className="text-sm text-stone-500">Verify, don't block. Nobody is banned automatically; suspicious signups prove themselves or get a human review.</p>
      </div>

      <form onSubmit={load} className="flex max-w-md gap-2">
        <input className="input" type="password" placeholder="Admin key" value={key} onChange={(e) => setKey(e.target.value)} />
        <button className="btn">Load</button>
      </form>
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {flash && <div className="rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm">{flash}</div>}

      {data && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            {[['Free trial', data.signups.filter((s) => s.decision === 'trial').length],
              ['Asked to verify', data.signups.filter((s) => s.decision === 'verify').length],
              ['Bank-verified', data.signups.filter((s) => s.bankVerified).length],
              ['Confirmed abusers', data.signups.filter((s) => s.abuser).length]].map(([l, n]) => (
              <div key={l} className="card"><p className="label">{l}</p><p className="text-3xl font-semibold">{n}</p></div>
            ))}
          </div>

          <div className="card space-y-3">
            <p className="font-medium">Review queue ({queue.length})</p>
            {queue.length === 0 ? <p className="text-sm text-stone-500">Nothing waiting.</p> : queue.map((s) => (
              <div key={s._id} className="rounded-lg border border-stone-200 p-3 text-sm">
                <p className="font-medium">{s.email}</p>
                <p className="mt-1 italic text-stone-700">"{s.review.message}"</p>
                <p className="mt-1 text-xs text-stone-500">Flagged because: {s.riskReasons?.join(' · ')}</p>
                <div className="mt-2 flex gap-2">
                  <button className="btn" onClick={() => review(s._id, 'approve')}>Approve and trust household</button>
                  <button className="btn-ghost" onClick={() => review(s._id, 'deny')}>Deny</button>
                </div>
              </div>
            ))}
          </div>

          <div className="card space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-medium">Link graph: who shares what</p>
              {picked && <button className="text-sm underline" onClick={() => setPicked(null)}>Show all</button>}
            </div>
            <p className="text-xs text-stone-500">Click an account to see only its connections.</p>
            {graph && <LinkGraph graph={graph} onPick={setPicked} />}
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr><th className="py-2">Email</th><th>Decision</th><th>Risk</th><th>Why</th><th>Status</th><th>Trust</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s._id} className={`border-t border-stone-100 align-top ${picked === s._id ? 'bg-amber-50' : ''}`}>
                    <td className="py-2 pr-3">{s.email}</td>
                    <td className="pr-3"><span className={`rounded-full px-2 py-0.5 text-xs ${DEC[s.decision] || ''}`}>{s.abuser ? 'abuser' : s.decision}</span></td>
                    <td className="pr-3 font-medium">{s.riskScore}</td>
                    <td className="max-w-xs pr-3 text-xs text-stone-600">{s.riskReasons?.join(' · ') || '—'}</td>
                    <td className="pr-3">{s.status}</td>
                    <td className="pr-3 text-xs">{s.bankVerified ? '🏦 bank' : s.review?.status === 'approved' ? '👤 approved' : s.review?.status === 'pending' ? '⏳ review' : '—'}</td>
                    <td>{!s.abuser && <button className="text-xs text-rose-600 underline" onClick={() => markAbuser(s._id)}>Mark abuser</button>}</td>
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
