-- +goose Up
-- Filter package_n_price barcodes by product_barcodes.uom_id = product_prices.uom_id
-- (with NULL pb.uom_id falling back to product base_uom_id) so scanning a Piece or Box
-- barcode resolves to the matching UoM package instead of always matching Carton.

-- +goose StatementBegin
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
        cat.retail_price,
        COALESCE(cat.promo_price, promo_rule.calculated_promo_price) AS promo_price,
        COALESCE(cat.promo_price, promo_rule.calculated_promo_price, cat.retail_price) AS effective_price,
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
                    INNER JOIN price_lists plv
                      ON ppv.price_list_id = plv.id
                     AND plv.is_active = true
                     AND plv.price_list_type IN ('retail', 'wholesale', 'promotional')
                    WHERE ppv.product_id = pv.product_id
                      AND ppv.product_variant_id = pv.id
                      AND ppv.is_active = true
                      AND (ppv.valid_from IS NULL OR ppv.valid_from <= CURRENT_DATE)
                      AND (ppv.valid_to   IS NULL OR ppv.valid_to   >= CURRENT_DATE)
                    ORDER BY ppv.valid_from DESC NULLS LAST, ppv.id DESC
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
                                                       OR (cat.product_variant_id IS NULL AND pb.product_variant_id IS NULL))
                                                  AND ((pp.uom_id IS NOT NULL AND pb.uom_id = pp.uom_id)
                                                       OR (pb.uom_id IS NULL AND pp.uom_id IS NOT DISTINCT FROM cat.uom_id)))
                    ) AS rec
             FROM product_prices pp
             INNER JOIN price_lists pl
               ON pp.price_list_id = pl.id
              AND pl.is_active = true
              AND pl.price_list_type IN ('retail', 'wholesale', 'promotional')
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

        -- Fetch UOM-specific retail price
        SELECT price INTO v_retail_price
        FROM product_prices
        WHERE product_id = v_product_id
          AND (product_variant_id = v_variant_id OR (product_variant_id IS NULL AND v_variant_id IS NULL))
          AND price_list_id IN (SELECT id FROM price_lists WHERE code IN ('RETAIL', 'RETAIL_SAR') AND is_active = true)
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
          AND price_list_id IN (SELECT id FROM price_lists WHERE code IN ('PROMO', 'PROMO_SAR') AND is_active = true)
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
        COALESCE(v_retail_price, CASE WHEN v_uom_factor > 1 THEN ROUND(cat.retail_price * v_uom_factor, 2) ELSE cat.retail_price END) AS retail_price,
        COALESCE(v_promo_price, COALESCE(cat.promo_price, promo_rule.calculated_promo_price)) AS promo_price,
        COALESCE(v_promo_price, COALESCE(cat.promo_price, promo_rule.calculated_promo_price), COALESCE(v_retail_price, CASE WHEN v_uom_factor > 1 THEN ROUND(cat.retail_price * v_uom_factor, 2) ELSE cat.retail_price END)) AS effective_price,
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
                     'barcodes', (SELECT COALESCE(jsonb_agg(pb.barcode), '[]'::jsonb)
                                  FROM product_barcodes pb
                                  WHERE pb.product_id = pp.product_id
                                    AND ((pp.uom_id IS NOT NULL AND pb.uom_id = pp.uom_id)
                                         OR (pb.uom_id IS NULL AND pp.uom_id IS NOT DISTINCT FROM p.base_uom_id)))
                 ) AS rec
             FROM product_prices pp
             INNER JOIN products p ON pp.product_id = p.id
             INNER JOIN price_lists pl ON pp.price_list_id = pl.id AND pl.is_active = true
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
                     'barcodes', (SELECT COALESCE(jsonb_agg(pb.barcode), '[]'::jsonb)
                                  FROM product_barcodes pb
                                  WHERE pb.product_id = pp.product_id
                                    AND ((pp.uom_id IS NOT NULL AND pb.uom_id = pp.uom_id)
                                         OR (pb.uom_id IS NULL AND pp.uom_id IS NOT DISTINCT FROM p.base_uom_id)))
                 ) AS rec
             FROM product_prices pp
             INNER JOIN products p ON pp.product_id = p.id
             INNER JOIN price_lists pl ON pp.price_list_id = pl.id AND pl.is_active = true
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
                     'barcodes', (SELECT COALESCE(jsonb_agg(pb.barcode), '[]'::jsonb)
                                  FROM product_barcodes pb
                                  WHERE pb.product_id = pp.product_id
                                    AND ((pp.uom_id IS NOT NULL AND pb.uom_id = pp.uom_id)
                                         OR (pb.uom_id IS NULL AND pp.uom_id IS NOT DISTINCT FROM p.base_uom_id)))
                 ) AS rec
             FROM product_prices pp
             INNER JOIN products p ON pp.product_id = p.id
             INNER JOIN price_lists pl ON pp.price_list_id = pl.id AND pl.is_active = true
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
