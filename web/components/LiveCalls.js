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

const CHARGE = {
  paid: ['bg-emerald-100 text-emerald-800', 'Paid'],
  open: ['bg-sky-100 text-sky-800', 'Charging…'],
  draft: ['bg-stone-100 text-stone-700', 'Draft'],
  payment_failed: ['bg-rose-100 text-rose-800', 'Payment failed'],
};

/** Stripe billing: card on file, unbilled usage vs the $1 threshold, auto-charges */
export function BillingCard({ ledger, onAddCard }) {
  const t = ledger.totals;
  const pct = Math.min(100, Math.round(((ledger.unbilledCents || 0) / ledger.thresholdCents) * 100));
  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="label">Payment method</p>
          {ledger.card ? (
            <p className="text-lg font-semibold capitalize">{ledger.card.brand} •••• {ledger.card.last4}</p>
          ) : (
            <button className="btn mt-1" onClick={onAddCard}>Add a card ($0 today)</button>
          )}
          <p className="text-xs text-stone-500">Saved with Stripe Checkout (setup mode)</p>
        </div>
        <div>
          <p className="label">Price</p>
          <p className="text-lg font-semibold">{money(ledger.unitCents)} per check</p>
          <p className="text-xs text-stone-500">Stripe Billing Meter</p>
        </div>
        <div className="min-w-[240px] flex-1">
          <p className="label">Unbilled usage → auto-charge at {money(ledger.thresholdCents)}</p>
          <p className="text-lg font-semibold">{money(ledger.unbilledCents)} <span className="text-sm font-normal text-stone-500">of {money(ledger.thresholdCents)}</span></p>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-200"><div className="h-full rounded-full bg-brand transition-all" style={{ width: pct + '%' }} /></div>
          <p className="mt-1 text-xs text-stone-500">Stripe billing threshold{ledger.unbilledSource === 'stripe' ? ' · live from Stripe' : ''}</p>
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Auto-charges on your card</p>
        {ledger.charges.length === 0 ? (
          <p className="text-sm text-stone-500">None yet. After {Math.round(ledger.thresholdCents / ledger.unitCents)} checks ({money(ledger.thresholdCents)}), Stripe charges your card automatically.</p>
        ) : (
          <div className="space-y-1.5">
            {ledger.charges.map((c) => {
              const C = CHARGE[c.status] || ['bg-stone-100 text-stone-700', c.status];
              return (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm">
                  <span>
                    <b>{money(c.amountCents)}</b> {c.reason === 'subscription_threshold' ? 'auto-charged: Stripe billing threshold' : c.reason === 'subscription_update' ? 'auto-charged: $1 reached' : 'monthly invoice'}
                    <span className="ml-2 text-xs text-stone-500">{new Date(c.at).toLocaleString()}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${C[0]}`}>{C[1]}</span>
                    {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="text-xs text-brand underline">Stripe invoice</a>}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 text-center md:grid-cols-5">
        {[['API calls', t.checks], ['Metered total', money(t.meteredCents)], ['Paid to date', money(ledger.paidCents)], ['Risky addresses caught', t.risky], ['Losses avoided*', money(t.savedCents)]].map(([l, v]) => (
          <div key={l} className="rounded-lg bg-stone-50 p-2"><p className="text-lg font-semibold">{v}</p><p className="text-[11px] text-stone-500">{l}</p></div>
        ))}
      </div>
      <p className="text-[11px] text-stone-400">*Risky addresses caught × $17.20, the average cost of a failed delivery.</p>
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
                    <span className="font-semibold text-stone-800">+{money(r.chargedCents)}</span>{' '}
                    <span className="text-stone-500">{r.note}</span>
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
