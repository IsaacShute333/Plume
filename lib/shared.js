// Shared helpers for the files in api/. (Kept outside api/ so Vercel doesn't turn it into a web address.)

// Pin the Stripe API version so the requests below keep working no matter when the Stripe account was made.
const STRIPE_VERSION = '2024-06-20';

function setCors(req, res) {
  const origin = req.headers.origin;
  const allowed = (process.env.ALLOWED_ORIGINS || '')
    .split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body !== undefined) {
    return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  }
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 20000) throw new Error('Body too large');
  }
  return JSON.parse(raw || '{}');
}

// Calls Stripe's REST API. `params` is an object or URLSearchParams.
// Returns { ok, status, data }.
async function stripe(method, path, params) {
  const key = process.env.STRIPE_SECRET_KEY;
  const body = params ? (params instanceof URLSearchParams ? params : new URLSearchParams(params)) : null;
  let url = `https://api.stripe.com/v1/${path}`;
  if (method === 'GET' && body) url += `?${body}`;
  const r = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      'Stripe-Version': STRIPE_VERSION,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: method === 'GET' ? undefined : body,
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

// Handles the parts every endpoint shares. Returns the parsed body, or null if a response was already sent.
async function start(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return null; }
  if (req.method !== 'POST') { send(res, 405, { error: 'Use POST' }); return null; }
  if (!process.env.STRIPE_SECRET_KEY) {
    send(res, 500, { error: 'Store is not configured yet (missing STRIPE_SECRET_KEY).' });
    return null;
  }
  try { return await readBody(req); } catch { send(res, 400, { error: 'Bad request' }); return null; }
}

module.exports = { send, stripe, start };
