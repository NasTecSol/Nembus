-- +goose Up
-- Store-level price list assignments and default resolution support.
CREATE TABLE IF NOT EXISTS store_price_lists (
    id SERIAL PRIMARY KEY,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    price_list_id INTEGER NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (store_id, price_list_id)
);

CREATE INDEX IF NOT EXISTS idx_store_price_lists_store_id
    ON store_price_lists (store_id);

CREATE INDEX IF NOT EXISTS idx_store_price_lists_price_list_id
    ON store_price_lists (price_list_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_store_price_lists_store_default
    ON store_price_lists (store_id)
    WHERE is_default = true;

-- Backfill existing stores.default_price_list_id assignments into store_price_lists.
INSERT INTO store_price_lists (store_id, price_list_id, is_default, is_active)
SELECT s.id, s.default_price_list_id, true, true
FROM stores s
JOIN price_lists pl ON pl.id = s.default_price_list_id
WHERE s.default_price_list_id IS NOT NULL
ON CONFLICT (store_id, price_list_id) DO NOTHING;

-- Record change log for offline POS sync when trigger function is present.
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trg_record_change_log') THEN
        DROP TRIGGER IF EXISTS trg_change_log_store_price_lists ON store_price_lists;
        CREATE TRIGGER trg_change_log_store_price_lists
            AFTER INSERT OR UPDATE OR DELETE ON store_price_lists
            FOR EACH ROW EXECUTE FUNCTION trg_record_change_log('store_price_lists');
    END IF;
END $$;
-- +goose StatementEnd
