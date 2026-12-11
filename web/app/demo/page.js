'use client';
import { useEffect, useState } from 'react';
import { api, getToken } from '../../lib/api';
import ShippingForm from '../../components/ShippingForm';
import AddressResult from '../../components/AddressResult';

const PAY = {
  requires_action: { cls: 'border-sky-300 bg-sky-50', text: '🔐 Redirecting to your bank for 3-D Secure verification…' },
  requires_capture: { cls: 'border-amber-300 bg-amber-50', text: '🔒 £30.00 authorised: held on the card, not charged yet' },
  succeeded: { cls: 'border-emerald-300 bg-emerald-50', text: '✅ £30.00 captured: order placed' },
  canceled: { cls: 'border-stone-300 bg-stone-100', text: '↩︎ Hold released: the customer was never charged' },
  requires_payment_method: { cls: 'border-rose-300 bg-rose-50', text: '✗ Card verification failed: no money was taken' },
};

const STEPS = [
  ['1', 'Address check', 'AddressFix scores the address: ship, confirm or fix.'],
  ['2', 'Card authorised', 'Stripe holds £30 (manual capture) after 3-D Secure.'],
  ['3', 'Capture or release', 'Charged only when the address is ready to ship.'],
];

// Fake merchant checkout ("Chai & Co") with address-gated payment capture.
export default function Demo() {
  const [apiKey, setApiKey] = useState('');
  const [res, setRes] = useState(null);
  const [payment, setPayment] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: 'Jane Smith', line1: '221b baker stret', line2: '', city: 'london', postcode: 'NW1 6XE', regionCode: 'GB' });
  const [formKey, setFormKey] = useState(0);

  const h = (key = apiKey) => ({ 'x-api-key': key });

  useEffect(() => {
    (async () => {
      let key = '';
      if (getToken()) {
        try { key = (await api('/auth/me')).apiKey; setApiKey(key); } catch {}
      }
      // Back from 3-D Secure?
      const pi = new URLSearchParams(window.location.search).get('payment_intent');
      const saved = sessionStorage.getItem('af_order');
      if (!pi || !saved || !key) return;
      window.history.replaceState({}, '', '/demo');
      const r = JSON.parse(saved);
      sessionStorage.removeItem('af_order');
      if (r.form) { setForm(r.form); setFormKey((k) => k + 1); }
      setRes(r);
      try {
        let p = await api(`/demo/order/${pi}`, { headers: h(key) });
        if (p.status === 'requires_capture' && r.decision === 'ship') {
          p = await api(`/demo/order/${pi}/capture`, { body: {}, headers: h(key) });
        }
        setPayment(p);
      } catch (e) { setError(e.message); }
    })();
  }, []);

  const pay = async (body, raw) => {
    setForm(raw);
    setLoading(true); setError(''); setPayment(null); setRes(null);
    try {
      const r = await api('/demo/order', { body, headers: h() });
      setRes(r); setPayment(r.payment);
      if (r.payment?.redirectUrl) {
        sessionStorage.setItem('af_order', JSON.stringify({ ...r, payment: undefined, form: raw }));
        setTimeout(() => (window.location.href = r.payment.redirectUrl), 900);
      }
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };
  const capture = async () => setPayment({ ...payment, ...(await api(`/demo/order/${payment.id}/capture`, { body: {}, headers: h() })) });
  const release = async () => setPayment({ ...payment, ...(await api(`/demo/order/${payment.id}/release`, { body: {}, headers: h() })) });

  const p = payment && PAY[payment.status];

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <div>
          <p className="text-xs uppercase tracking-wider text-stone-500">Demo merchant · Stripe test mode</p>
          <h1 className="text-2xl font-semibold">Chai &amp; Co: Checkout</h1>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {STEPS.map(([n, t, d]) => (
            <div key={n} className="rounded-xl border border-stone-200 bg-white p-3">
              <p className="text-xs font-semibold text-brand">Step {n}</p>
              <p className="text-sm font-medium">{t}</p>
              <p className="text-xs text-stone-500">{d}</p>
            </div>
          ))}
        </div>

        {!apiKey && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
            Log in first: the store uses your AddressFix API key. <a href="/login" className="font-medium underline">Log in</a> or <a href="/signup" className="font-medium underline">Sign up</a>
          </div>
        )}

        <div className="card">
          <p className="mb-1 font-medium">Delivery address</p>
          <p className="mb-4 text-xs text-stone-500">Paying with Stripe test card Visa •••• 4242 (3-D Secure)</p>
          <ShippingForm key={formKey} initial={form} onSubmit={pay} loading={loading} cta="Pay £30.00" />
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
                ? 'Customer: is this your address? The money stays on hold until you confirm.'
                : "This address can't be delivered as entered. The payment stays on hold until it's fixed."}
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
          AddressFix checks the address before payment. The card is charged only when the address is ready to ship, so there are no refunds for failed deliveries.
        </p>
      </aside>
    </div>
  );
}
