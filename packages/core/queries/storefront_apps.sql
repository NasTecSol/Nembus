-- =====================================================
-- STOREFRONT APP API KEYS (SQLC)  -- master database
-- =====================================================
-- File: queries/storefront_apps.sql
-- Keys are stored as SHA-256 hex digests; plaintext is never persisted.

-- name: CreateStorefrontApp :one
INSERT INTO storefront_apps (
    tenant_id,
    organization_id,
    name,
    api_key_hash,
    api_key_prefix,
    scopes,
    allowed_origins,
    is_active
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, true
)
RETURNING *;

-- name: GetStorefrontAppByKeyHash :one
-- Authenticate a storefront key and resolve its tenant slug in one round-trip.
SELECT
    sa.*,
    t.slug AS tenant_slug
FROM storefront_apps sa
JOIN tenants t ON t.id = sa.tenant_id
WHERE sa.api_key_hash = $1;

-- name: GetStorefrontAppByID :one
SELECT * FROM storefront_apps
WHERE id = $1 AND tenant_id = $2;

-- name: ListStorefrontAppsByTenant :many
SELECT * FROM storefront_apps
WHERE tenant_id = $1
ORDER BY created_at DESC;

-- name: DeactivateStorefrontApp :one
UPDATE storefront_apps
SET is_active = false, updated_at = CURRENT_TIMESTAMP
WHERE id = $1
RETURNING *;

-- name: TouchStorefrontAppLastUsed :exec
UPDATE storefront_apps
SET last_used_at = CURRENT_TIMESTAMP
WHERE id = $1;

-- name: DeleteStorefrontApp :exec
DELETE FROM storefront_apps
WHERE id = $1;
