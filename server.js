// Local test server: serves the site and the checkout API at http://localhost:3000
// Run:  set STRIPE_SECRET_KEY=sk_test_...   (PowerShell: $env:STRIPE_SECRET_KEY="sk_test_...")
//       node server.js
// Not used on Vercel — Vercel runs api/create-checkout-session.js by itself.
const http = require('http');
const fs = require('fs');
const path = require('path');
const checkout = require('./api/create-checkout-session.js');
const subscribe = require('./api/subscribe.js');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/create-checkout-session') return checkout(req, res);
  if (url.pathname === '/api/subscribe') return subscribe(req, res);
  let file = path.normalize(path.join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(ROOT) || /[\\/](api|lib)[\\/]|server\.js$/.test(file)) { res.statusCode = 404; return res.end('Not found'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(PORT, () => console.log(`Plume running at http://localhost:${PORT}`));
