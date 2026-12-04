-- +goose Up
-- Phase 1: Pricing Guardrails, Store Default Sales Price List, and GRN Cost Fix

ALTER TABLE "public"."stores"
    ADD COLUMN IF NOT EXISTS "default_sales_price_list_id" integer NULL;

ALTER TABLE "public"."price_lists"
    ALTER COLUMN "price_list_type" SET DEFAULT 'retail';

UPDATE "public"."price_lists"
SET "price_list_type" = 'retail'
WHERE "price_list_type" IS NULL OR TRIM("price_list_type") = '';

-- +goose StatementBegin
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'price_lists_price_list_type_check'
          AND conrelid = 'public.price_lists'::regclass
    ) THEN
        ALTER TABLE "public"."price_lists"
            ADD CONSTRAINT "price_lists_price_list_type_check"
            CHECK (price_list_type IN ('base', 'purchase', 'retail', 'wholesale', 'promo', 'promotional', 'vip', 'member'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'stores_default_sales_price_list_id_fkey'
          AND conrelid = 'public.stores'::regclass
    ) THEN
        ALTER TABLE "public"."stores"
            ADD CONSTRAINT "stores_default_sales_price_list_id_fkey"
            FOREIGN KEY ("default_sales_price_list_id") REFERENCES "public"."price_lists" ("id") ON DELETE SET NULL;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fn_resolve_default_sales_price_list_id()
RETURNS INTEGER AS $$
    SELECT id
    FROM price_lists
    WHERE is_active = true
      AND COALESCE(price_list_type, 'retail') IN ('retail', 'wholesale')
    ORDER BY
        is_default DESC,
        CASE WHEN code IN ('RETAIL_SAR', 'RETAIL') THEN 0 ELSE 1 END,
        id ASC
    LIMIT 1;
$$ LANGUAGE sql STABLE;

-- Resolve the active sales-eligible price list for a specific store (falling back to org default).
CREATE OR REPLACE FUNCTION fn_resolve_store_sales_price_list_id(p_store_id INTEGER)
RETURNS INTEGER AS $$
    SELECT COALESCE(
        (
            SELECT pl.id
            FROM stores st
            JOIN price_lists pl ON pl.id = st.default_sales_price_list_id
            WHERE st.id = p_store_id
              AND pl.is_active = true
              AND COALESCE(pl.price_list_type, 'retail') IN ('retail', 'wholesale')
            LIMIT 1
        ),
        fn_resolve_default_sales_price_list_id()
    );
$$ LANGUAGE sql STABLE;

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
-- Retail price: base product (strictly sales-eligible; never base/purchase)
LEFT JOIN product_prices pp_retail
    ON p.id = pp_retail.product_id
    AND pp_retail.product_variant_id IS NULL
    AND pp_retail.price_list_id = fn_resolve_default_sales_price_list_id()
    AND pp_retail.is_active = true
-- Retail price: variant (FIX 9.2 / 9.3)
LEFT JOIN product_prices pp_retail_v
    ON p.id = pp_retail_v.product_id
    AND pp_retail_v.product_variant_id = pv.id
    AND pp_retail_v.price_list_id = fn_resolve_default_sales_price_list_id()
    AND pp_retail_v.is_active = true
-- Promo price: base product
LEFT JOIN product_prices pp_promo
    ON p.id = pp_promo.product_id
    AND pp_promo.product_variant_id IS NULL
    AND pp_promo.price_list_id = (SELECT id FROM price_lists WHERE (code IN ('PROMO_SAR', 'PROMO') OR price_list_type IN ('promo', 'promotional')) AND is_active = true ORDER BY CASE WHEN code = 'PROMO_SAR' THEN 0 ELSE 1 END, id ASC LIMIT 1)
    AND pp_promo.is_active = true
-- Promo price: variant
LEFT JOIN product_prices pp_promo_v
    ON p.id = pp_promo_v.product_id
    AND pp_promo_v.product_variant_id = pv.id
    AND pp_promo_v.price_list_id = (SELECT id FROM price_lists WHERE (code IN ('PROMO_SAR', 'PROMO') OR price_list_type IN ('promo', 'promotional')) AND is_active = true ORDER BY CASE WHEN code = 'PROMO_SAR' THEN 0 ELSE 1 END, id ASC LIMIT 1)
    AND pp_promo_v.is_active = true
WHERE p.is_active = true
  AND p.is_sellable = true
ORDER BY pc.name, p.name, pv.variant_name;
-- =====================================================
-- FIX #9 (continued): Variant-aware POS functions
-- =====================================================

CREATE OR REPLACE FUNCTION fn_pos_get_products_with_stock(
    p_store_id              INTEGER,
    p_category_id           INTEGER  DEFAULT NULL,
    p_search_term           VARCHAR  DEFAULT NULL,
    p_include_out_of_stock  BOOLEAN  DEFAULT false
)
RETURNS TABLE (
    product_id          INTEGER,
    product_variant_id  INTEGER,
    sku                 VARCHAR,
    product_name        VARCHAR,
    variant_attributes  JSONB,
    description         TEXT,
    category_id         INTEGER,
    category_name       VARCHAR,
    brand_name          VARCHAR,
    barcode             VARCHAR,
    uom_code            VARCHAR,
    decimal_places      INTEGER,
    retail_price        NUMERIC,
    promo_price         NUMERIC,
    effective_price     NUMERIC,
    has_promotion       BOOLEAN,
    promotion_name      VARCHAR,
    discount_percent    VARCHAR,
    promo_min_quantity  NUMERIC,
    tax_rate            NUMERIC,
    tax_is_inclusive    BOOLEAN,
    quantity_available  NUMERIC,
    quantity_on_hand    NUMERIC,
    quantity_allocated  NUMERIC,
    is_in_stock         BOOLEAN,
    is_low_stock        BOOLEAN,
    reorder_level       NUMERIC,
    allow_decimal_quantity BOOLEAN,
    is_serialized       BOOLEAN,
    is_batch_managed    BOOLEAN,
    product_metadata    JSONB,
    product_variants    JSONB,
    package_n_price     JSONB,
    product_uom_conversions JSONB
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        cat.product_id,
        cat.product_variant_id,
        cat.sku::VARCHAR,
        cat.product_name::VARCHAR,
        cat.variant_attributes,
        cat.description,
        cat.category_id,
        cat.category_name::VARCHAR,
        cat.brand_name::VARCHAR,
        cat.barcode::VARCHAR,
        cat.uom_code::VARCHAR,
        cat.decimal_places::INTEGER,
        COALESCE(pp_store_retail.price, cat.retail_price) AS retail_price,
        COALESCE(cat.promo_price, promo_rule.calculated_promo_price) AS promo_price,
        COALESCE(cat.promo_price, promo_rule.calculated_promo_price, pp_store_retail.price, cat.retail_price) AS effective_price,
        (cat.has_active_promotion OR (promo_rule.promo_name IS NOT NULL)) AS has_promotion,
        COALESCE(cat.promotion_name, promo_rule.promo_name)::VARCHAR AS promotion_name,
        COALESCE(cat.discount_percent, promo_rule.calc_discount_percent)::VARCHAR AS discount_percent,
        COALESCE(cat.promo_min_quantity, promo_rule.promo_min_qty) AS promo_min_quantity,
        cat.tax_rate,
        cat.tax_is_inclusive,
        -- FIX 9.3: Join on both product_id AND product_variant_id
        COALESCE(inv.quantity_available, 0)::NUMERIC,
        COALESCE(inv.quantity_on_hand,   0)::NUMERIC,
        COALESCE(inv.quantity_allocated, 0)::NUMERIC,
        (COALESCE(inv.quantity_available, 0) > 0),
        (COALESCE(inv.quantity_available, 0) <= COALESCE(inv.reorder_level, 0) AND COALESCE(inv.quantity_available, 0) > 0),
        COALESCE(inv.reorder_level, 0)::NUMERIC,
        cat.allow_decimal_quantity,
        cat.is_serialized,
        cat.is_batch_managed,
        cat.product_metadata,
        (SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'id', pv.id,
                'product_id', pv.product_id,
                'variant_sku', pv.variant_sku,
                'variant_name', pv.variant_name,
                'variant_attributes', pv.variant_attributes,
                'price', (
                    SELECT ppv.price
                    FROM product_prices ppv
                    INNER JOIN price_lists plv ON ppv.price_list_id = plv.id
                        AND plv.is_active = true
                        AND COALESCE(plv.price_list_type, 'retail') IN ('retail', 'wholesale')
                    WHERE ppv.product_id = pv.product_id
                      AND ppv.product_variant_id = pv.id
                      AND ppv.is_active = true
                      AND (ppv.valid_from IS NULL OR ppv.valid_from <= CURRENT_DATE)
                      AND (ppv.valid_to   IS NULL OR ppv.valid_to   >= CURRENT_DATE)
                    ORDER BY
                        CASE WHEN ppv.price_list_id = fn_resolve_store_sales_price_list_id(p_store_id) THEN 0 ELSE 1 END,
                        plv.is_default DESC,
                        ppv.valid_from DESC NULLS LAST,
                        ppv.id DESC
                    LIMIT 1
                ),
                'is_active', pv.is_active,
                'metadata', COALESCE(pv.metadata, '{}'::jsonb),
                'created_at', pv.created_at,
                'updated_at', pv.updated_at
            )
            ORDER BY pv.id
        ), '[]'::jsonb)
         FROM product_variants pv
         WHERE pv.product_id = cat.product_id),
        -- FIX 9.2: Include variant_id and variant_attributes in package_n_price JSON
        (SELECT COALESCE(jsonb_agg(s.rec ORDER BY s.pl_code, s.uom_code), '[]'::jsonb)
         FROM (
             SELECT pl.code AS pl_code, uom.code AS uom_code,
                    jsonb_build_object(
                        'product_name',        cat.product_name,
                        'price_list_id',       pl.id,
                        'price_list_code',     pl.code,
                        'price_list_name',     pl.name,
                        'price_list',          pl.name,
                        'price_list_type',     pl.price_list_type,
                        'currency_code',       pl.currency_code,
                        'uom_id',              uom.id,
                        'uom_code',            uom.code,
                        'uom',                 uom.code,
                        'uom_name',            uom.name,
                        'decimal_places',      uom.decimal_places,
                        'price',               pp.price,
                        'min_quantity',        pp.min_quantity,
                        'max_quantity',        pp.max_quantity,
                        'valid_from',          pp.valid_from,
                        'valid_to',            pp.valid_to,
                        'metadata',            COALESCE(pp.metadata, '{}'::jsonb),
                        'barcodes',            (SELECT COALESCE(jsonb_agg(pb.barcode), '[]'::jsonb)
                                                FROM product_barcodes pb
                                                WHERE pb.product_id = pp.product_id
                                                  AND (pb.product_variant_id = cat.product_variant_id
                                                       OR (cat.product_variant_id IS NULL AND pb.product_variant_id IS NULL)))
                    ) AS rec
             FROM product_prices pp
             INNER JOIN price_lists pl ON pp.price_list_id = pl.id
                 AND pl.is_active = true
                 AND COALESCE(pl.price_list_type, 'retail') NOT IN ('base', 'purchase')
             LEFT JOIN units_of_measure uom ON pp.uom_id = uom.id
             WHERE pp.product_id = cat.product_id
               AND (pp.product_variant_id = cat.product_variant_id OR pp.product_variant_id IS NULL)
               AND pp.is_active = true
               AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
               AND (pp.valid_to   IS NULL OR pp.valid_to   >= CURRENT_DATE)
         ) AS s),
        (SELECT COALESCE(jsonb_agg(conv.cv ORDER BY conv.fu_code, conv.tu_code), '[]'::jsonb)
         FROM (
             SELECT fu.code AS fu_code, tu.code AS tu_code,
                    jsonb_build_object(
                        'from_uom_id', fu.id, 'from_uom_code', fu.code, 'from_uom_name', fu.name,
                        'to_uom_id',   tu.id, 'to_uom_code',   tu.code, 'to_uom_name',   tu.name,
                        'conversion_factor', puc.conversion_factor
                    ) AS cv
             FROM product_uom_conversions puc
             JOIN units_of_measure fu ON puc.from_uom_id = fu.id
             JOIN units_of_measure tu ON puc.to_uom_id   = tu.id
             WHERE puc.product_id = cat.product_id
         ) AS conv)
    FROM vw_pos_product_catalog cat
    LEFT JOIN LATERAL (
        SELECT pp.price
        FROM product_prices pp
        WHERE pp.product_id = cat.product_id
          AND (pp.product_variant_id = cat.product_variant_id
               OR (cat.product_variant_id IS NULL AND pp.product_variant_id IS NULL))
          AND pp.price_list_id = fn_resolve_store_sales_price_list_id(p_store_id)
          AND pp.is_active = true
          AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
          AND (pp.valid_to   IS NULL OR pp.valid_to   >= CURRENT_DATE)
        ORDER BY
            CASE WHEN pp.uom_id IS NOT DISTINCT FROM cat.uom_id THEN 0 ELSE 1 END,
            COALESCE(pp.min_quantity, 1) ASC,
            pp.id ASC
        LIMIT 1
    ) pp_store_retail ON true
    LEFT JOIN LATERAL (
        SELECT 
            pr.name AS promo_name,
            pr.min_quantity AS promo_min_qty,
            pr.discount_value,
            pr.promotion_type,
            CASE 
                WHEN pr.promotion_type = 'percentage_discount' AND cat.retail_price IS NOT NULL THEN
                    ROUND(cat.retail_price * (1.0 - (pr.discount_value / 100.0)), 2)
                WHEN pr.promotion_type = 'fixed_discount' AND cat.retail_price IS NOT NULL THEN
                    GREATEST(0.00, cat.retail_price - pr.discount_value)
                ELSE cat.retail_price
            END AS calculated_promo_price,
            CASE
                WHEN pr.promotion_type = 'percentage_discount' AND pr.discount_value IS NOT NULL THEN
                    CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM pr.discount_value::text)), '%')
                ELSE NULL
            END AS calc_discount_percent
        FROM promotions pr
        WHERE pr.is_active = true
          AND (pr.valid_from IS NULL OR pr.valid_from <= CURRENT_TIMESTAMP)
          AND (pr.valid_to IS NULL OR pr.valid_to >= CURRENT_TIMESTAMP)
          AND (cardinality(pr.store_ids) = 0 OR p_store_id = ANY(pr.store_ids))
          AND (
              pr.applies_to = 'all'
              OR (pr.applies_to = 'product' AND cat.product_id = ANY(pr.target_product_ids))
              OR (pr.applies_to = 'category' AND cat.category_id = ANY(pr.target_category_ids))
          )
          AND (
              NOT (pr.metadata ? 'target_uoms')
              OR NOT (pr.metadata->'target_uoms' ? cat.product_id::text)
              OR (
                  jsonb_typeof(pr.metadata->'target_uoms'->(cat.product_id::text)) = 'array'
                  AND (pr.metadata->'target_uoms'->(cat.product_id::text)) @> cat.uom_id::text::jsonb
              )
              OR (pr.metadata->'target_uoms'->>(cat.product_id::text)) = cat.uom_id::text
          )
          AND (
              NOT (pr.metadata ? 'target_variants')
              OR NOT (pr.metadata->'target_variants' ? cat.product_id::text)
              OR cat.product_variant_id IS NULL
              OR (
                  jsonb_typeof(pr.metadata->'target_variants'->(cat.product_id::text)) = 'array'
                  AND (pr.metadata->'target_variants'->(cat.product_id::text)) @> cat.product_variant_id::text::jsonb
              )
              OR (pr.metadata->'target_variants'->>(cat.product_id::text)) = cat.product_variant_id::text
          )
        ORDER BY pr.created_at DESC
        LIMIT 1
    ) promo_rule ON true
    -- FIX 9.3: correct variant-aware inventory join
    LEFT JOIN inventory_stock inv
        ON inv.product_id = cat.product_id
        AND inv.store_id = p_store_id
        AND (inv.product_variant_id = cat.product_variant_id
             OR (cat.product_variant_id IS NULL AND inv.product_variant_id IS NULL))
    WHERE
        (p_category_id IS NULL OR cat.category_id = p_category_id)
        AND (p_search_term IS NULL
             OR cat.product_name ILIKE '%' || p_search_term || '%'
             OR cat.sku         ILIKE '%' || p_search_term || '%'
             OR cat.barcode     ILIKE '%' || p_search_term || '%')
        AND (p_include_out_of_stock = true OR COALESCE(inv.quantity_available, 0) > 0)
    ORDER BY cat.category_name, cat.product_name;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd


-- =====================================================
-- FIX #19 (P1): Low stock alert view
-- =====================================================

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fn_pos_get_product_by_barcode(p_barcode VARCHAR, p_store_id INTEGER)
RETURNS TABLE (
    product_id INTEGER,
    sku VARCHAR,
    product_name VARCHAR,
    description TEXT,
    category_name VARCHAR,
    brand_name VARCHAR,
    barcode VARCHAR,
    uom_code VARCHAR,
    decimal_places INTEGER,
    retail_price NUMERIC,
    promo_price NUMERIC,
    effective_price NUMERIC,
    has_promotion BOOLEAN,
    promotion_name VARCHAR,
    promo_min_quantity NUMERIC,
    tax_rate NUMERIC,
    tax_is_inclusive BOOLEAN,
    quantity_available NUMERIC,
    is_in_stock BOOLEAN,
    allow_decimal_quantity BOOLEAN,
    is_serialized BOOLEAN,
    is_batch_managed BOOLEAN,
    product_metadata JSONB,
    package_n_price JSONB,
    product_uom_conversions JSONB
) AS $$
DECLARE
    v_product_id INT;
    v_variant_id INT;
    v_uom_id INT;
    v_uom_code VARCHAR;
    v_decimal_places INT;
    v_retail_price NUMERIC;
    v_promo_price NUMERIC;
    v_uom_factor NUMERIC := 1.0;
BEGIN
    -- 1. Find product / variant / uom by matching barcode
    SELECT pb.product_id, pb.product_variant_id, pb.uom_id INTO v_product_id, v_variant_id, v_uom_id
    FROM product_barcodes pb
    WHERE pb.barcode = p_barcode
    LIMIT 1;

    IF v_product_id IS NULL THEN
        RETURN;
    END IF;

    -- If barcode has a specific UOM assigned:
    IF v_uom_id IS NOT NULL THEN
        SELECT code, decimal_places INTO v_uom_code, v_decimal_places
        FROM units_of_measure WHERE id = v_uom_id;

        -- Fetch UOM-specific retail price (strictly store sales-eligible price list)
        SELECT price INTO v_retail_price
        FROM product_prices
        WHERE product_id = v_product_id
          AND (product_variant_id = v_variant_id OR (product_variant_id IS NULL AND v_variant_id IS NULL))
          AND price_list_id = fn_resolve_store_sales_price_list_id(p_store_id)
          AND uom_id = v_uom_id
          AND is_active = true
          AND (valid_from IS NULL OR valid_from <= CURRENT_DATE)
          AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
        LIMIT 1;

        -- Fetch UOM-specific promo price
        SELECT price INTO v_promo_price
        FROM product_prices
        WHERE product_id = v_product_id
          AND (product_variant_id = v_variant_id OR (product_variant_id IS NULL AND v_variant_id IS NULL))
          AND price_list_id IN (SELECT id FROM price_lists WHERE (code IN ('PROMO', 'PROMO_SAR') OR price_list_type IN ('promo', 'promotional')) AND is_active = true)
          AND uom_id = v_uom_id
          AND is_active = true
          AND (valid_from IS NULL OR valid_from <= CURRENT_DATE)
          AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
        LIMIT 1;

        -- Calculate conversion factor from base unit if available
        IF v_uom_code IS NOT NULL THEN
            v_uom_factor := COALESCE(fn_convert_uom_quantity(v_product_id, v_uom_code, 1.0), 1.0);
        END IF;
    END IF;

    -- 2. Return catalog query matching product ID and variant ID
    RETURN QUERY
    SELECT 
        cat.product_id,
        cat.sku::VARCHAR,
        cat.product_name::VARCHAR,
        cat.description,
        cat.category_name::VARCHAR,
        cat.brand_name::VARCHAR,
        p_barcode::VARCHAR AS barcode, -- Return scanned barcode
        COALESCE(v_uom_code, cat.uom_code)::VARCHAR AS uom_code,
        COALESCE(v_decimal_places, cat.decimal_places)::INTEGER AS decimal_places,
        COALESCE(v_retail_price, CASE WHEN v_uom_factor > 1 THEN ROUND(COALESCE(pp_store_retail.price, cat.retail_price) * v_uom_factor, 2) ELSE COALESCE(pp_store_retail.price, cat.retail_price) END) AS retail_price,
        COALESCE(v_promo_price, COALESCE(cat.promo_price, promo_rule.calculated_promo_price)) AS promo_price,
        COALESCE(v_promo_price, COALESCE(cat.promo_price, promo_rule.calculated_promo_price), COALESCE(v_retail_price, CASE WHEN v_uom_factor > 1 THEN ROUND(COALESCE(pp_store_retail.price, cat.retail_price) * v_uom_factor, 2) ELSE COALESCE(pp_store_retail.price, cat.retail_price) END)) AS effective_price,
        (cat.has_active_promotion OR (promo_rule.promo_name IS NOT NULL)) AS has_promotion,
        COALESCE(cat.promotion_name, promo_rule.promo_name)::VARCHAR AS promotion_name,
        COALESCE(cat.promo_min_quantity, promo_rule.promo_min_qty) AS promo_min_quantity,
        cat.tax_rate,
        cat.tax_is_inclusive,
        ROUND(COALESCE(inv.quantity_available, 0) / GREATEST(v_uom_factor, 1.0), 3)::NUMERIC AS quantity_available,
        (COALESCE(inv.quantity_available, 0) > 0),
        cat.allow_decimal_quantity,
        cat.is_serialized,
        cat.is_batch_managed,
        cat.product_metadata,
        (SELECT COALESCE(jsonb_agg(s.rec ORDER BY s.pl_code, s.uom_code), '[]'::jsonb)
         FROM (
             SELECT 
                 pl.code AS pl_code,
                 uom.code AS uom_code,
                 jsonb_build_object(
                     'product_name', p.name,
                     'price_list_id', pl.id,
                     'price_list_code', pl.code,
                     'price_list_name', pl.name,
                     'price_list', pl.name,
                     'price_list_type', pl.price_list_type,
                     'currency_code', pl.currency_code,
                     'uom_id', uom.id,
                     'uom_code', uom.code,
                     'uom', uom.code,
                     'uom_name', uom.name,
                     'decimal_places', uom.decimal_places,
                     'price', pp.price,
                     'min_quantity', pp.min_quantity,
                     'max_quantity', pp.max_quantity,
                     'valid_from', pp.valid_from,
                     'valid_to', pp.valid_to,
                     'metadata', COALESCE(pp.metadata, '{}'::jsonb),
                     'barcodes', (SELECT COALESCE(jsonb_agg(pb.barcode), '[]'::jsonb) FROM product_barcodes pb WHERE pb.product_id = pp.product_id)
                 ) AS rec
             FROM product_prices pp
             INNER JOIN products p ON pp.product_id = p.id
             INNER JOIN price_lists pl ON pp.price_list_id = pl.id
                 AND pl.is_active = true
                 AND COALESCE(pl.price_list_type, 'retail') NOT IN ('base', 'purchase')
             LEFT JOIN units_of_measure uom ON pp.uom_id = uom.id
             WHERE pp.product_id = cat.product_id
               AND pp.is_active = true
               AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
               AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
         ) AS s),
        (SELECT COALESCE(jsonb_agg(conv.cv ORDER BY conv.fu_code, conv.tu_code), '[]'::jsonb)
         FROM (
             SELECT fu.code AS fu_code, tu.code AS tu_code,
                    jsonb_build_object(
                         'from_uom_id', fu.id, 'from_uom_code', fu.code, 'from_uom_name', fu.name,
                         'to_uom_id', tu.id, 'to_uom_code', tu.code, 'to_uom_name', tu.name,
                         'conversion_factor', puc.conversion_factor
                    ) AS cv
             FROM product_uom_conversions puc
             JOIN units_of_measure fu ON puc.from_uom_id = fu.id
             JOIN units_of_measure tu ON puc.to_uom_id = tu.id
             WHERE puc.product_id = cat.product_id
         ) AS conv)
    FROM vw_pos_product_catalog cat
    LEFT JOIN LATERAL (
        SELECT pp.price
        FROM product_prices pp
        WHERE pp.product_id = cat.product_id
          AND (pp.product_variant_id = cat.product_variant_id
               OR (cat.product_variant_id IS NULL AND pp.product_variant_id IS NULL))
          AND pp.price_list_id = fn_resolve_store_sales_price_list_id(p_store_id)
          AND pp.is_active = true
          AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
          AND (pp.valid_to   IS NULL OR pp.valid_to   >= CURRENT_DATE)
        ORDER BY
            CASE WHEN pp.uom_id IS NOT DISTINCT FROM cat.uom_id THEN 0 ELSE 1 END,
            COALESCE(pp.min_quantity, 1) ASC,
            pp.id ASC
        LIMIT 1
    ) pp_store_retail ON true
    LEFT JOIN LATERAL (
        SELECT 
            pr.name AS promo_name,
            pr.min_quantity AS promo_min_qty,
            pr.discount_value,
            pr.promotion_type,
            CASE 
                WHEN pr.promotion_type = 'percentage_discount' AND cat.retail_price IS NOT NULL THEN
                    ROUND(cat.retail_price * (1.0 - (pr.discount_value / 100.0)), 2)
                WHEN pr.promotion_type = 'fixed_discount' AND cat.retail_price IS NOT NULL THEN
                    GREATEST(0.00, cat.retail_price - pr.discount_value)
                ELSE cat.retail_price
            END AS calculated_promo_price
        FROM promotions pr
        WHERE pr.is_active = true
          AND (pr.valid_from IS NULL OR pr.valid_from <= CURRENT_TIMESTAMP)
          AND (pr.valid_to IS NULL OR pr.valid_to >= CURRENT_TIMESTAMP)
          AND (cardinality(pr.store_ids) = 0 OR p_store_id = ANY(pr.store_ids))
          AND (
              pr.applies_to = 'all'
              OR (pr.applies_to = 'product' AND cat.product_id = ANY(pr.target_product_ids))
              OR (pr.applies_to = 'category' AND cat.category_id = ANY(pr.target_category_ids))
          )
          AND (
              NOT (pr.metadata ? 'target_uoms')
              OR NOT (pr.metadata->'target_uoms' ? cat.product_id::text)
              OR (
                  jsonb_typeof(pr.metadata->'target_uoms'->(cat.product_id::text)) = 'array'
                  AND (pr.metadata->'target_uoms'->(cat.product_id::text)) @> cat.uom_id::text::jsonb
              )
              OR (pr.metadata->'target_uoms'->>(cat.product_id::text)) = cat.uom_id::text
          )
          AND (
              NOT (pr.metadata ? 'target_variants')
              OR NOT (pr.metadata->'target_variants' ? cat.product_id::text)
              OR cat.product_variant_id IS NULL
              OR (
                  jsonb_typeof(pr.metadata->'target_variants'->(cat.product_id::text)) = 'array'
                  AND (pr.metadata->'target_variants'->(cat.product_id::text)) @> cat.product_variant_id::text::jsonb
              )
              OR (pr.metadata->'target_variants'->>(cat.product_id::text)) = cat.product_variant_id::text
          )
        ORDER BY pr.created_at DESC
        LIMIT 1
    ) promo_rule ON true
    LEFT JOIN inventory_stock inv ON cat.product_id = inv.product_id AND inv.store_id = p_store_id
    WHERE cat.product_id = v_product_id
      AND (cat.product_variant_id = v_variant_id OR (cat.product_variant_id IS NULL AND v_variant_id IS NULL))
    LIMIT 1;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fn_pos_get_products_by_category(
    p_category_id INTEGER,
    p_store_id INTEGER,
    p_include_subcategories BOOLEAN DEFAULT true
)
RETURNS TABLE (
    product_id INTEGER,
    sku VARCHAR,
    product_name VARCHAR,
    category_name VARCHAR,
    brand_name VARCHAR,
    barcode VARCHAR,
    effective_price NUMERIC,
    has_promotion BOOLEAN,
    promotion_name VARCHAR,
    quantity_available NUMERIC,
    is_in_stock BOOLEAN,
    package_n_price JSONB,
    product_uom_conversions JSONB
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        cat.product_id,
        cat.sku::VARCHAR,
        cat.product_name::VARCHAR,
        cat.category_name::VARCHAR,
        cat.brand_name::VARCHAR,
        cat.barcode::VARCHAR,
        cat.effective_price,
        cat.has_active_promotion,
        cat.promotion_name::VARCHAR,
        COALESCE(inv.quantity_available, 0)::NUMERIC,
        (COALESCE(inv.quantity_available, 0) > 0),
        (SELECT COALESCE(jsonb_agg(s.rec ORDER BY s.pl_code, s.uom_code), '[]'::jsonb)
         FROM (
             SELECT 
                 pl.code AS pl_code,
                 uom.code AS uom_code,
                 jsonb_build_object(
                     'product_name', p.name,
                     'price_list_id', pl.id,
                     'price_list_code', pl.code,
                     'price_list_name', pl.name,
                     'price_list', pl.name,
                     'price_list_type', pl.price_list_type,
                     'currency_code', pl.currency_code,
                     'uom_id', uom.id,
                     'uom_code', uom.code,
                     'uom', uom.code,
                     'uom_name', uom.name,
                     'decimal_places', uom.decimal_places,
                     'price', pp.price,
                     'min_quantity', pp.min_quantity,
                     'max_quantity', pp.max_quantity,
                     'valid_from', pp.valid_from,
                     'valid_to', pp.valid_to,
                     'metadata', COALESCE(pp.metadata, '{}'::jsonb),
                     'barcodes', (SELECT COALESCE(jsonb_agg(pb.barcode), '[]'::jsonb) FROM product_barcodes pb WHERE pb.product_id = pp.product_id)
                 ) AS rec
             FROM product_prices pp
             INNER JOIN products p ON pp.product_id = p.id
             INNER JOIN price_lists pl ON pp.price_list_id = pl.id
                 AND pl.is_active = true
                 AND COALESCE(pl.price_list_type, 'retail') NOT IN ('base', 'purchase')
             LEFT JOIN units_of_measure uom ON pp.uom_id = uom.id
             WHERE pp.product_id = cat.product_id
               AND pp.is_active = true
               AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
               AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
         ) AS s),
        (SELECT COALESCE(jsonb_agg(conv.cv ORDER BY conv.fu_code, conv.tu_code), '[]'::jsonb)
         FROM (
             SELECT fu.code AS fu_code, tu.code AS tu_code,
                    jsonb_build_object(
                        'from_uom_id', fu.id, 'from_uom_code', fu.code, 'from_uom_name', fu.name,
                        'to_uom_id', tu.id, 'to_uom_code', tu.code, 'to_uom_name', tu.name,
                        'conversion_factor', puc.conversion_factor
                    ) AS cv
             FROM product_uom_conversions puc
             JOIN units_of_measure fu ON puc.from_uom_id = fu.id
             JOIN units_of_measure tu ON puc.to_uom_id = tu.id
             WHERE puc.product_id = cat.product_id
         ) AS conv)
    FROM vw_pos_product_catalog cat
    LEFT JOIN inventory_stock inv ON cat.product_id = inv.product_id AND inv.store_id = p_store_id
    WHERE 
        (cat.category_id = p_category_id 
         OR (p_include_subcategories = true AND cat.parent_category_id = p_category_id))
        AND COALESCE(inv.quantity_available, 0) > 0
    ORDER BY cat.product_name;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fn_pos_search_products(
    p_search_term VARCHAR,
    p_store_id INTEGER,
    p_limit INTEGER DEFAULT 50
)
RETURNS TABLE (
    product_id INTEGER,
    sku VARCHAR,
    product_name VARCHAR,
    category_name VARCHAR,
    brand_name VARCHAR,
    barcode VARCHAR,
    effective_price NUMERIC,
    has_promotion BOOLEAN,
    quantity_available NUMERIC,
    is_in_stock BOOLEAN,
    relevance_score INTEGER,
    package_n_price JSONB,
    product_uom_conversions JSONB
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        cat.product_id,
        cat.sku::VARCHAR,
        cat.product_name::VARCHAR,
        cat.category_name::VARCHAR,
        cat.brand_name::VARCHAR,
        cat.barcode::VARCHAR,
        cat.effective_price,
        cat.has_active_promotion,
        COALESCE(inv.quantity_available, 0)::NUMERIC,
        (COALESCE(inv.quantity_available, 0) > 0),
        (CASE 
            WHEN cat.sku ILIKE p_search_term THEN 100
            WHEN cat.product_name ILIKE p_search_term THEN 90
            WHEN cat.barcode = p_search_term THEN 95
            WHEN cat.sku ILIKE p_search_term || '%' THEN 80
            WHEN cat.product_name ILIKE p_search_term || '%' THEN 70
            WHEN cat.sku ILIKE '%' || p_search_term || '%' THEN 60
            WHEN cat.product_name ILIKE '%' || p_search_term || '%' THEN 50
            ELSE 40
        END)::INTEGER,
        (SELECT COALESCE(jsonb_agg(s.rec ORDER BY s.pl_code, s.uom_code), '[]'::jsonb)
         FROM (
             SELECT 
                 pl.code AS pl_code,
                 uom.code AS uom_code,
                 jsonb_build_object(
                     'product_name', p.name,
                     'price_list_id', pl.id,
                     'price_list_code', pl.code,
                     'price_list_name', pl.name,
                     'price_list', pl.name,
                     'price_list_type', pl.price_list_type,
                     'currency_code', pl.currency_code,
                     'uom_id', uom.id,
                     'uom_code', uom.code,
                     'uom', uom.code,
                     'uom_name', uom.name,
                     'decimal_places', uom.decimal_places,
                     'price', pp.price,
                     'min_quantity', pp.min_quantity,
                     'max_quantity', pp.max_quantity,
                     'valid_from', pp.valid_from,
                     'valid_to', pp.valid_to,
                     'metadata', COALESCE(pp.metadata, '{}'::jsonb),
                     'barcodes', (SELECT COALESCE(jsonb_agg(pb.barcode), '[]'::jsonb) FROM product_barcodes pb WHERE pb.product_id = pp.product_id)
                 ) AS rec
             FROM product_prices pp
             INNER JOIN products p ON pp.product_id = p.id
             INNER JOIN price_lists pl ON pp.price_list_id = pl.id
                 AND pl.is_active = true
                 AND COALESCE(pl.price_list_type, 'retail') NOT IN ('base', 'purchase')
             LEFT JOIN units_of_measure uom ON pp.uom_id = uom.id
             WHERE pp.product_id = cat.product_id
               AND pp.is_active = true
               AND (pp.valid_from IS NULL OR pp.valid_from <= CURRENT_DATE)
               AND (pp.valid_to IS NULL OR pp.valid_to >= CURRENT_DATE)
         ) AS s),
        (SELECT COALESCE(jsonb_agg(conv.cv ORDER BY conv.fu_code, conv.tu_code), '[]'::jsonb)
         FROM (
             SELECT fu.code AS fu_code, tu.code AS tu_code,
                    jsonb_build_object(
                        'from_uom_id', fu.id, 'from_uom_code', fu.code, 'from_uom_name', fu.name,
                        'to_uom_id', tu.id, 'to_uom_code', tu.code, 'to_uom_name', tu.name,
                        'conversion_factor', puc.conversion_factor
                    ) AS cv
             FROM product_uom_conversions puc
             JOIN units_of_measure fu ON puc.from_uom_id = fu.id
             JOIN units_of_measure tu ON puc.to_uom_id = tu.id
             WHERE puc.product_id = cat.product_id
         ) AS conv)
    FROM vw_pos_product_catalog cat
    LEFT JOIN inventory_stock inv ON cat.product_id = inv.product_id AND inv.store_id = p_store_id
    WHERE 
        cat.product_name ILIKE '%' || p_search_term || '%'
        OR cat.sku ILIKE '%' || p_search_term || '%'
        OR cat.barcode ILIKE '%' || p_search_term || '%'
    ORDER BY 11 DESC, cat.product_name
    LIMIT p_limit;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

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
    COALESCE(p.cost_price, 0)   AS unit_cost_estimate,
    ROUND(ri.quantity * COALESCE(p.cost_price, 0), 4) AS line_cost_estimate
FROM recipes r
JOIN recipe_ingredients ri      ON r.id = ri.recipe_id
JOIN products p                 ON ri.product_id = p.id
LEFT JOIN product_variants pv   ON ri.product_variant_id = pv.id
LEFT JOIN units_of_measure uom  ON ri.uom_id = uom.id
WHERE r.is_active = true;


-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fn_process_goods_receipt(
    p_grn_id INTEGER
)
RETURNS TABLE (
    success BOOLEAN,
    message TEXT
) AS $$
DECLARE
    v_grn RECORD;
    v_item RECORD;
    v_all_po_received BOOLEAN := true;
    v_any_po_received BOOLEAN := false;
    v_po_line RECORD;
    v_org_metadata JSONB;
    v_strategy VARCHAR(50);
    v_current_price NUMERIC;
    v_old_qty NUMERIC;
    v_new_price NUMERIC;
    v_incoming_price NUMERIC;
    v_total_qty NUMERIC;
BEGIN
    SELECT * INTO v_grn FROM goods_receipt_notes WHERE id = p_grn_id FOR UPDATE;
    IF v_grn IS NULL THEN
        RETURN QUERY SELECT false, 'Goods receipt note not found.';
        RETURN;
    END IF;

    IF v_grn.status = 'completed' THEN
        RETURN QUERY SELECT false, 'Goods receipt note is already completed.';
        RETURN;
    END IF;

    FOR v_item IN SELECT * FROM goods_receipt_note_items WHERE grn_id = p_grn_id FOR UPDATE LOOP
        IF v_item.quantity_received <= 0 THEN
            CONTINUE;
        END IF;

        -- Update PO Line if associated
        IF v_item.purchase_order_line_id IS NOT NULL THEN
            UPDATE purchase_order_lines
            SET received_quantity = received_quantity + v_item.quantity_received
            WHERE id = v_item.purchase_order_line_id;
        END IF;

        -- Increment inventory stock at store
        UPDATE inventory_stock
        SET quantity_on_hand = quantity_on_hand + v_item.quantity_received,
            quantity_available = quantity_available + v_item.quantity_received,
            updated_at = CURRENT_TIMESTAMP
        WHERE product_id = v_item.product_id
          AND (product_variant_id = v_item.product_variant_id OR (product_variant_id IS NULL AND v_item.product_variant_id IS NULL))
          AND store_id = v_grn.store_id;

        IF NOT FOUND THEN
            INSERT INTO inventory_stock (
                product_id, product_variant_id, store_id, storage_location_id,
                quantity_on_hand, quantity_available
            ) VALUES (
                v_item.product_id, v_item.product_variant_id, v_grn.store_id, v_item.storage_location_id,
                v_item.quantity_received, v_item.quantity_received
            );
        END IF;

        -- Update/Insert product batch if batch number is present
        IF v_item.batch_number IS NOT NULL AND v_item.batch_number <> '' THEN
            UPDATE product_batches
            SET quantity_available = quantity_available + v_item.quantity_received,
                expiry_date = COALESCE(v_item.expiry_date, expiry_date),
                updated_at = CURRENT_TIMESTAMP
            WHERE product_id = v_item.product_id
              AND (product_variant_id = v_item.product_variant_id OR (product_variant_id IS NULL AND v_item.product_variant_id IS NULL))
              AND store_id = v_grn.store_id
              AND batch_number = v_item.batch_number;

            IF NOT FOUND THEN
                INSERT INTO product_batches (
                    product_id, product_variant_id, batch_number,
                    expiry_date, store_id, quantity_available, status
                ) VALUES (
                    v_item.product_id, v_item.product_variant_id, v_item.batch_number,
                    v_item.expiry_date, v_grn.store_id, v_item.quantity_received, 'active'
                );
            END IF;
        END IF;

        -- Insert stock movement (purchase_receipt)
        INSERT INTO stock_movements (
            movement_type, reference_type, reference_id, product_id, product_variant_id,
            to_store_id, to_location_id, quantity, uom_id, batch_number,
            posted_by, status, cost_per_unit, total_value, metadata
        ) VALUES (
            'purchase_receipt', 'goods_receipt_note', p_grn_id::text, v_item.product_id, v_item.product_variant_id,
            v_grn.store_id, v_item.storage_location_id, v_item.quantity_received, v_item.uom_id, COALESCE(v_item.batch_number, ''),
            v_grn.received_by, 'completed', COALESCE(v_item.unit_cost, 0), (COALESCE(v_item.unit_cost, 0) * v_item.quantity_received),
            jsonb_build_object('grn_number', v_grn.grn_number, 'delivery_note_number', COALESCE(v_grn.delivery_note_number, ''))
        );

        -- Load organization metadata and strategy
        SELECT metadata INTO v_org_metadata FROM organizations WHERE id = v_grn.organization_id;
        
        IF jsonb_typeof(v_org_metadata) = 'array' THEN
            v_strategy := COALESCE((v_org_metadata->0)->>'inventory_strategy', 'WEIGHTED_AVERAGE');
        ELSE
            v_strategy := COALESCE(v_org_metadata->>'inventory_strategy', 'WEIGHTED_AVERAGE');
        END IF;

        -- If strategy is WEIGHTED_AVERAGE, calculate and update average price
        IF v_strategy = 'WEIGHTED_AVERAGE' THEN
            -- Get total quantity on hand AFTER the update
            SELECT quantity_on_hand INTO v_total_qty
            FROM inventory_stock
            WHERE product_id = v_item.product_id
              AND (product_variant_id = v_item.product_variant_id OR (product_variant_id IS NULL AND v_item.product_variant_id IS NULL))
              AND store_id = v_grn.store_id;

            -- Calculate quantity on hand BEFORE this GRN item
            v_old_qty := COALESCE(v_total_qty, 0) - v_item.quantity_received;
            IF v_old_qty < 0 THEN
                v_old_qty := 0;
            END IF;

            -- Fetch current product cost_price (NEVER touch retail selling price lists on GRN receipt)
            SELECT cost_price INTO v_current_price
            FROM products
            WHERE id = v_item.product_id;

            v_incoming_price := COALESCE(v_item.unit_cost, 0);

            IF v_incoming_price > 0 THEN
                IF v_old_qty = 0 OR v_current_price IS NULL OR v_current_price <= 0 THEN
                    v_new_price := v_incoming_price;
                ELSE
                    v_new_price := ROUND(((v_old_qty * v_current_price) + (v_item.quantity_received * v_incoming_price)) / (v_old_qty + v_item.quantity_received), 4);
                END IF;

                UPDATE products
                SET cost_price = v_new_price,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = v_item.product_id;
            END IF;
        END IF;
    END LOOP;

    -- Update GRN status
    UPDATE goods_receipt_notes
    SET status = 'completed',
        updated_at = CURRENT_TIMESTAMP
    WHERE id = p_grn_id;

    -- Update Purchase Order status if PO ID present
    IF v_grn.purchase_order_id IS NOT NULL THEN
        FOR v_po_line IN SELECT quantity, received_quantity FROM purchase_order_lines WHERE purchase_order_id = v_grn.purchase_order_id LOOP
            IF v_po_line.received_quantity < v_po_line.quantity THEN
                v_all_po_received := false;
            END IF;
            IF v_po_line.received_quantity > 0 THEN
                v_any_po_received := true;
            END IF;
        END LOOP;

        IF v_all_po_received THEN
            UPDATE purchase_orders SET status = 'received', updated_at = CURRENT_TIMESTAMP WHERE id = v_grn.purchase_order_id;
        ELSIF v_any_po_received THEN
            UPDATE purchase_orders SET status = 'partially_received', updated_at = CURRENT_TIMESTAMP WHERE id = v_grn.purchase_order_id;
        END IF;
    END IF;

    RETURN QUERY SELECT true, 'Goods receipt processed successfully.';
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

-- =====================================================
-- FIX #3 (P0): Auto stock adjustment after physical count
-- =====================================================

DROP FUNCTION IF EXISTS fn_reconcile_stock_count(INTEGER);
