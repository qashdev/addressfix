'use client';

const DECISION = {
  ship: { text: 'Ready to ship', cls: 'bg-emerald-100 text-emerald-800', ring: '#059669' },
  confirm: { text: 'Ask customer to confirm', cls: 'bg-amber-100 text-amber-800', ring: '#d97706' },
  fix: { text: 'Needs fixing', cls: 'bg-rose-100 text-rose-800', ring: '#e11d48' },
};

const STATUS = {
  verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  corrected: 'bg-sky-50 text-sky-700 border-sky-200',
  added: 'bg-sky-50 text-sky-700 border-sky-200',
  unconfirmed: 'bg-amber-50 text-amber-700 border-amber-200',
  suspicious: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function ScoreRing({ score, color }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <svg width="88" height="88" viewBox="0 0 88 88" className="shrink-0">
      <circle cx="44" cy="44" r={r} fill="none" stroke="#e7e5e4" strokeWidth="8" />
      <circle cx="44" cy="44" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c - (c * score) / 100} transform="rotate(-90 44 44)" />
      <text x="44" y="50" textAnchor="middle" fontSize="20" fontWeight="600" fill="#1c1917">{score}</text>
    </svg>
  );
}

export default function AddressResult({ result, onAccept }) {
  if (!result) return null;
  const d = DECISION[result.decision] || DECISION.fix;
  return (
    <div className="card space-y-4">
      <div className="flex items-center gap-4">
        <ScoreRing score={result.score} color={d.ring} />
        <div className="min-w-0">
          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${d.cls}`}>{d.text}</span>
          <p className="mt-2 text-xs text-stone-500">Ship-readiness score</p>
          <p className="mt-1 break-words font-medium">{result.formattedAddress || '—'}</p>
        </div>
      </div>

      {result.components?.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {result.components.map((c, i) => (
            <span key={i} className={`rounded-md border px-2 py-1 text-xs ${STATUS[c.status] || ''}`}>
              <b>{c.label}:</b> {c.value} <span className="opacity-60">· {c.status}</span>
            </span>
          ))}
        </div>
      )}

      {(result.reasons?.length > 0 || result.corrections?.length > 0) && (
        <ul className="space-y-1 text-sm">
          {result.corrections?.map((c) => <li key={c} className="text-sky-700">✎ Corrected {c}</li>)}
          {result.reasons?.map((r) => <li key={r} className="text-stone-600">• {r}</li>)}
        </ul>
      )}

      {result.history && (
        <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-700">
          Delivery history across the AddressFix network: <b>{result.history.delivered}</b> delivered ·{' '}
          <b>{result.history.failed}</b> failed · {result.history.merchants} merchant{result.history.merchants > 1 ? 's' : ''}
        </p>
      )}
      {result.provider === "osm" && <p className="text-xs text-stone-400">Address data © OpenStreetMap contributors</p>}
      {result.mock &&<p className="text-xs text-amber-600">Mock mode — add GOOGLE_API_KEY on the server for live results.</p>}
      {onAccept && result.decision !== 'fix' && (
        <button className="btn" onClick={() => onAccept(result)}>Use this address</button>
      )}
    </div>
  );
}
