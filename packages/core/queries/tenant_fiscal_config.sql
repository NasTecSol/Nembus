-- name: UpsertTenantFiscalConfig :one
INSERT INTO tenant_fiscal_config (
    organization_id,
    country_code,
    fiscal_regime,
    regime_config,
    is_active,
    catalog_origin,
    content_hash,
    is_customized
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8
)
ON CONFLICT (organization_id, fiscal_regime) DO UPDATE SET
    country_code = EXCLUDED.country_code,
    regime_config = EXCLUDED.regime_config,
    is_active = EXCLUDED.is_active,
    catalog_origin = EXCLUDED.catalog_origin,
    content_hash = EXCLUDED.content_hash,
    is_customized = EXCLUDED.is_customized,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: GetTenantFiscalConfigByOrgAndRegime :one
SELECT * FROM tenant_fiscal_config
WHERE organization_id = $1 AND fiscal_regime = $2
LIMIT 1;

-- name: ListTenantFiscalConfigsByOrg :many
SELECT * FROM tenant_fiscal_config
WHERE organization_id = $1
ORDER BY fiscal_regime;
