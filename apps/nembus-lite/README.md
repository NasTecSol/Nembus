# Nembus Lite — Local Dev Prototype (`apps/nembus-lite`)

Standalone local prototype for **Nembus Lite (SME)** that connects directly to the Nembus dev backend (`apps/cloud-server`) to test tenant login and the live **`sme` Golden Catalog** (`packages/core/tenantcatalog/catalog_sme.go`).

## Quick Start

1. **Start the Nembus Dev Backend** (either Go server on `:8080` or Docker stack on `:3000`):
   ```bash
   # Option A: Direct Go Cloud Server (port 8080)
   make dev-server

   # Option B: Docker Dev Stack (port 3000)
   docker compose -f docker-compose.dev.yml up --build
   ```

2. **Start Nembus Lite Prototype** (zero `npm install` required, uses built-in Node 24 HTTP server + `/api/*` CORS proxy):
   ```bash
   cd apps/nembus-lite
   npm start
   ```

3. **Open in browser:**
   `http://127.0.0.1:4300`

## What You Can Test Locally
- **Live Dev Backend Connection:** Switch between `http://localhost:8080`, `http://localhost:3000`, or any custom backend URL.
- **Tenant Discovery & Login:** Fetches active tenants (`GET /api/tenants/active`) and authenticates with `POST /api/auth/login` using `x-tenant-id`.
- **Publish & Live-Edit `sme` Golden Catalog:**
  - Click **Publish Catalog to Master DB** (`POST /api/onboarding/publish`) to seed the newly added `sme` profile into `tenant_templates`.
  - Click **Edit Live SME Catalog** (`PUT /api/onboarding/catalog/profiles/sme`) to change colors (`--brand-primary`, `--sidebar-bg`), currency, LTR/RTL direction, `label_overrides`, or `feature_flags` (`table_service`, `mobile_kds`, `zatca`, `multi_branch`, `whatsapp_receipts`) and watch the prototype update in real time.
