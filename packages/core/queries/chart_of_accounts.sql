-- name: CreateChartOfAccount :one
INSERT INTO chart_of_accounts (
    organization_id,
    account_code,
    account_name,
    account_type,
    parent_account_id,
    is_active
) VALUES (
    $1, $2, $3, $4, $5, $6
) RETURNING *;

-- name: GetChartOfAccount :one
SELECT * FROM chart_of_accounts
WHERE id = $1 LIMIT 1;

-- name: GetChartOfAccountByCode :one
SELECT * FROM chart_of_accounts
WHERE organization_id = $1 AND account_code = $2
LIMIT 1;

-- name: ListChartOfAccountsByOrganization :many
SELECT * FROM chart_of_accounts
WHERE organization_id = $1
  AND (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
ORDER BY account_code;

-- name: UpdateChartOfAccount :one
UPDATE chart_of_accounts
SET
    account_name = COALESCE(sqlc.narg(account_name), account_name),
    account_type = COALESCE(sqlc.narg(account_type), account_type),
    parent_account_id = COALESCE(sqlc.narg(parent_account_id), parent_account_id),
    is_active = COALESCE(sqlc.narg(is_active), is_active)
WHERE id = sqlc.arg(id) AND organization_id = sqlc.arg(organization_id)
RETURNING *;

-- name: CountJournalLinesForAccount :one
SELECT COUNT(*)::bigint AS count
FROM journal_lines jl
INNER JOIN journal_entries je ON je.id = jl.journal_id
WHERE jl.account_id = $1 AND je.organization_id = $2;
-- name: GetChartOfAccountByRoleKey :one
SELECT * FROM chart_of_accounts
WHERE organization_id = $1 AND system_role_key = $2
LIMIT 1;

-- name: UpsertChartOfAccountByCode :one
INSERT INTO chart_of_accounts (
    organization_id,
    account_code,
    account_name,
    name_ar,
    labels,
    account_type,
    parent_account_id,
    system_role_key,
    catalog_origin,
    content_hash,
    is_customized,
    is_active,
    metadata
) VALUES (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13
)
ON CONFLICT (account_code) DO UPDATE SET
    account_name = EXCLUDED.account_name,
    name_ar = EXCLUDED.name_ar,
    labels = EXCLUDED.labels,
    account_type = EXCLUDED.account_type,
    parent_account_id = EXCLUDED.parent_account_id,
    system_role_key = EXCLUDED.system_role_key,
    catalog_origin = EXCLUDED.catalog_origin,
    content_hash = EXCLUDED.content_hash,
    is_customized = EXCLUDED.is_customized,
    is_active = EXCLUDED.is_active,
    metadata = EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: UpdateChartOfAccountRoleAndProvenance :one
UPDATE chart_of_accounts
SET
    system_role_key = COALESCE(sqlc.narg(system_role_key), system_role_key),
    catalog_origin = COALESCE(sqlc.narg(catalog_origin), catalog_origin),
    content_hash = COALESCE(sqlc.narg(content_hash), content_hash),
    is_customized = COALESCE(sqlc.narg(is_customized), is_customized),
    name_ar = COALESCE(sqlc.narg(name_ar), name_ar),
    labels = COALESCE(sqlc.narg(labels), labels),
    updated_at = CURRENT_TIMESTAMP
WHERE id = sqlc.arg(id) AND organization_id = sqlc.arg(organization_id)
RETURNING *;
