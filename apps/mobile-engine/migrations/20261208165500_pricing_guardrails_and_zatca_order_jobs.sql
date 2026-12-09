-- +goose Up
-- Pricing safety guardrails (stores.default_price_list_id, price_list_type constraint)
-- and canonical zatca_order_jobs table + trigger support.

ALTER TABLE stores
    ADD COLUMN IF NOT EXISTS default_price_list_id INTEGER REFERENCES price_lists(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_stores_default_price_list_id ON stores(default_price_list_id);

-- +goose StatementBegin
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'price_lists_price_list_type_check'
          AND conrelid = 'price_lists'::regclass
    ) THEN
        UPDATE price_lists
        SET price_list_type = NULL
        WHERE price_list_type IS NOT NULL
          AND price_list_type NOT IN ('base', 'purchase', 'retail', 'wholesale', 'promotional');

        ALTER TABLE price_lists
            ADD CONSTRAINT price_lists_price_list_type_check
            CHECK (price_list_type IS NULL OR price_list_type IN ('base', 'purchase', 'retail', 'wholesale', 'promotional'));
    END IF;
END $$;
-- +goose StatementEnd

-- Safe backfill: assign default_price_list_id only when a tenant has exactly one active retail price list.
-- +goose StatementBegin
DO $$
DECLARE
    single_retail_id INTEGER;
BEGIN
    SELECT CASE WHEN COUNT(*) = 1 THEN MIN(id) ELSE NULL END
    INTO single_retail_id
    FROM price_lists
    WHERE is_active = true
      AND price_list_type = 'retail';

    IF single_retail_id IS NOT NULL THEN
        UPDATE stores
        SET default_price_list_id = single_retail_id,
            updated_at = CURRENT_TIMESTAMP
        WHERE default_price_list_id IS NULL;
    END IF;
END $$;
-- +goose StatementEnd

-- Ensure zatca_order_jobs exists in every tenant database.
CREATE TABLE IF NOT EXISTS zatca_order_jobs (
    order_id        UUID PRIMARY KEY REFERENCES sales_orders_v2(id) ON DELETE CASCADE,
    revision        BIGINT NOT NULL DEFAULT 1,
    status          TEXT NOT NULL DEFAULT 'pending',
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_error      TEXT,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_zatca_order_jobs_ready
    ON zatca_order_jobs(next_attempt_at)
    WHERE status = 'pending';
