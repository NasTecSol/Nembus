-- name: CreateCostCenter :one
INSERT INTO cost_centers (
    organization_id,
    code,
    name,
    dimension
) VALUES (
    $1, $2, $3, $4
) RETURNING *;

-- name: ListCostCentersByOrg :many
SELECT * FROM cost_centers
WHERE organization_id = $1
  AND (sqlc.narg(is_active)::boolean IS NULL OR is_active = sqlc.narg(is_active))
ORDER BY code ASC;

-- name: GetCostCenterByID :one
SELECT * FROM cost_centers
WHERE id = $1 AND organization_id = $2;

-- name: UpdateCostCenter :one
UPDATE cost_centers
SET
    name = COALESCE(sqlc.narg(name), name),
    dimension = COALESCE(sqlc.narg(dimension), dimension),
    is_active = COALESCE(sqlc.narg(is_active), is_active)
WHERE id = $1 AND organization_id = $2
RETURNING *;
