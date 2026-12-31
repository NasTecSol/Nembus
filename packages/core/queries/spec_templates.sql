-- =====================================================
-- SPEC TEMPLATES, PRODUCT SPEC LINKS & CUSTOMER SPEC PROFILES
-- =====================================================

-- name: CreateSpecTemplate :one
INSERT INTO spec_templates (
    organization_id,
    code,
    name,
    description,
    schema,
    pricing_rules,
    ui_schema,
    metadata,
    created_by
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9
) RETURNING *;

-- name: GetSpecTemplateByID :one
SELECT * FROM spec_templates
WHERE id = $1 AND organization_id = $2;

-- name: GetSpecTemplateByCode :one
SELECT * FROM spec_templates
WHERE organization_id = $1 AND code = $2;

-- name: ListSpecTemplatesByOrg :many
SELECT * FROM spec_templates
WHERE organization_id = $1
ORDER BY name ASC, code ASC;

-- name: ListActiveSpecTemplatesByOrg :many
SELECT * FROM spec_templates
WHERE organization_id = $1 AND is_active = true
ORDER BY name ASC, code ASC;

-- name: UpdateSpecTemplate :one
UPDATE spec_templates
SET
    name = $3,
    description = $4,
    schema = $5,
    pricing_rules = $6,
    ui_schema = $7,
    version = version + 1,
    is_active = $8,
    metadata = $9,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: DeleteSpecTemplate :exec
DELETE FROM spec_templates
WHERE id = $1 AND organization_id = $2;

-- -----------------------------------------------------
-- Product spec links
-- -----------------------------------------------------

-- name: CreateProductSpecLink :one
INSERT INTO product_spec_links (
    organization_id,
    product_id,
    product_variant_id,
    spec_template_id,
    addon_service_product_id,
    is_required,
    is_active,
    sort_order,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9
) RETURNING *;

-- name: GetProductSpecLinkByID :one
SELECT * FROM product_spec_links
WHERE id = $1 AND organization_id = $2;

-- name: ListProductSpecLinksByProduct :many
SELECT
    psl.*,
    st.code AS template_code,
    st.name AS template_name,
    st.schema AS template_schema,
    st.pricing_rules AS template_pricing_rules,
    st.ui_schema AS template_ui_schema,
    st.is_active AS template_is_active,
    ap.sku AS addon_sku,
    ap.name AS addon_name
FROM product_spec_links psl
JOIN spec_templates st ON st.id = psl.spec_template_id
LEFT JOIN products ap ON ap.id = psl.addon_service_product_id
WHERE psl.organization_id = $1
  AND psl.product_id = $2
  AND psl.is_active = true
  AND st.is_active = true
ORDER BY psl.sort_order ASC, psl.created_at ASC;

-- name: UpdateProductSpecLink :one
UPDATE product_spec_links
SET
    addon_service_product_id = $3,
    is_required = $4,
    is_active = $5,
    sort_order = $6,
    metadata = $7,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: DeleteProductSpecLink :exec
DELETE FROM product_spec_links
WHERE id = $1 AND organization_id = $2;

-- -----------------------------------------------------
-- Customer spec profiles
-- -----------------------------------------------------

-- name: CreateCustomerSpecProfile :one
INSERT INTO customer_spec_profiles (
    organization_id,
    customer_id,
    spec_template_id,
    profile_name,
    spec_values,
    is_default,
    metadata,
    created_by
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8
) RETURNING *;

-- name: GetCustomerSpecProfileByID :one
SELECT * FROM customer_spec_profiles
WHERE id = $1 AND organization_id = $2;

-- name: ListCustomerSpecProfilesByCustomer :many
SELECT
    csp.*,
    st.code AS template_code,
    st.name AS template_name
FROM customer_spec_profiles csp
JOIN spec_templates st ON st.id = csp.spec_template_id
WHERE csp.organization_id = $1
  AND csp.customer_id = $2
ORDER BY csp.is_default DESC, csp.profile_name ASC;

-- name: UpdateCustomerSpecProfile :one
UPDATE customer_spec_profiles
SET
    profile_name = $3,
    spec_values = $4,
    is_default = $5,
    metadata = $6,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: ClearDefaultCustomerSpecProfile :exec
UPDATE customer_spec_profiles
SET is_default = false, updated_at = CURRENT_TIMESTAMP
WHERE organization_id = $1
  AND customer_id = $2
  AND spec_template_id = $3
  AND id <> $4
  AND is_default = true;

-- name: DeleteCustomerSpecProfile :exec
DELETE FROM customer_spec_profiles
WHERE id = $1 AND organization_id = $2;
