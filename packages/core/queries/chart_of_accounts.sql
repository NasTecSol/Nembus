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