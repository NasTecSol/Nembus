-- name: ListOrgPoliciesWithDefinitions :many
SELECT
    pd.id AS definition_id,
    pd.key AS policy_key,
    pd.domain,
    pd.name,
    pd.description,
    pd.value_type,
    pd.default_value,
    pd.override_level,
    COALESCE(op.value, pd.default_value) AS effective_value,
    COALESCE(op.catalog_origin, pd.catalog_origin) AS catalog_origin,
    COALESCE(op.is_customized, false) AS is_customized,
    op.updated_at
FROM policy_definitions pd
LEFT JOIN org_policies op
  ON op.policy_key = pd.key
  AND op.organization_id = $1
  AND op.store_id IS NULL
WHERE pd.is_active = true
ORDER BY pd.domain ASC, pd.key ASC;

-- name: GetPolicyDefinitionByKey :one
SELECT * FROM policy_definitions
WHERE key = $1 AND is_active = true;

-- name: UpdateOrgPolicyByKey :one
UPDATE org_policies
SET
    value = $3,
    is_customized = true,
    updated_at = NOW()
WHERE organization_id = $1
  AND store_id IS NULL
  AND policy_key = $2
RETURNING *;

-- name: InsertOrgPolicy :one
INSERT INTO org_policies (
    organization_id,
    store_id,
    policy_definition_id,
    policy_key,
    value,
    catalog_origin,
    content_hash,
    is_customized
) VALUES (
    $1, NULL, $2, $3, $4, 'custom', '', true
) RETURNING *;
