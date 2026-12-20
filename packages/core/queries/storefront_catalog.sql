-- =====================================================
-- STOREFRONT CATALOG QUERIES (SQLC)  -- tenant database
-- =====================================================
-- File: queries/storefront_catalog.sql
-- Public catalog read surface for headless storefront apps.
-- MUST NOT expose cost_price, supplier, or internal metadata.

-- name: ListStorefrontCatalogProducts :many
-- One row per active product x active variant (variant columns NULL for
-- simple products). Price = cheapest active variant/price-list price;
-- stock = sum of available quantity across stores.
SELECT
    p.id                AS product_id,
    p.sku               AS sku,
    p.name              AS name,
    p.description       AS description,
    pc.name             AS category_name,
    b.name              AS brand_name,
    v.id                AS variant_id,
    v.variant_sku       AS variant_sku,
    v.variant_name      AS variant_name,
    COALESCE((
        SELECT MIN(pp.price)
        FROM product_prices pp
        WHERE pp.product_id = p.id
          AND pp.is_active = true
          AND (pp.product_variant_id IS NULL OR pp.product_variant_id = v.id)
          AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
          AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
    ), 0)::numeric      AS price,
    COALESCE((
        SELECT SUM(s.quantity_available)
        FROM inventory_stock s
        WHERE s.product_id = p.id
          AND (s.product_variant_id IS NULL OR s.product_variant_id = v.id)
    ), 0)::numeric      AS quantity_available
FROM products p
LEFT JOIN product_categories pc ON pc.id = p.category_id
LEFT JOIN brands b ON b.id = p.brand_id
LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_active = true
WHERE p.organization_id = $1
  AND p.is_active = true
  AND p.is_sellable = true
ORDER BY p.name, v.variant_name
LIMIT $2 OFFSET $3;

-- name: CountStorefrontCatalogProducts :one
SELECT COUNT(*) FROM products p
WHERE p.organization_id = $1
  AND p.is_active = true
  AND p.is_sellable = true;
