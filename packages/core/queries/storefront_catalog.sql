-- =====================================================
-- STOREFRONT CATALOG QUERIES (SQLC)  -- tenant database
-- =====================================================
-- File: queries/storefront_catalog.sql
-- Public catalog read surface for headless storefront apps.
-- MUST NOT expose cost_price, supplier, or internal metadata to clients.
-- Pricing is resolved deterministically against a single price list (the
-- requested price_list_id, or the active default retail price list when
-- omitted) instead of MIN(pp.price) across all price lists.

-- name: ListStorefrontCatalogProducts :many
-- One row per active product x active variant (variant columns NULL for
-- simple products) for one page of products. Price resolves from the requested
-- price list (or default retail list), falling back to the default retail list;
-- stock = sum of available quantity per variant.
WITH price_list_resolution AS (
    SELECT
        COALESCE(
            sqlc.narg('price_list_id')::integer,
            (
                SELECT pl.id
                FROM price_lists pl
                WHERE pl.is_active = true
                  AND (pl.code = 'RETAIL' OR pl.price_list_type = 'retail')
                ORDER BY pl.is_default DESC, pl.id ASC
                LIMIT 1
            ),
            (
                SELECT pl.id
                FROM price_lists pl
                WHERE pl.is_active = true
                  AND pl.is_default = true
                ORDER BY pl.id ASC
                LIMIT 1
            )
        )::integer AS price_list_id,
        (
            SELECT pl.id
            FROM price_lists pl
            WHERE pl.is_active = true
              AND (pl.code = 'RETAIL' OR pl.price_list_type = 'retail')
            ORDER BY pl.is_default DESC, pl.id ASC
            LIMIT 1
        )::integer AS default_price_list_id
),
paged_products AS (
    SELECT p.id, p.organization_id, p.sku, p.name, p.description,
           p.category_id, p.brand_id, p.metadata, p.track_inventory
    FROM products p
    WHERE p.organization_id = $1
      AND p.is_active = true
      AND p.is_sellable = true
    ORDER BY p.name ASC, p.id ASC
    LIMIT $2 OFFSET $3
)
SELECT
    p.id AS product_id,
    p.sku,
    p.name,
    p.description,
    p.category_id,
    pc.name AS category_name,
    b.name AS brand_name,
    p.metadata AS product_metadata,
    v.id AS variant_id,
    v.variant_sku,
    v.variant_name,
    v.variant_attributes,
    v.metadata AS variant_metadata,
    COALESCE(
        NULLIF(v.metadata->>'compare_at_price', ''),
        NULLIF(v.variant_attributes->>'compare_at_price', ''),
        NULLIF(p.metadata->>'compare_at_price', ''),
        NULLIF(p.metadata->'pricing'->>'compare_at_price', ''),
        ''
    )::text AS compare_at_price,
    COALESCE(
        NULLIF(v.metadata->>'image_url', ''),
        NULLIF(v.variant_attributes->>'image_url', ''),
        NULLIF(p.metadata->>'image_url', ''),
        NULLIF(p.metadata->'images'->>0, ''),
        ''
    )::text AS image_url,
    COALESCE(p.metadata->'images', '[]'::jsonb)::text AS product_images,
    COALESCE(
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.price_list_id
              AND pp.product_variant_id IS NOT DISTINCT FROM v.id
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.price_list_id
              AND pp.product_variant_id IS NULL
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.default_price_list_id
              AND pp.product_variant_id IS NOT DISTINCT FROM v.id
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.default_price_list_id
              AND pp.product_variant_id IS NULL
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        0
    )::numeric AS price,
    COALESCE(
        (SELECT pl.currency_code FROM price_lists pl WHERE pl.id = plr.price_list_id),
        (SELECT pl.currency_code FROM price_lists pl WHERE pl.id = plr.default_price_list_id),
        (SELECT o.currency_code FROM organizations o WHERE o.id = p.organization_id),
        'SAR'
    )::text AS currency_code,
    COALESCE(
        (
            SELECT SUM(s.quantity_available)
            FROM inventory_stock s
            WHERE s.product_id = p.id
              AND s.product_variant_id IS NOT DISTINCT FROM v.id
        ),
        0
    )::numeric AS quantity_available,
    COALESCE(p.track_inventory, true)::boolean AS track_inventory
FROM paged_products p
CROSS JOIN price_list_resolution plr
LEFT JOIN product_categories pc ON pc.id = p.category_id
LEFT JOIN brands b ON b.id = p.brand_id
LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_active = true
ORDER BY p.name ASC, p.id ASC, v.variant_name ASC NULLS FIRST;

-- name: CountStorefrontCatalogProducts :one
SELECT COUNT(*) FROM products p
WHERE p.organization_id = $1
  AND p.is_active = true
  AND p.is_sellable = true;

-- name: ListStorefrontCatalogCategories :many
-- Active categories with the number of sellable products for one organization.
SELECT
    pc.id                   AS category_id,
    pc.name                 AS name,
    pc.code                 AS code,
    pc.parent_category_id   AS parent_category_id,
    COUNT(DISTINCT p.id)    AS product_count
FROM product_categories pc
LEFT JOIN products p ON p.category_id = pc.id
    AND p.organization_id = $1
    AND p.is_active = true
    AND p.is_sellable = true
WHERE pc.is_active = true
GROUP BY pc.id, pc.name, pc.code, pc.parent_category_id
ORDER BY pc.name;

-- name: GetStorefrontCatalogProduct :many
-- One row per active variant for a single sellable product of an organization.
WITH price_list_resolution AS (
    SELECT
        COALESCE(
            sqlc.narg('price_list_id')::integer,
            (
                SELECT pl.id
                FROM price_lists pl
                WHERE pl.is_active = true
                  AND (pl.code = 'RETAIL' OR pl.price_list_type = 'retail')
                ORDER BY pl.is_default DESC, pl.id ASC
                LIMIT 1
            ),
            (
                SELECT pl.id
                FROM price_lists pl
                WHERE pl.is_active = true
                  AND pl.is_default = true
                ORDER BY pl.id ASC
                LIMIT 1
            )
        )::integer AS price_list_id,
        (
            SELECT pl.id
            FROM price_lists pl
            WHERE pl.is_active = true
              AND (pl.code = 'RETAIL' OR pl.price_list_type = 'retail')
            ORDER BY pl.is_default DESC, pl.id ASC
            LIMIT 1
        )::integer AS default_price_list_id
),
target_product AS (
    SELECT p.id, p.organization_id, p.sku, p.name, p.description,
           p.category_id, p.brand_id, p.metadata, p.track_inventory
    FROM products p
    WHERE p.organization_id = $1
      AND p.id = $2
      AND p.is_active = true
      AND p.is_sellable = true
)
SELECT
    p.id AS product_id,
    p.sku,
    p.name,
    p.description,
    p.category_id,
    pc.name AS category_name,
    b.name AS brand_name,
    p.metadata AS product_metadata,
    v.id AS variant_id,
    v.variant_sku,
    v.variant_name,
    v.variant_attributes,
    v.metadata AS variant_metadata,
    COALESCE(
        NULLIF(v.metadata->>'compare_at_price', ''),
        NULLIF(v.variant_attributes->>'compare_at_price', ''),
        NULLIF(p.metadata->>'compare_at_price', ''),
        NULLIF(p.metadata->'pricing'->>'compare_at_price', ''),
        ''
    )::text AS compare_at_price,
    COALESCE(
        NULLIF(v.metadata->>'image_url', ''),
        NULLIF(v.variant_attributes->>'image_url', ''),
        NULLIF(p.metadata->>'image_url', ''),
        NULLIF(p.metadata->'images'->>0, ''),
        ''
    )::text AS image_url,
    COALESCE(p.metadata->'images', '[]'::jsonb)::text AS product_images,
    COALESCE(
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.price_list_id
              AND pp.product_variant_id IS NOT DISTINCT FROM v.id
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.price_list_id
              AND pp.product_variant_id IS NULL
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.default_price_list_id
              AND pp.product_variant_id IS NOT DISTINCT FROM v.id
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        (
            SELECT pp.price
            FROM product_prices pp
            WHERE pp.product_id = p.id
              AND pp.is_active = true
              AND pp.price_list_id = plr.default_price_list_id
              AND pp.product_variant_id IS NULL
              AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
              AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
            ORDER BY pp.min_quantity ASC NULLS LAST, pp.id ASC
            LIMIT 1
        ),
        0
    )::numeric AS price,
    COALESCE(
        (SELECT pl.currency_code FROM price_lists pl WHERE pl.id = plr.price_list_id),
        (SELECT pl.currency_code FROM price_lists pl WHERE pl.id = plr.default_price_list_id),
        (SELECT o.currency_code FROM organizations o WHERE o.id = p.organization_id),
        'SAR'
    )::text AS currency_code,
    COALESCE(
        (
            SELECT SUM(s.quantity_available)
            FROM inventory_stock s
            WHERE s.product_id = p.id
              AND s.product_variant_id IS NOT DISTINCT FROM v.id
        ),
        0
    )::numeric AS quantity_available,
    COALESCE(p.track_inventory, true)::boolean AS track_inventory
FROM target_product p
CROSS JOIN price_list_resolution plr
LEFT JOIN product_categories pc ON pc.id = p.category_id
LEFT JOIN brands b ON b.id = p.brand_id
LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_active = true
ORDER BY v.variant_name ASC NULLS FIRST;
