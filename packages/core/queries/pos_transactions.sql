-- name: GetPosTransaction :one
SELECT * FROM pos_transactions
WHERE id = $1;

-- name: GetPosTransactionBySalesOrderID :one
SELECT * FROM pos_transactions
WHERE sales_order_id = $1
LIMIT 1;

-- name: UpdatePosTransactionPaymentDetails :exec
UPDATE pos_transactions
SET amount_paid = $2,
    change_given = $3,
    status = 'completed',
    metadata = COALESCE(metadata, '{}'::jsonb) || $4::jsonb,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1;

-- name: CreatePosTransaction :one
INSERT INTO pos_transactions (
    transaction_number,
    store_id,
    pos_terminal_id,
    cashier_session_id,
    cashier_id,
    customer_id,
    price_list_id,
    transaction_type,
    transaction_date,
    subtotal,
    tax_amount,
    discount_amount,
    total_amount,
    total_cost,
    status,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6, $7,
    $8, $9, $10, $11, $12, $13, $14, $15, $16
) RETURNING *;

-- name: CreatePosTransactionLine :one
INSERT INTO pos_transaction_lines (
    transaction_id, line_number, product_id, product_variant_id,
    serial_number, batch_number, quantity, uom_id,
    unit_price, discount_amount, tax_amount, subtotal, line_total, cost_price, metadata
) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
RETURNING *;

-- name: CreateRestaurantPosTransactionLine :one
INSERT INTO pos_transaction_lines (
    transaction_id, line_number, product_id, product_variant_id,
    serial_number, batch_number, quantity, uom_id,
    unit_price, discount_amount, tax_amount, subtotal, line_total, cost_price, metadata
) VALUES (
    $1, $2, sqlc.narg('product_id')::int, sqlc.narg('product_variant_id')::int,
    $3, $4, $5, $6,
    $7, $8, $9, $10, $11, $12, $13
)
RETURNING *;


-- name: GetPosTransactionFull :many
SELECT 
    t.id, t.transaction_number, t.transaction_date, t.status,
    t.subtotal, t.tax_amount, t.discount_amount, t.total_amount,
    t.total_cost,
    t.customer_id,
    cashier.first_name || ' ' || cashier.last_name AS cashier_name,
    term.terminal_name,
    sess.session_number,
    cust.name AS customer_name,
    tl.id AS line_id,
    tl.line_number,
    tl.product_id,
    tl.uom_id,
    tl.quantity,
    tl.unit_price,
    tl.discount_amount,
    COALESCE(tl.tax_amount, 0)::numeric AS line_tax_amount,
    COALESCE(tl.subtotal, 0)::numeric AS line_subtotal,
    tl.line_total,
    COALESCE(p.sku, tl.metadata->>'sku', '') AS sku,
    COALESCE(p.name, tl.metadata->>'menu_item_name', tl.metadata->>'product_name', '') AS product_name,
    COALESCE(pb.barcode, '') AS scanned_barcode,
    COALESCE(srl.returned_quantity, 0)::numeric AS returned_quantity,
    COALESCE(NULLIF(u.metadata->>'sap_uom_entry', ''), NULLIF(bu.metadata->>'sap_uom_entry', ''), NULLIF(p.metadata->>'sap_i_uom_entry', ''), '')::text AS sap_uom_entry,
    COALESCE(NULLIF(p.metadata->>'sap_ugp_entry', ''), '')::text AS sap_ugp_entry,
    COALESCE(puc.conversion_factor, 1)::numeric AS uom_conversion_factor,
    (tl.uom_id IS NULL OR tl.uom_id = p.base_uom_id)::boolean AS is_base_uom,
    COALESCE(NULLIF(p.metadata->>'sap_vat_group', ''), tc.code, '')::text AS sap_tax_code,
    COALESCE(
        (SELECT CASE
            WHEN COUNT(*) > 1 THEN 'partial'
            WHEN COUNT(*) = 1 THEN MAX(LOWER(pp.payment_method))
            ELSE NULL
        END
        FROM pos_payments pp WHERE pp.transaction_id = t.id),
        NULLIF(LOWER(so.payment_method), ''),
        ''
    )::text AS payment_method,
    COALESCE(
        (SELECT json_agg(json_build_object(
            'id', pp.id,
            'transaction_id', pp.transaction_id,
            'payment_method', pp.payment_method,
            'payment_gateway', pp.payment_gateway,
            'amount', pp.amount,
            'reference_number', pp.reference_number,
            'rrn', pp.rrn,
            'auth_code', pp.auth_code,
            'card_scheme', pp.card_scheme,
            'masked_pan', pp.masked_pan,
            'status', pp.status,
            'created_at', pp.created_at
        ) ORDER BY pp.created_at)
        FROM pos_payments pp WHERE pp.transaction_id = t.id),
        '[]'::json
    )::jsonb AS payments
FROM pos_transactions t
JOIN cashiers          cshr  ON t.cashier_id         = cshr.id
JOIN users             cashier ON cshr.user_id        = cashier.id
JOIN pos_terminals     term  ON t.pos_terminal_id     = term.id
JOIN cashier_sessions  sess  ON t.cashier_session_id  = sess.id
LEFT JOIN sales_orders_v2 so ON t.sales_order_id      = so.id
LEFT JOIN customers    cust  ON t.customer_id         = cust.id
LEFT JOIN pos_transaction_lines tl   ON tl.transaction_id = t.id
LEFT JOIN products          p     ON tl.product_id         = p.id
LEFT JOIN units_of_measure  u     ON u.id = tl.uom_id
LEFT JOIN units_of_measure  bu    ON bu.id = p.base_uom_id
LEFT JOIN product_uom_conversions puc ON puc.product_id = tl.product_id AND puc.from_uom_id = tl.uom_id AND puc.to_uom_id = p.base_uom_id
LEFT JOIN tax_categories    tc    ON tc.id = p.tax_category_id
LEFT JOIN product_barcodes pb 
    ON pb.product_id = p.id 
   AND pb.is_primary = true
   AND (pb.product_variant_id = tl.product_variant_id OR tl.product_variant_id IS NULL)
LEFT JOIN (
    SELECT original_line_id, SUM(quantity) AS returned_quantity
    FROM sales_return_lines
    WHERE original_line_id IS NOT NULL
    GROUP BY original_line_id
) srl ON srl.original_line_id = tl.id
WHERE t.id = $1
ORDER BY tl.line_number;


-- name: CountPosTransactionsByCashierSession :one
SELECT COUNT(*)
FROM pos_transactions t
WHERE ($1::int = 0 OR t.cashier_id = $1::int)
  AND (sqlc.narg('cashier_session_id')::uuid IS NULL OR t.cashier_session_id = sqlc.narg('cashier_session_id')::uuid)
  AND (sqlc.narg('from_date')::timestamp IS NULL OR t.transaction_date >= sqlc.narg('from_date'))
  AND (sqlc.narg('to_date')::timestamp IS NULL OR t.transaction_date <= sqlc.narg('to_date'));

-- name: ListPosTransactionsByCashierSession :many
SELECT 
    t.id,
    t.store_id,
    t.cashier_id,
    t.cashier_session_id,
    t.customer_id,
    t.pos_terminal_id,
    t.transaction_number,
    t.transaction_date,
    t.transaction_type,
    t.subtotal,
    t.discount_amount,
    t.tax_amount,
    t.total_amount,
    t.total_cost,
    t.amount_paid,
    t.change_given,
    t.status,
    t.price_list_id,
    t.sales_order_id,
    t.source_cart_id,
    t.voided_by,
    t.voided_at,
    t.metadata,
    t.created_at,
    cashier.first_name || ' ' || cashier.last_name AS cashier_name,
    term.terminal_name,
    sess.session_number,
    cust.name AS customer_name,
    COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', tl.id,
                'transaction_id', tl.transaction_id,
                'line_number', tl.line_number,
                'product_id', tl.product_id,
                'product_variant_id', tl.product_variant_id,
                'serial_number', tl.serial_number,
                'batch_number', tl.batch_number,
                'quantity', tl.quantity,
                'uom_id', tl.uom_id,
                'unit_price', tl.unit_price,
                'discount_amount', tl.discount_amount,
                'tax_amount', tl.tax_amount,
                'subtotal', tl.subtotal,
                'line_total', tl.line_total,
                'cost_price', tl.cost_price,
                'metadata', tl.metadata,
                'product_sku', COALESCE(p.sku, tl.metadata->>'sku', ''),
                'product_name', COALESCE(p.name, tl.metadata->>'menu_item_name', tl.metadata->>'product_name', ''),
                'scanned_barcode', COALESCE(pb.barcode, '')
            ) ORDER BY tl.line_number
        ) FILTER (WHERE tl.id IS NOT NULL),
        '[]'::jsonb
    ) AS lines
FROM pos_transactions t
JOIN cashiers          cshr   ON t.cashier_id         = cshr.id
JOIN users             cashier ON cshr.user_id        = cashier.id
JOIN pos_terminals     term   ON t.pos_terminal_id    = term.id
JOIN cashier_sessions  sess   ON t.cashier_session_id = sess.id
LEFT JOIN customers    cust   ON t.customer_id        = cust.id
LEFT JOIN pos_transaction_lines tl ON tl.transaction_id    = t.id
LEFT JOIN products          p      ON tl.product_id        = p.id
LEFT JOIN product_barcodes pb 
    ON pb.product_id = p.id 
   AND pb.is_primary = true
   AND (pb.product_variant_id = tl.product_variant_id OR tl.product_variant_id IS NULL)
WHERE ($1::int = 0 OR t.cashier_id = $1::int)
  AND (sqlc.narg('cashier_session_id')::uuid IS NULL OR t.cashier_session_id = sqlc.narg('cashier_session_id')::uuid)
  AND (sqlc.narg('from_date')::timestamp IS NULL OR t.transaction_date >= sqlc.narg('from_date'))
  AND (sqlc.narg('to_date')::timestamp IS NULL OR t.transaction_date <= sqlc.narg('to_date'))
GROUP BY
    t.id,
    t.store_id,
    t.cashier_id,
    t.cashier_session_id,
    t.customer_id,
    t.pos_terminal_id,
    t.transaction_number,
    t.transaction_date,
    t.transaction_type,
    t.subtotal,
    t.discount_amount,
    t.tax_amount,
    t.total_amount,
    t.total_cost,
    t.amount_paid,
    t.change_given,
    t.status,
    t.price_list_id,
    t.sales_order_id,
    t.source_cart_id,
    t.voided_by,
    t.voided_at,
    t.metadata,
    t.created_at,
    cashier.first_name,
    cashier.last_name,
    term.terminal_name,
    sess.session_number,
    cust.name
ORDER BY t.transaction_date DESC, t.id
LIMIT sqlc.arg('limit') OFFSET sqlc.arg('offset');

-- name: CountTodaysPosTransactions :one
SELECT COUNT(*)
FROM pos_transactions t
WHERE t.store_id = sqlc.arg('store_id')
  AND (sqlc.narg('from_date')::timestamp IS NULL OR t.transaction_date >= sqlc.narg('from_date'))
  AND (sqlc.narg('to_date')::timestamp IS NULL OR t.transaction_date <= sqlc.narg('to_date'));

-- name: ListTodaysPosTransactions :many
SELECT 
    t.id,
    t.store_id,
    t.cashier_id,
    t.cashier_session_id,
    t.customer_id,
    COALESCE(cust.name, COALESCE(t.metadata->>'customer_name', ''))::text AS customer_name,
    COALESCE(NULLIF(cust.metadata->>'sap_card_code', ''), NULLIF(cust.customer_code, ''), '')::text AS customer_sap_code,
    t.transaction_number,
    t.transaction_date,
    t.subtotal,
    t.discount_amount,
    t.tax_amount,
    t.total_amount,
    t.amount_paid,
    t.status,
    t.metadata,
    COALESCE(NULLIF(TRIM(CONCAT_WS(' ', cashier.first_name, cashier.last_name)), ''), NULLIF(cashier.username, ''), NULLIF(cshr.cashier_code, ''), '')::text AS cashier_name,
    COALESCE(term.terminal_name, '') AS terminal_name,
    COALESCE(COUNT(tl.id), 0) AS items_count,
    COALESCE(SUM(tl.quantity), 0) AS total_quantity,
    COALESCE(
        (SELECT CASE
            WHEN COUNT(*) > 1 THEN 'partial'
            WHEN COUNT(*) = 1 THEN MAX(LOWER(pp.payment_method))
            ELSE NULL
        END
        FROM pos_payments pp WHERE pp.transaction_id = t.id),
        NULLIF(LOWER(so.payment_method), ''),
        ''
    )::text AS payment_method,
    COALESCE(
        (SELECT json_agg(json_build_object(
            'id', pp.id,
            'transaction_id', pp.transaction_id,
            'payment_method', pp.payment_method,
            'payment_gateway', pp.payment_gateway,
            'amount', pp.amount,
            'reference_number', pp.reference_number,
            'rrn', pp.rrn,
            'auth_code', pp.auth_code,
            'card_scheme', pp.card_scheme,
            'masked_pan', pp.masked_pan,
            'status', pp.status,
            'created_at', pp.created_at
        ) ORDER BY pp.created_at)
        FROM pos_payments pp WHERE pp.transaction_id = t.id),
        '[]'::json
    )::jsonb AS payments
FROM pos_transactions t
LEFT JOIN cashiers cshr ON t.cashier_id = cshr.id
LEFT JOIN users cashier ON cshr.user_id = cashier.id
LEFT JOIN pos_terminals term ON t.pos_terminal_id = term.id
LEFT JOIN sales_orders_v2 so ON t.sales_order_id = so.id
LEFT JOIN customers cust ON t.customer_id = cust.id
LEFT JOIN pos_transaction_lines tl ON tl.transaction_id = t.id
WHERE t.store_id = sqlc.arg('store_id')
  AND (sqlc.narg('from_date')::timestamp IS NULL OR t.transaction_date >= sqlc.narg('from_date'))
  AND (sqlc.narg('to_date')::timestamp IS NULL OR t.transaction_date <= sqlc.narg('to_date'))
GROUP BY t.id, cashier.first_name, cashier.last_name, cashier.username, cshr.cashier_code, term.terminal_name, cust.name, cust.customer_code, cust.metadata, so.payment_method
ORDER BY t.transaction_date DESC, t.id DESC
LIMIT sqlc.arg('limit') OFFSET sqlc.arg('offset');

-- name: VoidPosTransaction :execrows
UPDATE pos_transactions
SET 
    status     = 'voided',
    voided_by  = $2,
    voided_at  = CURRENT_TIMESTAMP,
    metadata   = jsonb_set(metadata, '{void_reason}', to_jsonb($3::text))
WHERE id = $1
  AND status = 'completed'
  AND voided_at IS NULL;

-- name: CountPosTransactionsByCustomerID :one
SELECT COUNT(*)
FROM pos_transactions t
WHERE t.customer_id = $1;

-- name: ListPosTransactionsByCustomerID :many
SELECT 
    t.id,
    t.store_id,
    t.cashier_id,
    t.cashier_session_id,
    t.customer_id,
    t.pos_terminal_id,
    t.transaction_number,
    t.transaction_date,
    t.transaction_type,
    t.subtotal,
    t.discount_amount,
    t.tax_amount,
    t.total_amount,
    t.total_cost,
    t.amount_paid,
    t.change_given,
    t.status,
    t.price_list_id,
    t.sales_order_id,
    t.source_cart_id,
    t.voided_by,
    t.voided_at,
    t.metadata,
    t.created_at,
    cashier.first_name || ' ' || cashier.last_name AS cashier_name,
    term.terminal_name,
    sess.session_number,
    cust.name AS customer_name,
    COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', tl.id,
                'transaction_id', tl.transaction_id,
                'line_number', tl.line_number,
                'product_id', tl.product_id,
                'product_variant_id', tl.product_variant_id,
                'serial_number', tl.serial_number,
                'batch_number', tl.batch_number,
                'quantity', tl.quantity,
                'uom_id', tl.uom_id,
                'unit_price', tl.unit_price,
                'discount_amount', tl.discount_amount,
                'tax_amount', tl.tax_amount,
                'subtotal', tl.subtotal,
                'line_total', tl.line_total,
                'cost_price', tl.cost_price,
                'metadata', tl.metadata,
                'product_sku', COALESCE(p.sku, tl.metadata->>'sku', ''),
                'product_name', COALESCE(p.name, tl.metadata->>'menu_item_name', tl.metadata->>'product_name', ''),
                'scanned_barcode', COALESCE(pb.barcode, '')
            ) ORDER BY tl.line_number
        ) FILTER (WHERE tl.id IS NOT NULL),
        '[]'::jsonb
    ) AS lines
FROM pos_transactions t
LEFT JOIN cashiers          cshr   ON t.cashier_id         = cshr.id
LEFT JOIN users             cashier ON cshr.user_id        = cashier.id
LEFT JOIN pos_terminals     term   ON t.pos_terminal_id    = term.id
LEFT JOIN cashier_sessions  sess   ON t.cashier_session_id = sess.id
LEFT JOIN customers    cust   ON t.customer_id        = cust.id
LEFT JOIN pos_transaction_lines tl ON tl.transaction_id    = t.id
LEFT JOIN products          p      ON tl.product_id        = p.id
LEFT JOIN product_barcodes pb 
    ON pb.product_id = p.id 
   AND pb.is_primary = true
   AND (pb.product_variant_id = tl.product_variant_id OR tl.product_variant_id IS NULL)
WHERE t.customer_id = $1
GROUP BY
    t.id,
    t.store_id,
    t.cashier_id,
    t.cashier_session_id,
    t.customer_id,
    t.pos_terminal_id,
    t.transaction_number,
    t.transaction_date,
    t.transaction_type,
    t.subtotal,
    t.discount_amount,
    t.tax_amount,
    t.total_amount,
    t.total_cost,
    t.amount_paid,
    t.change_given,
    t.status,
    t.price_list_id,
    t.sales_order_id,
    t.source_cart_id,
    t.voided_by,
    t.voided_at,
    t.metadata,
    t.created_at,
    cashier.first_name,
    cashier.last_name,
    term.terminal_name,
    sess.session_number,
    cust.name
ORDER BY t.transaction_date DESC, t.id DESC
LIMIT $2 OFFSET $3;

-- name: CountPosTransactionsByTerminalID :one
SELECT COUNT(*)
FROM pos_transactions t
WHERE t.pos_terminal_id = $1
  AND (sqlc.narg('from_date')::timestamp IS NULL OR t.transaction_date >= sqlc.narg('from_date'))
  AND (sqlc.narg('to_date')::timestamp IS NULL OR t.transaction_date <= sqlc.narg('to_date'))
  AND (sqlc.narg('status')::varchar IS NULL OR sqlc.narg('status') = '' OR t.status = sqlc.narg('status'));

-- name: ListPosTransactionsByTerminalID :many
SELECT 
    t.id,
    t.store_id,
    t.cashier_id,
    t.cashier_session_id,
    t.customer_id,
    t.pos_terminal_id,
    t.transaction_number,
    t.transaction_date,
    t.transaction_type,
    t.subtotal,
    t.discount_amount,
    t.tax_amount,
    t.total_amount,
    t.total_cost,
    t.amount_paid,
    t.change_given,
    t.status,
    t.price_list_id,
    t.sales_order_id,
    t.source_cart_id,
    t.voided_by,
    t.voided_at,
    t.metadata,
    t.created_at,
    COALESCE(cashier.first_name || ' ' || cashier.last_name, '') AS cashier_name,
    COALESCE(term.terminal_name, '') AS terminal_name,
    COALESCE(sess.session_number, '') AS session_number,
    COALESCE(cust.name, '') AS customer_name,
    COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', tl.id,
                'transaction_id', tl.transaction_id,
                'line_number', tl.line_number,
                'product_id', tl.product_id,
                'product_variant_id', tl.product_variant_id,
                'serial_number', tl.serial_number,
                'batch_number', tl.batch_number,
                'quantity', tl.quantity,
                'uom_id', tl.uom_id,
                'unit_price', tl.unit_price,
                'discount_amount', tl.discount_amount,
                'tax_amount', tl.tax_amount,
                'subtotal', tl.subtotal,
                'line_total', tl.line_total,
                'cost_price', tl.cost_price,
                'metadata', tl.metadata,
                'product_sku', COALESCE(p.sku, tl.metadata->>'sku', ''),
                'product_name', COALESCE(p.name, tl.metadata->>'menu_item_name', tl.metadata->>'product_name', ''),
                'scanned_barcode', COALESCE(pb.barcode, '')
            ) ORDER BY tl.line_number
        ) FILTER (WHERE tl.id IS NOT NULL),
        '[]'::jsonb
    ) AS lines
FROM pos_transactions t
LEFT JOIN cashiers          cshr   ON t.cashier_id         = cshr.id
LEFT JOIN users             cashier ON cshr.user_id        = cashier.id
LEFT JOIN pos_terminals     term   ON t.pos_terminal_id    = term.id
LEFT JOIN cashier_sessions  sess   ON t.cashier_session_id = sess.id
LEFT JOIN customers    cust   ON t.customer_id        = cust.id
LEFT JOIN pos_transaction_lines tl ON tl.transaction_id    = t.id
LEFT JOIN products          p      ON tl.product_id        = p.id
LEFT JOIN product_barcodes pb 
    ON pb.product_id = p.id 
   AND pb.is_primary = true
   AND (pb.product_variant_id = tl.product_variant_id OR tl.product_variant_id IS NULL)
WHERE t.pos_terminal_id = $1
  AND (sqlc.narg('from_date')::timestamp IS NULL OR t.transaction_date >= sqlc.narg('from_date'))
  AND (sqlc.narg('to_date')::timestamp IS NULL OR t.transaction_date <= sqlc.narg('to_date'))
  AND (sqlc.narg('status')::varchar IS NULL OR sqlc.narg('status') = '' OR t.status = sqlc.narg('status'))
GROUP BY
    t.id,
    t.store_id,
    t.cashier_id,
    t.cashier_session_id,
    t.customer_id,
    t.pos_terminal_id,
    t.transaction_number,
    t.transaction_date,
    t.transaction_type,
    t.subtotal,
    t.discount_amount,
    t.tax_amount,
    t.total_amount,
    t.total_cost,
    t.amount_paid,
    t.change_given,
    t.status,
    t.price_list_id,
    t.sales_order_id,
    t.source_cart_id,
    t.voided_by,
    t.voided_at,
    t.metadata,
    t.created_at,
    cashier.first_name,
    cashier.last_name,
    term.terminal_name,
    sess.session_number,
    cust.name
ORDER BY t.transaction_date DESC, t.id DESC
LIMIT sqlc.arg('limit') OFFSET sqlc.arg('offset');

-- name: ListUnpostedPosTransactionsForSAP :many
SELECT 
    t.id, t.store_id, t.cashier_id,
    COALESCE(NULLIF(TRIM(CONCAT_WS(' ', cashier.first_name, cashier.last_name)), ''), NULLIF(cashier.username, ''), NULLIF(cshr.cashier_code, ''), '')::text AS cashier_name,
    t.cashier_session_id,
    COALESCE(cs.session_number, '')::text AS session_number,
    t.customer_id,
    t.transaction_number, t.transaction_date, t.subtotal, t.discount_amount,
    t.tax_amount, t.total_amount, t.amount_paid, t.status, t.metadata,
    COALESCE(NULLIF(cust.metadata->>'sap_card_code', ''), NULLIF(cust.customer_code, ''), '')::text AS customer_sap_code
FROM pos_transactions t
LEFT JOIN cashiers cshr ON t.cashier_id = cshr.id
LEFT JOIN users cashier ON cshr.user_id = cashier.id
LEFT JOIN cashier_sessions cs ON t.cashier_session_id = cs.id
LEFT JOIN customers cust ON t.customer_id = cust.id
WHERE t.store_id = $1
  AND t.status IN ('completed', 'partially_refunded', 'refunded')
  AND (t.metadata->>'sap_doc_num' IS NULL OR t.metadata->>'sap_doc_num' = '')
  AND (t.metadata->>'sap_sync_state' IS NULL OR t.metadata->>'sap_sync_state' NOT IN ('held_stock', 'adjustment_created_pending_force', 'approved_pending_upload', 'synced'))
  AND t.transaction_number NOT LIKE 'SIM-POS-%'
ORDER BY t.id ASC
LIMIT $2;

-- name: ListApprovedPendingPosTransactionsForSAP :many
SELECT 
    t.id, t.store_id, t.cashier_id,
    COALESCE(NULLIF(TRIM(CONCAT_WS(' ', cashier.first_name, cashier.last_name)), ''), NULLIF(cashier.username, ''), NULLIF(cshr.cashier_code, ''), '')::text AS cashier_name,
    t.cashier_session_id,
    COALESCE(cs.session_number, '')::text AS session_number,
    t.customer_id,
    t.transaction_number, t.transaction_date, t.subtotal, t.discount_amount,
    t.tax_amount, t.total_amount, t.amount_paid, t.status, t.metadata,
    COALESCE(NULLIF(cust.metadata->>'sap_card_code', ''), NULLIF(cust.customer_code, ''), '')::text AS customer_sap_code
FROM pos_transactions t
LEFT JOIN cashiers cshr ON t.cashier_id = cshr.id
LEFT JOIN users cashier ON cshr.user_id = cashier.id
LEFT JOIN cashier_sessions cs ON t.cashier_session_id = cs.id
LEFT JOIN customers cust ON t.customer_id = cust.id
WHERE t.store_id = $1
  AND t.status IN ('completed', 'partially_refunded', 'refunded')
  AND t.metadata->>'sap_sync_state' = 'approved_pending_upload'
  AND (t.metadata->>'sap_doc_num' IS NULL OR t.metadata->>'sap_doc_num' = '')
ORDER BY t.id ASC
LIMIT $2;

-- name: MarkPosTransactionSAPSynced :one
UPDATE pos_transactions
SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1
RETURNING id, transaction_number, metadata;
