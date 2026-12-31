-- name: CreateTaxCategoryComponent :one
INSERT INTO tax_category_components (
    tax_category_id,
    code,
    name,
    name_ar,
    rate,
    sequence,
    is_inclusive,
    applies_on,
    gl_account_id,
    gl_role_key,
    compliance_code,
    exemption_reason_code,
    is_active,
    metadata
) VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14
) RETURNING *;

-- name: ListTaxCategoryComponents :many
SELECT * FROM tax_category_components
WHERE tax_category_id = $1
ORDER BY sequence, code;

-- name: DeleteTaxCategoryComponentsByCategory :exec
DELETE FROM tax_category_components
WHERE tax_category_id = $1;

-- name: UpsertTaxCategoryComponent :one
INSERT INTO tax_category_components (
    tax_category_id,
    code,
    name,
    name_ar,
    rate,
    sequence,
    is_inclusive,
    applies_on,
    gl_account_id,
    gl_role_key,
    compliance_code,
    exemption_reason_code,
    is_active,
    metadata
) VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14
)
ON CONFLICT (tax_category_id, code) DO UPDATE SET
    name = EXCLUDED.name,
    name_ar = EXCLUDED.name_ar,
    rate = EXCLUDED.rate,
    sequence = EXCLUDED.sequence,
    is_inclusive = EXCLUDED.is_inclusive,
    applies_on = EXCLUDED.applies_on,
    gl_account_id = EXCLUDED.gl_account_id,
    gl_role_key = EXCLUDED.gl_role_key,
    compliance_code = EXCLUDED.compliance_code,
    exemption_reason_code = EXCLUDED.exemption_reason_code,
    is_active = EXCLUDED.is_active,
    metadata = EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;
