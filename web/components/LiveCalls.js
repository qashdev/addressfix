'use client';

export const LEVEL = {
  good: { box: 'border-emerald-300 bg-emerald-50', ring: '#059669', pill: 'bg-emerald-100 text-emerald-800', label: 'Looks good' },
  check: { box: 'border-amber-300 bg-amber-50', ring: '#d97706', pill: 'bg-amber-100 text-amber-800', label: 'Check' },
  risky: { box: 'border-rose-300 bg-rose-50', ring: '#e11d48', pill: 'bg-rose-100 text-rose-800', label: 'Risky' },
};
export const money = (c) => `$${((c || 0) / 100).toFixed(2)}`;
const ago = (d) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(d)) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : new Date(d).toLocaleString();
};
const ORDER = {
  succeeded: ['bg-emerald-100 text-emerald-800', 'Order paid £30'],
  requires_capture: ['bg-amber-100 text-amber-800', 'Order on hold £30'],
  requires_action: ['bg-sky-100 text-sky-800', 'Waiting for 3-D Secure'],
  canceled: ['bg-stone-200 text-stone-700', 'Order cancelled, hold released'],
  requires_payment_method: ['bg-rose-100 text-rose-800', 'Card failed'],
};

/** Billing summary: balance, price per check, totals */
export function BillingCard({ ledger, onTopup }) {
  const t = ledger.totals;
  return (
    <div className="card">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="label">API balance (test credit)</p>
          <p className="text-3xl font-semibold">{money(ledger.balanceCents)}</p>
          <p className="text-xs text-stone-500">Mirrored in Stripe as a Billing credit grant</p>
        </div>
        <div>
          <p className="label">Price per address check</p>
          <p className="text-3xl font-semibold">{money(ledger.unitCents)}</p>
          <p className="text-xs text-stone-500">Taken from balance first, then free trial, then billed monthly</p>
        </div>
        {onTopup && <button className="btn-ghost" onClick={onTopup}>Reset test balance to $50</button>}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-center md:grid-cols-5">
        {[['API calls', t.checks], ['Total charged', money(t.spentCents)], ['Orders placed', t.orders || 0], ['Risky addresses caught', t.risky], ['Losses avoided*', money(t.savedCents)]].map(([l, v]) => (
          <div key={l} className="rounded-lg bg-stone-50 p-2"><p className="text-lg font-semibold">{v}</p><p className="text-[11px] text-stone-500">{l}</p></div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-stone-400">*Risky addresses caught × $17.20, the average cost of a failed delivery.</p>
    </div>
  );
}

/** Live feed of every API call with what it cost */
export function LiveCalls({ ledger, onFeedback, live = true }) {
  return (
    <div className="card">
      <div className="mb-3 flex items-center justify-between">
        <p className="font-medium">Live API calls</p>
        {live && <span className="flex items-center gap-1.5 text-xs text-stone-500"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Updating live</span>}
      </div>
      {ledger.rows.length === 0 ? (
        <p className="text-sm text-stone-500">No calls yet. Open the Store demo or call the API with your key, and every check will appear here.</p>
      ) : (
        <div className="max-h-[640px] space-y-2 overflow-y-auto pr-1">
          {ledger.rows.map((r) => {
            const L = LEVEL[r.level] || LEVEL.check;
            const O = r.order && (ORDER[r.order.status] || ['bg-stone-100 text-stone-700', r.order.status]);
            return (
              <div key={r.id} className="rounded-lg border border-stone-200 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-stone-500">
                    {ago(r.at)} · {r.source === 'storefront' ? 'Store checkout' : 'API'}{r.customer ? ` · ${r.customer}` : ''}
                  </span>
                  <span className="flex gap-1.5">
                    {O && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${O[0]}`}>{O[1]}</span>}
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${L.pill}`}>{r.score} · {L.label}</span>
                  </span>
                </div>
                <p className="mt-1"><span className="text-stone-500">Typed:</span> {r.typed}</p>
                {r.suggested && <p className="text-sky-700"><span className="text-stone-500">Suggested:</span> {r.suggested}</p>}
                {r.issues?.length > 0 && <p className="text-xs text-stone-600">{r.issues.join(' · ')}</p>}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2 text-xs">
                  <span>
                    <span className={r.chargedCents ? 'font-semibold text-rose-700' : 'font-semibold text-emerald-700'}>
                      {r.chargedCents ? `−${money(r.chargedCents)}` : '$0.00'}
                    </span>{' '}
                    <span className="text-stone-500">{r.note}{r.balanceAfterCents != null && r.note === 'Deducted from balance' ? ` · balance ${money(r.balanceAfterCents)}` : ''}</span>
                  </span>
                  {onFeedback && (
                    <span className="flex items-center gap-1">
                      <span className="text-stone-400">Delivery:</span>
                      {['delivered', 'failed'].map((o) => (
                        <button key={o} onClick={() => onFeedback(r.id, o)}
                          className={`rounded-md border px-2 py-0.5 ${r.outcome === o
                            ? (o === 'delivered' ? 'border-emerald-400 bg-emerald-100' : 'border-rose-400 bg-rose-100')
                            : 'border-stone-300 hover:bg-stone-100'}`}>
                          {o === 'delivered' ? '✓ Delivered' : '✗ Failed'}
                        </button>
                      ))}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
