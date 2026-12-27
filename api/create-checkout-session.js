// Creates a Stripe Checkout page from the cart and returns its address.
// Runs as a Vercel serverless function (and in server.js for local testing). No npm packages needed.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   STRIPE_SECRET_KEY   sk_test_... while testing, sk_live_... when you go live (required)
//   SHIPPING_CENTS      flat shipping charge in cents, e.g. 500 for $5.00 (optional, default 0 = free)
//   ALLOWED_ORIGINS     other sites allowed to call this, e.g. https://isaacshute333.github.io (optional)
const { send, stripe, start } = require('../lib/shared.js');

// Prices live HERE, on the server, so nobody can change them in their browser.
// Keep these in sync with the prices shown in index.html.
const CATALOG = {
  gentoo:     { name: 'Plume Penguin Coffee Crewneck', price: 5500 },
  emperor:    { name: 'Plume Penguin Poker Crewneck',  price: 5500 },
  rockhopper: { name: 'Plume Penguin Kraken Crewneck', price: 5500 },
};
// The code from the Instagram reel's cover. Anyone can type it at checkout for 10% off.
// It has its own coupon (not the email-signup one), so limits on that one can't break it.
// It's created in Stripe automatically the first time it's needed. If that fails, checkout still works,
// and it only tries again after 10 minutes so a problem never slows every checkout down.
const PUBLIC_CODE = 'PLUME';
const PUBLIC_COUPON = 'PLUME_REEL10';
let publicCodeReady = false, publicCodeRetryAt = 0;
async function ensurePublicCode() {
  if (publicCodeReady || Date.now() < publicCodeRetryAt) return;
  publicCodeRetryAt = Date.now() + 10 * 60 * 1000;
  try {
    const active = await stripe('GET', 'promotion_codes', { code: PUBLIC_CODE, active: 'true', limit: '1' });
    if (active.ok && active.data.data && active.data.data.length) { publicCodeReady = true; return; }
    const any = await stripe('GET', 'promotion_codes', { code: PUBLIC_CODE, limit: '1' });
    if (any.ok && any.data.data && any.data.data.length) {
      console.error(`The ${PUBLIC_CODE} code exists in Stripe but is turned off or expired. Turn it back on in Stripe > Product catalog > Coupons.`);
      return;
    }
    let coupon = await stripe('GET', `coupons/${PUBLIC_COUPON}`);
    if (!coupon.ok) coupon = await stripe('POST', 'coupons', { id: PUBLIC_COUPON, percent_off: '10', duration: 'once', name: '10% off (Instagram code PLUME)' });
    if (!coupon.ok || !coupon.data.valid) { console.error('Could not set up the PLUME coupon:', coupon.data.error && coupon.data.error.message); return; }
    const made = await stripe('POST', 'promotion_codes', { coupon: PUBLIC_COUPON, code: PUBLIC_CODE, 'metadata[source]': 'instagram reel cover' });
    if (made.ok) publicCodeReady = true;
    else console.error('Could not create the PLUME code:', made.data.error && made.data.error.message);
  } catch (err) {
    console.error('Could not set up the PLUME code:', err && err.message);
  }
}
const SIZES = ['S', 'M', 'L', 'XL'];
const MAX_QTY = 20;
const UNAVAILABLE = 'Checkout is temporarily unavailable. Please try again.';

module.exports = async function handler(req, res) {
  const body = await start(req, res);
  if (!body) return;

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0 || items.length > 30) return send(res, 400, { error: 'Your cart is empty.' });

  const form = new URLSearchParams();
  let n = 0;
  for (const item of items) {
    const product = CATALOG[item && item.id];
    const size = String((item && item.size) || '');
    const qty = Number.parseInt(item && item.qty, 10);
    if (!product || !SIZES.includes(size) || !(qty >= 1 && qty <= MAX_QTY)) {
      return send(res, 400, { error: 'Something in your cart is no longer available. Please remove it and try again.' });
    }
    const p = `line_items[${n}]`;
    form.append(`${p}[quantity]`, String(qty));
    form.append(`${p}[price_data][currency]`, 'usd');
    form.append(`${p}[price_data][unit_amount]`, String(product.price));
    form.append(`${p}[price_data][product_data][name]`, `${product.name} (Size ${size})`);
    form.append(`${p}[price_data][product_data][metadata][product_id]`, item.id);
    form.append(`${p}[price_data][product_data][metadata][size]`, size);
    n++;
  }

  // Send customers back to whichever page they came from.
  let back = req.headers.origin || `https://${req.headers.host}`;
  if (req.headers.referer) {
    try { const u = new URL(req.headers.referer); back = u.origin + u.pathname; } catch { /* keep origin */ }
  }
  back = back.replace(/\/$/, '') + '/';

  form.append('mode', 'payment');
  form.append('success_url', `${back}?success=1`);
  form.append('cancel_url', `${back}?canceled=1`);
  form.append('shipping_address_collection[allowed_countries][0]', 'US');
  form.append('billing_address_collection', 'auto');

  const shipping = Number.parseInt(process.env.SHIPPING_CENTS || '0', 10) || 0;
  form.append('shipping_options[0][shipping_rate_data][type]', 'fixed_amount');
  form.append('shipping_options[0][shipping_rate_data][display_name]', shipping ? 'Standard shipping' : 'Free shipping');
  form.append('shipping_options[0][shipping_rate_data][fixed_amount][amount]', String(shipping));
  form.append('shipping_options[0][shipping_rate_data][fixed_amount][currency]', 'usd');

  try {
    await ensurePublicCode();
    // If the shopper has a signup code saved, apply it for them. Otherwise let them type one at checkout.
    let applied = false;
    const promo = String(body.promo || '').trim().toUpperCase();
    if (/^[A-Z0-9-]{4,30}$/.test(promo)) {
      const found = await stripe('GET', 'promotion_codes', { code: promo, active: 'true', limit: '1' });
      const pc = found.ok && found.data.data && found.data.data[0];
      if (pc) {
        form.append('discounts[0][promotion_code]', pc.id);
        applied = true;
      }
    }
    if (!applied) form.append('allow_promotion_codes', 'true');

    const r = await stripe('POST', 'checkout/sessions', form);
    if (!r.ok) {
      console.error('Stripe error:', r.data.error && r.data.error.message);
      return send(res, 502, { error: UNAVAILABLE });
    }
    return send(res, 200, { url: r.data.url, promoApplied: applied });
  } catch (err) {
    console.error(err);
    return send(res, 502, { error: UNAVAILABLE });
  }
};

module.exports.CATALOG = CATALOG;
