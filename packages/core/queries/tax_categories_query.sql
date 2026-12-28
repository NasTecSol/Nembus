-- name: CreateTaxCategory :one
INSERT INTO tax_categories (
    name,
    code,
    tax_rate,
    is_inclusive,
    is_active,
    metadata
) VALUES (
    $1, $2, $3, $4, $5, $6
) RETURNING *;

-- name: GetTaxCategory :one
SELECT * FROM tax_categories
WHERE id = $1;

-- name: GetTaxCategoryByCode :one
SELECT * FROM tax_categories
WHERE code = $1;

-- name: ListTaxCategories :many
SELECT * FROM tax_categories
ORDER BY name;

-- name: ListActiveTaxCategories :many
SELECT * FROM tax_categories
WHERE is_active = true
ORDER BY name;

-- name: UpdateTaxCategory :one
UPDATE tax_categories
SET 
    name = $2,
    tax_rate = $3,
    is_inclusive = $4,
    is_active = $5,
    metadata = $6
WHERE id = $1
RETURNING *;

-- name: DeleteTaxCategory :exec
DELETE FROM tax_categories
WHERE id = $1;

-- name: ToggleTaxCategoryActive :one
UPDATE tax_categories
SET is_active = $2
WHERE id = $1
RETURNING *;

-- name: UpsertTaxCategoryByCode :one
INSERT INTO tax_categories (
    name,
    code,
    tax_rate,
    is_inclusive,
    is_active,
    gl_account_id,
    gl_role_key,
    compliance_code,
    exemption_reason_code,
    exemption_reason_text,
    is_compound,
    catalog_origin,
    content_hash,
    is_customized,
    metadata
) VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15
)
ON CONFLICT (code) DO UPDATE SET
    name = EXCLUDED.name,
    tax_rate = EXCLUDED.tax_rate,
    is_inclusive = EXCLUDED.is_inclusive,
    is_active = EXCLUDED.is_active,
    gl_account_id = EXCLUDED.gl_account_id,
    gl_role_key = EXCLUDED.gl_role_key,
    compliance_code = EXCLUDED.compliance_code,
    exemption_reason_code = EXCLUDED.exemption_reason_code,
    exemption_reason_text = EXCLUDED.exemption_reason_text,
    is_compound = EXCLUDED.is_compound,
    catalog_origin = EXCLUDED.catalog_origin,
    content_hash = EXCLUDED.content_hash,
    is_customized = EXCLUDED.is_customized,
    metadata = EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: UpdateTaxCategoryGlRole :one
UPDATE tax_categories
SET
    gl_account_id = COALESCE(sqlc.narg(gl_account_id), gl_account_id),
    gl_role_key = COALESCE(sqlc.narg(gl_role_key), gl_role_key),
    compliance_code = COALESCE(sqlc.narg(compliance_code), compliance_code),
    exemption_reason_code = COALESCE(sqlc.narg(exemption_reason_code), exemption_reason_code),
    exemption_reason_text = COALESCE(sqlc.narg(exemption_reason_text), exemption_reason_text),
    is_compound = COALESCE(sqlc.narg(is_compound), is_compound),
    catalog_origin = COALESCE(sqlc.narg(catalog_origin), catalog_origin),
    content_hash = COALESCE(sqlc.narg(content_hash), content_hash),
    is_customized = COALESCE(sqlc.narg(is_customized), is_customized),
    updated_at = CURRENT_TIMESTAMP
WHERE id = sqlc.arg(id)
RETURNING *;
