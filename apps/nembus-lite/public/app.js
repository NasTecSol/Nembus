// Nembus Lite — Local Dev Prototype wired to Nembus Dev Backend + Live SME Golden Catalog

const state = {
  backendUrl: 'http://localhost:8080',
  backendOnline: false,
  stage: 'splash', // 'splash' | 'tenant' | 'login' | 'app'
  tenants: [],
  selectedTenant: { tenant_name: 'Demo SME Shop', slug: 'demo-sme' },
  token: localStorage.getItem('nl_token') || '',
  user: null,
  activeStoreId: 1,
  activeTab: 'home',
  viewport: 'phone',
  dir: 'ltr',
  catalogSource: 'Local SME Defaults',
  profileDetail: null,
  uiConfig: {
    theme_preset: 'nembus-lite-sme',
    theme_tokens: {
      '--brand-primary': '#009689',
      '--brand-accent': '#10b981',
      '--sidebar-bg': '#0f172b',
      '--surface-tint': '#f5f6f8',
    },
    primary_language: 'en',
    text_direction: 'ltr',
    default_currency: 'SAR',
    feature_flags: {
      table_service: true,
      mobile_kds: true,
      zatca: true,
      multi_branch: false,
      batch_expiry: false,
      sap_sync: false,
      whatsapp_receipts: true,
      owner_pin_override: true,
    },
    label_overrides: {
      inventory_products: 'My Items',
      restaurant_catalog: 'Menu & Modifiers',
    },
  },
  liveNav: [],
  products: [
    { id: 1, name: 'Arabica Coffee 250g', price: 42, stock: 3 },
    { id: 2, name: 'Fresh Milk 1L', price: 8.5, stock: 24 },
    { id: 3, name: 'Sourdough Loaf', price: 18, stock: 9 },
    { id: 4, name: 'Organic Dates 500g', price: 32, stock: 0 },
  ],
  customers: [
    { id: 1, name: 'Tariq Grocery', phone: '+966 55 123 4567', balance: 1050, status: 'overdue' },
    { id: 2, name: 'Salma Bakery', phone: '+966 50 987 6543', balance: 800, status: 'due' },
  ],
  transactions: [],
  cart: [],
  shiftOpen: true,
  openingFloat: 500,
  lastRemoved: null,
  undoTimer: null,
};

function logApi(msg, isError = false) {
  const el = document.getElementById('api-log');
  if (!el) return;
  const line = document.createElement('div');
  line.className = isError ? 'text-rose-400' : 'text-emerald-300';
  line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
  el.prepend(line);
}
function clearLogs() {
  document.getElementById('api-log').innerHTML = '';
}

async function apiFetch(path, options = {}) {
  const target = document.getElementById('backend-url')?.value.trim() || state.backendUrl;
  state.backendUrl = target;
  const headers = {
    'Content-Type': 'application/json',
    'x-nembus-target': target,
    ...(options.headers || {}),
  };
  if (state.selectedTenant?.slug && !headers['x-tenant-id']) {
    headers['x-tenant-id'] = state.selectedTenant.slug;
  }
  if (state.token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  const method = options.method || 'GET';
  logApi(`${method} ${path} (tenant=${headers['x-tenant-id'] || '-'})`);
  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) {
    logApi(`ERR ${res.status} ${path}: ${data?.error || data?.message || text.slice(0, 120)}`, true);
    throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
  }
  logApi(`OK ${res.status} ${path}`);
  return data;
}

function setBackendPreset(url) {
  document.getElementById('backend-url').value = url;
  state.backendUrl = url;
  pingBackend();
}

async function pingBackend() {
  const badge = document.getElementById('backend-status');
  try {
    await apiFetch('/health', { headers: { 'x-tenant-id': '' } });
    state.backendOnline = true;
    badge.className = 'px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold';
    badge.textContent = `● Connected (${state.backendUrl})`;
    await loadTenants();
  } catch {
    state.backendOnline = false;
    badge.className = 'px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-bold';
    badge.textContent = '● Backend Offline (Demo Fallback)';
  }
}

async function loadTenants() {
  try {
    const res = await apiFetch('/api/tenants/active', { headers: { 'x-tenant-id': '' } });
    const list = Array.isArray(res) ? res : res?.data || res?.tenants || [];
    if (list.length > 0) {
      state.tenants = list;
      state.selectedTenant = list[0];
      render();
    }
  } catch {
    // Keep fallback tenants
  }
}

async function loginToTenant(e) {
  if (e) e.preventDefault();
  const slug = document.getElementById('inp-slug')?.value.trim() || state.selectedTenant.slug;
  const userLogin = document.getElementById('inp-user')?.value.trim();
  const password = document.getElementById('inp-pass')?.value;
  state.selectedTenant = { ...state.selectedTenant, slug };

  if (!userLogin || !password) {
    showSnackbar('Enter username/email and password');
    return;
  }

  try {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'x-tenant-id': slug },
      body: JSON.stringify({ user_login: userLogin, password }),
    });
    const payload = res?.data || res;
    state.token = payload?.token || payload?.access_token || '';
    state.user = payload?.user || { username: userLogin, id: payload?.user_id || 1 };
    if (state.token) localStorage.setItem('nl_token', state.token);
    state.stage = 'app';
    showSnackbar(`Signed into tenant "${slug}"`);
    await refreshFromBackend();
  } catch (err) {
    showSnackbar(`Login failed: ${err.message}`);
  }
}

function enterDemoMode() {
  state.stage = 'app';
  showSnackbar('Running in local Demo mode (connect backend anytime)');
  render();
}

function signOut() {
  state.token = '';
  state.user = null;
  localStorage.removeItem('nl_token');
  state.stage = 'login';
  render();
}

async function publishCatalogOnBackend() {
  try {
    const res = await apiFetch('/api/onboarding/publish', { method: 'POST', body: JSON.stringify({}) });
    showSnackbar(`Published catalog release v${res?.version || 'latest'}`);
    await loadCatalogFromBackend();
  } catch (err) {
    showSnackbar(`Publish failed: ${err.message}`);
  }
}

async function loadCatalogFromBackend() {
  try {
    const res = await apiFetch('/api/onboarding/catalog/profiles/sme');
    const detail = res?.data || res;
    if (detail?.ui_config) {
      state.profileDetail = detail;
      state.uiConfig = { ...state.uiConfig, ...detail.ui_config };
      state.catalogSource = `Live Dev Backend (v${detail.release_version || 1})`;
      applyCatalogTheme();
      showSnackbar('Synced live `sme` Golden Catalog from dev backend');
    }
  } catch (err) {
    state.catalogSource = 'Local SME Defaults (sign in as admin or publish catalog)';
    logApi(`Catalog fetch skipped/failed: ${err.message}`, true);
  }
  render();
}

async function refreshFromBackend() {
  await loadCatalogFromBackend();
  if (!state.token) { render(); return; }

  // Load user navigation, stores, products, customers best-effort
  try {
    if (state.user?.id) {
      const nav = await apiFetch(`/api/navigation/user/${state.user.id}`);
      state.liveNav = Array.isArray(nav) ? nav : nav?.data || nav?.modules || [];
    }
  } catch {}
  try {
    const stores = await apiFetch('/api/stores');
    const arr = Array.isArray(stores) ? stores : stores?.data || [];
    if (arr[0]?.id) state.activeStoreId = arr[0].id;
  } catch {}
  try {
    const prods = await apiFetch(`/api/pos/stores/${state.activeStoreId}/products`);
    const arr = Array.isArray(prods) ? prods : prods?.data || [];
    if (arr.length > 0) {
      state.products = arr.slice(0, 20).map((p) => ({
        id: p.id || p.product_id,
        name: p.name || p.product_name || 'Item',
        price: Number(p.price || p.unit_price || p.retail_price || 0),
        stock: Number(p.quantity_available ?? p.quantity_on_hand ?? p.stock ?? 10),
      }));
    }
  } catch {}
  try {
    const txs = await apiFetch(`/api/pos/stores/${state.activeStoreId}/transactions`);
    const arr = Array.isArray(txs) ? txs : txs?.data || [];
    state.transactions = arr;
  } catch {}
  try {
    const cust = await apiFetch('/api/customers');
    const arr = Array.isArray(cust) ? cust : cust?.data || [];
    if (arr.length > 0) {
      state.customers = arr.slice(0, 12).map((c) => ({
        id: c.id,
        name: c.name || c.customer_name || 'Customer',
        phone: c.phone || c.mobile || '-',
        balance: Number(c.balance_due || c.outstanding_balance || 0),
        status: Number(c.balance_due || 0) > 0 ? 'overdue' : 'paid',
      }));
    }
  } catch {}
  render();
}

function applyCatalogTheme() {
  const t = state.uiConfig?.theme_tokens || {};
  const r = document.documentElement.style;
  if (t['--brand-primary']) r.setProperty('--sme-primary', t['--brand-primary']);
  if (t['--sidebar-bg']) r.setProperty('--sme-navy', t['--sidebar-bg']);
  if (t['--brand-accent']) r.setProperty('--sme-accent', t['--brand-accent']);
  if (t['--surface-tint']) r.setProperty('--sme-canvas', t['--surface-tint']);
  if (state.uiConfig?.text_direction) setDir(state.uiConfig.text_direction, true);
}

/* === LIVE CATALOG EDITOR (PUT /api/onboarding/catalog/profiles/sme) === */
function openCatalogEditor() {
  const ui = state.uiConfig;
  const t = ui.theme_tokens || {};
  const f = ui.feature_flags || {};
  const l = ui.label_overrides || {};
  openSheet(`
    <div class="space-y-4">
      <div class="flex justify-between items-center">
        <div><h3 class="text-base font-bold">Edit Live <code class="font-mono">sme</code> Golden Catalog</h3><p class="text-xs text-slate-500">Applies immediately &amp; saves via PUT /api/onboarding/catalog/profiles/sme</p></div>
        <button onclick="closeSheet()" class="text-slate-400">✕</button>
      </div>
      <div class="grid grid-cols-2 gap-2.5 text-xs">
        <label class="space-y-1 font-semibold">Primary Color<input id="ed-primary" type="color" value="${t['--brand-primary'] || '#009689'}" class="w-full h-9 rounded-lg border" /></label>
        <label class="space-y-1 font-semibold">Sidebar Navy<input id="ed-navy" type="color" value="${t['--sidebar-bg'] || '#0f172b'}" class="w-full h-9 rounded-lg border" /></label>
        <label class="space-y-1 font-semibold">Currency<input id="ed-curr" type="text" value="${ui.default_currency || 'SAR'}" class="w-full px-2.5 py-2 rounded-lg border font-mono uppercase" /></label>
        <label class="space-y-1 font-semibold">Direction<select id="ed-dir" class="w-full px-2.5 py-2 rounded-lg border"><option value="ltr" ${ui.text_direction==='ltr'?'selected':''}>LTR (English)</option><option value="rtl" ${ui.text_direction==='rtl'?'selected':''}>RTL (Arabic)</option></select></label>
      </div>
      <div class="space-y-1.5 text-xs">
        <div class="font-bold text-slate-500 uppercase">Feature Flags</div>
        ${['table_service', 'mobile_kds', 'zatca', 'multi_branch', 'whatsapp_receipts'].map((k) => `
          <label class="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200">
            <span class="font-mono">${k}</span>
            <input id="ed-flag-${k}" type="checkbox" ${f[k] ? 'checked' : ''} class="w-4 h-4 accent-[#009689]" />
          </label>
        `).join('')}
      </div>
      <div class="space-y-1.5 text-xs">
        <div class="font-bold text-slate-500 uppercase">Label Overrides</div>
        <input id="ed-lbl-items" type="text" value="${l.inventory_products || 'My Items'}" class="w-full px-3 py-2 rounded-lg border" placeholder="inventory_products label" />
      </div>
      <div class="flex gap-2">
        <button onclick="saveCatalogEdits(false)" class="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold text-xs">Preview Locally</button>
        <button onclick="saveCatalogEdits(true)" class="flex-1 py-2.5 rounded-xl bg-sme-primary text-white font-bold text-xs">Save to Dev Backend</button>
      </div>
    </div>
  `);
}

async function saveCatalogEdits(pushToBackend) {
  const ui = state.uiConfig;
  ui.theme_tokens['--brand-primary'] = document.getElementById('ed-primary').value;
  ui.theme_tokens['--sidebar-bg'] = document.getElementById('ed-navy').value;
  ui.default_currency = document.getElementById('ed-curr').value.trim().toUpperCase() || 'SAR';
  ui.text_direction = document.getElementById('ed-dir').value;
  ui.primary_language = ui.text_direction === 'rtl' ? 'ar' : 'en';
  for (const k of ['table_service', 'mobile_kds', 'zatca', 'multi_branch', 'whatsapp_receipts']) {
    ui.feature_flags[k] = document.getElementById(`ed-flag-${k}`).checked;
  }
  ui.label_overrides.inventory_products = document.getElementById('ed-lbl-items').value.trim() || 'My Items';

  applyCatalogTheme();
  closeSheet();

  if (pushToBackend) {
    try {
      await apiFetch('/api/onboarding/catalog/profiles/sme', {
        method: 'PUT',
        body: JSON.stringify({ ui_config: ui }),
      });
      state.catalogSource = 'Saved to Dev Backend (`sme`)';
      showSnackbar('Saved `sme` Golden Catalog to dev backend!');
    } catch (err) {
      showSnackbar(`Applied locally; backend save failed: ${err.message}`);
    }
  } else {
    showSnackbar('Applied catalog edits locally');
  }
  render();
}

/* === UI HELPERS === */
function setViewport(vp) {
  state.viewport = vp;
  const shell = document.getElementById('device-shell');
  const rail = document.getElementById('tablet-rail');
  const bar = document.getElementById('mobile-bottom-bar');
  document.getElementById('btn-vp-phone').className = vp === 'phone' ? 'px-2.5 py-1 rounded-lg font-semibold bg-slate-900 text-white' : 'px-2.5 py-1 rounded-lg font-semibold text-slate-600';
  document.getElementById('btn-vp-tablet').className = vp === 'tablet' ? 'px-2.5 py-1 rounded-lg font-semibold bg-slate-900 text-white' : 'px-2.5 py-1 rounded-lg font-semibold text-slate-600';
  if (vp === 'tablet') {
    shell.className = 'w-full max-w-[780px] transition-all duration-300';
    rail.classList.remove('hidden'); rail.classList.add('flex');
    bar.classList.add('hidden');
  } else {
    shell.className = 'w-full max-w-[420px] transition-all duration-300';
    rail.classList.add('hidden'); rail.classList.remove('flex');
    bar.classList.remove('hidden');
  }
  render();
}
function setDir(d, silent = false) {
  state.dir = d;
  document.getElementById('device-dir').setAttribute('dir', d);
  document.getElementById('btn-dir-ltr').className = d === 'ltr' ? 'px-2.5 py-1 rounded-lg font-semibold bg-slate-900 text-white' : 'px-2.5 py-1 rounded-lg font-semibold text-slate-600';
  document.getElementById('btn-dir-rtl').className = d === 'rtl' ? 'px-2.5 py-1 rounded-lg font-semibold bg-slate-900 text-white' : 'px-2.5 py-1 rounded-lg font-semibold text-slate-600';
  if (!silent) render();
}
function switchTab(tab) { state.stage = 'app'; state.activeTab = tab; render(); }
function showSnackbar(msg, undoFn) {
  const bar = document.getElementById('undo-snackbar');
  document.getElementById('undo-text').textContent = msg;
  document.getElementById('undo-btn').classList.toggle('hidden', !undoFn);
  state.lastRemoved = undoFn || null;
  bar.classList.remove('hidden');
  clearTimeout(state.undoTimer);
  state.undoTimer = setTimeout(() => bar.classList.add('hidden'), 3200);
}
function triggerUndo() { if (state.lastRemoved) { state.lastRemoved(); state.lastRemoved = null; } document.getElementById('undo-snackbar').classList.add('hidden'); render(); }
function openSheet(html) { document.getElementById('sheet-container').innerHTML = html; document.getElementById('sheet-backdrop').classList.remove('hidden'); }
function closeSheet() { document.getElementById('sheet-backdrop').classList.add('hidden'); }

function curr() { return state.uiConfig?.default_currency || 'SAR'; }

/* === STAGE RENDERERS === */
function renderAuth() {
  if (state.stage === 'splash') {
    return `
      <div onclick="state.stage='tenant'; render();" class="flex-1 bg-sme-navy text-white flex flex-col items-center justify-between p-8 cursor-pointer">
        <div class="pt-4 text-xs uppercase tracking-widest text-white/50">Nembus SME Prototype</div>
        <div class="text-center space-y-4">
          <div class="w-24 h-24 mx-auto rounded-3xl bg-sme-primary flex items-center justify-center text-4xl font-extrabold shadow-xl">NL</div>
          <div><h1 class="text-3xl font-extrabold">Nembus Lite</h1><p class="text-sm text-teal-200 mt-1">Live Dev Backend + SME Golden Catalog</p></div>
        </div>
        <button class="px-6 py-3 rounded-2xl bg-sme-primary font-bold text-sm">Select Tenant &rarr;</button>
      </div>
    `;
  }
  if (state.stage === 'tenant') {
    const list = state.tenants.length > 0 ? state.tenants : [
      { tenant_name: 'Demo SME Shop', slug: 'demo-sme' },
      { tenant_name: 'Al-Noor Mini Mart', slug: 'alnoor-mart' },
    ];
    return `
      <div class="flex-1 p-5 flex flex-col justify-between max-w-md mx-auto w-full">
        <div class="space-y-4">
          <div class="flex justify-between items-center"><span class="text-xs font-bold text-sme-primary">Step 1 of 2</span><button onclick="loadTenants()" class="text-xs font-semibold text-slate-500">↻ Reload Tenants</button></div>
          <div><h2 class="text-2xl font-extrabold">Select Your Shop</h2><p class="text-xs text-slate-500">Fetched from <code class="font-mono">GET /api/tenants/active</code></p></div>
          <div class="space-y-2">
            ${list.map((t) => `
              <button onclick="state.selectedTenant={tenant_name:'${(t.tenant_name||t.name||t.slug).replace(/'/g,'')}',slug:'${t.slug}'}; render();" class="w-full text-start p-3.5 rounded-2xl bg-white border-2 ${state.selectedTenant.slug===t.slug ? 'border-sme-primary' : 'border-slate-200'} flex justify-between items-center">
                <div><div class="font-bold text-sm">${t.tenant_name || t.name || t.slug}</div><div class="text-xs text-slate-500 font-mono">${t.slug}</div></div>
                <span class="text-xs font-bold ${state.selectedTenant.slug===t.slug ? 'text-sme-primary' : 'text-emerald-600'}">${state.selectedTenant.slug===t.slug ? '✓ Selected' : '● Active'}</span>
              </button>
            `).join('')}
          </div>
          <div><label class="text-xs font-semibold text-slate-500">Or enter Tenant Slug directly:</label><input id="custom-slug" value="${state.selectedTenant.slug}" oninput="state.selectedTenant.slug=this.value.trim()" class="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 font-mono text-sm" /></div>
        </div>
        <button onclick="state.stage='login'; render();" class="w-full py-3.5 rounded-2xl bg-sme-navy text-white font-bold mt-4">Continue to Sign In &rarr;</button>
      </div>
    `;
  }
  return `
    <form onsubmit="loginToTenant(event)" class="flex-1 p-5 flex flex-col justify-between max-w-md mx-auto w-full">
      <div class="space-y-4">
        <div class="flex justify-between items-center"><button type="button" onclick="state.stage='tenant'; render();" class="text-xs font-bold text-sme-primary">&larr; Change Shop</button><span class="px-2.5 py-1 rounded-full bg-white border text-xs font-mono font-bold">${state.selectedTenant.slug}</span></div>
        <div><h2 class="text-2xl font-extrabold">Sign In</h2><p class="text-xs text-slate-500">Authenticates via <code class="font-mono">POST /api/auth/login</code></p></div>
        <div class="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
          <div><label class="text-xs font-semibold text-slate-500">Tenant Slug (x-tenant-id)</label><input id="inp-slug" value="${state.selectedTenant.slug}" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 border font-mono text-sm" /></div>
          <div><label class="text-xs font-semibold text-slate-500">Email or Username</label><input id="inp-user" placeholder="admin@tenant.com" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 border text-sm" /></div>
          <div><label class="text-xs font-semibold text-slate-500">Password</label><input id="inp-pass" type="password" placeholder="••••••••" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 border text-sm" /></div>
        </div>
        <button type="submit" class="w-full py-3.5 rounded-2xl bg-sme-primary text-white font-bold">Sign In to Live Backend</button>
        <button type="button" onclick="enterDemoMode()" class="w-full py-3 rounded-2xl bg-white border border-slate-300 font-bold text-xs text-slate-700">Continue Without Login (Local Demo)</button>
      </div>
    </form>
  `;
}

function renderHome() {
  const salesTotal = state.transactions.reduce((s, t) => s + Number(t.total_amount || 0), 0) || 8450;
  const toCollect = state.customers.reduce((s, c) => s + Number(c.balance || 0), 0);
  return `
    <div class="flex justify-between items-center">
      <div><h2 class="text-lg font-bold">${state.selectedTenant.tenant_name || state.selectedTenant.slug}</h2><span class="text-xs font-semibold text-emerald-600">● ${state.token ? 'Live Tenant Session' : 'Demo Preview'} • Store #${state.activeStoreId}</span></div>
      <button onclick="openCatalogEditor()" class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">🎨 Theme</button>
    </div>
    <div class="bg-sme-navy text-white rounded-2xl p-4 space-y-1">
      <div class="text-xs text-white/70">Today's Sales</div>
      <div class="text-3xl font-bold tabular">${curr()} ${salesTotal.toLocaleString()}</div>
      <div class="text-xs text-emerald-400 font-semibold">${state.transactions.length || 24} Bills Today</div>
    </div>
    <div class="grid grid-cols-2 gap-3">
      <div class="bg-white border border-slate-200 rounded-2xl p-3.5"><div class="text-xs text-slate-500">Cash in Hand</div><div class="text-lg font-bold tabular mt-1">${curr()} 3,120</div></div>
      <button onclick="switchTab('more')" class="text-start bg-white border border-slate-200 rounded-2xl p-3.5"><div class="text-xs text-slate-500">To Collect</div><div class="text-lg font-bold tabular mt-1">${curr()} ${toCollect.toLocaleString()}</div><div class="text-xs text-amber-600 font-bold">Collect &rarr;</div></button>
    </div>
    <div class="bg-white border border-slate-200 rounded-2xl p-4 flex justify-between items-center">
      <div><div class="text-xs font-bold text-slate-400 uppercase">My Shift</div><div class="text-sm font-bold">${state.shiftOpen ? 'Shift Open' : 'Day Not Started'}</div></div>
      <button onclick="state.shiftOpen=!state.shiftOpen; showSnackbar(state.shiftOpen?'Day Started':'Day Closed'); render();" class="px-4 py-2 rounded-xl bg-sme-primary text-white text-xs font-bold">${state.shiftOpen ? 'End Day & Count' : 'Start Day'}</button>
    </div>
  `;
}

function renderSell() {
  const total = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
  const count = state.cart.reduce((s, i) => s + i.qty, 0);
  return `
    <div class="flex justify-between items-center"><h2 class="text-lg font-bold">Quick Bill</h2><span class="text-xs font-bold text-slate-500">${state.products.length} items</span></div>
    <div class="grid ${state.viewport==='tablet'?'grid-cols-3':'grid-cols-2'} gap-2.5">
      ${state.products.map((p) => {
        const c = state.cart.find((x) => x.id === p.id);
        return `
          <div class="bg-white rounded-2xl p-3 border-2 ${c ? 'border-sme-primary' : 'border-slate-200'} flex flex-col justify-between min-h-[108px]">
            <button onclick="addCart(${p.id})" class="text-start"><div class="text-sm font-bold">${p.name}</div><div class="text-xs mt-1 ${p.stock<=3?'text-amber-600':'text-emerald-600'} font-semibold">● ${p.stock} left</div></button>
            <div class="flex justify-between items-center mt-2 pt-1.5 border-t border-slate-100">
              <span class="font-bold tabular text-xs">${curr()} ${p.price}</span>
              ${c ? `<div class="inline-flex items-center gap-1"><button onclick="stepCart(${p.id},-1)" class="w-6 h-6 rounded bg-slate-100 font-bold">-</button><span class="text-xs font-bold">${c.qty}</span><button onclick="stepCart(${p.id},1)" class="w-6 h-6 rounded bg-sme-primary text-white font-bold">+</button></div>`
              : `<button onclick="addCart(${p.id})" class="w-6 h-6 rounded bg-teal-50 text-sme-primary font-bold">+</button>`}
            </div>
          </div>`;
      }).join('')}
    </div>
    ${count > 0 ? `<button onclick="checkoutNow()" class="w-full py-3.5 px-4 rounded-2xl bg-sme-primary text-white font-bold text-sm flex justify-between shadow-lg"><span>${count} items • ${curr()} ${total.toFixed(2)}</span><span>Take Payment &rarr;</span></button>` : ''}
  `;
}
function addCart(id) { const p = state.products.find((x) => x.id === id); const c = state.cart.find((x) => x.id === id); if (c) c.qty++; else state.cart.push({ ...p, qty: 1 }); render(); }
function stepCart(id, d) { const i = state.cart.findIndex((x) => x.id === id); if (i < 0) return; const it = { ...state.cart[i] }; state.cart[i].qty += d; if (state.cart[i].qty <= 0) { state.cart.splice(i, 1); showSnackbar(`Removed ${it.name}`, () => state.cart.push({ ...it, qty: 1 })); } render(); }
function checkoutNow() {
  const total = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
  state.cart = [];
  showSnackbar(`Paid ${curr()} ${total.toFixed(2)} ${state.uiConfig.feature_flags.zatca ? '• ZATCA QR Ready' : ''}`);
  render();
}

function renderTab3() {
  if (!state.uiConfig.feature_flags.table_service) {
    return renderCustomersList();
  }
  const menuLbl = state.uiConfig.label_overrides?.restaurant_catalog || 'Menu & Modifiers';
  return `
    <div class="flex justify-between items-center"><h2 class="text-lg font-bold">Orders &amp; Tables</h2><span class="px-2.5 py-1 rounded-full bg-teal-50 text-sme-primary text-xs font-bold">${state.uiConfig.feature_flags.mobile_kds ? 'KDS ON' : 'KDS OFF'}</span></div>
    <div class="grid grid-cols-2 gap-3">
      <div class="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300"><div class="font-bold text-sm">Table 1</div><div class="text-xs text-emerald-700 font-bold mt-2">Free • 4 seats</div></div>
      <div class="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300"><div class="font-bold text-sm">Table 2</div><div class="text-xs text-amber-800 font-bold mt-2">Occupied • ${curr()} 145</div></div>
      <div class="p-4 rounded-2xl bg-purple-50 border-2 border-purple-300"><div class="font-bold text-sm">Table 3</div><div class="text-xs text-purple-800 font-bold mt-2">Bill Printed • ${curr()} 88</div></div>
      <div class="p-4 rounded-2xl bg-white border border-slate-200"><div class="font-bold text-sm">${menuLbl}</div><div class="text-xs text-slate-500 mt-2">Live label from SME catalog</div></div>
    </div>
  `;
}

function renderStock() {
  const itemsLabel = state.uiConfig.label_overrides?.inventory_products || 'My Items';
  return `
    <div class="flex justify-between items-center"><h2 class="text-lg font-bold">Stock — ${itemsLabel}</h2>${state.uiConfig.feature_flags.multi_branch ? `<span class="px-2 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold">Multi-Branch ON</span>` : ''}</div>
    <div class="space-y-2.5">
      ${state.products.map((p) => `
        <div class="bg-white border border-slate-200 rounded-2xl p-3.5 flex justify-between items-center">
          <div><div class="font-bold text-sm">${p.name}</div><div class="text-xs text-slate-500 tabular">${curr()} ${p.price}</div></div>
          <span class="px-2.5 py-1 rounded-full text-xs font-bold ${p.stock===0?'bg-rose-50 text-rose-700':p.stock<=3?'bg-amber-50 text-amber-800':'bg-emerald-50 text-emerald-700'}">${p.stock} in stock</span>
        </div>
      `).join('')}
    </div>
  `;
}

function renderCustomersList() {
  return `
    <h2 class="text-lg font-bold">Customers (Who Owes Me)</h2>
    <div class="space-y-2.5">
      ${state.customers.map((c) => `
        <div class="bg-white border border-slate-200 rounded-2xl p-3.5 flex justify-between items-center">
          <div><div class="font-bold text-sm">${c.name}</div><div class="text-xs text-slate-500">${c.phone}</div></div>
          <div class="text-end"><div class="font-bold tabular text-sm">${curr()} ${c.balance}</div><span class="text-[11px] font-bold ${c.balance>0?'text-rose-600':'text-emerald-600'}">${c.balance>0?'Overdue':'Paid'}</span></div>
        </div>
      `).join('')}
    </div>
  `;
}

function renderMore() {
  return `
    <h2 class="text-lg font-bold">More &amp; Settings</h2>
    ${renderCustomersList()}
    <div class="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
      <div class="text-xs font-bold uppercase text-slate-400">Active SME Feature Flags</div>
      <div class="flex flex-wrap gap-1.5">
        ${Object.entries(state.uiConfig.feature_flags || {}).map(([k, v]) => `
          <span class="px-2.5 py-1 rounded-full text-[11px] font-mono font-bold ${v ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}">${k}: ${v ? 'ON' : 'OFF'}</span>
        `).join('')}
      </div>
      <button onclick="openCatalogEditor()" class="w-full mt-2 py-2.5 rounded-xl bg-sme-primary text-white text-xs font-bold">Edit Live Catalog Flags &amp; Colors</button>
    </div>
  `;
}

function renderInspector() {
  document.getElementById('catalog-source-badge').textContent = state.catalogSource;
  const ui = state.uiConfig;
  document.getElementById('catalog-summary').innerHTML = `
    <div class="grid grid-cols-2 gap-2">
      <div class="p-2.5 rounded-xl bg-slate-50 border"><strong>Preset:</strong> <span class="font-mono">${ui.theme_preset}</span></div>
      <div class="p-2.5 rounded-xl bg-slate-50 border"><strong>Locale:</strong> <span class="font-mono">${ui.primary_language} (${ui.text_direction}) • ${ui.default_currency}</span></div>
    </div>
    <div class="flex flex-wrap gap-2 pt-1">
      ${Object.entries(ui.theme_tokens || {}).slice(0, 6).map(([k, v]) => `
        <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 border text-[11px] font-mono">
          <span class="w-3 h-3 rounded-full border" style="background:${v}"></span>${k}
        </span>
      `).join('')}
    </div>
    ${state.liveNav.length ? `<div class="pt-1"><strong>Seeded Tenant Nav Modules:</strong> ${state.liveNav.length} loaded</div>` : ''}
  `;
}

function render() {
  const auth = document.getElementById('auth-stage');
  const app = document.getElementById('app-shell');
  document.getElementById('status-tenant-pill').textContent = `Nembus Lite • ${state.selectedTenant.slug}`;
  document.getElementById('rail-shop-name').textContent = state.selectedTenant.tenant_name || state.selectedTenant.slug;

  const tablesOn = !!state.uiConfig.feature_flags?.table_service;
  document.getElementById('mobile-tab3-icon').textContent = tablesOn ? '🍽️' : '👥';
  document.getElementById('mobile-tab3-label').textContent = tablesOn ? 'Tables' : 'Credit';
  document.getElementById('rail-tab3').textContent = tablesOn ? '🍽️ Orders & Tables' : '👥 Customers (Credit)';

  renderInspector();

  if (state.stage !== 'app') {
    auth.classList.remove('hidden');
    app.classList.add('hidden');
    auth.innerHTML = renderAuth();
    return;
  }
  auth.classList.add('hidden');
  app.classList.remove('hidden');

  const canvas = document.getElementById('screen-canvas');
  if (state.activeTab === 'home') canvas.innerHTML = renderHome();
  else if (state.activeTab === 'sell') canvas.innerHTML = renderSell();
  else if (state.activeTab === 'tab3') canvas.innerHTML = renderTab3();
  else if (state.activeTab === 'stock') canvas.innerHTML = renderStock();
  else canvas.innerHTML = renderMore();

  document.querySelectorAll('.tab-btn').forEach((b) => {
    const active = b.dataset.tab === state.activeTab;
    b.className = `tab-btn flex flex-col items-center gap-0.5 px-2 py-1 text-xs font-semibold min-w-[56px] ${active ? 'text-sme-primary' : 'text-slate-400'}`;
  });
  document.querySelectorAll('.rail-btn').forEach((b) => {
    const active = b.dataset.rail === state.activeTab;
    b.className = `rail-btn w-full text-start px-3 py-2.5 rounded-xl text-sm font-medium flex items-center gap-2.5 ${active ? 'bg-sme-primary text-white font-bold' : 'text-white/75 hover:bg-white/10'}`;
  });
}

applyCatalogTheme();
render();
pingBackend();
