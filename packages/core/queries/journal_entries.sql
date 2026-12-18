-- name: CreateJournalEntry :one
INSERT INTO journal_entries (
    organization_id,
    entry_number,
    posting_date,
    reference_type,
    reference_id,
    memo
) VALUES (
    $1, $2, $3, $4, $5, $6
) RETURNING *;

-- name: CreateJournalLine :one
INSERT INTO journal_lines (
    journal_id,
    account_id,
    cost_center_id,
    debit,
    credit,
    memo
) VALUES (
    $1, $2, $3, $4, $5, $6
) RETURNING *;

-- name: ListJournalEntriesByOrg :many
SELECT * FROM journal_entries
WHERE organization_id = $1
  AND (sqlc.narg(reference_type)::text IS NULL OR reference_type = sqlc.narg(reference_type))
  AND (sqlc.narg(date_from)::date IS NULL OR posting_date >= sqlc.narg(date_from))
  AND (sqlc.narg(date_to)::date IS NULL OR posting_date <= sqlc.narg(date_to))
ORDER BY posting_date DESC, id DESC
LIMIT $2 OFFSET $3;

-- name: GetJournalEntryByID :one
SELECT * FROM journal_entries
WHERE id = $1 AND organization_id = $2;

-- name: GetJournalEntryByReference :one
SELECT * FROM journal_entries
WHERE organization_id = $1
  AND reference_type = $2
  AND reference_id = $3
LIMIT 1;

-- name: ListJournalLinesByJournalID :many
SELECT
    jl.id,
    jl.journal_id,
    jl.account_id,
    jl.cost_center_id,
    jl.debit,
    jl.credit,
    jl.memo,
    coa.account_code,
    coa.account_name,
    coa.account_type
FROM journal_lines jl
JOIN chart_of_accounts coa ON jl.account_id = coa.id
WHERE jl.journal_id = $1
ORDER BY jl.id ASC;

-- name: GetTrialBalanceByOrg :many
SELECT
    coa.id,
    coa.account_code,
    coa.account_name,
    coa.account_type,
    coa.parent_account_id,
    coa.is_active,
    COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.debit ELSE 0 END), 0)::numeric(15,2) AS total_debit,
    COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jl.credit ELSE 0 END), 0)::numeric(15,2) AS total_credit
FROM chart_of_accounts coa
LEFT JOIN journal_lines jl ON coa.id = jl.account_id
LEFT JOIN journal_entries je
  ON je.id = jl.journal_id
  AND je.organization_id = coa.organization_id
  AND (sqlc.narg(date_from)::date IS NULL OR je.posting_date >= sqlc.narg(date_from))
  AND (sqlc.narg(date_to)::date IS NULL OR je.posting_date <= sqlc.narg(date_to))
WHERE coa.organization_id = $1
GROUP BY coa.id, coa.account_code, coa.account_name, coa.account_type, coa.parent_account_id, coa.is_active
ORDER BY coa.account_code ASC;
