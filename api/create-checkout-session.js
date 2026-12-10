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
  gentoo:     { name: 'Classic Fit Plume Penguin Coffee T-Shirt', price: 3400 },
  emperor:    { name: 'Baller Fit Plume Penguin Poker T-Shirt',   price: 3600 },
  rockhopper: { name: 'Classic Fit Plume Penguin Kraken Tee',     price: 3400 },
};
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
