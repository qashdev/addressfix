'use client';
import { useEffect, useState } from 'react';
import { api, getToken } from '../../lib/api';
import AddressForm from '../../components/AddressForm';
import AddressResult from '../../components/AddressResult';

const PAY = {
  requires_capture: { cls: 'border-amber-300 bg-amber-50', text: '🔒 £30.00 authorised — held on the card, not charged yet' },
  succeeded: { cls: 'border-emerald-300 bg-emerald-50', text: '✅ £30.00 captured — order placed' },
  canceled: { cls: 'border-stone-300 bg-stone-100', text: '↩︎ Hold released — customer was never charged' },
};

// Fake merchant checkout ("Chai & Co") with address-gated payment capture.
export default function Demo() {
  const [apiKey, setApiKey] = useState('');
  const [res, setRes] = useState(null);
  const [payment, setPayment] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (getToken()) api('/auth/me').then((m) => setApiKey(m.apiKey)).catch(() => {});
  }, []);

  const h = { 'x-api-key': apiKey };

  const pay = async (body) => {
    setLoading(true); setError(''); setPayment(null); setRes(null);
    try {
      const r = await api('/demo/order', { body, headers: h });
      setRes(r); setPayment(r.payment);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };
  const capture = async () => setPayment({ ...payment, ...(await api(`/demo/order/${payment.id}/capture`, { body: {}, headers: h })) });
  const release = async () => setPayment({ ...payment, ...(await api(`/demo/order/${payment.id}/release`, { body: {}, headers: h })) });

  const p = payment && PAY[payment.status];

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <div>
          <p className="text-xs uppercase tracking-wider text-stone-500">Demo merchant · Stripe test mode</p>
          <h1 className="text-2xl font-semibold">Chai &amp; Co — Checkout</h1>
        </div>

        <div className="card space-y-2">
          <label className="label">Merchant API key (auto-filled when logged in)</label>
          <input className="input font-mono text-xs" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="af_live_…" />
        </div>

        <div className="card">
          <p className="mb-3 text-sm text-stone-600">Paying with test card Visa •••• 4242</p>
          <AddressForm onSubmit={pay} loading={loading} cta="Pay £30.00" defaultValue="221b baker stret london" />
          {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
        </div>

        {p && (
          <div className={`rounded-xl border p-4 text-sm ${p.cls}`}>
            <p className="font-medium">{p.text}</p>
            <p className="mt-1 font-mono text-xs opacity-60">{payment.id}{payment.simulated && ' (simulated)'}</p>
          </div>
        )}

        <AddressResult result={res} />

        {payment?.status === 'requires_capture' && res && (
          <div className="card flex flex-wrap items-center gap-3">
            <p className="w-full text-sm text-stone-600">
              {res.decision === 'confirm'
                ? 'Customer: is this your address?'
                : 'Address can\'t be delivered as entered. The payment stays on hold until it\'s fixed.'}
            </p>
            {res.decision === 'confirm' && <button className="btn" onClick={capture}>Yes, ship to this address</button>}
            <button className="btn-ghost" onClick={release}>Cancel order and release hold</button>
          </div>
        )}
      </div>

      <aside className="card h-fit space-y-3">
        <p className="font-medium">Your order</p>
        <div className="flex justify-between text-sm"><span>Masala Chai Gift Box ×1</span><span>£24.00</span></div>
        <div className="flex justify-between text-sm"><span>International shipping</span><span>£6.00</span></div>
        <div className="flex justify-between border-t border-stone-200 pt-3 font-semibold"><span>Total</span><span>£30.00</span></div>
        <p className="text-xs text-stone-500">
          AddressFix checks the address. The card is charged only when the address is ready to ship.
        </p>
      </aside>
    </div>
  );
}
