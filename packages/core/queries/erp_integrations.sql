-- =====================================================
-- PROVIDER-AGNOSTIC ERP INTEGRATION QUERIES
-- =====================================================

-- name: GetERPIntegration :one
SELECT * FROM erp_integrations
WHERE organization_id = $1 AND provider = $2
LIMIT 1;

-- name: UpsertERPIntegration :one
INSERT INTO erp_integrations (
    organization_id,
    provider,
    is_enabled,
    config_version,
    downstream_interval_sec,
    upstream_interval_sec,
    reconciliation_interval_sec,
    default_settings,
    updated_at
) VALUES (
    $1, $2, $3, 1, $4, $5, $6, $7, CURRENT_TIMESTAMP
)
ON CONFLICT (organization_id, provider) DO UPDATE SET
    is_enabled = EXCLUDED.is_enabled,
    config_version = erp_integrations.config_version + 1,
    downstream_interval_sec = EXCLUDED.downstream_interval_sec,
    upstream_interval_sec = EXCLUDED.upstream_interval_sec,
    reconciliation_interval_sec = EXCLUDED.reconciliation_interval_sec,
    default_settings = EXCLUDED.default_settings,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: BumpERPIntegrationVersion :one
UPDATE erp_integrations
SET config_version = config_version + 1,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1
RETURNING config_version;

-- name: ListERPStoreMappings :many
SELECT
    m.*,
    s.code AS store_code,
    s.name AS store_name,
    s.default_sales_price_list_id,
    COALESCE(pl.code, '')::text AS default_sales_price_list_code
FROM erp_store_mappings m
JOIN stores s ON s.id = m.store_id
LEFT JOIN price_lists pl ON pl.id = s.default_sales_price_list_id
WHERE m.erp_integration_id = $1
ORDER BY m.store_id ASC;

-- name: UpsertERPStoreMapping :one
INSERT INTO erp_store_mappings (
    erp_integration_id,
    store_id,
    is_sync_enabled,
    external_warehouse_code,
    external_branch_id,
    default_customer_code,
    invoice_series,
    credit_memo_series,
    payment_series,
    cash_account,
    card_account,
    bank_transfer_account,
    credit_card_code,
    payment_method_code,
    payment_accounts,
    metadata,
    updated_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, CURRENT_TIMESTAMP
)
ON CONFLICT (erp_integration_id, store_id) DO UPDATE SET
    is_sync_enabled = EXCLUDED.is_sync_enabled,
    external_warehouse_code = EXCLUDED.external_warehouse_code,
    external_branch_id = EXCLUDED.external_branch_id,
    default_customer_code = EXCLUDED.default_customer_code,
    invoice_series = EXCLUDED.invoice_series,
    credit_memo_series = EXCLUDED.credit_memo_series,
    payment_series = EXCLUDED.payment_series,
    cash_account = EXCLUDED.cash_account,
    card_account = EXCLUDED.card_account,
    bank_transfer_account = EXCLUDED.bank_transfer_account,
    credit_card_code = EXCLUDED.credit_card_code,
    payment_method_code = EXCLUDED.payment_method_code,
    payment_accounts = EXCLUDED.payment_accounts,
    metadata = EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: ListERPDomainPolicies :many
SELECT * FROM erp_domain_policies
WHERE erp_integration_id = $1
ORDER BY domain ASC;

-- name: UpsertERPDomainPolicy :one
INSERT INTO erp_domain_policies (
    erp_integration_id,
    domain,
    direction,
    conflict_policy,
    options,
    updated_at
) VALUES (
    $1, $2, $3, $4, $5, CURRENT_TIMESTAMP
)
ON CONFLICT (erp_integration_id, domain) DO UPDATE SET
    direction = EXCLUDED.direction,
    conflict_policy = EXCLUDED.conflict_policy,
    options = EXCLUDED.options,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: GetERPEntitySyncState :one
SELECT * FROM erp_entity_sync_state
WHERE erp_integration_id = $1 AND entity_type = $2 AND entity_id = $3
LIMIT 1;

-- name: GetERPEntitySyncStateByExternalID :one
SELECT * FROM erp_entity_sync_state
WHERE erp_integration_id = $1 AND entity_type = $2 AND external_id = $3
LIMIT 1;

-- name: UpsertERPEntitySyncState :one
INSERT INTO erp_entity_sync_state (
    erp_integration_id,
    entity_type,
    entity_id,
    external_id,
    sync_status,
    last_direction,
    payload_hash,
    last_synced_at,
    retry_count,
    quarantine_until,
    last_error,
    updated_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP
)
ON CONFLICT (erp_integration_id, entity_type, entity_id) DO UPDATE SET
    external_id = COALESCE(NULLIF(EXCLUDED.external_id, ''), erp_entity_sync_state.external_id),
    sync_status = EXCLUDED.sync_status,
    last_direction = COALESCE(NULLIF(EXCLUDED.last_direction, ''), erp_entity_sync_state.last_direction),
    payload_hash = COALESCE(NULLIF(EXCLUDED.payload_hash, ''), erp_entity_sync_state.payload_hash),
    last_synced_at = COALESCE(EXCLUDED.last_synced_at, erp_entity_sync_state.last_synced_at),
    retry_count = EXCLUDED.retry_count,
    quarantine_until = EXCLUDED.quarantine_until,
    last_error = EXCLUDED.last_error,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: ListPendingERPEntities :many
SELECT * FROM erp_entity_sync_state
WHERE erp_integration_id = $1
  AND entity_type = $2
  AND sync_status IN ('pending_push', 'failed')
  AND (quarantine_until IS NULL OR quarantine_until <= CURRENT_TIMESTAMP)
ORDER BY updated_at ASC
LIMIT $3;

-- name: ListEnabledERPIntegrationsByOrg :many
SELECT * FROM erp_integrations
WHERE organization_id = $1 AND is_enabled = true
ORDER BY id ASC;

-- name: ListDirtyProductsForERP :many
SELECT
    p.id,
    p.organization_id,
    p.sku,
    p.name,
    COALESCE(p.description, '')::text AS description,
    COALESCE(pc.code, '')::text AS category_code,
    COALESCE(u.code, '')::text AS base_uom_code,
    COALESCE(tc.code, '')::text AS tax_category_code,
    COALESCE(p.is_active, true)::boolean AS is_active,
    COALESCE(p.is_sellable, true)::boolean AS is_sellable,
    COALESCE(p.is_purchasable, true)::boolean AS is_purchasable,
    COALESCE(p.track_inventory, true)::boolean AS track_inventory,
    COALESCE(p.cost_price, 0)::numeric(15,4) AS cost_price,
    COALESCE(es.external_id, '')::text AS external_id,
    COALESCE(es.sync_status, 'pending_push')::text AS sync_status,
    COALESCE(es.payload_hash, '')::text AS payload_hash,
    COALESCE(es.retry_count, 0)::integer AS retry_count
FROM products p
LEFT JOIN product_categories pc ON pc.id = p.category_id
LEFT JOIN units_of_measure u ON u.id = p.base_uom_id
LEFT JOIN tax_categories tc ON tc.id = p.tax_category_id
LEFT JOIN erp_entity_sync_state es
    ON es.erp_integration_id = $1
   AND es.entity_type = 'product'
   AND es.entity_id = p.id::text
WHERE p.organization_id = $2
  AND (
      es.id IS NULL
      OR (
          es.sync_status IN ('pending_push', 'failed')
          AND (es.quarantine_until IS NULL OR es.quarantine_until <= CURRENT_TIMESTAMP)
      )
  )
ORDER BY p.updated_at ASC, p.id ASC
LIMIT $3;

-- name: ListDirtyCustomersForERP :many
SELECT
    c.id,
    c.organization_id,
    c.customer_code,
    c.name,
    COALESCE(c.email, '')::text AS email,
    COALESCE(c.phone, '')::text AS phone,
    COALESCE(c.address, '')::text AS address,
    COALESCE(c.customer_type, 'retail')::text AS customer_type,
    COALESCE(c.credit_limit, 0)::numeric(15,2) AS credit_limit,
    COALESCE(c.is_active, true)::boolean AS is_active,
    COALESCE(c.metadata, '{}'::jsonb) AS metadata,
    COALESCE(es.external_id, COALESCE(c.metadata->>'sap_card_code', ''))::text AS external_id,
    COALESCE(es.sync_status, 'pending_push')::text AS sync_status,
    COALESCE(es.payload_hash, '')::text AS payload_hash,
    COALESCE(es.retry_count, 0)::integer AS retry_count
FROM customers c
LEFT JOIN erp_entity_sync_state es
    ON es.erp_integration_id = $1
   AND es.entity_type = 'customer'
   AND es.entity_id = c.id::text
WHERE c.organization_id = $2
  AND (
      es.id IS NULL
      OR (
          es.sync_status IN ('pending_push', 'failed')
          AND (es.quarantine_until IS NULL OR es.quarantine_until <= CURRENT_TIMESTAMP)
      )
  )
ORDER BY c.updated_at ASC, c.id ASC
LIMIT $3;

-- name: GetCustomerForERPPush :one
SELECT
    c.id,
    c.organization_id,
    c.customer_code,
    c.name,
    COALESCE(c.email, '')::text AS email,
    COALESCE(c.phone, '')::text AS phone,
    COALESCE(c.address, '')::text AS address,
    COALESCE(c.customer_type, 'retail')::text AS customer_type,
    COALESCE(c.credit_limit, 0)::numeric(15,2) AS credit_limit,
    COALESCE(c.is_active, true)::boolean AS is_active,
    COALESCE(c.metadata, '{}'::jsonb) AS metadata,
    COALESCE(es.external_id, COALESCE(c.metadata->>'sap_card_code', ''))::text AS external_id,
    COALESCE(es.sync_status, 'pending_push')::text AS sync_status,
    COALESCE(es.payload_hash, '')::text AS payload_hash,
    COALESCE(es.retry_count, 0)::integer AS retry_count
FROM customers c
LEFT JOIN erp_entity_sync_state es
    ON es.erp_integration_id = $1
   AND es.entity_type = 'customer'
   AND es.entity_id = c.id::text
WHERE c.id = $2
LIMIT 1;

-- name: UpsertCustomerFromERP :one
INSERT INTO customers (
    organization_id,
    customer_code,
    name,
    email,
    phone,
    address,
    customer_type,
    credit_limit,
    is_active,
    metadata,
    updated_at
) VALUES (
    $1, $2, $3, NULLIF($4, ''), NULLIF($5, ''), NULLIF($6, ''), COALESCE(NULLIF($7, ''), 'retail'), $8, $9, $10, CURRENT_TIMESTAMP
)
ON CONFLICT (organization_id, customer_code) DO UPDATE SET
    name = EXCLUDED.name,
    email = COALESCE(EXCLUDED.email, customers.email),
    phone = COALESCE(EXCLUDED.phone, customers.phone),
    address = COALESCE(EXCLUDED.address, customers.address),
    credit_limit = EXCLUDED.credit_limit,
    is_active = EXCLUDED.is_active,
    metadata = customers.metadata || EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: UpdateCustomerExternalCodeMetadata :exec
UPDATE customers
SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('sap_card_code', $2::text),
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1;

-- =====================================================
-- PHASE 4: VENDORS, MULTI-STORE STOCK, PO & GRN QUERIES
-- =====================================================

-- name: UpsertVendorFromERP :one
INSERT INTO business_partners (
    organization_id,
    code,
    name,
    partner_role,
    tax_id,
    currency_code,
    credit_limit,
    is_active,
    metadata,
    updated_at
) VALUES (
    $1, $2, $3, 'supplier', NULLIF($4, ''), COALESCE(NULLIF($5, ''), 'SAR'), $6, $7, $8, CURRENT_TIMESTAMP
)
ON CONFLICT (code) DO UPDATE SET
    name = EXCLUDED.name,
    tax_id = COALESCE(EXCLUDED.tax_id, business_partners.tax_id),
    credit_limit = EXCLUDED.credit_limit,
    is_active = EXCLUDED.is_active,
    metadata = business_partners.metadata || EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: GetProductIDBySKUForERP :one
SELECT id FROM products
WHERE organization_id = $1 AND sku = $2
LIMIT 1;

-- name: GetBusinessPartnerIDByCodeForERP :one
SELECT id FROM business_partners
WHERE code = $1
LIMIT 1;

-- name: UpsertStoreInventoryStockFromERP :exec
WITH updated AS (
    UPDATE inventory_stock
    SET quantity_on_hand = $3,
        quantity_allocated = $4,
        quantity_available = GREATEST(0, $3 - $4),
        quantity_on_order = $5,
        updated_at = CURRENT_TIMESTAMP
    WHERE product_id = $1
      AND store_id = $2
      AND product_variant_id IS NULL
      AND storage_location_id IS NULL
    RETURNING id
)
INSERT INTO inventory_stock (
    product_id,
    store_id,
    quantity_on_hand,
    quantity_allocated,
    quantity_available,
    quantity_on_order,
    updated_at
)
SELECT $1, $2, $3, $4, GREATEST(0, $3 - $4), $5, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM updated);

-- name: ListDirtyPurchaseOrdersForERP :many
SELECT
    po.id,
    po.organization_id,
    po.po_number,
    po.store_id,
    po.po_date,
    po.expected_delivery_date,
    COALESCE(po.status, 'draft')::text AS status,
    COALESCE(po.total_amount, 0)::numeric(15,2) AS total_amount,
    bp.code AS vendor_code,
    bp.name AS vendor_name,
    COALESCE(sm.external_warehouse_code, '')::text AS external_warehouse_code,
    sm.external_branch_id,
    COALESCE(es.external_id, '')::text AS external_id,
    COALESCE(es.sync_status, 'pending_push')::text AS sync_status,
    COALESCE(es.payload_hash, '')::text AS payload_hash,
    COALESCE(es.retry_count, 0)::integer AS retry_count
FROM purchase_orders po
JOIN business_partners bp ON bp.id = po.partner_id
LEFT JOIN erp_store_mappings sm
    ON sm.erp_integration_id = $1
   AND sm.store_id = po.store_id
LEFT JOIN erp_entity_sync_state es
    ON es.erp_integration_id = $1
   AND es.entity_type = 'purchase_order'
   AND es.entity_id = po.id::text
WHERE po.organization_id = $2
  AND LOWER(COALESCE(po.status, 'draft')) NOT IN ('draft', 'cancelled')
  AND (
      es.id IS NULL
      OR (
          es.sync_status IN ('pending_push', 'failed')
          AND (es.quarantine_until IS NULL OR es.quarantine_until <= CURRENT_TIMESTAMP)
      )
  )
ORDER BY po.updated_at ASC, po.id ASC
LIMIT $3;

-- name: ListPurchaseOrderLinesForERP :many
SELECT
    pol.id,
    pol.purchase_order_id,
    pol.product_id,
    p.sku AS product_sku,
    p.name AS product_name,
    pol.quantity,
    pol.unit_price,
    COALESCE(pol.line_number, 0)::integer AS line_number
FROM purchase_order_lines pol
JOIN products p ON p.id = pol.product_id
WHERE pol.purchase_order_id = $1
ORDER BY COALESCE(pol.line_number, pol.id) ASC;

-- name: ListDirtyGoodsReceiptsForERP :many
SELECT
    grn.id,
    grn.organization_id,
    grn.grn_number,
    grn.purchase_order_id,
    grn.store_id,
    grn.receipt_date,
    COALESCE(grn.delivery_note_number, '')::text AS delivery_note_number,
    COALESCE(grn.status, 'posted')::text AS status,
    bp.code AS vendor_code,
    bp.name AS vendor_name,
    COALESCE(sm.external_warehouse_code, '')::text AS external_warehouse_code,
    sm.external_branch_id,
    COALESCE(po_es.external_id, '')::text AS parent_po_external_id,
    COALESCE(es.external_id, '')::text AS external_id,
    COALESCE(es.sync_status, 'pending_push')::text AS sync_status,
    COALESCE(es.payload_hash, '')::text AS payload_hash,
    COALESCE(es.retry_count, 0)::integer AS retry_count
FROM goods_receipt_notes grn
JOIN business_partners bp ON bp.id = grn.partners_id
LEFT JOIN erp_store_mappings sm
    ON sm.erp_integration_id = $1
   AND sm.store_id = grn.store_id
LEFT JOIN erp_entity_sync_state po_es
    ON po_es.erp_integration_id = $1
   AND po_es.entity_type = 'purchase_order'
   AND po_es.entity_id = grn.purchase_order_id::text
LEFT JOIN erp_entity_sync_state es
    ON es.erp_integration_id = $1
   AND es.entity_type = 'goods_receipt'
   AND es.entity_id = grn.id::text
WHERE grn.organization_id = $2
  AND LOWER(COALESCE(grn.status, 'posted')) NOT IN ('draft', 'cancelled')
  AND (
      es.id IS NULL
      OR (
          es.sync_status IN ('pending_push', 'failed')
          AND (es.quarantine_until IS NULL OR es.quarantine_until <= CURRENT_TIMESTAMP)
      )
  )
ORDER BY grn.updated_at ASC, grn.id ASC
LIMIT $3;

-- name: ListGoodsReceiptItemsForERP :many
SELECT
    gi.id,
    gi.grn_id,
    gi.purchase_order_line_id,
    gi.product_id,
    p.sku AS product_sku,
    p.name AS product_name,
    gi.quantity_received,
    COALESCE(gi.unit_cost, 0)::numeric(15,4) AS unit_cost,
    COALESCE(pol.line_number, 0)::integer AS po_line_number
FROM goods_receipt_note_items gi
JOIN products p ON p.id = gi.product_id
LEFT JOIN purchase_order_lines pol ON pol.id = gi.purchase_order_line_id
WHERE gi.grn_id = $1
ORDER BY gi.id ASC;

-- name: UpsertPurchaseOrderFromERP :one
INSERT INTO purchase_orders (
    organization_id,
    po_number,
    partner_id,
    store_id,
    po_date,
    expected_delivery_date,
    status,
    subtotal,
    total_amount,
    metadata,
    updated_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP
)
ON CONFLICT (po_number) DO UPDATE SET
    status = EXCLUDED.status,
    subtotal = EXCLUDED.subtotal,
    total_amount = EXCLUDED.total_amount,
    metadata = purchase_orders.metadata || EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: DeletePurchaseOrderLinesForERP :exec
DELETE FROM purchase_order_lines WHERE purchase_order_id = $1;

-- name: InsertPurchaseOrderLineFromERP :exec
INSERT INTO purchase_order_lines (
    purchase_order_id,
    product_id,
    quantity,
    unit_price,
    subtotal,
    line_total,
    line_number
) VALUES (
    $1, $2, $3, $4, $5, $6, $7
);

-- name: UpsertGoodsReceiptFromERP :one
INSERT INTO goods_receipt_notes (
    organization_id,
    grn_number,
    purchase_order_id,
    partners_id,
    store_id,
    receipt_date,
    delivery_note_number,
    status,
    metadata,
    updated_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP
)
ON CONFLICT (grn_number) DO UPDATE SET
    status = EXCLUDED.status,
    metadata = goods_receipt_notes.metadata || EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: DeleteGoodsReceiptItemsForERP :exec
DELETE FROM goods_receipt_note_items WHERE grn_id = $1;

-- name: InsertGoodsReceiptItemFromERP :exec
INSERT INTO goods_receipt_note_items (
    grn_id,
    product_id,
    quantity_received,
    unit_cost
) VALUES (
    $1, $2, $3, $4
);
