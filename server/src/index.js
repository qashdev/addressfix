import dns from 'dns';
import net from 'net';
// Render free instances have no outbound IPv6: prefer IPv4 for outbound fetches
dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamily?.(true);
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';
import { config, stripeEnabled } from './config.js';
import authRoutes from './routes/auth.js';
import billingRoutes from './routes/billing.js';
import validateRoutes from './routes/validate.js';
import adminRoutes from './routes/admin.js';
import orderRoutes from './routes/order.js';
import trustRoutes from './routes/trust.js';
import storeRoutes from './routes/store.js';

const app = express();
app.set('trust proxy', 1); // behind one proxy (Vercel/Render/Nginx)
app.use(cors());

// Stripe webhook needs the raw body -> billing routes are mounted BEFORE express.json()
app.use(billingRoutes);
app.use(express.json({ limit: '100kb' }));

app.use('/auth', authRoutes);
app.use(validateRoutes);
app.use(orderRoutes);
app.use(trustRoutes);
app.use(storeRoutes);
app.use(adminRoutes);

// Drop-in JS SDK: <script src="http://localhost:4000/sdk/addressfix.js"></script>
app.use('/sdk', express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public')));

app.get('/health', (_req, res) =>
  res.json({ ok: true, address: config.googleKey ? 'google' : 'openstreetmap', stripe: stripeEnabled() ? 'on' : 'off' })
);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

export default app;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mongoose.connect(config.mongoUri);
  const { bootstrapStripe } = await import('./lib/stripeBootstrap.js');
  await bootstrapStripe().catch((e) => console.error('[stripe bootstrap]', e.message));
  const { getDemoMerchant } = await import('./lib/demoMerchant.js');
  await getDemoMerchant().catch((e) => console.error('[demo merchant]', e.message));
  app.listen(config.port, () =>
    console.log(
      `AddressFix API on :${config.port}  | Address: ${config.googleKey ? 'Google' : 'OpenStreetMap'} | Stripe: ${stripeEnabled() ? 'ON' : 'OFF'}`
    )
  );
}
