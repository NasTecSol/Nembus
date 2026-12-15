package appclip

import (
	"fmt"
	"html"
)

func renderOrderFallbackHTML(token string) string {
	escapedToken := html.EscapeString(token)
	return fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Nembus Order Tracker</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b1120; color: #f8fafc; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { width: 100%%; max-width: 420px; background: #111827; border: 1px solid #1f2937; border-radius: 20px; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    .shop { font-size: 14px; color: #94a3b8; margin-bottom: 4px; }
    .order { font-size: 28px; font-weight: 800; margin: 0 0 16px; }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; background: rgba(249,115,22,0.16); color: #fb923c; }
    .badge.ready { background: rgba(34,197,94,0.16); color: #4ade80; }
    .badge.cancelled { background: rgba(239,68,68,0.16); color: #f87171; }
    .eta { font-size: 40px; font-weight: 800; margin: 20px 0 8px; font-variant-numeric: tabular-nums; color: #fb923c; }
    .eta.ready { color: #4ade80; font-size: 24px; }
    .items { margin-top: 18px; padding-top: 14px; border-top: 1px solid #1f2937; font-size: 14px; color: #cbd5e1; line-height: 1.5; }
    .muted { color: #64748b; font-size: 12px; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div id="shop" class="shop">Loading order...</div>
    <h1 id="order" class="order">Order</h1>
    <span id="badge" class="badge">Connecting</span>
    <div id="eta" class="eta">--:--</div>
    <div id="items" class="items"></div>
    <div id="footer" class="muted">Live updates enabled. Keep this page open for order status.</div>
  </div>
  <script>
    const token = %q;
    let currentData = null;

    function render(data) {
      currentData = data;
      document.getElementById('shop').textContent = data.shopName || 'Nembus';
      document.getElementById('order').textContent = 'Order #' + (data.orderNumber || '');
      const status = (data.status || 'received').toLowerCase();
      const badge = document.getElementById('badge');
      const eta = document.getElementById('eta');
      badge.className = 'badge' + (status === 'ready' || status === 'picked_up' ? ' ready' : status === 'cancelled' ? ' cancelled' : '');
      eta.className = 'eta' + (status === 'ready' || status === 'picked_up' ? ' ready' : '');

      if (status === 'ready') {
        badge.textContent = 'Ready for Pickup';
        eta.textContent = 'Collect at the counter!';
      } else if (status === 'picked_up') {
        badge.textContent = 'Picked Up';
        eta.textContent = 'Thank you!';
      } else if (status === 'cancelled') {
        badge.textContent = 'Cancelled';
        eta.textContent = 'Order cancelled';
      } else {
        badge.textContent = status === 'preparing' ? 'Preparing' : 'Order Received';
        eta.textContent = data.etaMinutes > 0 ? ('~' + data.etaMinutes + ' min') : 'In Progress';
      }

      document.getElementById('items').textContent = data.itemsSummary || '';
    }

    async function fetchOrder() {
      try {
        const res = await fetch('/api/public/clip/orders/' + encodeURIComponent(token));
        if (!res.ok) throw new Error('Order not found or expired.');
        render(await res.json());
      } catch (e) {
        document.getElementById('badge').textContent = 'Unavailable';
        document.getElementById('eta').textContent = e.message;
      }
    }

    fetchOrder();
    if (typeof EventSource !== 'undefined') {
      const es = new EventSource('/api/public/clip/orders/' + encodeURIComponent(token) + '/events');
      es.onmessage = (ev) => { try { render(JSON.parse(ev.data)); } catch (_) {} };
    }
    setInterval(fetchOrder, 10000);
  </script>
</body>
</html>`, escapedToken)
}

func renderPriceCheckFallbackHTML(storeToken string) string {
	escapedToken := html.EscapeString(storeToken)
	return fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Nembus Price Check</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b1120; color: #f8fafc; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { width: 100%%; max-width: 420px; background: #111827; border: 1px solid #1f2937; border-radius: 20px; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    h1 { margin: 0 0 8px; font-size: 22px; }
    p { margin: 0 0 16px; color: #94a3b8; font-size: 14px; }
    .row { display: flex; gap: 8px; }
    input { flex: 1; padding: 12px 14px; border-radius: 12px; border: 1px solid #334155; background: #0f172a; color: #fff; font-size: 16px; }
    button { padding: 12px 16px; border-radius: 12px; border: 0; background: #2563eb; color: #fff; font-weight: 700; font-size: 15px; cursor: pointer; }
    .result { margin-top: 20px; padding: 16px; border-radius: 14px; background: #0f172a; border: 1px solid #1e293b; display: none; }
    .name { font-size: 18px; font-weight: 700; margin-bottom: 4px; }
    .sku { font-size: 13px; color: #94a3b8; margin-bottom: 12px; }
    .price { font-size: 32px; font-weight: 800; color: #4ade80; }
    .err { color: #f87171; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Price Check</h1>
    <p>Enter a product barcode to check its current shelf price.</p>
    <form id="f" class="row">
      <input id="bc" type="text" placeholder="Barcode (e.g. 628100...)" autocomplete="off" required />
      <button type="submit">Check</button>
    </form>
    <div id="result" class="result"></div>
  </div>
  <script>
    const storeToken = %q;
    const form = document.getElementById('f');
    const result = document.getElementById('result');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const barcode = document.getElementById('bc').value.trim();
      if (!barcode) return;
      result.style.display = 'block';
      result.innerHTML = '<div class="sku">Looking up price...</div>';
      try {
        const res = await fetch('/api/public/clip/price-check/' + encodeURIComponent(storeToken) + '/lookup/' + encodeURIComponent(barcode));
        const data = await res.json();
        if (!res.ok || !data.found) {
          result.innerHTML = '<div class="err">' + (data.message || 'Product not found for this barcode.') + '</div>';
          return;
        }
        result.innerHTML =
          '<div class="name">' + data.name + '</div>' +
          '<div class="sku">SKU: ' + (data.sku || '-') + ' · Barcode: ' + data.barcode + '</div>' +
          '<div class="price">' + Number(data.price).toFixed(2) + ' ' + (data.currency || 'SAR') + '</div>';
      } catch (err) {
        result.innerHTML = '<div class="err">Network error. Please try again.</div>';
      }
    });
  </script>
</body>
</html>`, escapedToken)
}
