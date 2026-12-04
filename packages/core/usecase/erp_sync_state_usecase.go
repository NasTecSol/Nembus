package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

type DirtyERPProductDTO struct {
	ID              int32   `json:"id"`
	OrganizationID  int32   `json:"organization_id"`
	SKU             string  `json:"sku"`
	Name            string  `json:"name"`
	Description     string  `json:"description,omitempty"`
	CategoryCode    string  `json:"category_code,omitempty"`
	BaseUoMCode     string  `json:"base_uom_code,omitempty"`
	TaxCategoryCode string  `json:"tax_category_code,omitempty"`
	IsActive        bool    `json:"is_active"`
	IsSellable      bool    `json:"is_sellable"`
	IsPurchasable   bool    `json:"is_purchasable"`
	TrackInventory  bool    `json:"track_inventory"`
	CostPrice       float64 `json:"cost_price"`
	ExternalID      string  `json:"external_id,omitempty"`
	SyncStatus      string  `json:"sync_status"`
	PayloadHash     string  `json:"payload_hash,omitempty"`
	RetryCount      int32   `json:"retry_count"`
}

type DirtyERPCustomerDTO struct {
	ID             string         `json:"id"`
	OrganizationID int32          `json:"organization_id"`
	CustomerCode   string         `json:"customer_code"`
	Name           string         `json:"name"`
	Email          string         `json:"email,omitempty"`
	Phone          string         `json:"phone,omitempty"`
	Address        string         `json:"address,omitempty"`
	CustomerType   string         `json:"customer_type,omitempty"`
	CreditLimit    float64        `json:"credit_limit"`
	IsActive       bool           `json:"is_active"`
	Metadata       map[string]any `json:"metadata,omitempty"`
	ExternalID     string         `json:"external_id,omitempty"`
	SyncStatus     string         `json:"sync_status"`
	PayloadHash    string         `json:"payload_hash,omitempty"`
	RetryCount     int32          `json:"retry_count"`
}

type ERPSyncStateUpsertInput struct {
	EntityType      string     `json:"entity_type" binding:"required"`
	EntityID        string     `json:"entity_id" binding:"required"`
	ExternalID      string     `json:"external_id,omitempty"`
	SyncStatus      string     `json:"sync_status" binding:"required"`
	LastDirection   string     `json:"last_direction,omitempty"`
	PayloadHash     string     `json:"payload_hash,omitempty"`
	RetryCount      int32      `json:"retry_count"`
	QuarantineUntil *time.Time `json:"quarantine_until,omitempty"`
	LastError       string     `json:"last_error,omitempty"`
}

type InboundERPCustomerInput struct {
	ExternalID   string         `json:"external_id" binding:"required"`
	CustomerCode string         `json:"customer_code"`
	Name         string         `json:"name" binding:"required"`
	Email        string         `json:"email,omitempty"`
	Phone        string         `json:"phone,omitempty"`
	Address      string         `json:"address,omitempty"`
	CustomerType string         `json:"customer_type,omitempty"`
	CreditLimit  float64        `json:"credit_limit"`
	IsActive     bool           `json:"is_active"`
	PayloadHash  string         `json:"payload_hash,omitempty"`
	Metadata     map[string]any `json:"metadata,omitempty"`
}

type InboundCustomersResult struct {
	Upserted int `json:"upserted"`
	Skipped  int `json:"skipped"`
}

// MarkERPEntityPendingPush marks a Nembus-originated entity create/update as
// pending_push for all enabled ERP integrations of the organization.
// Best-effort: never fails user-facing requests if no ERP integration exists.
func MarkERPEntityPendingPush(ctx context.Context, repo *repository.Queries, orgID int32, entityType, entityID string) {
	if repo == nil || strings.TrimSpace(entityType) == "" || strings.TrimSpace(entityID) == "" {
		return
	}
	if orgID <= 0 {
		orgID = 1
	}
	integrations, err := repo.ListEnabledERPIntegrationsByOrg(ctx, orgID)
	if err != nil || len(integrations) == 0 {
		return
	}
	for _, integ := range integrations {
		_, _ = repo.UpsertERPEntitySyncState(ctx, repository.UpsertERPEntitySyncStateParams{
			ErpIntegrationID: integ.ID,
			EntityType:       strings.ToLower(strings.TrimSpace(entityType)),
			EntityID:         strings.TrimSpace(entityID),
			SyncStatus:       "pending_push",
			LastDirection:    pgtype.Text{String: "nembus_to_erp", Valid: true},
			RetryCount:       0,
		})
	}
}

func erpNumericToFloat(n pgtype.Numeric) float64 {
	if !n.Valid {
		return 0
	}
	f, err := n.Float64Value()
	if err != nil || !f.Valid {
		return 0
	}
	return f.Float64
}

func erpFloatToNumeric(v float64) pgtype.Numeric {
	var n pgtype.Numeric
	_ = n.Scan(fmt.Sprintf("%.2f", v))
	return n
}

func (uc *ERPIntegrationUseCase) ListDirtyProducts(ctx context.Context, repo *repository.Queries, orgID int32, provider string, limit int32) ([]DirtyERPProductDTO, error) {
	if orgID <= 0 {
		orgID = 1
	}
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	rows, err := repo.ListDirtyProductsForERP(ctx, repository.ListDirtyProductsForERPParams{
		ErpIntegrationID: integ.ID,
		OrganizationID:   orgID,
		Limit:            limit,
	})
	if err != nil {
		return nil, fmt.Errorf("list dirty products: %w", err)
	}
	out := make([]DirtyERPProductDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, DirtyERPProductDTO{
			ID:              r.ID,
			OrganizationID:  r.OrganizationID,
			SKU:             r.Sku,
			Name:            r.Name,
			Description:     r.Description,
			CategoryCode:    r.CategoryCode,
			BaseUoMCode:     r.BaseUomCode,
			TaxCategoryCode: r.TaxCategoryCode,
			IsActive:        r.IsActive,
			IsSellable:      r.IsSellable,
			IsPurchasable:   r.IsPurchasable,
			TrackInventory:  r.TrackInventory,
			CostPrice:       erpNumericToFloat(r.CostPrice),
			ExternalID:      r.ExternalID,
			SyncStatus:      r.SyncStatus,
			PayloadHash:     r.PayloadHash,
			RetryCount:      r.RetryCount,
		})
	}
	return out, nil
}

func (uc *ERPIntegrationUseCase) ListDirtyCustomers(ctx context.Context, repo *repository.Queries, orgID int32, provider string, limit int32) ([]DirtyERPCustomerDTO, error) {
	if orgID <= 0 {
		orgID = 1
	}
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	rows, err := repo.ListDirtyCustomersForERP(ctx, repository.ListDirtyCustomersForERPParams{
		ErpIntegrationID: integ.ID,
		OrganizationID:   orgID,
		Limit:            limit,
	})
	if err != nil {
		return nil, fmt.Errorf("list dirty customers: %w", err)
	}
	out := make([]DirtyERPCustomerDTO, 0, len(rows))
	for _, r := range rows {
		var meta map[string]any
		if len(r.Metadata) > 0 {
			_ = json.Unmarshal(r.Metadata, &meta)
		}
		out = append(out, DirtyERPCustomerDTO{
			ID:             r.ID.String(),
			OrganizationID: r.OrganizationID,
			CustomerCode:   r.CustomerCode,
			Name:           r.Name,
			Email:          r.Email,
			Phone:          r.Phone,
			Address:        r.Address,
			CustomerType:   r.CustomerType,
			CreditLimit:    erpNumericToFloat(r.CreditLimit),
			IsActive:       r.IsActive,
			Metadata:       meta,
			ExternalID:     r.ExternalID,
			SyncStatus:     r.SyncStatus,
			PayloadHash:    r.PayloadHash,
			RetryCount:     r.RetryCount,
		})
	}
	return out, nil
}

func (uc *ERPIntegrationUseCase) GetCustomerForERPPush(ctx context.Context, repo *repository.Queries, orgID int32, provider string, customerID string) (*DirtyERPCustomerDTO, error) {
	parsed, err := uuid.Parse(strings.TrimSpace(customerID))
	if err != nil {
		return nil, fmt.Errorf("invalid customer_id: %w", err)
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	r, err := repo.GetCustomerForERPPush(ctx, repository.GetCustomerForERPPushParams{
		ErpIntegrationID: integ.ID,
		ID:               parsed,
	})
	if err != nil {
		return nil, fmt.Errorf("get customer for erp push: %w", err)
	}
	var meta map[string]any
	if len(r.Metadata) > 0 {
		_ = json.Unmarshal(r.Metadata, &meta)
	}
	return &DirtyERPCustomerDTO{
		ID:             r.ID.String(),
		OrganizationID: r.OrganizationID,
		CustomerCode:   r.CustomerCode,
		Name:           r.Name,
		Email:          r.Email,
		Phone:          r.Phone,
		Address:        r.Address,
		CustomerType:   r.CustomerType,
		CreditLimit:    numericToFloat(r.CreditLimit),
		IsActive:       r.IsActive,
		Metadata:       meta,
		ExternalID:     r.ExternalID,
		SyncStatus:     r.SyncStatus,
		PayloadHash:    r.PayloadHash,
		RetryCount:     r.RetryCount,
	}, nil
}

func (uc *ERPIntegrationUseCase) UpsertEntitySyncState(ctx context.Context, repo *repository.Queries, orgID int32, provider string, in ERPSyncStateUpsertInput) (repository.ErpEntitySyncState, error) {
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return repository.ErpEntitySyncState{}, err
	}

	entityType := strings.ToLower(strings.TrimSpace(in.EntityType))
	entityID := strings.TrimSpace(in.EntityID)
	syncStatus := strings.ToLower(strings.TrimSpace(in.SyncStatus))

	var lastSynced pgtype.Timestamp
	if syncStatus == "synced" {
		lastSynced = pgtype.Timestamp{Time: time.Now().UTC(), Valid: true}
	}
	var quarantine pgtype.Timestamp
	if in.QuarantineUntil != nil && !in.QuarantineUntil.IsZero() {
		quarantine = pgtype.Timestamp{Time: in.QuarantineUntil.UTC(), Valid: true}
	}

	state, err := repo.UpsertERPEntitySyncState(ctx, repository.UpsertERPEntitySyncStateParams{
		ErpIntegrationID: integ.ID,
		EntityType:       entityType,
		EntityID:         entityID,
		ExternalID:       optText(in.ExternalID),
		SyncStatus:       syncStatus,
		LastDirection:    optText(in.LastDirection),
		PayloadHash:      optText(in.PayloadHash),
		LastSyncedAt:     lastSynced,
		RetryCount:       in.RetryCount,
		QuarantineUntil:  quarantine,
		LastError:        optText(in.LastError),
	})
	if err != nil {
		return repository.ErpEntitySyncState{}, fmt.Errorf("upsert erp entity sync state: %w", err)
	}

	// Keep customers.metadata.sap_card_code mirrored for backwards-compatible
	// POS/Invoice CardCode resolution without adding SAP columns to core schema.
	if entityType == "customer" && syncStatus == "synced" && strings.TrimSpace(in.ExternalID) != "" {
		if parsed, pErr := uuid.Parse(entityID); pErr == nil {
			_ = repo.UpdateCustomerExternalCodeMetadata(ctx, repository.UpdateCustomerExternalCodeMetadataParams{
				ID:      parsed,
				Column2: strings.TrimSpace(in.ExternalID),
			})
		}
	}

	return state, nil
}

func (uc *ERPIntegrationUseCase) UpsertInboundCustomers(ctx context.Context, repo *repository.Queries, orgID int32, provider string, items []InboundERPCustomerInput) (*InboundCustomersResult, error) {
	if orgID <= 0 {
		orgID = 1
	}
	integ, err := uc.ensureIntegration(ctx, repo, orgID, provider)
	if err != nil {
		return nil, err
	}
	res := &InboundCustomersResult{}
	nowTS := pgtype.Timestamp{Time: time.Now().UTC(), Valid: true}

	for _, item := range items {
		extID := strings.TrimSpace(item.ExternalID)
		if extID == "" || strings.TrimSpace(item.Name) == "" {
			res.Skipped++
			continue
		}
		// Echo-loop check: if payload hash already matches synced state, skip DB write.
		if item.PayloadHash != "" {
			if existing, err := repo.GetERPEntitySyncStateByExternalID(ctx, repository.GetERPEntitySyncStateByExternalIDParams{
				ErpIntegrationID: integ.ID,
				EntityType:       "customer",
				ExternalID:       pgtype.Text{String: extID, Valid: true},
			}); err == nil && existing.PayloadHash.String == item.PayloadHash && existing.SyncStatus == "synced" {
				res.Skipped++
				continue
			}
		}

		custCode := strings.TrimSpace(item.CustomerCode)
		if custCode == "" {
			custCode = extID
		}
		meta := map[string]any{
			"sap_card_code": extID,
			"erp_provider":  integ.Provider,
		}
		for k, v := range item.Metadata {
			meta[k] = v
		}
		metaBytes, _ := json.Marshal(meta)

		cust, err := repo.UpsertCustomerFromERP(ctx, repository.UpsertCustomerFromERPParams{
			OrganizationID: orgID,
			CustomerCode:   custCode,
			Name:           strings.TrimSpace(item.Name),
			Column4:        strings.TrimSpace(item.Email),
			Column5:        strings.TrimSpace(item.Phone),
			Column6:        strings.TrimSpace(item.Address),
			Column7:        strings.TrimSpace(item.CustomerType),
			CreditLimit:    erpFloatToNumeric(item.CreditLimit),
			IsActive:       pgtype.Bool{Bool: item.IsActive, Valid: true},
			Metadata:       metaBytes,
		})
		if err != nil {
			return res, fmt.Errorf("upsert inbound customer %s: %w", extID, err)
		}

		_, err = repo.UpsertERPEntitySyncState(ctx, repository.UpsertERPEntitySyncStateParams{
			ErpIntegrationID: integ.ID,
			EntityType:       "customer",
			EntityID:         cust.ID.String(),
			ExternalID:       pgtype.Text{String: extID, Valid: true},
			SyncStatus:       "synced",
			LastDirection:    pgtype.Text{String: "erp_to_nembus", Valid: true},
			PayloadHash:      optText(item.PayloadHash),
			LastSyncedAt:     nowTS,
			RetryCount:       0,
		})
		if err != nil {
			return res, fmt.Errorf("record sync state for inbound customer %s: %w", extID, err)
		}
		res.Upserted++
	}
	return res, nil
}
