'use client';
import { useState } from 'react';
import { API } from '../lib/api';

const Field = ({ name, type, children }) => (
  <tr className="border-t border-stone-100 align-top">
    <td className="py-2 pr-3 font-mono text-xs">{name}</td>
    <td className="pr-3 text-xs text-stone-500">{type}</td>
    <td className="text-sm">{children}</td>
  </tr>
);

export default function IntegrationDocs({ apiKey }) {
  const base = API.startsWith('/') && typeof window !== 'undefined' ? window.location.origin + API : API;
  const key = apiKey || 'YOUR_API_KEY';
  const SNIPPETS = {
    'JavaScript (any website)': `<script src="${base}/sdk/addressfix.js"></script>
<script>
  // call this when the customer leaves the address fields
  const r = await AddressFix.validate({
    apiKey: '${key}',
    addressLines: [line1, line2],
    locality: city, administrativeArea: state, postalCode: postcode, regionCode: 'IN',
  });
  // r.score (0-100), r.advice.headline, r.advice.issues, r.advice.suggested
  showAddressAdvice(r.advice);
</script>`,
    cURL: `curl -X POST ${base}/v1/validate \\
  -H "x-api-key: ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"addressLines":["Platina Tower, MG Road"],"locality":"Gurugram","administrativeArea":"Haryana","postalCode":"122001","regionCode":"IN"}'`,
    'Node.js': `const r = await fetch('${base}/v1/validate', {
  method: 'POST',
  headers: { 'x-api-key': process.env.ADDRESSFIX_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ addressLines: [line1, line2], locality: city, postalCode: postcode, regionCode: 'GB' }),
}).then((res) => res.json());

if (r.advice.level !== 'good') askCustomerToConfirm(r.advice); // never block, just advise`,
    'PHP / WooCommerce': `add_action('woocommerce_after_checkout_validation', function ($data, $errors) {
  $r = wp_remote_post('${base}/v1/validate', [
    'headers' => ['x-api-key' => ADDRESSFIX_KEY, 'Content-Type' => 'application/json'],
    'body'    => json_encode([
      'addressLines' => [$data['shipping_address_1'], $data['shipping_address_2']],
      'locality'     => $data['shipping_city'],
      'administrativeArea' => $data['shipping_state'],
      'postalCode'   => $data['shipping_postcode'],
      'regionCode'   => $data['shipping_country'],
    ]),
  ]);
  $check = json_decode(wp_remote_retrieve_body($r), true);
  if ($check['advice']['level'] !== 'good') wc_add_notice($check['advice']['headline'], 'notice');
}, 10, 2);`,
    'Report delivery': `# After delivery, tell us how it went. This makes scores smarter for every store.
curl -X POST ${base}/v1/feedback \\
  -H "x-api-key: ${key}" -H "Content-Type: application/json" \\
  -d '{"validationId":"<id from /v1/validate>","outcome":"delivered"}'   # or "failed"`,
  };
  const [tab, setTab] = useState(Object.keys(SNIPPETS)[0]);

  return (
    <div className="card space-y-5">
      <div>
        <p className="text-lg font-semibold">Add AddressFix to any website in 5 minutes</p>
        <p className="text-sm text-stone-600">
          One API call at checkout. Works with Shopify, WooCommerce, custom stores and mobile apps.
          Each call is one Stripe Billing Meter event at $0.20. Stripe auto-charges your saved card every $1 of usage.
        </p>
      </div>

      <ol className="grid gap-3 text-sm md:grid-cols-3">
        {[
          ['1. Copy your API key', apiKey ? 'It is filled into every example below.' : 'Sign up to get your key. It goes in the x-api-key header.'],
          ['2. Call /v1/validate at checkout', 'Send the shipping address when the customer finishes typing it.'],
          ['3. Show the advice', 'Show the headline and issues, and offer the suggested address. The customer decides.'],
        ].map(([h, p]) => (
          <li key={h} className="rounded-lg bg-stone-50 p-3"><p className="font-medium">{h}</p><p className="text-stone-600">{p}</p></li>
        ))}
      </ol>

      <div>
        <div className="mb-2 flex flex-wrap gap-2">
          {Object.keys(SNIPPETS).map((k) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-sm ${tab === k ? 'bg-stone-900 text-white' : 'border border-stone-300'}`}>{k}</button>
          ))}
        </div>
        <div className="relative">
          <pre className="overflow-x-auto rounded-lg bg-stone-900 p-4 text-xs text-stone-100">{SNIPPETS[tab]}</pre>
          <button className="absolute right-2 top-2 rounded bg-white/10 px-2 py-1 text-xs text-white hover:bg-white/20"
            onClick={() => navigator.clipboard?.writeText(SNIPPETS[tab])}>Copy</button>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <p className="mb-1 font-medium">Request · <code className="text-xs">POST /v1/validate</code></p>
          <table className="w-full"><tbody>
            <Field name="addressLines" type="string[]">Street lines, e.g. ["221b Baker St", "Flat 2"]</Field>
            <Field name="locality" type="string">City / town</Field>
            <Field name="administrativeArea" type="string">State / province (India, US, Canada, Australia). Name or code: Haryana or HR, California or CA</Field>
            <Field name="postalCode" type="string">Postcode / ZIP</Field>
            <Field name="regionCode" type="string">2-letter country (GB, US, IN, DE…)</Field>
            <Field name="address" type="string">Or send the whole address as one line</Field>
          </tbody></table>
        </div>
        <div>
          <p className="mb-1 font-medium">Response</p>
          <table className="w-full"><tbody>
            <Field name="score" type="0-100">Delivery confidence</Field>
            <Field name="advice.level" type="string"><b>good</b> · <b>check</b> · <b>risky</b></Field>
            <Field name="advice.headline" type="string">Short message for your customer</Field>
            <Field name="advice.issues[]" type="{kind,text}">What to fix, in plain words</Field>
            <Field name="advice.suggested" type="object|null">Corrected {'{line1, city, postcode}'} for a one-click fix</Field>
            <Field name="formattedAddress" type="string">Clean, standardised address</Field>
            <Field name="billing" type="object">chargedCents (20 = $0.20 metered in Stripe), note</Field>
            <Field name="validationId" type="string">Use it to report the delivery outcome</Field>
          </tbody></table>
        </div>
      </div>
    </div>
  );
}
