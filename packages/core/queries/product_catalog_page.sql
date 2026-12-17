-- name: GetProductCatalogPage :many
SELECT
    p.id,
    p.name,
    p.sku,
    p.category_id,
    cat.name AS category_name,
    p.brand_id,
    b.name AS brand_name,
    p.base_uom_id,
    u.code AS base_uom_code,
    u.name AS base_uom_name,
    (SELECT COUNT(*)::bigint FROM product_uom_conversions c WHERE c.product_id = p.id) + 1 AS pack_levels,
    (SELECT COUNT(*)::bigint FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true) AS variant_count,
    (SELECT COUNT(*)::bigint FROM product_barcodes pb WHERE pb.product_id = p.id) AS barcode_count,
    (SELECT SUM(s.quantity_on_hand)::numeric FROM inventory_stock s WHERE s.product_id = p.id) AS stock,
    p.is_active,
    p.is_sellable,
    p.updated_at
FROM products p
LEFT JOIN product_categories cat ON cat.id = p.category_id
LEFT JOIN brands b ON b.id = p.brand_id
LEFT JOIN units_of_measure u ON u.id = p.base_uom_id
WHERE p.organization_id = sqlc.arg(organization_id)
  AND (sqlc.narg(q)::text IS NULL OR p.name ILIKE '%' || sqlc.narg(q)::text || '%' OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%')
  AND (sqlc.narg(barcode_prefix)::text IS NULL OR EXISTS (
      SELECT 1 FROM product_barcodes pb
      WHERE pb.product_id = p.id AND pb.barcode LIKE sqlc.narg(barcode_prefix)::text || '%'
  ))
  AND (sqlc.narg(category_id)::int IS NULL OR p.category_id = sqlc.narg(category_id)::int)
  AND (sqlc.narg(brand_id)::int IS NULL OR p.brand_id = sqlc.narg(brand_id)::int)
  AND (sqlc.narg(is_active)::boolean IS NULL OR p.is_active = sqlc.narg(is_active)::boolean)
  AND (sqlc.narg(has_variants)::boolean IS NULL OR
      EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true) = sqlc.narg(has_variants)::boolean)
  AND (sqlc.narg(sellable)::boolean IS NULL OR p.is_sellable = sqlc.narg(sellable)::boolean)
ORDER BY p.name, p.id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountProductCatalogPage :one
SELECT COUNT(*)
FROM products p
WHERE p.organization_id = sqlc.arg(organization_id)
  AND (sqlc.narg(q)::text IS NULL OR p.name ILIKE '%' || sqlc.narg(q)::text || '%' OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%')
  AND (sqlc.narg(barcode_prefix)::text IS NULL OR EXISTS (
      SELECT 1 FROM product_barcodes pb
      WHERE pb.product_id = p.id AND pb.barcode LIKE sqlc.narg(barcode_prefix)::text || '%'
  ))
  AND (sqlc.narg(category_id)::int IS NULL OR p.category_id = sqlc.narg(category_id)::int)
  AND (sqlc.narg(brand_id)::int IS NULL OR p.brand_id = sqlc.narg(brand_id)::int)
  AND (sqlc.narg(is_active)::boolean IS NULL OR p.is_active = sqlc.narg(is_active)::boolean)
  AND (sqlc.narg(has_variants)::boolean IS NULL OR
      EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true) = sqlc.narg(has_variants)::boolean)
  AND (sqlc.narg(sellable)::boolean IS NULL OR p.is_sellable = sqlc.narg(sellable)::boolean);
