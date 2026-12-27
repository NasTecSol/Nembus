-- Seed Pakistani Rupee (PKR) and Australian Dollar (AUD) for storefront markets.
-- Idempotent to match packages/core/db/schema/98_seed_currencies.sql.
INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
VALUES
    ('PKR', 'Pakistani Rupee', '₨', 2, true),
    ('AUD', 'Australian Dollar', 'A$', 2, true)
ON CONFLICT (code) DO NOTHING;
