// Email signup: "10% off your first order".
// Saves the email as a customer in Stripe (Stripe → Customers; export the list anytime),
// and gives that person their own one-time 10% off code, which works at checkout.
const { send, stripe, start } = require('../lib/shared.js');

const COUPON_ID = 'PLUME10';
const FAIL = "Sorry, that didn't go through. Please try again in a minute.";

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return `PLUME-${s}`;
}

async function ensureCoupon() {
  const got = await stripe('GET', `coupons/${COUPON_ID}`);
  if (got.ok) return true;
  const made = await stripe('POST', 'coupons', {
    id: COUPON_ID, percent_off: '10', duration: 'once', name: '10% off your first order',
  });
  // "already exists" means another signup created it at the same moment, which is fine.
  return made.ok || (made.data.error && made.data.error.code === 'resource_already_exists');
}

module.exports = async function handler(req, res) {
  const body = await start(req, res);
  if (!body) return;

  const email = String(body.email || '').trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return send(res, 400, { error: 'Please enter a valid email address.' });
  }

  try {
    // Already signed up? Give them back the same code instead of a new one.
    const existing = await stripe('GET', 'customers', { email, limit: '1' });
    if (!existing.ok) throw new Error(existing.data.error && existing.data.error.message);
    let customer = existing.data.data[0];
    if (customer && customer.metadata && customer.metadata.plume_code) {
      return send(res, 200, { code: customer.metadata.plume_code, returning: true });
    }

    if (!(await ensureCoupon())) throw new Error('Could not create coupon');

    let code = null;
    for (let tries = 0; tries < 3 && !code; tries++) {
      const attempt = makeCode();
      const pc = await stripe('POST', 'promotion_codes', {
        coupon: COUPON_ID, code: attempt, max_redemptions: '1', 'metadata[email]': email,
      });
      if (pc.ok) code = attempt;
    }
    if (!code) throw new Error('Could not create promotion code');

    const fields = {
      'metadata[plume_code]': code,
      'metadata[newsletter]': 'yes',
      'metadata[signed_up]': new Date().toISOString().slice(0, 10),
    };
    if (customer) {
      await stripe('POST', `customers/${customer.id}`, fields);
    } else {
      await stripe('POST', 'customers', { email, description: 'Plume email signup', ...fields });
    }
    return send(res, 200, { code });
  } catch (err) {
    console.error('Signup error:', err && err.message);
    return send(res, 502, { error: FAIL });
  }
};
