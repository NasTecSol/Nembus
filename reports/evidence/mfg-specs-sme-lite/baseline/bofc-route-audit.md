# Cloud Back-Office Route Audit (Golden Catalog vs Angular routes)

- Catalog content hash: `ebc56e53d981f797d205338c1dc3ccd829b394466933fc61671990f3fa56f3a2` (schema v1)
- Live Cloud navigable routes: 225 (+610 redirects)
- Catalog Cloud BO entries: 166 (159 unique routes)
- **Result: FAIL**

## Broken Cloud BO catalog routes (0)
- none

## Catalog entries with no live Cloud, POS or Mobile route (0)
- none

## Catalog Cloud BO routes that only resolve through a redirect (legacy alias) (7)
- `/manufacturing/spec-templates` — manufacturing_specs>spec_templates (surface=both)
- `/manufacturing/boms` — manufacturing_specs>bom_templates (surface=both)
- `/manufacturing/work-orders` — manufacturing_specs>work_orders (surface=both)
- `/manufacturing/work-order-stages` — manufacturing_specs>work_order_stages (surface=both)
- `/storefront/products` — storefront>product_catalog (surface=both)
- `/storefront/spec-profiles` — storefront>spec_profiles (surface=both)
- `/storefront/orders/production` — storefront>order_production (surface=both)

## Required listing views missing from Cloud BO catalog (0)
- none

## Cloud BO restaurant entries pointing at /pos-dashboard/* (0)
- none

## Live Cloud navigable listing routes not in catalog (22)
- `/admin/roles/permissions`
- `/manufacturing/boms/list`
- `/manufacturing/work-order-stages/list`
- `/manufacturing/work-orders/list`
- `/storefront/orders/production/brands/list`
- `/storefront/orders/production/categories/list`
- `/storefront/orders/production/import`
- `/storefront/orders/production/list`
- `/storefront/orders/production/price-lists/list`
- `/storefront/orders/production/uom`
- `/storefront/products/brands/list`
- `/storefront/products/categories/list`
- `/storefront/products/import`
- `/storefront/products/list`
- `/storefront/products/price-lists/list`
- `/storefront/products/uom`
- `/storefront/spec-profiles/brands/list`
- `/storefront/spec-profiles/categories/list`
- `/storefront/spec-profiles/import`
- `/storefront/spec-profiles/list`
- `/storefront/spec-profiles/price-lists/list`
- `/storefront/spec-profiles/uom`

## Internal (edit/new/create/detail) live routes not in catalog (47) — informational
- `/admin/organizations/:id/edit`
- `/admin/tenants/config/:id`
- `/auth/login`
- `/inventory/edit-product/:id`
- `/manufacturing/boms/edit/:id`
- `/manufacturing/boms/new`
- `/manufacturing/work-order-stages/edit/:id`
- `/manufacturing/work-order-stages/new`
- `/manufacturing/work-orders/edit/:id`
- `/manufacturing/work-orders/new`
- `/pos-dashboard/cashcollection/detail`
- `/products/brands/edit/:id`
- `/products/categories/edit/:id`
- `/products/edit`
- `/products/edit/:id`
- `/products/new`
- `/products/price-lists/edit/:id`
- `/restaurant/catalog/promotion/create`
- `/restaurant/catalog/promotion/edit/:id`
- `/storefront/orders/production/brands/edit/:id`
- `/storefront/orders/production/brands/new`
- `/storefront/orders/production/categories/edit/:id`
- `/storefront/orders/production/categories/new`
- `/storefront/orders/production/edit`
- `/storefront/orders/production/edit/:id`
- `/storefront/orders/production/new`
- `/storefront/orders/production/price-lists/edit/:id`
- `/storefront/orders/production/price-lists/new`
- `/storefront/products/brands/edit/:id`
- `/storefront/products/brands/new`
- `/storefront/products/categories/edit/:id`
- `/storefront/products/categories/new`
- `/storefront/products/edit`
- `/storefront/products/edit/:id`
- `/storefront/products/new`
- `/storefront/products/price-lists/edit/:id`
- `/storefront/products/price-lists/new`
- `/storefront/spec-profiles/brands/edit/:id`
- `/storefront/spec-profiles/brands/new`
- `/storefront/spec-profiles/categories/edit/:id`
- `/storefront/spec-profiles/categories/new`
- `/storefront/spec-profiles/edit`
- `/storefront/spec-profiles/edit/:id`
- `/storefront/spec-profiles/new`
- `/storefront/spec-profiles/price-lists/edit/:id`
- `/storefront/spec-profiles/price-lists/new`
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
