-- +goose Up
-- QA parity fix (2026-12-22, Remote QA P0):
-- Aligns Atlas-migrated databases with the declarative schema in packages/core/db/schema.

-- 1) cashiers.updated_at & payment_terms.updated_at are declared in
--    db/schema/20_stores_terminals.sql and db/schema/50_purchasing_suppliers.sql
--    (and selected by sqlc), but 20260918111505_initial_schema.sql created both
--    tables without them -> SQLSTATE 42703 500s on
--    GET /api/cashiers/store/:id and GET /api/payment-terms.
ALTER TABLE cashiers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE payment_terms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- 2) 20261216120000_multi_station_kitchen.sql carried a `-- +goose Down` block.
--    Atlas (format = atlas) treats goose directives as plain comments and
--    executes every statement in the file, so the Down drops ran immediately
--    after the Up creates -> kitchen_stations and the kitchen_* tables were
--    missing on every Atlas-migrated DB -> 500 on
--    GET /api/kitchen/stores/:id/stations. Recreate them idempotently for
--    databases already affected; the Down block itself has been removed.
CREATE TABLE IF NOT EXISTS kitchen_stations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(120) NOT NULL,
    output_mode VARCHAR(16) NOT NULL DEFAULT 'display'
        CHECK (output_mode IN ('display', 'printer', 'both')),
    output_device_id TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    display_order INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (store_id, code)
);

CREATE TABLE IF NOT EXISTS kitchen_station_menu_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    station_id UUID NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (station_id, menu_item_id)
);

CREATE TABLE IF NOT EXISTS kitchen_station_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES restaurant_orders(id) ON DELETE CASCADE,
    order_item_id UUID NOT NULL REFERENCES restaurant_order_items(id) ON DELETE CASCADE,
    station_id UUID NOT NULL REFERENCES kitchen_stations(id) ON DELETE RESTRICT,
    submission_id UUID NOT NULL,
    item_snapshot JSONB NOT NULL DEFAULT '{}',
    quantity DECIMAL(15,3) NOT NULL DEFAULT 1,
    status VARCHAR(20) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'preparing', 'ready', 'served', 'cancelled')),
    version INTEGER NOT NULL DEFAULT 1,
    queued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMP,
    ready_at TIMESTAMP,
    served_at TIMESTAMP,
    cancelled_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (order_item_id, station_id, submission_id)
);

CREATE INDEX IF NOT EXISTS idx_kitchen_station_tasks_station_status
    ON kitchen_station_tasks (station_id, status, queued_at);
CREATE INDEX IF NOT EXISTS idx_kitchen_station_tasks_order
    ON kitchen_station_tasks (order_id, created_at);

CREATE TABLE IF NOT EXISTS kitchen_station_task_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    task_id UUID NOT NULL REFERENCES kitchen_station_tasks(id) ON DELETE CASCADE,
    from_status VARCHAR(20),
    to_status VARCHAR(20) NOT NULL,
    changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    device_id TEXT,
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS kitchen_print_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    task_id UUID NOT NULL REFERENCES kitchen_station_tasks(id) ON DELETE CASCADE,
    station_id UUID NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    payload JSONB NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'printing', 'printed', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    claimed_at TIMESTAMP,
    printed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_kitchen_print_jobs_device_status
    ON kitchen_print_jobs (device_id, status, created_at);

INSERT INTO kitchen_stations (store_id, code, name, output_mode)
SELECT s.id, 'GENERAL', 'General Kitchen', 'display'
FROM stores s
ON CONFLICT (store_id, code) DO NOTHING;

INSERT INTO kitchen_station_menu_items (store_id, station_id, menu_item_id)
SELECT mi.store_id, ks.id, mi.id
FROM menu_items mi
JOIN kitchen_stations ks ON ks.store_id = mi.store_id AND ks.code = 'GENERAL'
ON CONFLICT (station_id, menu_item_id) DO NOTHING;
