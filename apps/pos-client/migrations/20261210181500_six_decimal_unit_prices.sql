-- +goose Up
-- Widen unit price and unit cost columns across all domains to NUMERIC(19,6)
-- to match SAP Business One pricing precision (ITM1/ITM9/OITM/INV1/POR1).
-- Settlement totals (subtotal, tax_amount, discount_amount, line_total, total_amount) stay DECIMAL(15,2).

-- 1. Drop dependent views so PostgreSQL allows ALTER COLUMN TYPE
DROP VIEW IF EXISTS public.vw_pos_product_catalog CASCADE;
DROP VIEW IF EXISTS public.v_master_product_catalog CASCADE;
DROP VIEW IF EXISTS public.vw_recipe_bom CASCADE;
DROP VIEW IF EXISTS public.vw_restaurant_menu CASCADE;
DROP VIEW IF EXISTS public.vw_profit_margin_analysis CASCADE;
DROP VIEW IF EXISTS public.vw_realtime_pnl CASCADE;
DROP VIEW IF EXISTS public.vw_stock_movement_ledger CASCADE;
DROP VIEW IF EXISTS public.vw_vendor_performance_ppv CASCADE;
DROP VIEW IF EXISTS public.vw_accounts_payable CASCADE;
DROP VIEW IF EXISTS public.vw_supplier_aging_report CASCADE;

-- 2. Widen unit price and unit cost columns to NUMERIC(19,6)
ALTER TABLE public.products ALTER COLUMN cost_price TYPE NUMERIC(19,6);
ALTER TABLE public.product_prices ALTER COLUMN price TYPE NUMERIC(19,6);
ALTER TABLE public.bp_price_contracts ALTER COLUMN contract_price TYPE NUMERIC(19,6);
ALTER TABLE public.purchase_order_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.goods_receipt_note_items ALTER COLUMN unit_cost TYPE NUMERIC(19,6);
ALTER TABLE public.sales_order_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.cart_items ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE IF EXISTS public.rfq_items ALTER COLUMN target_price TYPE NUMERIC(19,6);
ALTER TABLE IF EXISTS public.rfq_response_items ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.draft_cart_template_items ALTER COLUMN last_known_price TYPE NUMERIC(19,6);
ALTER TABLE public.sales_order_lines_v2 ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.sales_order_lines_v2 ALTER COLUMN unit_cost TYPE NUMERIC(19,6);
ALTER TABLE public.pos_transaction_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.pos_transaction_lines ALTER COLUMN cost_price TYPE NUMERIC(19,6);
ALTER TABLE public.menu_items ALTER COLUMN base_price TYPE NUMERIC(19,6);
ALTER TABLE public.menu_items ALTER COLUMN cost_price TYPE NUMERIC(19,6);
ALTER TABLE public.combo_bundles ALTER COLUMN bundle_price TYPE NUMERIC(19,6);
ALTER TABLE public.restaurant_cart_items ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.restaurant_order_items ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.waste_logs ALTER COLUMN unit_cost TYPE NUMERIC(19,6);
ALTER TABLE public.invoice_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.quote_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
ALTER TABLE public.sales_return_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
-- +goose StatementBegin
DO $$
BEGIN
    IF to_regclass('staging.sap_price_list_items') IS NOT NULL THEN
        ALTER TABLE staging.sap_price_list_items ALTER COLUMN price TYPE NUMERIC(19,6);
    END IF;
    IF to_regclass('staging.sap_purchase_order_lines') IS NOT NULL THEN
        ALTER TABLE staging.sap_purchase_order_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
    END IF;
    IF to_regclass('staging.sap_goods_receipt_items') IS NOT NULL THEN
        ALTER TABLE staging.sap_goods_receipt_items ALTER COLUMN unit_cost TYPE NUMERIC(19,6);
    END IF;
    IF to_regclass('staging.sap_sales_return_lines') IS NOT NULL THEN
        ALTER TABLE staging.sap_sales_return_lines ALTER COLUMN unit_price TYPE NUMERIC(19,6);
    END IF;
END $$;
-- +goose StatementEnd

-- 3. Recreate dependent views from canonical 90_views_functions.sql definitions

-- Older tenant baselines called the purchase order supplier column partners_id.
-- Normalize it before recreating views written against the current schema.
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'purchase_orders' AND column_name = 'partners_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'purchase_orders' AND column_name = 'partner_id'
    ) THEN
        ALTER TABLE public.purchase_orders RENAME COLUMN partners_id TO partner_id;
    END IF;
END $$;
-- +goose StatementEnd

-- View: vw_pos_product_catalog
CREATE OR REPLACE VIEW vw_pos_product_catalog AS
SELECT
    -- Identity
    p.id                            AS product_id,
    pv.id                           AS product_variant_id,
    p.sku                           AS base_sku,
    COALESCE(pv.variant_sku, p.sku) AS sku,
    p.name                          AS base_product_name,
    COALESCE(pv.variant_name, p.name) AS product_name,
    pv.variant_attributes,
    p.description,
    p.product_type,
    -- Category
    pc.id                           AS category_id,
    pc.name                         AS category_name,
    pc.code                         AS category_code,
    pc_parent.id                    AS parent_category_id,
    pc_parent.name                  AS parent_category_name,
    -- Brand
    b.id                            AS brand_id,
    b.name                          AS brand_name,
    -- UOM
    uom.id                          AS uom_id,
    uom.code                        AS uom_code,
    uom.name                        AS uom_name,
    uom.decimal_places,
    -- Barcode: prefer variant barcode, fall back to base product barcode
    COALESCE(pb_variant.barcode, pb_base.barcode) AS barcode,
    COALESCE(pb_variant.barcode_type, pb_base.barcode_type) AS barcode_type,
    -- Tax
    tc.id                           AS tax_category_id,
    tc.name                         AS tax_category_name,
    tc.tax_rate,
    tc.is_inclusive                 AS tax_is_inclusive,
    -- Prices: prefer variant-level prices, fall back to product-level
    COALESCE(pp_retail_v.price, pp_retail.price)   AS retail_price,
    COALESCE(pp_retail_v.id,    pp_retail.id)       AS retail_price_id,
    COALESCE(pp_promo_v.price,  pp_promo.price)     AS promo_price,
    COALESCE(pp_promo_v.id,     pp_promo.id)        AS promo_price_id,
    COALESCE(pp_promo_v.min_quantity, pp_promo.min_quantity) AS promo_min_quantity,
    COALESCE(pp_promo_v.valid_from,   pp_promo.valid_from)   AS promo_valid_from,
    COALESCE(pp_promo_v.valid_to,     pp_promo.valid_to)     AS promo_valid_to,
    COALESCE(pp_promo_v.metadata->>'promotion_name', pp_promo.metadata->>'promotion_name') AS promotion_name,
    COALESCE(pp_promo_v.metadata->>'discount_percent', pp_promo.metadata->>'discount_percent') AS discount_percent,
    -- Effective price
    CASE
        WHEN COALESCE(pp_promo_v.id, pp_promo.id) IS NOT NULL
             AND COALESCE(pp_promo_v.is_active, pp_promo.is_active) = true
             AND (COALESCE(pp_promo_v.valid_from, pp_promo.valid_from) IS NULL
                  OR COALESCE(pp_promo_v.valid_from, pp_promo.valid_from) <= CURRENT_DATE)
             AND (COALESCE(pp_promo_v.valid_to, pp_promo.valid_to) IS NULL
                  OR COALESCE(pp_promo_v.valid_to, pp_promo.valid_to) >= CURRENT_DATE)
        THEN COALESCE(pp_promo_v.price, pp_promo.price)
        ELSE COALESCE(pp_retail_v.price, pp_retail.price)
    END AS effective_price,
    -- Active promotion flag
    CASE
        WHEN COALESCE(pp_promo_v.id, pp_promo.id) IS NOT NULL
             AND COALESCE(pp_promo_v.is_active, pp_promo.is_active) = true
             AND (COALESCE(pp_promo_v.valid_from, pp_promo.valid_from) IS NULL
                  OR COALESCE(pp_promo_v.valid_from, pp_promo.valid_from) <= CURRENT_DATE)
             AND (COALESCE(pp_promo_v.valid_to, pp_promo.valid_to) IS NULL
                  OR COALESCE(pp_promo_v.valid_to, pp_promo.valid_to) >= CURRENT_DATE)
        THEN true
        ELSE false
    END AS has_active_promotion,
    p.is_active,
    p.is_sellable,
    p.is_serialized,
    p.is_batch_managed,
    p.allow_decimal_quantity,
    p.track_inventory,
    p.metadata AS product_metadata
FROM products p
LEFT JOIN product_variants      pv           ON pv.product_id = p.id AND pv.is_active = true
LEFT JOIN product_categories    pc           ON p.category_id = pc.id
LEFT JOIN product_categories    pc_parent    ON pc.parent_category_id = pc_parent.id
LEFT JOIN brands                b            ON p.brand_id = b.id
LEFT JOIN units_of_measure      uom          ON p.base_uom_id = uom.id
-- Base product barcodes
LEFT JOIN product_barcodes      pb_base      ON p.id = pb_base.product_id AND pb_base.product_variant_id IS NULL AND pb_base.is_primary = true
-- Variant barcodes (FIX 9.1 / 9.4)
LEFT JOIN product_barcodes      pb_variant   ON pv.id = pb_variant.product_variant_id AND pb_variant.is_primary = true
LEFT JOIN tax_categories        tc           ON p.tax_category_id = tc.id
-- Retail price: base product (active selling retail list, prefers is_default=true)
LEFT JOIN product_prices pp_retail
    ON p.id = pp_retail.product_id
    AND pp_retail.product_variant_id IS NULL
    AND pp_retail.uom_id = p.base_uom_id
    AND pp_retail.min_quantity IS NOT DISTINCT FROM 1
    AND pp_retail.price_list_id = (
        SELECT id FROM price_lists
        WHERE is_active = true AND price_list_type = 'retail'
        ORDER BY is_default DESC, id ASC
        LIMIT 1
    )
    AND pp_retail.is_active = true
-- Retail price: variant (FIX 9.2 / 9.3)
LEFT JOIN product_prices pp_retail_v
    ON p.id = pp_retail_v.product_id
    AND pp_retail_v.product_variant_id = pv.id
    AND pp_retail_v.min_quantity IS NOT DISTINCT FROM 1
    AND pp_retail_v.price_list_id = (
        SELECT id FROM price_lists
        WHERE is_active = true AND price_list_type = 'retail'
        ORDER BY is_default DESC, id ASC
        LIMIT 1
    )
    AND pp_retail_v.is_active = true
-- Promo price: base product (active selling promotional list)
LEFT JOIN product_prices pp_promo
    ON p.id = pp_promo.product_id
    AND pp_promo.product_variant_id IS NULL
    AND pp_promo.uom_id = p.base_uom_id
    AND pp_promo.min_quantity IS NOT DISTINCT FROM 1
    AND pp_promo.price_list_id = (
        SELECT id FROM price_lists
        WHERE is_active = true AND price_list_type = 'promotional'
        ORDER BY is_default DESC, id ASC
        LIMIT 1
    )
    AND pp_promo.is_active = true
-- Promo price: variant
LEFT JOIN product_prices pp_promo_v
    ON p.id = pp_promo_v.product_id
    AND pp_promo_v.product_variant_id = pv.id
    AND pp_promo_v.min_quantity IS NOT DISTINCT FROM 1
    AND pp_promo_v.price_list_id = (
        SELECT id FROM price_lists
        WHERE is_active = true AND price_list_type = 'promotional'
        ORDER BY is_default DESC, id ASC
        LIMIT 1
    )
    AND pp_promo_v.is_active = true
WHERE p.is_active = true
  AND p.is_sellable = true
ORDER BY pc.name, p.name, pv.variant_name;

-- View: v_master_product_catalog
CREATE OR REPLACE VIEW v_master_product_catalog AS
SELECT 
    p.id AS product_id,
    p.organization_id,
    p.sku,
    p.name,
    p.description,
    p.product_type,
    p.is_serialized,
    p.is_batch_managed,
    p.is_active,
    p.is_sellable,
    p.is_purchasable,
    p.allow_decimal_quantity,
    p.track_inventory,
    p.metadata,
    p.created_at,
    p.updated_at,
    p.category_id,
    pc.name AS category_name,
    pc.code AS category_code,
    p.brand_id,
    b.name AS brand_name,
    b.code AS brand_code,
    p.tax_category_id,
    tc.name AS tax_category_name,
    tc.tax_rate AS tax_rate,
    tc.is_inclusive AS tax_inclusive,
    p.base_uom_id,
    uom.code AS base_uom_code,
    uom.name AS base_uom_name,
    -- Conversions
    COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', puc.id,
                    'from_uom_id', puc.from_uom_id,
                    'from_uom_code', fuom.code,
                    'from_uom_name', fuom.name,
                    'to_uom_id', puc.to_uom_id,
                    'to_uom_code', tuom.code,
                    'to_uom_name', tuom.name,
                    'conversion_factor', puc.conversion_factor,
                    'is_default', puc.is_default
                )
            )
            FROM product_uom_conversions puc
            JOIN units_of_measure fuom ON puc.from_uom_id = fuom.id
            JOIN units_of_measure tuom ON puc.to_uom_id = tuom.id
            WHERE puc.product_id = p.id
        ),
        '[]'::jsonb
    ) AS uom_conversions,
    -- Prices
    COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', pp.id,
                    'product_variant_id', pp.product_variant_id,
                    'price_list_id', pp.price_list_id,
                    'price_list_name', pl.name,
                    'price_list_code', pl.code,
                    'uom_id', pp.uom_id,
                    'uom_code', puom.code,
                    'uom_name', puom.name,
                    'price', pp.price,
                    'min_quantity', pp.min_quantity,
                    'max_quantity', pp.max_quantity,
                    'valid_from', pp.valid_from,
                    'valid_to', pp.valid_to,
                    'is_active', pp.is_active
                )
            )
            FROM product_prices pp
            JOIN price_lists pl ON pp.price_list_id = pl.id
            LEFT JOIN units_of_measure puom ON pp.uom_id = puom.id
            WHERE pp.product_id = p.id
        ),
        '[]'::jsonb
    ) AS prices,
    -- Variants
    COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', pv.id,
                    'variant_sku', pv.variant_sku,
                    'variant_name', pv.variant_name,
                    'variant_attributes', pv.variant_attributes,
                    'is_active', pv.is_active,
                    'metadata', pv.metadata
                )
            )
            FROM product_variants pv
            WHERE pv.product_id = p.id
        ),
        '[]'::jsonb
    ) AS variants,
    -- Barcodes
    COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', pb.id,
                    'product_variant_id', pb.product_variant_id,
                    'uom_id', pb.uom_id,
                    'uom_code', buom.code,
                    'uom_name', buom.name,
                    'barcode', pb.barcode,
                    'barcode_type', pb.barcode_type,
                    'is_primary', pb.is_primary
                )
            )
            FROM product_barcodes pb
            LEFT JOIN units_of_measure buom ON pb.uom_id = buom.id
            WHERE pb.product_id = p.id
        ),
        '[]'::jsonb
    ) AS barcodes,
    -- Inventory
    COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'stock_id', ist.id,
                    'store_id', ist.store_id,
                    'storage_location_id', ist.storage_location_id,
                    'storage_location_name', sl.name,
                    'storage_location_code', sl.code,
                    'product_variant_id', ist.product_variant_id,
                    'quantity_on_hand', ist.quantity_on_hand,
                    'quantity_available', ist.quantity_available,
                    'quantity_allocated', ist.quantity_allocated,
                    'quantity_on_order', ist.quantity_on_order,
                    'reorder_level', ist.reorder_level,
                    'reorder_quantity', ist.reorder_quantity,
                    'max_stock_level', ist.max_stock_level
                )
            )
            FROM inventory_stock ist
            LEFT JOIN storage_locations sl ON ist.storage_location_id = sl.id
            WHERE ist.product_id = p.id
        ),
        '[]'::jsonb
    ) AS inventory
FROM products p
LEFT JOIN product_categories pc ON p.category_id = pc.id
LEFT JOIN brands b ON p.brand_id = b.id
LEFT JOIN units_of_measure uom ON p.base_uom_id = uom.id
LEFT JOIN tax_categories tc ON p.tax_category_id = tc.id;

-- View: vw_recipe_bom
CREATE OR REPLACE VIEW vw_recipe_bom AS
SELECT
    r.id                        AS recipe_id,
    r.recipe_code,
    r.recipe_name,
    r.yield_quantity,
    r.organization_id,
    ri.id                       AS ingredient_line_id,
    ri.line_number,
    ri.quantity                 AS ingredient_qty,
    ri.is_optional,
    ri.is_byproduct,
    p.id                        AS product_id,
    p.sku,
    p.name                      AS product_name,
    pv.id                       AS variant_id,
    pv.variant_name,
    uom.id                      AS uom_id,
    uom.code                    AS uom_code,
    uom.name                    AS uom_name,
    pp.price                    AS unit_cost_estimate,
    ROUND(ri.quantity * COALESCE(pp.price, 0), 4) AS line_cost_estimate
FROM recipes r
JOIN recipe_ingredients ri      ON r.id = ri.recipe_id
JOIN products p                 ON ri.product_id = p.id
LEFT JOIN product_variants pv   ON ri.product_variant_id = pv.id
LEFT JOIN units_of_measure uom  ON ri.uom_id = uom.id
LEFT JOIN product_prices pp     ON p.id = pp.product_id
    AND pp.price_list_id        = (SELECT id FROM price_lists WHERE code = 'RETAIL_SAR' AND is_active = true LIMIT 1)
    AND pp.is_active            = true
WHERE r.is_active = true;

-- View: vw_restaurant_menu
CREATE OR REPLACE VIEW vw_restaurant_menu AS
SELECT
    mi.id                       AS menu_item_id,
    mi.store_id,
    mi.name                     AS item_name,
    mi.short_name,
    mi.description,
    mi.image_url,
    mi.base_price,
    mi.cost_price,
    mi.preparation_time_min,
    mi.is_available,
    mi.is_active,
    mi.display_order,
    mi.item_type,
    mi.metadata                 AS item_metadata,
    mc.id                       AS category_id,
    mc.name                     AS category_name,
    mc.code                     AS category_code,
    mc.parent_category_id,
    mc.display_order            AS category_display_order,
    mc.image_url                AS category_image_url,
    mc_parent.name              AS parent_category_name,
    tc.id                       AS tax_category_id,
    tc.tax_rate,
    tc.is_inclusive             AS tax_is_inclusive,
    mi.recipe_id,
    r.recipe_name,
    r.yield_quantity            AS recipe_yield,
    mi.product_id,
    mi.product_variant_id,
    p.sku                       AS product_sku,
    (SELECT COUNT(*) FROM menu_item_modifiers m WHERE m.menu_item_id = mi.id AND m.is_active = true)::INTEGER
                                AS active_modifier_count,
    CASE
        WHEN mi.base_price > 0 AND mi.cost_price > 0
        THEN ROUND(((mi.base_price - mi.cost_price) / mi.base_price) * 100, 2)
        ELSE NULL
    END                         AS margin_percent
FROM menu_items mi
JOIN menu_categories mc         ON mi.menu_category_id = mc.id
LEFT JOIN menu_categories mc_parent ON mc.parent_category_id = mc_parent.id
LEFT JOIN tax_categories tc     ON mi.tax_category_id = tc.id
LEFT JOIN recipes r             ON mi.recipe_id = r.id
LEFT JOIN products p            ON mi.product_id = p.id
WHERE mi.is_active = true;

-- View: vw_profit_margin_analysis
CREATE OR REPLACE VIEW vw_profit_margin_analysis AS
SELECT
    ptl.product_id,
    ptl.product_variant_id,
    p.sku,
    p.name AS product_name,
    pc.name AS category_name,
    pt.store_id,
    s.name AS store_name,
    DATE_TRUNC('month', pt.transaction_date)::DATE AS period_month,
    SUM(ptl.quantity) AS units_sold,
    SUM(ptl.line_total) AS total_revenue,
    SUM(ptl.cost_price * ptl.quantity) AS total_cost,
    SUM(ptl.line_total) - SUM(ptl.cost_price * ptl.quantity) AS gross_profit,
    CASE
        WHEN SUM(ptl.line_total) > 0
        THEN ROUND(
            (SUM(ptl.line_total) - SUM(ptl.cost_price * ptl.quantity))
            / SUM(ptl.line_total) * 100, 2
        )
        ELSE 0
    END AS gross_margin_pct,
    SUM(ptl.discount_amount) AS total_discounts,
    SUM(ptl.tax_amount) AS total_taxes
FROM pos_transaction_lines ptl
JOIN pos_transactions pt 
    ON pt.id = ptl.transaction_id 
    AND pt.status = 'completed'
JOIN products p 
    ON p.id = ptl.product_id
LEFT JOIN product_variants pv_id 
    ON pv_id.id = ptl.product_variant_id
LEFT JOIN product_categories pc 
    ON pc.id = p.category_id
JOIN stores s 
    ON s.id = pt.store_id
GROUP BY 
    ptl.product_id, 
    ptl.product_variant_id,
    p.sku, 
    p.name, 
    pc.name,
    pt.store_id, 
    s.name, 
    DATE_TRUNC('month', pt.transaction_date)
ORDER BY 
    period_month DESC, 
    gross_profit DESC;

-- View: vw_realtime_pnl
CREATE OR REPLACE VIEW vw_realtime_pnl AS
WITH daily_pos_sales AS (
    SELECT
        pt.store_id,
        s.organization_id,
        s.name AS store_name,
        pt.transaction_date::DATE AS period_date,
        COUNT(DISTINCT pt.id) AS transaction_count,
        COALESCE(SUM(ptl.line_total), 0) AS gross_sales,
        COALESCE(SUM(ptl.discount_amount), 0) AS total_discounts,
        COALESCE(SUM(ptl.tax_amount), 0) AS total_tax,
        COALESCE(SUM(ptl.cost_price * ptl.quantity), 0) AS total_cogs
    FROM pos_transactions pt
    JOIN stores s ON s.id = pt.store_id
    JOIN pos_transaction_lines ptl ON ptl.transaction_id = pt.id
    WHERE pt.status = 'completed'
    GROUP BY pt.store_id, s.organization_id, s.name, pt.transaction_date::DATE
),
daily_returns AS (
    SELECT
        sr.store_id,
        sr.return_date::DATE AS period_date,
        COUNT(DISTINCT sr.id) AS return_count,
        COALESCE(SUM(sr.total_refund_amount), 0) AS total_returns
    FROM sales_returns sr
    WHERE sr.status = 'completed'
    GROUP BY sr.store_id, sr.return_date::DATE
),
daily_invoices AS (
    SELECT
        inv.store_id,
        inv.organization_id,
        s.name AS store_name,
        inv.invoice_date AS period_date,
        COUNT(DISTINCT inv.id) AS invoice_count,
        COALESCE(SUM(inv.total_amount), 0) AS invoice_gross,
        COALESCE(SUM(inv.tax_amount), 0) AS invoice_tax,
        COALESCE(SUM(il_cost.total_cost), 0) AS invoice_cogs
    FROM invoices inv
    JOIN stores s ON s.id = inv.store_id
    LEFT JOIN (
        SELECT 
            il.invoice_id,
            SUM(COALESCE(p.cost_price, 0) * il.quantity) AS total_cost
        FROM invoice_lines il
        LEFT JOIN products p ON p.id = il.product_id
        GROUP BY il.invoice_id
    ) il_cost ON il_cost.invoice_id = inv.id
    WHERE inv.invoice_status NOT IN ('draft', 'cancelled')
    GROUP BY inv.store_id, inv.organization_id, s.name, inv.invoice_date
),
all_periods AS (
    SELECT store_id, organization_id, store_name, period_date FROM daily_pos_sales
    UNION
    SELECT store_id, organization_id, store_name, period_date FROM daily_invoices
)
SELECT
    ap.organization_id,
    ap.store_id,
    ap.store_name,
    ap.period_date,
    DATE_TRUNC('month', ap.period_date)::DATE AS period_month,
    COALESCE(ps.transaction_count, 0) + COALESCE(di.invoice_count, 0) AS total_transactions,
    COALESCE(ps.gross_sales, 0) + COALESCE(di.invoice_gross, 0) AS gross_revenue,
    COALESCE(ps.total_discounts, 0) AS total_discounts,
    COALESCE(ret.total_returns, 0) AS total_returns,
    (COALESCE(ps.gross_sales, 0) + COALESCE(di.invoice_gross, 0) - COALESCE(ps.total_discounts, 0) - COALESCE(ret.total_returns, 0)) AS net_revenue,
    COALESCE(ps.total_cogs, 0) + COALESCE(di.invoice_cogs, 0) AS cogs,
    (COALESCE(ps.gross_sales, 0) + COALESCE(di.invoice_gross, 0) - COALESCE(ps.total_discounts, 0) - COALESCE(ret.total_returns, 0))
        - (COALESCE(ps.total_cogs, 0) + COALESCE(di.invoice_cogs, 0)) AS gross_profit,
    CASE
        WHEN (COALESCE(ps.gross_sales, 0) + COALESCE(di.invoice_gross, 0) - COALESCE(ps.total_discounts, 0) - COALESCE(ret.total_returns, 0)) > 0
        THEN ROUND(
            ((COALESCE(ps.gross_sales, 0) + COALESCE(di.invoice_gross, 0) - COALESCE(ps.total_discounts, 0) - COALESCE(ret.total_returns, 0))
             - (COALESCE(ps.total_cogs, 0) + COALESCE(di.invoice_cogs, 0)))
            / (COALESCE(ps.gross_sales, 0) + COALESCE(di.invoice_gross, 0) - COALESCE(ps.total_discounts, 0) - COALESCE(ret.total_returns, 0)) * 100, 2
        )
        ELSE 0
    END AS gross_margin_pct,
    COALESCE(ps.total_tax, 0) + COALESCE(di.invoice_tax, 0) AS total_tax_collected
FROM all_periods ap
LEFT JOIN daily_pos_sales ps ON ps.store_id = ap.store_id AND ps.period_date = ap.period_date
LEFT JOIN daily_returns ret ON ret.store_id = ap.store_id AND ret.period_date = ap.period_date
LEFT JOIN daily_invoices di ON di.store_id = ap.store_id AND di.period_date = ap.period_date;

-- View: vw_stock_movement_ledger
CREATE OR REPLACE VIEW vw_stock_movement_ledger AS
SELECT
    sm.id AS movement_id,
    sm.movement_date,
    COALESCE(sm.to_store_id, sm.from_store_id) AS store_id,
    s.name AS store_name,
    s.organization_id,
    sm.product_id,
    p.sku,
    p.name AS product_name,
    pb.barcode,
    pc.name AS category_name,
    sm.movement_type,
    sm.reference_type,
    sm.reference_id,
    sm.batch_number,
    sm.serial_number,
    CASE WHEN sm.quantity > 0 THEN sm.quantity ELSE 0 END AS quantity_in,
    CASE WHEN sm.quantity < 0 THEN ABS(sm.quantity) ELSE 0 END AS quantity_out,
    sm.quantity AS net_quantity,
    COALESCE(sm.cost_per_unit, p.cost_price, 0) AS unit_cost,
    COALESCE(sm.total_value, sm.quantity * COALESCE(sm.cost_per_unit, p.cost_price, 0)) AS movement_value,
    SUM(sm.quantity) OVER (
        PARTITION BY COALESCE(sm.to_store_id, sm.from_store_id), sm.product_id
        ORDER BY sm.movement_date, sm.id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS running_quantity,
    SUM(sm.quantity) OVER (
        PARTITION BY COALESCE(sm.to_store_id, sm.from_store_id), sm.product_id
        ORDER BY sm.movement_date, sm.id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) * COALESCE(sm.cost_per_unit, p.cost_price, 0) AS running_valuation,
    sm.status,
    sm.metadata
FROM stock_movements sm
JOIN products p ON p.id = sm.product_id
LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = true
LEFT JOIN product_categories pc ON pc.id = p.category_id
LEFT JOIN stores s ON s.id = COALESCE(sm.to_store_id, sm.from_store_id);

-- View: vw_vendor_performance_ppv
CREATE OR REPLACE VIEW vw_vendor_performance_ppv AS
SELECT
    bp.id AS supplier_id,
    bp.code AS supplier_code,
    bp.name AS supplier_name,
    po.organization_id,
    po.id AS po_id,
    po.po_number,
    po.po_date,
    po.expected_delivery_date,
    grn.id AS grn_id,
    grn.grn_number,
    grn.receipt_date,
    p.id AS product_id,
    p.sku,
    p.name AS product_name,
    pol.quantity AS ordered_quantity,
    grni.quantity_received,
    grni.quantity_rejected,
    ROUND((grni.quantity_received / NULLIF(pol.quantity, 0)) * 100, 2) AS fill_rate_pct,
    CASE 
        WHEN po.expected_delivery_date IS NOT NULL AND grn.receipt_date::DATE <= po.expected_delivery_date::DATE THEN true
        WHEN po.expected_delivery_date IS NULL THEN true
        ELSE false
    END AS is_on_time,
    pol.unit_price AS po_unit_price,
    COALESCE(grni.unit_cost, pol.unit_price) AS grn_unit_cost,
    (COALESCE(grni.unit_cost, pol.unit_price) - pol.unit_price) AS unit_price_variance,
    ROUND((COALESCE(grni.unit_cost, pol.unit_price) - pol.unit_price) * grni.quantity_received, 2) AS total_price_variance,
    CASE
        WHEN (COALESCE(grni.unit_cost, pol.unit_price) - pol.unit_price) > 0 THEN 'unfavorable'
        WHEN (COALESCE(grni.unit_cost, pol.unit_price) - pol.unit_price) < 0 THEN 'favorable'
        ELSE 'at_cost'
    END AS variance_status
FROM goods_receipt_notes grn
JOIN goods_receipt_note_items grni ON grni.grn_id = grn.id
JOIN purchase_orders po ON po.id = grn.purchase_order_id
LEFT JOIN purchase_order_lines pol ON pol.id = grni.purchase_order_line_id
JOIN business_partners bp ON bp.id = grn.partners_id
JOIN products p ON p.id = grni.product_id;

-- View: vw_accounts_payable
CREATE OR REPLACE VIEW vw_accounts_payable AS
SELECT
    po.id                       AS po_id,
    po.po_number,
    po.organization_id,
    org.name                    AS organization_name,
    sup.id                      AS supplier_id,
    sup.name                    AS supplier_name,
    NULL::TEXT                  AS contact_person,
    NULL::TEXT                  AS email,
    sup.payment_terms_id        AS supplier_payment_terms,
    s.name                      AS store_name,
    po.po_date,
    po.expected_delivery_date,
    po.status,
    po.total_amount             AS po_total,
    po.discount_amount,
    po.tax_amount,
    -- Amount outstanding: items received but not yet paid
    (SELECT COALESCE(SUM(pol.received_quantity * pol.unit_price), 0)
     FROM purchase_order_lines pol WHERE pol.purchase_order_id = po.id) AS received_amount,
    po.metadata->>'amount_paid' AS amount_paid_str,
    po.created_at
FROM purchase_orders po
JOIN organizations org ON org.id = po.organization_id
JOIN business_partners sup ON sup.id = po.partner_id
JOIN stores        s   ON s.id   = po.store_id
WHERE po.status = 'partially_received' OR po.status = 'received' OR po.status = 'approved'
ORDER BY po.po_date;

-- View: vw_supplier_aging_report
CREATE OR REPLACE VIEW vw_supplier_aging_report AS
WITH po_balances AS (
    SELECT
        po.id AS po_id,
        po.partner_id,
        po.organization_id,
        COALESCE(po.expected_delivery_date, (po.po_date + INTERVAL '30 days')::DATE) AS due_date,
        (
            SELECT COALESCE(SUM(pol.received_quantity * pol.unit_price), 0)
            FROM purchase_order_lines pol
            WHERE pol.purchase_order_id = po.id
        ) - COALESCE(NULLIF(po.metadata->>'amount_paid', '')::numeric, 0) AS balance_due,
        po.status
    FROM purchase_orders po
    WHERE po.status IN ('partially_received', 'received', 'approved')
)
SELECT
    bp.id AS supplier_id,
    bp.code AS supplier_code,
    bp.name AS supplier_name,
    bp.credit_limit,
    pb.organization_id,
    COALESCE(SUM(CASE WHEN pb.due_date >= CURRENT_DATE THEN pb.balance_due ELSE 0 END), 0) AS current_amount,
    COALESCE(SUM(CASE WHEN pb.due_date < CURRENT_DATE AND CURRENT_DATE - pb.due_date <= 30 THEN pb.balance_due ELSE 0 END), 0) AS overdue_1_30,
    COALESCE(SUM(CASE WHEN CURRENT_DATE - pb.due_date BETWEEN 31 AND 60 THEN pb.balance_due ELSE 0 END), 0) AS overdue_31_60,
    COALESCE(SUM(CASE WHEN CURRENT_DATE - pb.due_date BETWEEN 61 AND 90 THEN pb.balance_due ELSE 0 END), 0) AS overdue_61_90,
    COALESCE(SUM(CASE WHEN CURRENT_DATE - pb.due_date > 90 THEN pb.balance_due ELSE 0 END), 0) AS overdue_over_90,
    COALESCE(SUM(CASE WHEN pb.balance_due > 0 THEN pb.balance_due ELSE 0 END), 0) AS total_outstanding,
    COUNT(CASE WHEN pb.due_date < CURRENT_DATE AND pb.balance_due > 0 THEN 1 END)::INTEGER AS overdue_po_count,
    MAX(pb.due_date) AS latest_due_date
FROM business_partners bp
LEFT JOIN po_balances pb
    ON pb.partner_id = bp.id
    AND pb.balance_due > 0
WHERE bp.is_active = true AND bp.partner_role = 'supplier'
GROUP BY
    bp.id, bp.code, bp.name,
    bp.credit_limit, pb.organization_id
ORDER BY total_outstanding DESC;
