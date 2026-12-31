package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type SAPControlPlaneUseCase struct {
	pool *pgxpool.Pool
}

func NewSAPControlPlaneUseCase(pool *pgxpool.Pool) *SAPControlPlaneUseCase {
	return &SAPControlPlaneUseCase{pool: pool}
}

type SAPSyncScope struct {
	ID               int32           `json:"id"`
	OrganizationID   int32           `json:"organization_id"`
	EntityDomain     string          `json:"entity_domain"`
	Direction        string          `json:"direction"`
	Mode             string          `json:"mode"`
	QuarantinePolicy string          `json:"quarantine_policy"`
	IsEnabled        bool            `json:"is_enabled"`
	AutoPost         bool            `json:"auto_post"`
	ApprovalRequired bool            `json:"approval_required"`
	Metadata         json.RawMessage `json:"metadata"`
	IsCustomized     bool            `json:"is_customized"`
	UpdatedAt        *time.Time      `json:"updated_at,omitempty"`
}

type SAPSyncScopeUpdate struct {
	Direction        string          `json:"direction"`
	Mode             string          `json:"mode"`
	QuarantinePolicy string          `json:"quarantine_policy"`
	IsEnabled        bool            `json:"is_enabled"`
	AutoPost         bool            `json:"auto_post"`
	ApprovalRequired bool            `json:"approval_required"`
	Metadata         json.RawMessage `json:"metadata,omitempty"`
}

func (uc *SAPControlPlaneUseCase) ListSyncScope(ctx context.Context, orgID int32) ([]SAPSyncScope, error) {
	rows, err := uc.pool.Query(ctx, `
		SELECT id, organization_id, entity_domain, direction, mode, quarantine_policy,
		       is_enabled, auto_post, approval_required, metadata, is_customized, updated_at
		FROM sap_sync_scope_matrix WHERE organization_id = $1 ORDER BY entity_domain`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SAPSyncScope{}
	for rows.Next() {
		var s SAPSyncScope
		if err := rows.Scan(&s.ID, &s.OrganizationID, &s.EntityDomain, &s.Direction, &s.Mode, &s.QuarantinePolicy,
			&s.IsEnabled, &s.AutoPost, &s.ApprovalRequired, &s.Metadata, &s.IsCustomized, &s.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func validateSyncScope(u SAPSyncScopeUpdate) error {
	switch u.Direction {
	case "sap_to_nembus", "nembus_to_sap", "bidirectional", "disabled":
	default:
		return fmt.Errorf("invalid direction")
	}
	switch u.Mode {
	case "staging", "auto_post":
	default:
		return fmt.Errorf("invalid mode")
	}
	switch u.QuarantinePolicy {
	case "quarantine_on_error", "reject", "allow":
	default:
		return fmt.Errorf("invalid quarantine_policy")
	}
	return nil
}

func (uc *SAPControlPlaneUseCase) UpdateSyncScope(ctx context.Context, orgID int32, domain string, u SAPSyncScopeUpdate) (*SAPSyncScope, error) {
	if err := validateSyncScope(u); err != nil {
		return nil, err
	}
	meta := u.Metadata
	if len(meta) == 0 {
		meta = json.RawMessage(`{}`)
	}
	var s SAPSyncScope
	err := uc.pool.QueryRow(ctx, `
		UPDATE sap_sync_scope_matrix
		SET direction=$3, mode=$4, quarantine_policy=$5, is_enabled=$6, auto_post=$7, approval_required=$8,
		    metadata=$9::jsonb, is_customized=true, updated_at=CURRENT_TIMESTAMP
		WHERE organization_id=$1 AND entity_domain=$2
		RETURNING id, organization_id, entity_domain, direction, mode, quarantine_policy,
		          is_enabled, auto_post, approval_required, metadata, is_customized, updated_at`,
		orgID, domain, u.Direction, u.Mode, u.QuarantinePolicy, u.IsEnabled, u.AutoPost, u.ApprovalRequired, meta,
	).Scan(&s.ID, &s.OrganizationID, &s.EntityDomain, &s.Direction, &s.Mode, &s.QuarantinePolicy,
		&s.IsEnabled, &s.AutoPost, &s.ApprovalRequired, &s.Metadata, &s.IsCustomized, &s.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return &s, nil
}

type SAPApprovalGovernance struct {
	Domain             string          `json:"domain"`
	Action             string          `json:"action"`
	IsEnabled          bool            `json:"is_enabled"`
	RequiresApproval   bool            `json:"requires_approval"`
	RequiredPermission *string         `json:"required_permission,omitempty"`
	Rules              json.RawMessage `json:"rules"`
}

func (uc *SAPControlPlaneUseCase) ListApprovals(ctx context.Context, orgID int32) ([]SAPApprovalGovernance, error) {
	rows, err := uc.pool.Query(ctx, `
		SELECT domain, action, is_enabled, requires_approval, required_permission, rules
		FROM approval_policies
		WHERE organization_id = $1 AND domain LIKE 'sap%'
		ORDER BY domain, action`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SAPApprovalGovernance{}
	for rows.Next() {
		var a SAPApprovalGovernance
		if err := rows.Scan(&a.Domain, &a.Action, &a.IsEnabled, &a.RequiresApproval, &a.RequiredPermission, &a.Rules); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

type SAPApprovalUpdate struct {
	IsEnabled          bool            `json:"is_enabled"`
	RequiresApproval   bool            `json:"requires_approval"`
	RequiredPermission *string         `json:"required_permission,omitempty"`
	Rules              json.RawMessage `json:"rules,omitempty"`
}

func (uc *SAPControlPlaneUseCase) UpdateApproval(ctx context.Context, orgID int32, domain, action string, u SAPApprovalUpdate) (*SAPApprovalGovernance, error) {
	if !strings.HasPrefix(domain, "sap") {
		return nil, fmt.Errorf("invalid sap approval domain")
	}
	rules := u.Rules
	if len(rules) == 0 {
		rules = json.RawMessage(`{}`)
	}
	var a SAPApprovalGovernance
	err := uc.pool.QueryRow(ctx, `
		UPDATE approval_policies
		SET is_enabled=$4, requires_approval=$5, required_permission=$6, rules=$7::jsonb, updated_at=CURRENT_TIMESTAMP
		WHERE organization_id=$1 AND domain=$2 AND action=$3
		RETURNING domain, action, is_enabled, requires_approval, required_permission, rules`,
		orgID, domain, action, u.IsEnabled, u.RequiresApproval, u.RequiredPermission, rules,
	).Scan(&a.Domain, &a.Action, &a.IsEnabled, &a.RequiresApproval, &a.RequiredPermission, &a.Rules)
	if err != nil {
		return nil, err
	}
	return &a, nil
}

type SAPAgentHealth struct {
	AgentID      string          `json:"agent_id"`
	AgentName    *string         `json:"agent_name,omitempty"`
	Status       string          `json:"status"`
	AgentVersion *string         `json:"agent_version,omitempty"`
	Hostname     *string         `json:"hostname,omitempty"`
	LastError    *string         `json:"last_error,omitempty"`
	QueueDepth   int32           `json:"queue_depth"`
	LastSeenAt   *time.Time      `json:"last_seen_at,omitempty"`
	ReportedAt   *time.Time      `json:"reported_at,omitempty"`
	Details      json.RawMessage `json:"details,omitempty"`
}

func (uc *SAPControlPlaneUseCase) ListAgentHealth(ctx context.Context, orgID int32) ([]SAPAgentHealth, error) {
	rows, err := uc.pool.Query(ctx, `
		SELECT p.agent_id, p.agent_name,
		       COALESCE(h.status, 'unknown') AS status,
		       h.agent_version, h.hostname, h.last_error, COALESCE(h.queue_depth,0),
		       p.last_seen_at, h.reported_at, COALESCE(h.details,'{}'::jsonb)
		FROM sap_agent_pairings p
		LEFT JOIN LATERAL (
			SELECT status, agent_version, hostname, last_error, queue_depth, reported_at, details
			FROM sap_agent_heartbeats hb
			WHERE hb.organization_id = p.organization_id AND hb.agent_id = p.agent_id
			ORDER BY hb.reported_at DESC LIMIT 1
		) h ON true
		WHERE p.organization_id = $1
		ORDER BY p.agent_id`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SAPAgentHealth{}
	for rows.Next() {
		var a SAPAgentHealth
		if err := rows.Scan(&a.AgentID, &a.AgentName, &a.Status, &a.AgentVersion, &a.Hostname, &a.LastError, &a.QueueDepth, &a.LastSeenAt, &a.ReportedAt, &a.Details); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

type SAPHeartbeatInput struct {
	AgentID      string          `json:"agent_id"`
	Status       string          `json:"status"`
	AgentVersion string          `json:"agent_version,omitempty"`
	Hostname     string          `json:"hostname,omitempty"`
	LastError    string          `json:"last_error,omitempty"`
	QueueDepth   int32           `json:"queue_depth"`
	Details      json.RawMessage `json:"details,omitempty"`
}

func (uc *SAPControlPlaneUseCase) RecordHeartbeat(ctx context.Context, orgID int32, in SAPHeartbeatInput) error {
	if strings.TrimSpace(in.AgentID) == "" {
		return fmt.Errorf("agent_id is required")
	}
	if in.Status == "" { in.Status = "unknown" }
	if len(in.Details) == 0 { in.Details = json.RawMessage(`{}`) }
	_, err := uc.pool.Exec(ctx, `
		INSERT INTO sap_agent_heartbeats (organization_id, agent_id, status, agent_version, hostname, last_error, queue_depth, details, reported_at)
		VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,''),NULLIF($6,''),$7,$8::jsonb,CURRENT_TIMESTAMP)`,
		orgID, in.AgentID, in.Status, in.AgentVersion, in.Hostname, in.LastError, in.QueueDepth, in.Details)
	if err != nil {
		return err
	}
	_, _ = uc.pool.Exec(ctx, `UPDATE sap_agent_pairings SET last_seen_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE organization_id=$1 AND agent_id=$2`, orgID, in.AgentID)
	return nil
}

type SAPQuarantineEvent struct {
	ID             int64           `json:"id"`
	OrganizationID int32           `json:"organization_id"`
	EntityDomain   string          `json:"entity_domain"`
	SourceRef      *string         `json:"source_ref,omitempty"`
	BatchID        *string         `json:"batch_id,omitempty"`
	Status         string          `json:"status"`
	Severity       string          `json:"severity"`
	ErrorMessage   *string         `json:"error_message,omitempty"`
	Payload        json.RawMessage `json:"payload"`
	ResolutionNote *string         `json:"resolution_note,omitempty"`
	ResolvedBy     *int32          `json:"resolved_by,omitempty"`
	ResolvedAt     *time.Time      `json:"resolved_at,omitempty"`
	CreatedAt      *time.Time      `json:"created_at,omitempty"`
}

func (uc *SAPControlPlaneUseCase) ListQuarantine(ctx context.Context, orgID int32, status, domain string, limit, offset int32) ([]SAPQuarantineEvent, error) {
	if limit <= 0 || limit > 200 { limit = 50 }
	rows, err := uc.pool.Query(ctx, `
		SELECT id, organization_id, entity_domain, source_ref, batch_id, status, severity, error_message, payload, resolution_note, resolved_by, resolved_at, created_at
		FROM sap_quarantine_events
		WHERE organization_id=$1
		  AND ($2='' OR status=$2)
		  AND ($3='' OR entity_domain=$3)
		ORDER BY created_at DESC LIMIT $4 OFFSET $5`, orgID, status, domain, limit, offset)
	if err != nil { return nil, err }
	defer rows.Close()
	out := []SAPQuarantineEvent{}
	for rows.Next() {
		var e SAPQuarantineEvent
		if err := rows.Scan(&e.ID, &e.OrganizationID, &e.EntityDomain, &e.SourceRef, &e.BatchID, &e.Status, &e.Severity, &e.ErrorMessage, &e.Payload, &e.ResolutionNote, &e.ResolvedBy, &e.ResolvedAt, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (uc *SAPControlPlaneUseCase) ResolveQuarantine(ctx context.Context, orgID int32, id int64, status, note string, resolvedBy *int32) (*SAPQuarantineEvent, error) {
	switch status {
	case "retried", "resolved", "ignored":
	default:
		return nil, fmt.Errorf("invalid resolution status")
	}
	var e SAPQuarantineEvent
	err := uc.pool.QueryRow(ctx, `
		UPDATE sap_quarantine_events
		SET status=$3, resolution_note=NULLIF($4,''), resolved_by=$5, resolved_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
		WHERE id=$1 AND organization_id=$2
		RETURNING id, organization_id, entity_domain, source_ref, batch_id, status, severity, error_message, payload, resolution_note, resolved_by, resolved_at, created_at`,
		id, orgID, status, note, resolvedBy,
	).Scan(&e.ID, &e.OrganizationID, &e.EntityDomain, &e.SourceRef, &e.BatchID, &e.Status, &e.Severity, &e.ErrorMessage, &e.Payload, &e.ResolutionNote, &e.ResolvedBy, &e.ResolvedAt, &e.CreatedAt)
	if err != nil { return nil, err }
	return &e, nil
}

type SAPReconciliationSummary struct {
	SyncScopeTotal     int64            `json:"sync_scope_total"`
	SyncScopeEnabled   int64            `json:"sync_scope_enabled"`
	QuarantineByStatus map[string]int64 `json:"quarantine_by_status"`
	LatestBatchByDomain []map[string]any `json:"latest_batch_by_domain"`
}

func (uc *SAPControlPlaneUseCase) ReconciliationSummary(ctx context.Context, orgID int32) (*SAPReconciliationSummary, error) {
	s := &SAPReconciliationSummary{QuarantineByStatus: map[string]int64{}, LatestBatchByDomain: []map[string]any{}}
	_ = uc.pool.QueryRow(ctx, `SELECT COUNT(*), COUNT(*) FILTER (WHERE is_enabled) FROM sap_sync_scope_matrix WHERE organization_id=$1`, orgID).Scan(&s.SyncScopeTotal, &s.SyncScopeEnabled)
	rows, err := uc.pool.Query(ctx, `SELECT status, COUNT(*)::bigint FROM sap_quarantine_events WHERE organization_id=$1 GROUP BY status`, orgID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var k string; var v int64
			if err := rows.Scan(&k, &v); err == nil { s.QuarantineByStatus[k] = v }
		}
	}
	// Latest migration batch per domain (best-effort; table exists in SAP-enabled tenants)
	brows, err := uc.pool.Query(ctx, `
		SELECT DISTINCT ON (domain) domain, batch_id, status, record_count, created_at
		FROM staging.sap_migration_batches
		WHERE organization_id=$1
		ORDER BY domain, created_at DESC`, orgID)
	if err == nil {
		defer brows.Close()
		for brows.Next() {
			var domain, batchID, status string
			var count int32
			var createdAt time.Time
			if err := brows.Scan(&domain, &batchID, &status, &count, &createdAt); err == nil {
				s.LatestBatchByDomain = append(s.LatestBatchByDomain, map[string]any{
					"domain": domain, "batch_id": batchID, "status": status, "record_count": count, "created_at": createdAt,
				})
			}
		}
	} else {
		// missing staging schema is non-fatal for summary
		if !errors.Is(err, pgx.ErrNoRows) {
			_ = err
		}
	}
	return s, nil
}

type SAPStoreWarehouseMapping struct {
	StoreID      int32           `json:"store_id"`
	StoreCode    string          `json:"store_code"`
	StoreName    string          `json:"store_name"`
	SAPWarehouse string          `json:"sap_warehouse,omitempty"`
	IsActive     bool            `json:"is_active"`
	Metadata     json.RawMessage `json:"metadata,omitempty"`
}

type SAPAgentSyncManifest struct {
	OrganizationID int32                      `json:"organization_id"`
	GeneratedAt    time.Time                  `json:"generated_at"`
	SyncScope      []SAPSyncScope             `json:"sync_scope"`
	ApprovalRules  []SAPApprovalGovernance    `json:"approval_rules"`
	StoreMappings  []SAPStoreWarehouseMapping `json:"store_mappings"`
}

// GetAgentSyncManifest returns the effective SAP sync-scope manifest for an agent.
// Store/warehouse mappings are best-effort (schema differences tolerated).
func (uc *SAPControlPlaneUseCase) GetAgentSyncManifest(ctx context.Context, orgID int32) (*SAPAgentSyncManifest, error) {
	scope, err := uc.ListSyncScope(ctx, orgID)
	if err != nil {
		return nil, err
	}
	approvals, err := uc.ListApprovals(ctx, orgID)
	if err != nil {
		return nil, err
	}
	mappings := []SAPStoreWarehouseMapping{}
	rows, err := uc.pool.Query(ctx, `
		SELECT s.id,
		       COALESCE(s.code, '') AS code,
		       COALESCE(s.name, '') AS name,
		       COALESCE(NULLIF(s.metadata->>'sap_warehouse',''), NULLIF(s.metadata->>'warehouse_code',''), NULLIF(s.metadata->>'sap_warehouse_code',''), '') AS sap_warehouse,
		       COALESCE(s.is_active, true) AS is_active,
		       COALESCE(s.metadata, '{}'::jsonb) AS metadata
		FROM stores s
		WHERE ($1::int <= 0 OR s.organization_id = $1)
		ORDER BY s.id`, orgID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var m SAPStoreWarehouseMapping
			if scanErr := rows.Scan(&m.StoreID, &m.StoreCode, &m.StoreName, &m.SAPWarehouse, &m.IsActive, &m.Metadata); scanErr == nil {
				mappings = append(mappings, m)
			}
		}
	} else {
		rows2, err2 := uc.pool.Query(ctx, `SELECT id, COALESCE(code,''), COALESCE(name,'') FROM stores ORDER BY id`)
		if err2 == nil {
			defer rows2.Close()
			for rows2.Next() {
				var m SAPStoreWarehouseMapping
				m.IsActive = true
				m.Metadata = json.RawMessage(`{}`)
				if scanErr := rows2.Scan(&m.StoreID, &m.StoreCode, &m.StoreName); scanErr == nil {
					mappings = append(mappings, m)
				}
			}
		}
	}
	return &SAPAgentSyncManifest{
		OrganizationID: orgID,
		GeneratedAt:    time.Now().UTC(),
		SyncScope:      scope,
		ApprovalRules:  approvals,
		StoreMappings:  mappings,
	}, nil
}

// TouchAgentManifestSeen records a best-effort "seen + manifest served" marker for an agent pairing.
func (uc *SAPControlPlaneUseCase) TouchAgentManifestSeen(ctx context.Context, orgID int32, agentID string) error {
	_, err := uc.pool.Exec(ctx,
		`UPDATE sap_agent_pairings SET last_seen_at=CURRENT_TIMESTAMP, last_manifest_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE organization_id=$1 AND agent_id=$2`,
		orgID, agentID)
	return err
}
