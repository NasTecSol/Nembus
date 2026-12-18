# Nembus seed pack v1 (tenant onboarding)

**Source of truth for navigation:** `packages/core/tenantcatalog/` (Go).  
**This directory:** git-reviewed SQL data packs applied after Atlas migrations.

## Apply order

1. Atlas `migrate apply` (schema).
2. `01_navigation_golden.sql` — master superset only (or `SeedMasterGoldenCatalog()` equivalent).
3. Tenant provision clones subset by profile, then programmatic catalog seed (products, price lists).

## Profile → module subset

See `manifest.json` and `tenantcatalog/profiles.go`.

## Do not

- Commit tenant-specific transactional data (orders, invoices).
- Edit files under `packages/core/db/migrations/` for seed data.