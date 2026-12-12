import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { Merchant } from './models.js';

export async function requireUser(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const { id } = jwt.verify(token, config.jwtSecret);
    req.merchant = await Merchant.findById(id);
    if (!req.merchant) throw new Error();
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized' });
  }
}

export async function requireApiKey(req, res, next) {
  const key = req.headers['x-api-key'] || req.query.key;
  if (!key) return res.status(401).json({ error: 'Missing x-api-key header' });
  const m = await Merchant.findOne({ apiKey: key });
  if (!m) return res.status(401).json({ error: 'Invalid API key' });
  if (m.status !== 'active')
    return res.status(402).json({ error: 'Add a card in your AddressFix dashboard to start (nothing is charged until you use the API).' });
  req.merchant = m;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.headers['x-admin-key'] !== config.adminKey) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

export const signToken = (m) => jwt.sign({ id: m._id }, config.jwtSecret, { expiresIn: '7d' });

export const clientIp = (req) =>
  (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';

/** Logged-in merchant if a valid token is sent, otherwise null (no 401). */
export async function optionalUser(req) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!token) return null;
    const { id } = jwt.verify(token, config.jwtSecret);
    return await Merchant.findById(id);
  } catch {
    return null;
  }
}
