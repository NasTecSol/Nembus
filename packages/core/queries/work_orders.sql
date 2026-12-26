-- =====================================================
-- WORK ORDER STAGES, WORK ORDERS & STAGE HISTORY
-- =====================================================

-- -----------------------------------------------------
-- Work order stages
-- -----------------------------------------------------

-- name: CreateWorkOrderStage :one
INSERT INTO work_order_stages (
    organization_id,
    code,
    name,
    description,
    sort_order,
    is_initial,
    is_terminal,
    allowed_next,
    default_notify_customer,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
) RETURNING *;

-- name: GetWorkOrderStageByID :one
SELECT * FROM work_order_stages
WHERE id = $1 AND organization_id = $2;

-- name: GetWorkOrderStageByCode :one
SELECT * FROM work_order_stages
WHERE organization_id = $1 AND code = $2;

-- name: GetInitialWorkOrderStage :one
SELECT * FROM work_order_stages
WHERE organization_id = $1 AND is_initial = true AND is_active = true
ORDER BY sort_order ASC
LIMIT 1;

-- name: ListWorkOrderStagesByOrg :many
SELECT * FROM work_order_stages
WHERE organization_id = $1
ORDER BY sort_order ASC, code ASC;

-- name: ListActiveWorkOrderStagesByOrg :many
SELECT * FROM work_order_stages
WHERE organization_id = $1 AND is_active = true
ORDER BY sort_order ASC, code ASC;

-- name: UpdateWorkOrderStage :one
UPDATE work_order_stages
SET
    name = $3,
    description = $4,
    sort_order = $5,
    is_initial = $6,
    is_terminal = $7,
    allowed_next = $8,
    default_notify_customer = $9,
    is_active = $10,
    metadata = $11,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: DeleteWorkOrderStage :exec
DELETE FROM work_order_stages
WHERE id = $1 AND organization_id = $2;

-- -----------------------------------------------------
-- Work orders
-- -----------------------------------------------------

-- name: CreateWorkOrder :one
INSERT INTO work_orders (
    organization_id,
    store_id,
    work_order_number,
    sales_order_id,
    sales_order_line_id,
    customer_id,
    product_id,
    product_variant_id,
    bom_template_id,
    spec_template_id,
    customer_spec_profile_id,
    stage_id,
    stage_code,
    status,
    quantity,
    uom_id,
    spec_snapshot,
    price_adjustment,
    lead_time_days,
    due_date,
    notes,
    metadata,
    created_by
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23
) RETURNING *;

-- name: GetWorkOrderByID :one
SELECT * FROM work_orders
WHERE id = $1 AND organization_id = $2;

-- name: GetWorkOrderWithDetails :one
SELECT
    wo.*,
    p.name AS product_name,
    p.sku AS product_sku,
    pv.variant_name AS product_variant_name,
    pv.variant_sku AS product_variant_sku,
    c.name AS customer_name,
    bp.name AS partner_name,
    bp.code AS partner_code,
    st.name AS stage_name,
    st.is_terminal AS stage_is_terminal,
    po.po_number AS service_po_number,
    u.username AS created_by_name
FROM work_orders wo
JOIN products p ON p.id = wo.product_id
LEFT JOIN product_variants pv ON pv.id = wo.product_variant_id
LEFT JOIN customers c ON c.id = wo.customer_id
LEFT JOIN business_partners bp ON bp.id = wo.partner_id
LEFT JOIN work_order_stages st ON st.id = wo.stage_id
LEFT JOIN purchase_orders po ON po.id = wo.service_po_id
LEFT JOIN users u ON u.id = wo.created_by
WHERE wo.id = $1 AND wo.organization_id = $2;

-- name: ListWorkOrdersByOrg :many
SELECT
    wo.*,
    p.name AS product_name,
    p.sku AS product_sku,
    pv.variant_name AS product_variant_name,
    pv.variant_sku AS product_variant_sku,
    c.name AS customer_name,
    bp.name AS partner_name,
    bp.code AS partner_code,
    st.name AS stage_name,
    st.is_terminal AS stage_is_terminal,
    po.po_number AS service_po_number,
    u.username AS created_by_name
FROM work_orders wo
JOIN products p ON p.id = wo.product_id
LEFT JOIN product_variants pv ON pv.id = wo.product_variant_id
LEFT JOIN customers c ON c.id = wo.customer_id
LEFT JOIN business_partners bp ON bp.id = wo.partner_id
LEFT JOIN work_order_stages st ON st.id = wo.stage_id
LEFT JOIN purchase_orders po ON po.id = wo.service_po_id
LEFT JOIN users u ON u.id = wo.created_by
WHERE wo.organization_id = $1
  AND (sqlc.narg('status')::varchar IS NULL OR wo.status = sqlc.narg('status')::varchar)
  AND (sqlc.narg('stage_code')::varchar IS NULL OR wo.stage_code = sqlc.narg('stage_code')::varchar)
  AND (sqlc.narg('store_id')::int IS NULL OR wo.store_id = sqlc.narg('store_id')::int)
  AND (sqlc.narg('sales_order_id')::uuid IS NULL OR wo.sales_order_id = sqlc.narg('sales_order_id')::uuid)
  AND (sqlc.narg('partner_id')::int IS NULL OR wo.partner_id = sqlc.narg('partner_id')::int)
ORDER BY wo.created_at DESC
LIMIT sqlc.arg('limit') OFFSET sqlc.arg('offset');

-- name: ListWorkOrdersBySalesOrder :many
SELECT * FROM work_orders
WHERE organization_id = $1 AND sales_order_id = $2
ORDER BY created_at ASC;

-- name: ListOpenWorkOrdersBySalesOrder :many
SELECT * FROM work_orders
WHERE organization_id = $1
  AND sales_order_id = $2
  AND status IN ('draft', 'open', 'in_progress', 'on_hold')
ORDER BY created_at ASC;

-- name: TransitionWorkOrderStage :one
UPDATE work_orders
SET
    stage_id = $3,
    stage_code = $4,
    status = $5,
    started_at = CASE
        WHEN $5 IN ('in_progress', 'open') AND started_at IS NULL THEN CURRENT_TIMESTAMP
        ELSE started_at
    END,
    completed_at = CASE
        WHEN $5 IN ('completed', 'cancelled') THEN CURRENT_TIMESTAMP
        ELSE completed_at
    END,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: AssignWorkOrderPartner :one
UPDATE work_orders
SET
    partner_id = $3,
    service_po_id = $4,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: UpdateWorkOrder :one
UPDATE work_orders
SET
    quantity = $3,
    uom_id = $4,
    bom_template_id = $5,
    due_date = $6,
    lead_time_days = $7,
    price_adjustment = $8,
    notes = $9,
    metadata = $10,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: DeleteWorkOrder :exec
DELETE FROM work_orders
WHERE id = $1 AND organization_id = $2;

-- -----------------------------------------------------
-- Work order stage history
-- -----------------------------------------------------

-- name: CreateWorkOrderStageHistory :one
INSERT INTO work_order_stage_history (
    organization_id,
    work_order_id,
    from_stage_id,
    to_stage_id,
    from_stage_code,
    to_stage_code,
    from_status,
    to_status,
    notes,
    notify_customer,
    changed_by,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
) RETURNING *;

-- name: ListWorkOrderStageHistory :many
SELECT
    h.*,
    u.username AS changed_by_name
FROM work_order_stage_history h
LEFT JOIN users u ON u.id = h.changed_by
WHERE h.organization_id = $1
  AND h.work_order_id = $2
ORDER BY h.changed_at DESC, h.id DESC;
