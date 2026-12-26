-- =====================================================
-- BOM TEMPLATES & BOM LINES
-- =====================================================

-- name: CreateBOMTemplate :one
INSERT INTO bom_templates (
    organization_id,
    product_id,
    product_variant_id,
    code,
    name,
    version,
    is_default,
    output_quantity,
    output_uom_id,
    metadata,
    created_by
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
) RETURNING *;

-- name: GetBOMTemplateByID :one
SELECT * FROM bom_templates
WHERE id = $1 AND organization_id = $2;

-- name: ListBOMTemplatesByProduct :many
SELECT * FROM bom_templates
WHERE organization_id = $1
  AND product_id = $2
ORDER BY is_default DESC, version DESC, code ASC;

-- name: GetDefaultBOMByProduct :one
SELECT * FROM bom_templates
WHERE organization_id = $1
  AND product_id = $2
  AND is_active = true
  AND is_default = true
  AND (
      (sqlc.narg('product_variant_id')::int IS NOT NULL AND product_variant_id = sqlc.narg('product_variant_id')::int)
      OR product_variant_id IS NULL
  )
ORDER BY
    CASE WHEN sqlc.narg('product_variant_id')::int IS NOT NULL AND product_variant_id = sqlc.narg('product_variant_id')::int THEN 0 ELSE 1 END,
    version DESC
LIMIT 1;

-- name: UpdateBOMTemplate :one
UPDATE bom_templates
SET
    code = $3,
    name = $4,
    version = $5,
    is_default = $6,
    output_quantity = $7,
    output_uom_id = $8,
    is_active = $9,
    metadata = $10,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: ClearDefaultBOMTemplatesByProduct :exec
UPDATE bom_templates
SET is_default = false, updated_at = CURRENT_TIMESTAMP
WHERE organization_id = $1
  AND product_id = $2
  AND id <> $3
  AND is_default = true;

-- name: DeleteBOMTemplate :exec
DELETE FROM bom_templates
WHERE id = $1 AND organization_id = $2;

-- -----------------------------------------------------
-- BOM lines
-- -----------------------------------------------------

-- name: CreateBOMLine :one
INSERT INTO bom_lines (
    bom_template_id,
    organization_id,
    component_product_id,
    component_variant_id,
    quantity,
    uom_id,
    scrap_percentage,
    is_optional,
    sort_order,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
) RETURNING *;

-- name: GetBOMLineByID :one
SELECT * FROM bom_lines
WHERE id = $1 AND organization_id = $2;

-- name: ListBOMLinesByBOM :many
SELECT
    bl.*,
    p.name AS component_product_name,
    p.sku AS component_product_sku,
    pv.variant_name AS component_variant_name,
    pv.variant_sku AS component_variant_sku,
    uom.name AS uom_name,
    uom.code AS uom_code
FROM bom_lines bl
JOIN products p ON p.id = bl.component_product_id
LEFT JOIN product_variants pv ON pv.id = bl.component_variant_id
LEFT JOIN units_of_measure uom ON uom.id = bl.uom_id
WHERE bl.bom_template_id = $1
  AND bl.organization_id = $2
ORDER BY bl.sort_order ASC, bl.created_at ASC;

-- name: UpdateBOMLine :one
UPDATE bom_lines
SET
    component_product_id = $3,
    component_variant_id = $4,
    quantity = $5,
    uom_id = $6,
    scrap_percentage = $7,
    is_optional = $8,
    sort_order = $9,
    metadata = $10,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: DeleteBOMLine :exec
DELETE FROM bom_lines
WHERE id = $1 AND organization_id = $2;

-- name: DeleteBOMLinesByBOM :exec
DELETE FROM bom_lines
WHERE bom_template_id = $1 AND organization_id = $2;

-- name: ListBOMComponentTreeProductIDs :many
WITH RECURSIVE tree AS (
    SELECT bl.component_product_id AS product_id
    FROM bom_templates bt
    JOIN bom_lines bl ON bl.bom_template_id = bt.id
    WHERE bt.organization_id = $1 AND bt.product_id = $2
    UNION
    SELECT bl2.component_product_id AS product_id
    FROM tree t
    JOIN bom_templates bt2
      ON bt2.product_id = t.product_id
     AND bt2.organization_id = $1
    JOIN bom_lines bl2 ON bl2.bom_template_id = bt2.id
)
SELECT product_id FROM tree;
