-- =====================================================
-- WORK ORDER MATERIAL ISSUES / PLANNING
-- =====================================================

-- name: CreateWorkOrderMaterialIssue :one
INSERT INTO work_order_material_issues (
    organization_id,
    work_order_id,
    bom_line_id,
    product_id,
    product_variant_id,
    store_id,
    uom_id,
    quantity_planned,
    quantity_reserved,
    quantity_issued,
    quantity_scrapped,
    unit_cost,
    total_cost,
    stock_reservation_id,
    stock_movement_id,
    status,
    issued_at,
    issued_by,
    notes,
    metadata
) VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20
) RETURNING *;

-- name: GetWorkOrderMaterialIssueByID :one
SELECT * FROM work_order_material_issues
WHERE id = $1 AND organization_id = $2;

-- name: ListWorkOrderMaterialIssues :many
SELECT
    mi.*,
    p.name AS product_name,
    p.sku AS product_sku,
    pv.variant_name AS product_variant_name,
    uom.name AS uom_name,
    uom.code AS uom_code
FROM work_order_material_issues mi
JOIN products p ON p.id = mi.product_id
LEFT JOIN product_variants pv ON pv.id = mi.product_variant_id
LEFT JOIN units_of_measure uom ON uom.id = mi.uom_id
WHERE mi.organization_id = $1 AND mi.work_order_id = $2
ORDER BY mi.created_at ASC, mi.id ASC;

-- name: UpdateWorkOrderMaterialIssue :one
UPDATE work_order_material_issues
SET
    quantity_planned = $3,
    quantity_reserved = $4,
    quantity_issued = $5,
    quantity_scrapped = $6,
    unit_cost = $7,
    total_cost = $8,
    stock_reservation_id = $9,
    stock_movement_id = $10,
    status = $11,
    issued_at = $12,
    issued_by = $13,
    notes = $14,
    metadata = $15,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: DeleteWorkOrderMaterialIssuesByWorkOrder :exec
DELETE FROM work_order_material_issues
WHERE organization_id = $1 AND work_order_id = $2;

-- name: GetBOMCostEstimate :many
SELECT
    bl.id AS bom_line_id,
    bl.component_product_id,
    bl.component_variant_id,
    bl.quantity,
    bl.scrap_percentage,
    bl.uom_id,
    p.name AS component_product_name,
    p.sku AS component_product_sku,
    COALESCE((
        SELECT pp.price
        FROM product_prices pp
        WHERE pp.product_id = bl.component_product_id
          AND (bl.component_variant_id IS NULL OR pp.product_variant_id = bl.component_variant_id OR pp.product_variant_id IS NULL)
          AND pp.is_active = true
        ORDER BY CASE WHEN pp.product_variant_id = bl.component_variant_id THEN 0 ELSE 1 END,
                 pp.updated_at DESC NULLS LAST, pp.id DESC
        LIMIT 1
    ), 0)::numeric AS unit_cost
FROM bom_lines bl
JOIN products p ON p.id = bl.component_product_id
WHERE bl.bom_template_id = $1 AND bl.organization_id = $2
ORDER BY bl.sort_order ASC, bl.created_at ASC;
