# Beta-201 Cycle 3 Progress — Unified Angular Mobile Launch Switch (SME Mode vs Enterprise POS) & Mobile-First Layman Workflows

**Worktree (STRICT ISOLATION):** `/Users/nastecsol/Development/harness/worktrees/beta-2027-v201` (branch `beta-2027-v201` @ `dd1bedce`)  
**Main repo untouched:** `/Users/nastecsol/Development/repo/Nembus` NOT touched.  
**Policy:** No `git commit` / `git push` / `git merge` / branch delete. No E2E tests in worktree. Demo DBs allowlist only (`nembus_master_demo`, `nembus_demo_*`, `nembus_chezious`) — `nastecsol` NEVER touched.

---

## M0 — Cycle 2 Handover Check & Mobile Build/Test Baseline (DONE)

- **Cycle 2 handover confirmed:** `reports/2026-12-31-beta201-cycle2-progress.md` contains `STATUS: CYCLE_COMPLETE` (lines 215/217). Worktree still on `beta-2027-v201` @ `dd1bedce` with pre-existing Cycle 1/2 uncommitted changes left in place (not modified by M0 except the surgical interceptor fix noted below).
- **Baseline verification (real, via `test-runner.sh --stop-ollama` where applicable, evidence `reports/evidence/beta201-cycle3/m0/`):**
  - `mobile-build` (`cd apps/frontend && npm run build:mobile`, `--stop-ollama`) → **PASS** exit 0, passed=1 failed=0, 13.141s (`mobile-build.log`/`.verify.json`).
  - `mobile-specs` (`cd apps/frontend && npm run test:mobile`, `--stop-ollama`) → **initial FAIL** exit 1, passed=40 failed=4 (all in `mobile-api.interceptor.spec.ts`: 4 tests expected local-engine URL rewrite but interceptor had a blanket `isKarmaTestRuntime()` early-return making it a no-op in Karma; pre-existing uncommitted Cycle 2 interceptor change). **Surgical fix (<=30 lines, exact `file:line` area):** `apps/frontend/src/app/core/interceptors/mobile-api.interceptor.ts` — removed blanket Karma early-return and instead guarded only cloud-only report/alerts routing in Karma (`const cloudUrl = isKarmaTestRuntime() ? null : resolveCloudApiUrl(...)`) so existing local-engine rewrite specs stay green while M1+ cloud report calls remain Karma-stable. Re-ran → **PASS** exit 0, **passed=44 failed=0 skipped=0**, 3.079s (`mobile-specs.log`/`.verify.json`).
  - `mobile-engine-vet-test` (`cd apps/mobile-engine && go vet ./... && CGO_ENABLED=0 go test -count=1 ./...`) → **PASS** exit 0, passed=3 failed=0, 2.074s (`mobile-engine-vet-test.log`/`.verify.json`).
- **Ratchet:** `python3 /Users/nastecsol/Development/harness/scripts/ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
- **Frozen design:** not touched (no frozen-design files modified).
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 2 direct baseline verification + 1 surgical interceptor guard fix). N/A.
- **Files Changed (M0):** `apps/frontend/src/app/core/interceptors/mobile-api.interceptor.ts` (surgical Karma-guard fix for cloud-only routing only), `reports/2026-12-31-beta201-cycle3-progress.md` (this ledger), `reports/evidence/beta201-cycle3/m0/*` (logs+verify json).

**Next (then):** `M1`  
**STATUS:** `M0_COMPLETE`
---

## M1 — Universal App-Launch Mode Switch (`SME Mode` vs `Enterprise POS`) & Mobile SME Shell (DONE)

- **Discovery (worktree already contained uncommitted M1 artifacts):** `apps/frontend/src/app/core/services/mobile-experience-mode.service.ts`, `shells/mobile/components/mobile-mode-launch/*`, `shells/mobile/components/mobile-sme-shell/*`, and the `/mobile/launch` + `/mobile/sme/*` routes were already present/untracked in the worktree (pre-existing Cycle 3 prep). I reviewed them against the M1 spec and applied only bounded M1 fixes.
- **Spec conformance verified/reviewed:**
  - `MobileExperienceModeService` persists mode (`'sme' | 'enterprise_pos'`) per tenant+user scope in `localStorage`, pre-highlights `sme` for `sme_*` / `apparel_bespoke_atelier` and `enterprise_pos` otherwise, allows ALL tenants to pick/switch, exposes `rememberedRoute()` / `routeForMode()` / `switchTo()`.
  - `MobileModeLaunchComponent` shows both cards (SME + Enterprise POS), "Remember my choice" toggle, and Continue; remembers/redirects on entry (with explicit bypass for picker). Enterprise card routes to `/dashboard/pos` or restaurant landing via `UiProfileService.landingFor('mobile')`.
  - `MobileSmeShellComponent` provides thumb-friendly bottom nav (`Sell`, `Stock`, `Reports`, `Alerts`, conditional `Jobs` when Manufacturing/Work Orders enabled), safe-area insets (SCSS env(safe-area-inset-*)), RTL/LTR via `dir` binding (`ar` => rtl), tenant currency, and strict hiding of `ZATCA`/`FBR`/`SAP` indicators unless explicitly enabled in feature flags.
  - `mobileApiInterceptor` (fixed in M0) routes operational endpoints to local `mobile-engine` loopback when active and routes cloud-only analytics (`/api/v1/reports/*`, `/api/v1/inventory/stock-alerts`, `/api/v1/notifications/inbox`) to configured cloud base URL; cloud-only URL rewrite is guarded for Karma (`window.location.port === '9876'`) so HttpTestingController specs remain stable.
- **M1 fixes applied (surgical):**
  - `apps/frontend/src/app/features/auth/components/sign-in/sign-in.ts` — post-login navigation now routes mobile (`capabilities.isMobile`) to `/mobile/launch` (both password and biometric flows); non-mobile keeps existing backoffice landing route.
  - `apps/frontend/src/app/shells/mobile/mobile-app.component.ts` — when logged-in user lands on `/` or `/auth/login`, redirect to `/mobile/launch` (launch auto-redirects if remembered). Logic-only change (WARN only under frozen-design check; no markup/style).
  - `apps/frontend/src/app/shells/mobile/components/mobile-mode-launch/mobile-mode-launch.component.ts` — honor `?pick=1` to bypass remembered auto-redirect so in-app "Switch Mode" can always open the picker.
  - `apps/frontend/src/app/shells/mobile/components/mobile-sme-shell/mobile-sme-shell.component.ts` — `openModePicker()` navigates to `/mobile/launch?pick=1`.
- **Verification (real, `test-runner.sh --stop-ollama`, evidence `reports/evidence/beta201-cycle3/m1/`):**
  - `lint` (`cd apps/frontend && npm run lint`) → **PASS** exit 0, passed=1 failed=0, 1.047s (`lint.log`/`.verify.json`).
  - `mobile-build` (`cd apps/frontend && npm run build:mobile`) → **PASS** exit 0, passed=1 failed=0, 14.17s (`mobile-build.log`/`.verify.json`).
- **Gates:**
  - `ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
  - `check-frozen-design.sh .../scratch/catalog-night/frozen-design.txt .../worktrees/beta-2027-v201` → **exits FAIL due to pre-existing Cycle 1/2 dirty files NOT touched by M1** (`FAIL frozen inline template/style: apps/frontend/src/app/features/accounting/components/chart-of-accounts/chart-of-accounts.component.ts`, `FAIL frozen markup/style: apps/frontend/src/app/features/tenants/components/add-tenant/add-tenant.component.html`; plus WARNs on pre-existing dirty files). **M1-introduced frozen-design markup/style violations: NONE.** M1's only frozen-scope touch is `apps/frontend/src/app/shells/mobile/mobile-app.component.ts` (WARN logic-only, no template/style). Did not modify any frozen markup/style.
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 2 bounded M1 review + surgical routing fixes). N/A.
- **Files Changed (M1):** `apps/frontend/src/app/features/auth/components/sign-in/sign-in.ts`, `apps/frontend/src/app/shells/mobile/mobile-app.component.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-mode-launch/mobile-mode-launch.component.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-sme-shell/mobile-sme-shell.component.ts`, `reports/2026-12-31-beta201-cycle3-progress.md`, `reports/evidence/beta201-cycle3/m1/*`. (Pre-existing untracked M1 components/service/routes reviewed, not re-authored.)


## M2 — `SME Mode` Workflow 1: Scan-to-Sell (`/mobile/sme/sell`) (DONE)

- **Pre-existing M2 artifact reviewed:** `apps/frontend/src/app/shells/mobile/components/mobile-sme-sell/mobile-sme-sell.component.ts` already existed in worktree (uncommitted Cycle 3 prep). Reviewed against M2 spec and applied bounded fixes only.
- **Spec conformance (verified in code):**
  - **Scan-first UX:** prominent barcode/name input + `Find` + `Scan` button; `scanWithCamera()` attempts Capacitor ML Kit/barcode-scanner plugin when native (`scanBarcode`/`scan`) and falls back to manual/hardware-wedge input with clear message; touch category chips + big product cards (tap-to-add).
  - **Unknown barcode quick-add sheet:** when lookup misses, 3-field bottom sheet (Item Name, Selling Price, Cost Price) with pre-filled barcode and default tenant tax category; saves best-effort product via `POST /api/v1/products` (payload includes `name/sku/barcode/selling_price/retail_price/price/cost_price/tax_rate/is_active`) then adds to basket so sale is never blocked.
  - **Layman basket & 1-tap checkout:** `- / qty / +` line controls, gross-inclusive tax computation (plain words: `Includes Tax (15%)` for SA/default 15% or `No Tax added`), totals show Subtotal / Tax / Total in tenant currency (`SAR`/`PKR` from `UiProfileService`), 1-tap payment buttons driven by currency locale (`Cash/Card-Mada/Bank Transfer/STC Pay` for SAR, `Cash/Card/JazzCash-Easypaisa/Bank Transfer` for PKR), checkout posts best-effort to `/api/v1/pos/quick-sales` (local engine when active via interceptor) and falls back to local receipt + sync refresh on offline/error.
  - **Receipt print/share:** print uses `ReceiptPrinterService.printReceipt(...)` (native Bluetooth/LAN ESC/POS path via existing print services, with printer modal handling) then falls back to browser print window; Web Share / clipboard fallback for share. Last receipt payload retained after checkout.
  - **ZATCA/FBR isolation:** fiscal badge renders only when `uiProfile.uiConfig().feature_flags` explicitly enables `zatca` or `fbr`; no badge when disabled.
  - **Offline sync badge integration:** added existing `MobileSyncDrawerComponent` to SME shell header (alongside mode switch) so sync pending/synced/failed/auth state is visible in SME Mode; sell screen also shows pending sync count.
- **M2 fixes applied (surgical):** `mobile-sme-sell.component.ts` — wired `ReceiptPrinterService` for native print, added stored receipt payload, hardened quick-add product payload (`price`/`retail_price`), clarified plain-language tax label; `mobile-sme-shell.component.ts/html` — mounted `MobileSyncDrawerComponent` in header for explicit sync badge integration.
- **Verification (real, `test-runner.sh --stop-ollama` where applicable, evidence `reports/evidence/beta201-cycle3/m2/`):**
  - `lint` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run lint`) → **PASS** exit 0, passed=1 failed=0, 1.03s (`lint.log`/`.verify.json`).
  - `mobile-build` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run build:mobile`, `--stop-ollama`) → **PASS** exit 0, passed=1 failed=0, 14.183s (`mobile-build.log`/`.verify.json`).
- **Gates:**
  - `ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
  - `check-frozen-design.sh .../scratch/catalog-night/frozen-design.txt .../worktrees/beta-2027-v201` → **FAIL (pre-existing Cycle 1/2 dirty files only; unchanged from M1):** `FAIL frozen inline template/style: apps/frontend/src/app/features/accounting/components/chart-of-accounts/chart-of-accounts.component.ts`, `FAIL frozen markup/style: apps/frontend/src/app/features/tenants/components/add-tenant/add-tenant.component.html`; WARNs on pre-existing dirty files incl. `mobile-app.component.ts` (logic-only, pre-existing). **M2 touched no frozen markup/style files.**
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 2 bounded review + surgical fixes). N/A.
- **Files Changed (M2):** `apps/frontend/src/app/shells/mobile/components/mobile-sme-sell/mobile-sme-sell.component.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-sme-shell/mobile-sme-shell.component.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-sme-shell/mobile-sme-shell.component.html`, `reports/2026-12-31-beta201-cycle3-progress.md`, `reports/evidence/beta201-cycle3/m2/*`.

---

## M3 — `SME Mode` Workflow 2: Scan-to-Stock (`/mobile/sme/stock`) (DONE)

- **Pre-existing M3 artifact reviewed (no code changes needed):** `apps/frontend/src/app/shells/mobile/components/mobile-sme-stock/mobile-sme-stock.component.ts` already existed in the worktree (uncommitted Cycle 3 prep) and is wired in `app.routes.mobile.ts` at `/mobile/sme/stock` and in the SME shell bottom nav. Reviewed against M3 spec; implementation already satisfies the required workflow.
- **Spec conformance (verified in code):**
  - **Scan/search lookup:** prominent barcode/name/SKU input + `Find` + `Scan` button; `scanBarcode()` tries native Capacitor barcode scanner plugin when available and falls back to manual/hardware-wedge input; route query param `?barcode=...` is consumed on init (supports Alerts 1-tap "Restock" deep-link without redirect/state). Lookup uses `ProductService.getFullProductByBarcode()` then local name/SKU/barcode fallback.
  - **Jargon-free Product Stock & Margin Card:** shows On-Hand Qty, Cost Price, Selling Price, live Profit Margin % (color-coded), Low-Stock status pill (`Out of stock` / `Running low` / `In stock`), reorder level, store id, barcode/SKU.
  - **Three 1-sheet actions (no 12-field PO/GRN forms):**
    1. **Add Stock (Quick Receive):** `+Quantity` + optional updated Unit Cost -> posts stock movement payload (`movement_type: Receipt`, `reference_type: SME Quick Receive`) to existing `/api/stock-movements` endpoint (cloud-routed by interceptor; consistent with existing `dashboard.service.ts` pattern). On failure/offline, queues locally (`localStorage` `nembus.mobile.sme.stock.queue.v1`) and updates on-hand optimistically; refreshes sync status.
    2. **Fix Count:** actual shelf count input shows delta vs current on-hand -> posts `Adjustment` movement (`SME Fix Count`) with signed delta; on failure/offline queues locally and applies optimistic local count.
    3. **Low-Stock Alert At:** stepper +/- and numeric input -> calls `StockAlertsService.updateThresholds()` (`PUT /api/v1/inventory/stock-alerts/thresholds`, payload includes `product_id`, `store_id`, `reorder_level`, `min_stock_level`) so SME Backoffice alert threshold is updated when online; clear inline error on failure.
  - **Integration/sync behavior:** uses existing `MobileSyncService.pendingCount()` (visible in component + shell sync drawer from M2) and refreshes sync after local queue fallback. No ZATCA/FBR/SAP leakage (component shows no fiscal/integration UI).
- **mobile-engine note (M3 conditional):** no new mobile-engine stock-movement passthrough handler added because mobile-engine exposes shared `poshttp` and there is no existing stock-movement REST handler in `poshttp`/cloud-server to mirror locally; interceptor currently classifies `/api/stock-movements` as cloud-only (established pattern) while the component provides safe local queue fallback when offline/unreachable. No mobile-engine code changed.
- **Verification (real, `test-runner.sh --stop-ollama` where applicable, evidence `reports/evidence/beta201-cycle3/m3/`):**
  - `lint` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run lint`) → **PASS** exit 0, passed=1 failed=0, 1.055s (`lint.log`/`.verify.json`).
  - `mobile-build` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run build:mobile`, `--stop-ollama`) → **PASS** exit 0, passed=1 failed=0, 14.164s (`mobile-build.log`/`.verify.json`).
  - `mobile-engine-vet-test` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/mobile-engine && go vet ./... && CGO_ENABLED=0 go test -count=1 ./...`) → **PASS** exit 0, passed=3 failed=0, 2.073s (`mobile-engine-vet-test.log`/`.verify.json`).
- **Gates:**
  - `ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
  - `check-frozen-design.sh .../scratch/catalog-night/frozen-design.txt .../worktrees/beta-2027-v201` → **FAIL (pre-existing Cycle 1/2 dirty files only; unchanged from M1/M2):** `FAIL frozen inline template/style: apps/frontend/src/app/features/accounting/components/chart-of-accounts/chart-of-accounts.component.ts`, `FAIL frozen markup/style: apps/frontend/src/app/features/tenants/components/add-tenant/add-tenant.component.html`; WARNs on pre-existing dirty files incl. `mobile-app.component.ts` (logic-only). **M3 touched no frozen markup/style files.**
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 2 bounded review + gate verification only). N/A.
- **Files Changed (M3):** `reports/2026-12-31-beta201-cycle3-progress.md` (this ledger), `reports/evidence/beta201-cycle3/m3/*` (logs+verify json). No product-code changes required; pre-existing `mobile-sme-stock` component reviewed as spec-conformant.

**STATUS (M3):** `M3_COMPLETE`

---

## M4 — `SME Mode` Workflow 3: Cloud-Connected Layman Reports (`Weekly` / `Monthly` / `Yearly` Margins & P&L) (`/mobile/sme/reports`) (DONE)

- **Pre-existing M4 artifact was a stub:** `apps/frontend/src/app/shells/mobile/components/mobile-sme-reports/mobile-sme-reports.component.ts` existed but only contained placeholder text ("M4 will connect..."). Replaced with a real bounded implementation (single standalone component) consuming Cycle 2 `BusinessReportsService` Cloud endpoints.
- **Spec conformance (implemented):**
  - **1-tap period pills:** `This Week | This Month | This Year` (`weekly/monthly/yearly`) reload Cloud reports on selection.
  - **Plain-Language Profit & Loss Hero Card:** shows *Money In (Sales)* (`money_in_net_sales`), *Product Cost* (`product_cost_cogs`), *Shop Expenses* (`operating_expenses`), **Your Net Profit** (`net_profit`), **Profit Margin %** (`net_margin_pct`) with color-coded bar, and trend pill vs previous week/month/year (`delta_pct`, plain "vs last week/month/year"; no debit/credit jargon). Uses `getProfitLossSummary()`.
  - **Across-Products Profit & Margin List:** filter pills `Top Profit` / `Most Sold` / `Low Margin Warning`; mobile cards per product show Units Sold, Money In (Revenue), Product Cost, Profit, and color-coded Margin % bar. Uses `getProductMargins()`; Top Profit uses `top_profit_products` (fallback sort), Most Sold sorts by `units_sold`, Low Margin uses `low_margin_alerts` (fallback margin/profit filter).
  - **Online-Only Clean UX:** when offline (`!navigator.onLine`) or Cloud unreachable, shows calm friendly banner: "Connect to the internet to load live Weekly, Monthly & Yearly Profit Reports (your offline sales are safely queued)" with 1-tap **Retry / Sync First** button (calls `MobileSyncService.syncNow()` then reloads; falls back to clear status message on sync failure) plus Retry-only secondary. Also listens to `online/offline` window events and auto-loads on reconnect; shows last-refreshed time.
  - **Cloud-only routing / Karma safety:** relies on existing `mobileApiInterceptor` cloud-only classification for `/api/v1/reports/*` and Karma port-9876 cloud-URL guard (no interceptor changes in M4). `BusinessReportsService` already guards relative localhost baseUrl for Karma (`port !== '9876'`). No `catchError`/fake `setTimeout`/Tailwind slash bindings/root-anchored redirects/state-redirects introduced.
- **Verification (real, `test-runner.sh --stop-ollama`, evidence `reports/evidence/beta201-cycle3/m4/`):**
  - `lint` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run lint`) → **PASS** exit 0, passed=1 failed=0, 1.054s (`lint.log`/`.verify.json`).
  - `mobile-build` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run build:mobile`, `--stop-ollama`) → **PASS** exit 0, passed=1 failed=0, 14.175s (`mobile-build.log`/`.verify.json`).
- **Gates:**
  - `ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
  - `check-frozen-design.sh .../scratch/catalog-night/frozen-design.txt .../worktrees/beta-2027-v201` → **FAIL (pre-existing Cycle 1/2 dirty files only; unchanged from M1-M3):** `FAIL frozen inline template/style: apps/frontend/src/app/features/accounting/components/chart-of-accounts/chart-of-accounts.component.ts`, `FAIL frozen markup/style: apps/frontend/src/app/features/tenants/components/add-tenant/add-tenant.component.html`; WARNs on pre-existing dirty files incl. `mobile-app.component.ts` (logic-only). **M4 touched no frozen markup/style files.**
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 2 bounded single-component implementation). N/A.
- **Files Changed (M4):** `apps/frontend/src/app/shells/mobile/components/mobile-sme-reports/mobile-sme-reports.component.ts`, `reports/2026-12-31-beta201-cycle3-progress.md`, `reports/evidence/beta201-cycle3/m4/*`.

**STATUS (M4):** `M4_COMPLETE`

---

## M5 — `SME Mode` Workflow 4: Stock Alerts & Digest Notifications (`/mobile/sme/alerts`) + Simple Jobs / Work Orders (`/mobile/sme/jobs`) (DONE)

- **Pre-existing M5 artifacts were stubs:** `mobile-sme-alerts.component.ts` and `mobile-sme-jobs.component.ts` existed as placeholders ("M5 will connect..."). Replaced both with bounded standalone implementations (single-file inline-template components, no frozen markup touched).
- **Alerts (`/mobile/sme/alerts`, `StockAlertsService`):**
  - Loads cloud stock alerts (`GET /api/v1/inventory/stock-alerts?severity=all`) and inbox (`GET /api/v1/notifications/inbox`) on refresh/init.
  - Color-coded summary + item cards: **Out of Stock** (rose) and **Running Low** (amber) showing name/SKU/barcode, on-hand qty, alert-at threshold, and deficit qty.
  - **1-tap "Restock"** navigates directly to `/mobile/sme/stock?barcode=...` (or `name=` fallback) via `router.navigate(..., { queryParams })` — **no `NavigationExtras.state`, no redirect-state**.
  - **Digest / business notification cards** (Weekly/Monthly sales & profit margin digests / business updates) with unread badge, type label, and **Mark read** (`POST /api/v1/notifications/inbox/:id/read`).
  - Offline/Cloud-unreachable handling: calm banner "Connect to the internet..." + **Retry / Sync First** (calls `MobileSyncService.syncNow()` then reloads); clear inline errors on API failures.
- **Jobs (`/mobile/sme/jobs`, `ManufacturingApiService` / `/api/v1/work-orders`):**
  - Scan job QR/number (native Capacitor barcode-scanner plugin when available; manual/hardware-wedge fallback) or search by job number/id/product/notes/customer-note/sales-order fields.
  - Lists work orders with status badge and **large status progression pills**: `Received -> Working -> Ready -> Delivered` (maps to backend statuses via `transitionWorkOrder({ status })`; tolerant status normalization for active-step display; no fake timers/silent catches).
  - Bottom-nav visibility remains conditional on Manufacturing/Work Orders feature flag (existing `MobileSmeShellComponent.showJobs()`), as specified.
- **Verification (real, `test-runner.sh --stop-ollama` where applicable, evidence `reports/evidence/beta201-cycle3/m5/`):**
  - `lint` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run lint`) → **PASS** exit 0, passed=1 failed=0, 1.051s (`lint.log`/`.verify.json`).
  - `mobile-build` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run build:mobile`, `--stop-ollama`) → **initial FAIL** exit 1 (TS-991010/TS2304: stale `RouterLink` import left in alerts component imports array after refactor) → fixed (removed unused import) → **PASS** exit 0, passed=1 failed=0, 14.18s (`mobile-build.log`/`.verify.json`).
- **Gates:**
  - `ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
  - `check-frozen-design.sh .../scratch/catalog-night/frozen-design.txt .../worktrees/beta-2027-v201` → **FAIL (pre-existing Cycle 1/2 dirty files only; unchanged from M1-M4):** `FAIL frozen inline template/style: apps/frontend/src/app/features/accounting/components/chart-of-accounts/chart-of-accounts.component.ts`, `FAIL frozen markup/style: apps/frontend/src/app/features/tenants/components/add-tenant/add-tenant.component.html`; WARNs on pre-existing dirty files incl. `mobile-app.component.ts` (logic-only). **M5 touched no frozen markup/style files.**
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 2 bounded single-component implementations). N/A.
- **Files Changed (M5):** `apps/frontend/src/app/shells/mobile/components/mobile-sme-alerts/mobile-sme-alerts.component.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-sme-jobs/mobile-sme-jobs.component.ts`, `reports/2026-12-31-beta201-cycle3-progress.md`, `reports/evidence/beta201-cycle3/m5/*`.

**STATUS (M5):** `M5_COMPLETE`

---

## M6 — Comprehensive Mobile Karma Spec Suite (`npm run test:mobile`) (DONE)

- **Specs added/updated (tsconfig already included paths):**
  - `apps/frontend/src/app/shells/mobile/components/mobile-mode-launch/mobile-mode-launch.component.spec.ts` — verifies both `SME Mode` and `Enterprise POS` launch options render for all tenants, SME pre-highlight for SME profiles / Enterprise pre-highlight for enterprise profiles while still allowing switch, continue routes to `/dashboard/pos` (enterprise) or `/mobile/sme/sell` (SME) and persists remembered mode, and remembered auto-redirect is bypassed by `?pick=1` (in-app mode switch picker).
  - `apps/frontend/src/app/shells/mobile/components/mobile-sme-sell/mobile-sme-sell.component.spec.ts` — barcode lookup -> cart add, unknown-barcode quick-add 3-field sheet posts product then adds to basket, SA (`SAR`, `ar-SA`) renders 15% "Includes Tax" and no `ZATCA`/`FBR` badge leak when integrations disabled, PK (`PKR`, `en-PK`) renders PKR/payment labels (JazzCash/Easypaisa) with no `ZATCA`/`FBR` leak.
  - `apps/frontend/src/app/shells/mobile/components/mobile-sme-stock/mobile-sme-stock.component.spec.ts` — barcode lookup loads product stock/margin card + reorder level from stock alerts; quick restock posts `/api/stock-movements` (Receipt, qty/store/product) and closes sheet on success; threshold update calls `StockAlertsService.updateThresholds({product_id,store_id,reorder_level,min_stock_level})`.
  - `apps/frontend/src/app/shells/mobile/components/mobile-sme-reports/mobile-sme-reports-alerts.component.spec.ts` — Reports: Weekly/Monthly/Yearly P&L & Product Margin render from Cloud `BusinessReportsService` (period switch asserts monthly/yearly calls + trend label); offline/cloud-error banner fallback shows "Connect to the internet..." + Retry/Sync First. Alerts: stock alert cards render and Restock navigates via `router.navigate(['/mobile/sme/stock'], { queryParams: { barcode } })` (asserts no `NavigationExtras.state`).
- **Spec fix (bounded):** initial stock spec assumed numeric `quantity`/top-level `store_id` and success-path sync refresh; corrected to match actual component contract (`quantity` string, store in `to_store_id`, threshold flat payload, success closes sheet without sync refresh). Re-ran green.
- **Verification (real, `test-runner.sh --stop-ollama`, evidence `reports/evidence/beta201-cycle3/m6/`):**
  - `mobile-specs` (`cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run test:mobile`, `--stop-ollama`) → **initial FAIL** exit 1, passed=57 failed=2 (stock spec payload-shape assumptions) → fixed spec → **PASS** exit 0, **passed=59 failed=0 skipped=0**, 3.078s (`mobile-specs-rerun.log`/`.verify.json`).
- **Gates:**
  - `ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
  - `check-frozen-design.sh .../scratch/catalog-night/frozen-design.txt .../worktrees/beta-2027-v201` → **FAIL (pre-existing Cycle 1/2 dirty files only; unchanged from M1-M5):** `FAIL frozen inline template/style: apps/frontend/src/app/features/accounting/components/chart-of-accounts/chart-of-accounts.component.ts`, `FAIL frozen markup/style: apps/frontend/src/app/features/tenants/components/add-tenant/add-tenant.component.html`; WARNs on pre-existing dirty files incl. `mobile-app.component.ts` (logic-only). **M6 touched no frozen markup/style files (spec files only).**
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 2 bounded spec authoring + one spec-shape fix). N/A.
- **Files Changed (M6):** `apps/frontend/src/app/shells/mobile/components/mobile-mode-launch/mobile-mode-launch.component.spec.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-sme-sell/mobile-sme-sell.component.spec.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-sme-stock/mobile-sme-stock.component.spec.ts`, `apps/frontend/src/app/shells/mobile/components/mobile-sme-reports/mobile-sme-reports-alerts.component.spec.ts`, `reports/2026-12-31-beta201-cycle3-progress.md`, `reports/evidence/beta201-cycle3/m6/*`.

**STATUS (M6):** `M6_COMPLETE` (see block above)

---

## M7 — `apps/mobile-engine` & Production Mobile Bundle (`dist/mobile`) Verification (DONE)

- **Step 1 (mobile-engine Go vet + tests):**
  - Command (via test-runner): `cd /Users/nastecsol/Development/harness && ./scripts/test-runner.sh --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --out /Users/nastecsol/Development/harness/reports/evidence/beta201-cycle3/m7 --name mobile-engine-vet-test --cmd "cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/mobile-engine && go vet ./... && CGO_ENABLED=0 go test -count=1 ./..."`
  - Result: **PASS** exit 0, passed=3 failed=0 skipped=0, duration 2.072s (`reports/evidence/beta201-cycle3/m7/mobile-engine-vet-test.log`/`.verify.json`).
- **Step 2 (production mobile + cloud bundle, `--stop-ollama`):**
  - Command (via test-runner): `cd /Users/nastecsol/Development/harness && ./scripts/test-runner.sh --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --out /Users/nastecsol/Development/harness/reports/evidence/beta201-cycle3/m7 --name mobile-cloud-build --stop-ollama --cmd "cd /Users/nastecsol/Development/harness/worktrees/beta-2027-v201/apps/frontend && npm run build:mobile && npm run build:cloud"`
  - Result: **PASS** exit 0, passed=1 failed=0 skipped=0, duration 27.258s (`reports/evidence/beta201-cycle3/m7/mobile-cloud-build.log`/`.verify.json`).
- **Step 3 (dist/mobile <-> Capacitor webDir match):** `apps/pos-mobile/capacitor.config.ts` declares `webDir: '../frontend/dist/mobile'` (resolves to `apps/frontend/dist/mobile` from `apps/pos-mobile`). Verified: `apps/frontend/dist/mobile/` exists, contains `index.html` + `assets/` + chunked JS (271 entries, built 2026-12-31 05:29 local), and `os.path.normpath(join('apps/pos-mobile','../frontend/dist/mobile')) == 'apps/frontend/dist/mobile'` with `index.html` present. **MATCH CONFIRMED.**
- **Gates:**
  - `ratchet-gate.py --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --base dd1bedce` → **PASS (0 newly introduced anti-patterns)**.
  - `check-frozen-design.sh .../scratch/catalog-night/frozen-design.txt .../worktrees/beta-2027-v201` → **FAIL (pre-existing Cycle 1/2 dirty files only; unchanged from M1-M6):** `FAIL frozen inline template/style: apps/frontend/src/app/features/accounting/components/chart-of-accounts/chart-of-accounts.component.ts`, `FAIL frozen markup/style: apps/frontend/src/app/features/tenants/components/add-tenant/add-tenant.component.html`; WARNs on pre-existing dirty files incl. `mobile-app.component.ts` (logic-only). **M7 touched no frozen markup/style files and no product code.**
- **Worker Runs:** No Tier 1 Gemma worker used (Tier 0 verification only). N/A.
- **Files Changed (M7):** `reports/2026-12-31-beta201-cycle3-progress.md` (this ledger), `reports/evidence/beta201-cycle3/m7/mobile-engine-vet-test.{log,verify.json}`, `reports/evidence/beta201-cycle3/m7/mobile-cloud-build.{log,verify.json}`. No product-code changes.

**ACTIVE:** `M8`  
**STATUS:** `M7_COMPLETE`


---

## M8 — Cycle 3 & Full `beta-2027-v201` Pre-Testing Release Gate (DONE)

- **Scope (M8 only; M0–M7 already landed uncommitted):** full 7-app gate, verification, stewardship. No product code/schema edits; no git commit/push/merge/delete; `nastecsol`/non-demo DBs untouched.
- **Smoke full (as specified):** `test-runner.sh --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --out /Users/nastecsol/Development/harness/reports/evidence/beta201-cycle3/m8 --name smoke-full --stop-ollama --cmd "/Users/nastecsol/Development/harness/scripts/smoke-test.sh --repo /Users/nastecsol/Development/harness/worktrees/beta-2027-v201 --full"` initial run **exit 1 (PASS=16 FAIL=3 SKIP=0, 41.45s)** due known pos-client embed stub issue (`main.go:28:12: pattern all:frontend/dist: no matching files found`) cascading to "apps/pos-client Go compile & test" / "All 7 Go modules go vet ./..." / "All 7 Go modules go test -race ./..." (same class as Cycle 2 M7 / rule 04 lesson 3). Built `apps/pos-client/frontend` (`npm run build`, dist created) then reran as `smoke-full-rerun` -> **exit 0, PASS=19 FAIL=0 SKIP=0, 41.385s**. Evidence: `reports/evidence/beta201-cycle3/m8/smoke-full-rerun.{log,verify.json}` (initial fail: `smoke-full.{log,verify.json}`).
- **Mobile specs + build (as specified):** `test-runner.sh --repo .../beta-2027-v201 --out .../reports/evidence/beta201-cycle3/m8 --name mobile-specs-build --stop-ollama --cmd "cd .../apps/frontend && npm run test:mobile && npm run build:mobile"` -> **exit 0, PASS=59 FAIL=0 SKIP=0, 20.235s**. Evidence: `reports/evidence/beta201-cycle3/m8/mobile-specs-build.{log,verify.json}`.
- **Tier 0 gates (real output, `reports/evidence/beta201-cycle3/m8/`):** `go-arch-scanner.py` files=928 findings=559 (high=510 med=49 low=0) -> `go-arch-scan.json`; `angular-scanner.py` files=826 findings=111 (high=18 med=80 low=13) -> `angular-scan.json`; `bofc-route-audit.py` **PASS** (broken_cloud=0 broken_any=0 redirect_catalog=0 required_missing=0 restaurant_leaks=0 unmapped_listing=0 live_db=n/a); `ratchet-gate.py --base dd1bedce` **PASS** (0 newly introduced anti-patterns); `check-frozen-design.sh` **FAIL on pre-existing Cycle 1/2 dirty worktree files only** (`add-tenant.component.html` FAIL, `chart-of-accounts.component.ts` FAIL, WARNs incl. `accounting.routes.ts`, `add-tenant.component.ts`, `mobile-app.component.ts` logic-only) — **no Cycle 3 M0-M8 frozen markup/style violations**; `make db-validate` **exit 0** ("Atlas migration integrity" validated); `cd packages/core && sqlc diff` **exit 0** (no diff); `cd apps/cloud-server && sqlc diff` **exit 0**.
- **4-dir migration parity check:** `packages/core/migrations`, `apps/cloud-server/migrations`, `apps/pos-client/migrations`, `apps/mobile-engine/migrations` all present with `atlas.sum`. Shared SQL migrations identical across cloud-server/pos-client/mobile-engine (no cloud-only/pos-only/mobile-only diffs). `apps/pos-client` has expected extra `99999999999999_pos_extensions.sql`; `apps/mobile-engine` has expected extra `99999999999999_pos_extensions.sql` + `embed.go`; `packages/core/migrations` contains only `atlas.sum` (matches its role). **PASS (parity consistent).**
- **Stewardship:** `scanner-health.py --repo .../beta-2027-v201` -> `needs_self_heal=True reasons=5 fp=2 missed=2` (`reports/evidence/harness-health/drift-report.json`). Ran `self-heal-harness.sh --report-only` -> Tier 2 ticket written (`reports/evidence/harness-health/self-heal-ticket.md`); fixture gate `python3 -m unittest scripts/tests/test_scanners.py` **PASS (19 tests OK)**. `rag-context.py nightly-sync --repo .../beta-2027-v201 --notes "Beta-201 Cycle 3: Unified Angular Mobile SME vs Enterprise POS Switch, Scan-to-Sell, Scan-to-Stock, Cloud W/M/Y Margin Reports & Stock Alerts"` **exit 0** (629 ms, files=1254 chunks=5165 delta +10, commits=301 team=295 auto-heal=6 new=0). Digest: `.rag/nightly-rag-digest.md`.
- **Handover (operator/Antigravity):** `worktrees/beta-2027-v201` (`beta-2027-v201` @ `dd1bedce`) contains uncommitted M0–M8 Cycle 3 work + verification evidence. Review `git status`/diff, then commit/push per human-approved flow. No git commit/push/merge/delete performed. Pre-existing frozen-design FAILs (Cycle 1/2 dirty files) remain and are documented; Cycle 3 introduced no frozen markup/style violations.

**ACTIVE:** `none`  
**STATUS:** `M8_COMPLETE`

STATUS: CYCLE_COMPLETE
