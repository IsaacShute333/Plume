# Turning on checkout (Stripe)

The cart already works on the site. When someone clicks **Checkout**, the page asks
`api/create-checkout-session.js` to create a Stripe Checkout page, then sends the customer there.
Stripe handles the card, Apple Pay/Google Pay, the shipping address and the receipt email.

GitHub Pages can only host plain pages, so that one file has to run on **Vercel** (free).

## Current setup
Checkout server: https://plume-store.vercel.app (Vercel project "plume-store"). The GitHub Pages site points at it via STORE_BACKEND in index.html.
Pushing to GitHub redeploys Vercel automatically.

## 1. Stripe (about 10 minutes)
1. Make an account at https://dashboard.stripe.com/register.
2. Leave **Test mode** on for now. Go to **Developers → API keys** and copy the **Secret key** (`sk_test_...`).
   Never put this key in index.html or post it anywhere.

## 2. Vercel (about 5 minutes)
1. Sign in at https://vercel.com with your GitHub account.
2. **Add New → Project** → import the `Plume` repo → **Deploy** (no settings to change).
3. In the project: **Settings → Environment Variables**, add:
   - `STRIPE_SECRET_KEY` = your `sk_test_...` key
   - optional `SHIPPING_CENTS` = flat shipping in cents (e.g. `500` = $5). Leave it out for free shipping.
4. **Deployments → ⋯ → Redeploy** so the key takes effect.

Your store is now live at the `https://<something>.vercel.app` address Vercel shows, with checkout working.

**Want to keep using the GitHub Pages address instead?** Also add
`ALLOWED_ORIGINS` = `https://isaacshute333.github.io` in Vercel, and in `index.html` set
`const STORE_BACKEND = 'https://<something>.vercel.app';`

## 3. Test it
Add a shirt, click Checkout, and pay with the test card `4242 4242 4242 4242`, any future date, any CVC.
The order shows up in Stripe under **Payments**, with the size in the item name and the shipping address.

## 4. Go live
Finish Stripe's account activation (bank account for payouts), then swap `STRIPE_SECRET_KEY` in Vercel
for the **live** key (`sk_live_...`) and redeploy.

## The "10% off your first order" signup
Runs through `api/subscribe.js` once the Stripe key is set — nothing extra to set up.
- Each email is saved in Stripe under **Customers** (description "Plume email signup").
  To get your email list: Customers → **Export**.
- The person instantly gets their own code (like `PLUME-K7QX2M`), good for one order, 10% off.
  The site remembers it and applies it at checkout automatically; they can also type it in at checkout.
- Signing up again with the same email shows the same code, not a new one.
- To change the discount: in Stripe go to **Product catalog → Coupons → PLUME10**
  (it's created automatically on the first signup).
- Note: the site doesn't send emails itself. To email your list, export it from Stripe into a
  mailing tool like Mailchimp or Kit.

## Changing prices or adding a shirt
Prices are checked on the server so nobody can change them in their browser. Update them in **both** places:
- `api/create-checkout-session.js` → `CATALOG`
- `index.html` → the product's `data-price`, the `price` in `PRODUCT_DATA`, and `CART_PRICES`

## Testing on your own computer
```
$env:STRIPE_SECRET_KEY="sk_test_..."
node server.js
```
Then open http://localhost:3000
