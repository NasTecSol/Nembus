-- +goose Up
-- Enforce selling-only price lists (retail, wholesale, promotional) in POS catalog view
-- and fn_pos_get_products_with_stock, replacing hardcoded RETAIL_SAR / PROMO_SAR codes.

CREATE OR REPLACE VIEW vw_pos_product_catalog AS
SELECT
    p.id                            AS product_id,
    pv.id                           AS product_variant_id,
    p.sku                           AS base_sku,
    COALESCE(pv.variant_sku, p.sku) AS sku,
    p.name                          AS base_product_name,
    COALESCE(pv.variant_name, p.name) AS product_name,
    pv.variant_attributes,
    p.description,
    p.product_type,
    pc.id                           AS category_id,
    pc.name                         AS category_name,
    pc.code                         AS category_code,
    pc_parent.id                    AS parent_category_id,
    pc_parent.name                  AS parent_category_name,
    b.id                            AS brand_id,
    b.name                          AS brand_name,
    uom.id                          AS uom_id,
    uom.code                        AS uom_code,
    uom.name                        AS uom_name,
    uom.decimal_places,
    COALESCE(pb_variant.barcode, pb_base.barcode) AS barcode,
    COALESCE(pb_variant.barcode_type, pb_base.barcode_type) AS barcode_type,
    tc.id                           AS tax_category_id,
    tc.name                         AS tax_category_name,
    tc.tax_rate,
    tc.is_inclusive                 AS tax_is_inclusive,
    COALESCE(pp_retail_v.price, pp_retail.price)   AS retail_price,
    COALESCE(pp_retail_v.id,    pp_retail.id)       AS retail_price_id,
    COALESCE(pp_promo_v.price,  pp_promo.price)     AS promo_price,
    COALESCE(pp_promo_v.id,     pp_promo.id)        AS promo_price_id,
    COALESCE(pp_promo_v.min_quantity, pp_promo.min_quantity) AS promo_min_quantity,
    COALESCE(pp_promo_v.valid_from,   pp_promo.valid_from)   AS promo_valid_from,
    COALESCE(pp_promo_v.valid_to,     pp_promo.valid_to)     AS promo_valid_to,
    COALESCE(pp_promo_v.metadata->>'promotion_name', pp_promo.metadata->>'promotion_name') AS promotion_name,
    COALESCE(pp_promo_v.metadata->>'discount_percent', pp_promo.metadata->>'discount_percent') AS discount_percent,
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
LEFT JOIN product_barcodes      pb_base      ON p.id = pb_base.product_id AND pb_base.product_variant_id IS NULL AND pb_base.is_primary = true
LEFT JOIN product_barcodes      pb_variant   ON pv.id = pb_variant.product_variant_id AND pb_variant.is_primary = true
LEFT JOIN tax_categories        tc           ON p.tax_category_id = tc.id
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
