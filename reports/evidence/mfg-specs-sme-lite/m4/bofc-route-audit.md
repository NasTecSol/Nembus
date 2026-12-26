# Cloud Back-Office Route Audit (Golden Catalog vs Angular routes)

- Catalog content hash: `741531b4bff5230675bfaa8bcb49d3527da4c1fec90a8c270abc301189e64955` (schema v1)
- Live Cloud navigable routes: 171 (+84 redirects)
- Catalog Cloud BO entries: 160 (153 unique routes)
- **Result: PASS**

## Broken Cloud BO catalog routes (0)
- none

## Catalog entries with no live Cloud, POS or Mobile route (0)
- none

## Catalog Cloud BO routes that only resolve through a redirect (legacy alias) (0)
- none

## Required listing views missing from Cloud BO catalog (0)
- none

## Cloud BO restaurant entries pointing at /pos-dashboard/* (0)
- none

## Live Cloud navigable listing routes not in catalog (0)
- none

## Internal (edit/new/create/detail) live routes not in catalog (14) — informational
- `/admin/organizations/:id/edit`
- `/admin/tenants/config/:id`
- `/auth/login`
- `/inventory/edit-product/:id`
- `/pos-dashboard/cashcollection/detail`
- `/products/brands/edit/:id`
- `/products/categories/edit/:id`
- `/products/edit`
- `/products/edit/:id`
- `/products/new`
- `/products/price-lists/edit/:id`
- `/restaurant/catalog/promotion/create`
- `/restaurant/catalog/promotion/edit/:id`
- `/suppliers/priceContract/edit/:id`

## POS-dashboard screens not in catalog (2) — POS surface, informational
- `/pos-dashboard/active-orders`
- `/pos-dashboard/restaurant-tables`

## Duplicate catalog routes (7) — informational
- `/admin/organizations/approvals`: organizations>org_approvals, organizations>org_approvals>pending_approvals
- `/admin/ui-modules/permissions`: admin>ui_modules, admin>ui_modules>permissions_manage
- `/inventory/overview/levels`: inventory>inventory_overview, inventory>inventory_overview>stock_levels
- `/pos-dashboard/pos`: pos>pos_dashboard>pos_pos, pos>pos_home
- `/products/list`: products>products, inventory>inventory_products
- `/reports/valuation`: reports>report_inventory, reports>report_inventory>valuation
- `/restaurant/dining/table`: restaurant>restaurant_dining, restaurant>restaurant_dining>restaurant_tables
