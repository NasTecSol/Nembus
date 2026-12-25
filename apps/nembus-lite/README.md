# Nembus Lite (React Native / Expo)

Standalone SME-first React Native application for **Nembus Lite**. Consumes the tenant's live **`sme` Golden Catalog** and operational APIs directly from the Nembus backend—with zero catalog editing or hardcoded catalog settings on the frontend.

## Run Locally

```bash
cd apps/nembus-lite
cp .env.example .env   # set EXPO_PUBLIC_API_URL (e.g., http://localhost:8080 or http://localhost:3000)
npm install
npm start              # Press i (iOS), a (Android), or w (Web)
```

## Backend Endpoints Consumed
- `GET /api/tenants/active` & `GET /api/tenants/:slug` — Tenant selection
- `POST /api/auth/login` (`x-tenant-id`) — Tenant-scoped login
- `GET /api/onboarding/catalog/profiles/sme` & `GET /api/navigation/user/:user_id` — Live backend Golden Catalog theme, feature flags, labels, and navigation
- `GET /api/stores`, `GET /api/pos/stores/:store_id/products`, `GET /api/pos/stores/:store_id/transactions`, `POST /api/pos/transactions`, `POST /api/cashier-sessions`, `PUT /api/cashier-sessions/:id/close`, `POST /api/auth/authorize-action`, `GET /api/customers`, `GET /api/approvals`
