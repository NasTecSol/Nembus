-- name: ListProductVariantAxes :many
SELECT id, product_id, name, sort_order, "values", created_at, updated_at
FROM product_variant_axes
WHERE product_id = $1
ORDER BY sort_order, id;

-- name: DeleteProductVariantAxesExcept :exec
DELETE FROM product_variant_axes
WHERE product_id = $1
  AND NOT (name::text = ANY($2::text[]));

-- name: UpsertProductVariantAxis :one
INSERT INTO product_variant_axes (product_id, name, sort_order, "values")
VALUES ($1, $2, $3, $4)
ON CONFLICT (product_id, name) DO UPDATE SET
    sort_order = EXCLUDED.sort_order,
    "values" = EXCLUDED."values",
    updated_at = CURRENT_TIMESTAMP
RETURNING id, product_id, name, sort_order, "values", created_at, updated_at;
