# Nembus Lite (React Native / Expo)

Standalone SME-first React Native application for **Nembus Lite**. Consumes the tenant's live specialized SME Golden Catalog (**`sme_retail`** or **`sme_cafe`**) and operational APIs directly from the Nembus backend—with zero hardcoded catalog settings on the client.

## Specialized SME Catalogues Supported
- **`sme_retail` (SME Retail)**: Teal/Navy palette, **Customers (Credit / Udhaar)** promoted to Bottom Tab 2, no restaurant/table clutter.
- **`sme_cafe` (SME Cafe & Restaurant)**: Warm Amber/Charcoal palette, **Orders & Tables** (Tables, Kitchen Screen KDS, Menu & Modifiers, Spoilage) in Bottom Tab 2, Customers under More.

## Run Locally with Backend + Back-Office

1. **Start Nembus Backend & Back-Office** (from repo root):
   - Start cloud-server (e.g., `http://localhost:8080`) and Angular Back-Office.
   - Publish/seed the latest master catalog (`POST /api/onboarding/publish` or via Master Catalog Studio) so `sme_retail` and `sme_cafe` appear in Tenant Onboarding.
   - Create a new SME tenant in Back-Office using either **`SME Retail (Nembus Lite)`** or **`SME Cafe & Restaurant (Nembus Lite)`**.

2. **Start Nembus Lite**:
```bash
cd apps/nembus-lite
cp .env.example .env   # set EXPO_PUBLIC_API_URL (e.g., http://localhost:8080)
npm install
npm start              # Press i (iOS), a (Android), or w (Web)
```

3. **Test Your New SME Tenant**:
   - Select your newly created tenant on **Select Your Shop** (or tap **Dev Server URL** if running on a LAN IP).
   - Sign in with the tenant admin credentials created during onboarding.
   - Nembus Lite calls `GET /api/navigation/user/:user_id?surface=mobile` and automatically adapts its theme, feature flags, bottom tabs (`Customers` vs `Tables`), and live products/transactions/customers.

## Backend Endpoints Consumed
- `GET /api/tenants/active` & `GET /api/tenants/:slug` — Tenant selection
- `POST /api/auth/login` (`x-tenant-id`) — Tenant-scoped login
- `GET /api/navigation/user/:user_id?surface=mobile` — Live tenant `profile_code`, `ui_config`, `sme_catalog`, theme tokens, feature flags, and label overrides
- `GET /api/stores`, `GET /api/pos/stores/:store_id/terminals/active`, `GET /api/pos/stores/:store_id/products?include_out_of_stock=true`
- `GET /api/pos/stores/:store_id/transactions`, `POST /api/pos/transactions`
- `POST /api/cashier-sessions`, `PUT /api/cashier-sessions/:id/close`
- `GET /api/customers`, `POST /api/customers`
- `GET /api/approvals`, `POST /api/approvals/:id/approve`, `POST /api/approvals/:id/reject`
- `GET /api/restaurant/tables`, `GET /api/kitchen/orders` (`sme_cafe` only)
