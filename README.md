# AddressFix + TrialShield

One product, two hackathon problems:

1. **Bad delivery addresses** → global address correction API (Google Address Validation + our Ship-Readiness Score).
2. **Free-trial abuse** → every merchant gets **1 month free**, but only once (TrialShield).

Billing: Stripe Checkout (card required) → subscription with a 30-day trial → **usage-based billing via Stripe Billing Meters** ($0.03 per validated address).

```
addressfix/
├── server/   Express + MongoDB API        (port 4000)
└── web/      Next.js 15 + Tailwind v4      (port 3000)
```

## Run locally (PowerShell)

```powershell
# API
cd addressfix\server
copy .env.example .env      # fill MONGO_URI, STRIPE_SECRET_KEY, GOOGLE_API_KEY
npm install
npm run setup:stripe        # creates meter + price -> paste STRIPE_PRICE_ID into .env
npm run dev

# Stripe webhooks (second terminal)
stripe listen --forward-to localhost:4000/webhooks/stripe   # paste whsec_ into .env

# Web (third terminal)
cd addressfix\web
copy .env.example .env.local
npm install
npm run dev
```

- No `GOOGLE_API_KEY` → **mock mode** (Google-shaped fake responses), so frontend devs aren't blocked.
- No `STRIPE_SECRET_KEY` → signup activates the trial directly (no checkout).
- Tests: `cd server; npm test`

Google key: Google Cloud Console → enable **Address Validation API** → create an API key (restrict it to that API).

## API

```
POST /v1/validate            header: x-api-key
{ "address": "10 downing stret londn", "regionCode": "GB" }

→ { score: 0-100, decision: "ship" | "confirm" | "fix",
    formattedAddress, components[{label,value,status}], corrections[], missing[], reasons[], location, placeId }
```

| Route | Purpose |
|---|---|
| `POST /auth/signup` | Verify billing address + TrialShield risk → trial / no_trial / blocked |
| `POST /auth/login`, `GET /auth/me` | Merchant auth + dashboard data |
| `POST /billing/checkout` | Stripe Checkout (subscription, metered price, 30-day trial if eligible) |
| `POST /billing/confirm` | Success page → runs the card-fingerprint check (works without webhooks) |
| `POST /webhooks/stripe` | `checkout.session.completed`, `customer.subscription.updated/deleted` |
| `POST /demo/validate` | Public, rate-limited, unbilled playground |
| `GET /admin/overview` | header `x-admin-key` → TrialShield signup monitor |
| `GET /sdk/addressfix.js` | Drop-in JS SDK |

## TrialShield scoring

| Signal | Points |
|---|---|
| Disposable email domain | 60 |
| Same inbox via alias (`q.k+2@gmail.com` = `qk@gmail.com`) already had a trial | 50 |
| Device fingerprint already had a trial | 40 |
| Billing address (Google placeId) already had a trial | 35 |
| ≥4 signups from IP in 24h (≥2 → 20) | 35 |
| Billing address unverifiable (score < 60) | 15 |
| **Card fingerprint already had a trial** (after Stripe Checkout) | trial ended instantly via `trial_end: 'now'` |

`< 40` → 1-month trial · `40–69` → can subscribe, no trial · `≥ 70` → blocked.

The two problems share one engine: **our own address validator verifies the billing address**, and its placeId catches the same address used to farm trials.

## Demo script (3 minutes)

1. **Landing** → type `10 downing stret londn` → score, corrected fields, decision.
2. **Sign up** (real email, card `4242 4242 4242 4242`) → "1-month free trial approved" → Stripe Checkout → dashboard says *trialing, 30 days left*.
3. **Store demo** → messy address → *Needs fixing* blocks the order; good address → *Ready to ship* → order placed. Dashboard usage goes up; Stripe Dashboard → Meters shows the events.
4. **Abuse attempt 1**: sign up as `yourname+free2@gmail.com` → TrialShield: *no trial (email alias)*.
5. **Abuse attempt 2**: new email, same card `4242…` → checkout passes, but the card fingerprint matches → trial revoked, billing starts today.
6. **Abuse attempt 3**: `x@mailinator.com` → blocked.
7. **/admin** → all attempts with risk scores and reasons.

Tip: the IP/device rules fire when you demo many signups from one laptop. For a clean first signup, clear the DB or use a second device.

## Team split

| Dev | Owns |
|---|---|
| 1 — Backend | `server/src/lib/google.js`, `score.js`, `/v1/validate`, more countries + country rules |
| 2 — Frontend | `web/app/*` pages, `AddressResult` UI, polish |
| 3 — Stripe | `routes/billing.js`, meter, webhook, Customer Portal, billing thresholds |
| 4 — TrialShield + QA | `lib/trialRisk.js`, `lib/device.js`, `/admin`, test data, pitch |

## Next ideas
- Stripe Customer Portal link on the dashboard
- Billing threshold (`billing_thresholds.amount_gte`) as a spending cap
- Autocomplete endpoint (Places API) to stop bad addresses at typing time
- Shopify / WooCommerce plugin using the SDK
