-- name: CreateGlAccountMapping :one
INSERT INTO gl_account_mappings (
    organization_id,
    mapping_type,
    store_id,
    gl_account_id
) VALUES (
    $1, $2, $3, $4
) RETURNING *;

-- name: GetGlAccountMapping :one
SELECT * FROM gl_account_mappings
WHERE id = $1 LIMIT 1;

-- name: ListGlAccountMappingsByOrganization :many
SELECT * FROM gl_account_mappings
WHERE organization_id = $1
ORDER BY mapping_type, store_id NULLS FIRST;

-- name: UpdateGlAccountMapping :one
UPDATE gl_account_mappings
SET
    mapping_type = COALESCE(sqlc.narg(mapping_type), mapping_type),
    store_id = COALESCE(sqlc.narg(store_id), store_id),
    gl_account_id = COALESCE(sqlc.narg(gl_account_id), gl_account_id)
WHERE id = sqlc.arg(id) AND organization_id = sqlc.arg(organization_id)
RETURNING *;

-- name: DeleteGlAccountMapping :exec
DELETE FROM gl_account_mappings
WHERE id = $1 AND organization_id = $2;