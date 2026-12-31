-- name: UpsertSAPSyncScope :one
INSERT INTO sap_sync_scope_matrix (
    organization_id, entity_domain, direction, mode, quarantine_policy,
    is_enabled, auto_post, approval_required, metadata, catalog_origin, content_hash, is_customized
) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
ON CONFLICT (organization_id, entity_domain) DO UPDATE SET
    direction = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.direction ELSE EXCLUDED.direction END,
    mode = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.mode ELSE EXCLUDED.mode END,
    quarantine_policy = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.quarantine_policy ELSE EXCLUDED.quarantine_policy END,
    is_enabled = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.is_enabled ELSE EXCLUDED.is_enabled END,
    auto_post = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.auto_post ELSE EXCLUDED.auto_post END,
    approval_required = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.approval_required ELSE EXCLUDED.approval_required END,
    metadata = CASE WHEN sap_sync_scope_matrix.is_customized THEN sap_sync_scope_matrix.metadata ELSE EXCLUDED.metadata END,
    catalog_origin = EXCLUDED.catalog_origin,
    content_hash = EXCLUDED.content_hash,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: ListSAPSyncScopeByOrg :many
SELECT * FROM sap_sync_scope_matrix
WHERE organization_id = $1
ORDER BY entity_domain;

-- name: GetSAPSyncScopeByDomain :one
SELECT * FROM sap_sync_scope_matrix
WHERE organization_id = $1 AND entity_domain = $2;

-- name: UpdateSAPSyncScope :one
UPDATE sap_sync_scope_matrix
SET direction = $3,
    mode = $4,
    quarantine_policy = $5,
    is_enabled = $6,
    auto_post = $7,
    approval_required = $8,
    metadata = COALESCE($9, metadata),
    is_customized = true,
    updated_at = CURRENT_TIMESTAMP
WHERE organization_id = $1 AND entity_domain = $2
RETURNING *;

-- name: UpsertSAPAgentPairing :one
INSERT INTO sap_agent_pairings (
    organization_id, agent_id, agent_name, api_key_hash, api_key_hint, status, metadata
) VALUES ($1,$2,$3,$4,$5,$6,$7)
ON CONFLICT (organization_id, agent_id) DO UPDATE SET
    agent_name = EXCLUDED.agent_name,
    api_key_hash = EXCLUDED.api_key_hash,
    api_key_hint = EXCLUDED.api_key_hint,
    status = EXCLUDED.status,
    metadata = EXCLUDED.metadata,
    updated_at = CURRENT_TIMESTAMP
RETURNING *;

-- name: GetSAPAgentPairingByAgentID :one
SELECT * FROM sap_agent_pairings
WHERE organization_id = $1 AND agent_id = $2;

-- name: ListSAPAgentPairingsByOrg :many
SELECT * FROM sap_agent_pairings
WHERE organization_id = $1
ORDER BY created_at DESC;

-- name: TouchSAPAgentPairingSeen :exec
UPDATE sap_agent_pairings
SET last_seen_at = CURRENT_TIMESTAMP,
    last_manifest_at = CURRENT_TIMESTAMP,
    updated_at = CURRENT_TIMESTAMP
WHERE organization_id = $1 AND agent_id = $2;

-- name: InsertSAPAgentHeartbeat :one
INSERT INTO sap_agent_heartbeats (
    organization_id, agent_id, status, agent_version, hostname, last_error, queue_depth, details, reported_at
) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
RETURNING *;

-- name: ListLatestSAPAgentHeartbeats :many
SELECT DISTINCT ON (agent_id) *
FROM sap_agent_heartbeats
WHERE organization_id = $1
ORDER BY agent_id, reported_at DESC;

-- name: ListSAPQuarantineEvents :many
SELECT * FROM sap_quarantine_events
WHERE organization_id = $1
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status))
  AND (sqlc.narg(entity_domain)::text IS NULL OR entity_domain = sqlc.narg(entity_domain))
ORDER BY created_at DESC
LIMIT $2 OFFSET $3;

-- name: CreateSAPQuarantineEvent :one
INSERT INTO sap_quarantine_events (
    organization_id, entity_domain, source_ref, batch_id, status, severity, error_message, payload
) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
RETURNING *;

-- name: ResolveSAPQuarantineEvent :one
UPDATE sap_quarantine_events
SET status = $3,
    resolution_note = $4,
    resolved_by = $5,
    resolved_at = CURRENT_TIMESTAMP,
    updated_at = CURRENT_TIMESTAMP
WHERE id = $1 AND organization_id = $2
RETURNING *;

-- name: GetSAPQuarantineEvent :one
SELECT * FROM sap_quarantine_events
WHERE id = $1 AND organization_id = $2;

-- name: CountSAPQuarantineEventsByStatus :many
SELECT status, COUNT(*)::bigint AS count
FROM sap_quarantine_events
WHERE organization_id = $1
GROUP BY status
ORDER BY status;
