-- name: UpsertTenantPaymentMethod :one
INSERT INTO tenant_payment_methods (
    organization_id,
    code,
    name,
    name_ar,
    labels,
    method_kind,
    provider,
    clearing_account_id,
    clearing_role_key,
    is_gateway,
    is_enabled,
    is_active,
    display_order,
    config,
    catalog_origin,
    content_hash,
    is_customized,
    metadata
) VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18
)
ON CONFLICT (organization_id, code) DO UPDATE SET
    name = EXCLUDED.name,
    name_ar = EXCLUDED.name_ar,
    labels = EXCLUDED.labels,
    method_kind = EXCLUDED.method_kind,
    provider = EXCLUDED.provider,
    clearing_account_id = EXCLUDED.clearing_account_id,
    clearing_role_key = EXCLUDED.clearing_role_key,
    is_gateway = EXCLUDED.is_gateway,
    is_enabled = EXCLUDED.is_enabled,
    is_active = EXCLUDED.is_active,
    display_order = EXCLUDED.display_order,
    config = EXCLUDED.config,
    catalog_origin = EXCLUDED.catalog_origin,
    content_hash = EXCLUDED.content_hash,
    is_customized = EXCLUDED.is_customized,
    metadata = EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: GetTenantPaymentMethodByCode :one
SELECT * FROM tenant_payment_methods
WHERE organization_id = $1 AND code = $2
LIMIT 1;

-- name: ListTenantPaymentMethodsByOrg :many
SELECT * FROM tenant_payment_methods
WHERE organization_id = $1
  AND (sqlc.narg(is_enabled)::boolean IS NULL OR is_enabled = sqlc.narg(is_enabled))
ORDER BY display_order, code;

-- name: UpdateTenantPaymentMethodStatus :one
UPDATE tenant_payment_methods
SET
    is_enabled = COALESCE(sqlc.narg(is_enabled), is_enabled),
    is_active = COALESCE(sqlc.narg(is_active), is_active),
    config = COALESCE(sqlc.narg(config), config),
    updated_at = CURRENT_TIMESTAMP
WHERE organization_id = sqlc.arg(organization_id) AND code = sqlc.arg(code)
RETURNING *;
