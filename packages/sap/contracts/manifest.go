package contracts

import "time"

// SAPSyncScope is the effective per-entity sync-scope row returned by cloud control plane.
type SAPSyncScope struct {
	ID               int32     `json:"id"`
	OrganizationID   int32     `json:"organization_id"`
	EntityDomain     string    `json:"entity_domain"`
	Direction        string    `json:"direction"`
	Mode             string    `json:"mode"`
	QuarantinePolicy string    `json:"quarantine_policy"`
	IsEnabled        bool      `json:"is_enabled"`
	AutoPost         bool      `json:"auto_post"`
	ApprovalRequired bool      `json:"approval_required"`
	IsCustomized     bool      `json:"is_customized"`
	UpdatedAt        *time.Time `json:"updated_at,omitempty"`
}

// SAPApprovalGovernance is the effective approval rule for a SAP domain/action.
type SAPApprovalGovernance struct {
	Domain             string  `json:"domain"`
	Action             string  `json:"action"`
	IsEnabled          bool    `json:"is_enabled"`
	RequiresApproval   bool    `json:"requires_approval"`
	RequiredPermission *string `json:"required_permission,omitempty"`
}

// SAPStoreWarehouseMapping maps a Nembus store to SAP warehouse metadata.
type SAPStoreWarehouseMapping struct {
	StoreID      int32  `json:"store_id"`
	StoreCode    string `json:"store_code"`
	StoreName    string `json:"store_name"`
	SAPWarehouse string `json:"sap_warehouse,omitempty"`
	IsActive     bool   `json:"is_active"`
}

// SAPAgentSyncManifest is the cloud-issued effective manifest for sap-agent.
type SAPAgentSyncManifest struct {
	OrganizationID int32                      `json:"organization_id"`
	GeneratedAt    time.Time                  `json:"generated_at"`
	SyncScope      []SAPSyncScope             `json:"sync_scope"`
	ApprovalRules  []SAPApprovalGovernance    `json:"approval_rules"`
	StoreMappings  []SAPStoreWarehouseMapping `json:"store_mappings"`
}

// IsDomainEnabled reports whether a domain is enabled for the given direction.
// Direction is "sap_to_nembus" (downstream) or "nembus_to_sap" (upstream).
// If the manifest is nil/empty or has no row for the domain, it returns (true, false)
// meaning "no explicit control-plane decision" so callers can fall back safely.
func (m *SAPAgentSyncManifest) IsDomainEnabled(domain DomainType, direction string) (enabled bool, decided bool) {
	if m == nil {
		return true, false
	}
	// If manifest has no sync scope rows at all, treat as no decision (fallback).
	if len(m.SyncScope) == 0 {
		return true, false
	}
	name := string(NormalizeDomain(domain))
	for _, row := range m.SyncScope {
		if row.EntityDomain != name {
			continue
		}
		if !row.IsEnabled || row.Direction == "disabled" {
			return false, true
		}
		switch direction {
		case "sap_to_nembus":
			return row.Direction == "sap_to_nembus" || row.Direction == "bidirectional", true
		case "nembus_to_sap":
			return row.Direction == "nembus_to_sap" || row.Direction == "bidirectional", true
		default:
			return row.IsEnabled, true
		}
	}
	// Domain not present in matrix: conservative fallback (enabled).
	return true, false
}
