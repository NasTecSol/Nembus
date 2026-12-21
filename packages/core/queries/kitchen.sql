-- Kitchen operations: stations, menu-item routing, station tasks and print jobs.

-- name: ListKitchenStations :many
SELECT id, store_id, code, name, output_mode, output_device_id, is_active, display_order, metadata, created_at, updated_at
FROM kitchen_stations
WHERE store_id = $1
ORDER BY display_order, name;

-- name: CreateKitchenStation :one
INSERT INTO kitchen_stations(store_id, code, name, output_mode, output_device_id, is_active, display_order)
VALUES ($1, $2, $3, $4, NULLIF($5::text, ''), $6, $7)
RETURNING id;

-- name: UpdateKitchenStation :exec
UPDATE kitchen_stations
SET name = $2,
    output_mode = $3,
    output_device_id = NULLIF($4::text, ''),
    is_active = $5,
    display_order = $6,
    updated_at = NOW()
WHERE id = $1;

-- name: GetMenuItemStoreID :one
SELECT store_id FROM menu_items WHERE id = $1;

-- name: DeactivateMenuItemKitchenStations :exec
UPDATE kitchen_station_menu_items
SET is_active = false
WHERE store_id = $1 AND menu_item_id = $2;

-- name: ActiveKitchenStationExists :one
SELECT EXISTS (SELECT 1 FROM kitchen_stations WHERE id = $1 AND store_id = $2 AND is_active);

-- name: UpsertMenuItemKitchenStation :exec
INSERT INTO kitchen_station_menu_items(store_id, station_id, menu_item_id, is_active)
VALUES ($1, $2, $3, true)
ON CONFLICT (station_id, menu_item_id) DO UPDATE SET is_active = true;

-- name: ListMenuItemKitchenStations :many
SELECT ks.id, ks.code, ks.name, ks.output_mode
FROM kitchen_station_menu_items r
JOIN kitchen_stations ks ON ks.id = r.station_id
WHERE r.menu_item_id = $1 AND r.is_active AND ks.is_active
ORDER BY ks.display_order, ks.name;

-- name: GetRestaurantOrderForKitchen :one
SELECT ro.store_id,
       ro.order_number,
       COALESCE(ro.order_type, '') AS order_type,
       COALESCE(rt.table_name, rt.table_number, '') AS table_name
FROM restaurant_orders ro
LEFT JOIN restaurant_tables rt ON rt.id = ro.table_id
WHERE ro.id = $1
FOR UPDATE OF ro;

-- name: ListRestaurantOrderLinesForKitchen :many
SELECT roi.id,
       roi.menu_item_id,
       COALESCE(roi.menu_item_name, mi.name) AS item_name,
       roi.quantity::float8 AS quantity,
       roi.notes,
       roi.modifiers_snapshot,
       roi.combo_components_snapshot
FROM restaurant_order_items roi
JOIN menu_items mi ON mi.id = roi.menu_item_id
WHERE roi.order_id = $1
ORDER BY roi.line_number NULLS LAST, roi.created_at, roi.id;

-- name: ListActiveKitchenRoutesForMenuItem :many
SELECT ks.id, ks.output_mode, COALESCE(ks.output_device_id, '') AS output_device_id, ks.name
FROM kitchen_station_menu_items r
JOIN kitchen_stations ks ON ks.id = r.station_id
WHERE r.store_id = $1 AND r.menu_item_id = $2 AND r.is_active AND ks.is_active
ORDER BY ks.display_order, ks.name;

-- name: GetGeneralKitchenStation :one
SELECT id, output_mode, COALESCE(output_device_id, '') AS output_device_id, name
FROM kitchen_stations
WHERE store_id = $1 AND code = 'GENERAL' AND is_active;

-- name: LatestKitchenTaskMatches :one
SELECT quantity::float8 = $3::float8 AND item_snapshot = $4::jsonb AS matches
FROM kitchen_station_tasks
WHERE order_item_id = $1 AND station_id = $2
ORDER BY created_at DESC
LIMIT 1;

-- name: InsertKitchenStationTask :execrows
INSERT INTO kitchen_station_tasks(store_id, order_id, order_item_id, station_id, submission_id, item_snapshot, quantity)
VALUES ($1, $2, $3, $4, $5, $6, $7::float8::numeric)
ON CONFLICT (order_item_id, station_id, submission_id) DO NOTHING;

-- name: GetKitchenTaskID :one
SELECT id FROM kitchen_station_tasks
WHERE order_item_id = $1 AND station_id = $2 AND submission_id = $3;

-- name: InsertKitchenTaskEvent :exec
INSERT INTO kitchen_station_task_events(store_id, task_id, to_status)
VALUES ($1, $2, $3);

-- name: InsertKitchenPrintJob :exec
INSERT INTO kitchen_print_jobs(store_id, task_id, station_id, device_id, idempotency_key, payload, status, last_error)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (idempotency_key) DO NOTHING;

-- name: ListKitchenStationTasks :many
SELECT t.id, t.store_id, t.order_id, t.order_item_id, t.station_id, t.submission_id, t.item_snapshot,
       t.quantity::float8 AS quantity, t.status, t.version, t.queued_at, t.started_at, t.ready_at,
       t.served_at, t.cancelled_at, t.created_at, t.updated_at,
       o.order_number, o.order_type, o.table_id, COALESCE(rt.table_name, rt.table_number, '') AS table_name
FROM kitchen_station_tasks t
JOIN restaurant_orders o ON o.id = t.order_id
LEFT JOIN restaurant_tables rt ON rt.id = o.table_id
WHERE t.station_id = $1 AND t.status NOT IN ('served', 'cancelled')
ORDER BY t.queued_at, t.id;

-- name: GetActiveKitchenStationStore :one
SELECT store_id FROM kitchen_stations WHERE id = $1 AND is_active;

-- name: GetKitchenTaskForUpdate :one
SELECT store_id, station_id, status
FROM kitchen_station_tasks
WHERE id = $1 AND version = $2
FOR UPDATE;

-- name: UpdateKitchenTaskStatus :exec
UPDATE kitchen_station_tasks
SET status = $2::varchar,
    version = version + 1,
    started_at = CASE WHEN $2::varchar = 'preparing' THEN COALESCE(started_at, NOW()) ELSE started_at END,
    ready_at = CASE WHEN $2::varchar = 'ready' THEN NOW() ELSE ready_at END,
    served_at = CASE WHEN $2::varchar = 'served' THEN NOW() ELSE served_at END,
    cancelled_at = CASE WHEN $2::varchar = 'cancelled' THEN NOW() ELSE cancelled_at END,
    updated_at = NOW()
WHERE id = $1;

-- name: GetKitchenTaskOrderID :one
SELECT order_id FROM kitchen_station_tasks WHERE id = $1;

-- name: GetKitchenOrderTaskCounts :one
SELECT COUNT(*) FILTER (WHERE status = 'queued')::bigint AS queued,
       COUNT(*) FILTER (WHERE status = 'preparing')::bigint AS preparing,
       COUNT(*) FILTER (WHERE status = 'ready')::bigint AS ready,
       COUNT(*) FILTER (WHERE status NOT IN ('served', 'cancelled'))::bigint AS active,
       COUNT(*)::bigint AS total,
       COUNT(*) FILTER (WHERE status = 'cancelled')::bigint AS cancelled
FROM kitchen_station_tasks
WHERE order_id = $1;

-- name: InsertKitchenTaskStatusEvent :exec
INSERT INTO kitchen_station_task_events(store_id, task_id, from_status, to_status, changed_by_user_id, device_id, notes)
VALUES ($1, $2, $3, $4, $5, NULLIF($6::text, ''), NULLIF($7::text, ''));

-- name: ClaimKitchenPrintJob :one
WITH next_job AS (
    SELECT k.id FROM kitchen_print_jobs k
    WHERE k.device_id = $1
      AND (k.status = 'pending' OR (k.status = 'printing' AND k.claimed_at < NOW() - INTERVAL '10 minutes'))
    ORDER BY k.created_at, k.id
    FOR UPDATE SKIP LOCKED
    LIMIT 1
)
UPDATE kitchen_print_jobs j
SET status = 'printing', attempts = attempts + 1, claimed_at = NOW(), updated_at = NOW()
FROM next_job n
WHERE j.id = n.id
RETURNING j.id, j.store_id, j.task_id, j.station_id, j.payload;

-- name: ListKitchenStationPrintJobs :many
SELECT id, task_id, device_id, status, attempts, last_error, payload, created_at, printed_at
FROM kitchen_print_jobs
WHERE station_id = $1
ORDER BY created_at DESC
LIMIT 100;

-- name: CompleteKitchenPrintJob :execrows
UPDATE kitchen_print_jobs
SET status = $3::varchar,
    last_error = NULLIF($4::text, ''),
    printed_at = CASE WHEN $3::varchar = 'printed' THEN NOW() ELSE printed_at END,
    updated_at = NOW()
WHERE id = $1 AND device_id = $2 AND status = 'printing';

-- name: RetryKitchenPrintJob :execrows
UPDATE kitchen_print_jobs
SET status = 'pending', last_error = NULL, updated_at = NOW()
WHERE id = $1 AND status = 'failed';

-- name: ReprintKitchenPrintJob :one
INSERT INTO kitchen_print_jobs(store_id, task_id, station_id, device_id, idempotency_key, payload, status)
SELECT pj.store_id, pj.task_id, pj.station_id, pj.device_id, $2::text || ':' || pj.id::text, pj.payload, 'pending'
FROM kitchen_print_jobs pj
WHERE pj.id = $1 AND pj.status = 'printed'
RETURNING id;
