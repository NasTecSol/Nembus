-- =====================================================
-- STOCK RESERVATIONS (generic soft allocation of stock)
-- =====================================================

-- name: CreateStockReservation :one
INSERT INTO stock_reservations (
    reservation_number,
    product_id,
    product_variant_id,
    store_id,
    reference_type,
    reference_id,
    quantity_reserved,
    status,
    expires_at,
    reserved_by,
    notes,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11
) RETURNING *;

-- name: ListStockReservationsByReference :many
SELECT * FROM stock_reservations
WHERE reference_type = $1
  AND reference_id = $2
  AND status = 'active'
ORDER BY reserved_at ASC;

-- name: UpdateStockReservationStatus :one
UPDATE stock_reservations
SET status = $2,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1
RETURNING *;
