package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// StoreOutput is the response shape for store APIs. Metadata is json.RawMessage so JSONB marshals as JSON.
type StoreOutput struct {
	ID             int32            `json:"id"`
	OrganizationID int32            `json:"organization_id"`
	ParentStoreID  pgtype.Int4      `json:"parent_store_id"`
	Name           string           `json:"name"`
	Code           string           `json:"code"`
	StoreType      pgtype.Text      `json:"store_type"`
	IsWarehouse    pgtype.Bool      `json:"is_warehouse"`
	IsPosEnabled   pgtype.Bool      `json:"is_pos_enabled"`
	Timezone       pgtype.Text      `json:"timezone"`
	IsActive       pgtype.Bool      `json:"is_active"`
	Metadata       json.RawMessage  `json:"metadata"`
	CreatedAt      pgtype.Timestamp `json:"created_at"`
	UpdatedAt      pgtype.Timestamp `json:"updated_at"`
}

func storeToOutput(s repository.Store) StoreOutput {
	return StoreOutput{
		ID:             s.ID,
		OrganizationID: s.OrganizationID,
		ParentStoreID:  s.ParentStoreID,
		Name:           s.Name,
		Code:           s.Code,
		StoreType:      s.StoreType,
		IsWarehouse:    s.IsWarehouse,
		IsPosEnabled:   s.IsPosEnabled,
		Timezone:       s.Timezone,
		IsActive:       s.IsActive,
		Metadata:       utils.BytesToJSONRawMessage(s.Metadata),
		CreatedAt:      s.CreatedAt,
		UpdatedAt:      s.UpdatedAt,
	}
}

type StoreUseCase struct {
	repo *repository.Queries
}

// NewStoreUseCase creates a new store use case
func NewStoreUseCase() *StoreUseCase {
	return &StoreUseCase{}
}

// SetRepository injects repository per request
func (uc *StoreUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

// --------------------------------------------------
// helpers
// --------------------------------------------------

func (uc *StoreUseCase) getOrganizationID(ctx context.Context) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	orgs, err := uc.repo.ListOrganizations(ctx, repository.ListOrganizationsParams{
		Limit:    1,
		Offset:   0,
		IsActive: pgtype.Bool{Bool: true, Valid: true},
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if len(orgs) == 0 {
		// Fallback: try to find ANY organization regardless of is_active filter
		allOrgs, err := uc.repo.ListOrganizations(ctx, repository.ListOrganizationsParams{
			Limit:  1,
			Offset: 0,
		})
		if err == nil && len(allOrgs) > 0 {
			return utils.NewResponse(utils.CodeOK, "organization found", allOrgs[0].ID)
		}
		return utils.NewResponse(utils.CodeNotFound, "no active organization found", nil)
	}

	return utils.NewResponse(utils.CodeOK, "organization found", orgs[0].ID)
}

// --------------------------------------------------
// Create Store
// --------------------------------------------------

func (uc *StoreUseCase) CreateStore(
	ctx context.Context,
	name string,
	code string,
	storeType *string,
	parentStoreID *int32,
	isWarehouse bool,
	isPOSEnabled bool,
	timezone *string,
	isActive bool,
	metadata any,
) *repository.Response {

	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	if name == "" {
		return utils.NewResponse(utils.CodeBadReq, "store name is required", nil)
	}
	if code == "" {
		return utils.NewResponse(utils.CodeBadReq, "store code is required", nil)
	}

	orgResp := uc.getOrganizationID(ctx)
	if orgResp.StatusCode != utils.CodeOK {
		return orgResp
	}
	orgID := orgResp.Data.(int32)

	// Optional fields
	var parentID pgtype.Int4
	if parentStoreID != nil {
		parentID = pgtype.Int4{Int32: *parentStoreID, Valid: true}
	}

	var storeTypeText pgtype.Text
	if storeType != nil {
		storeTypeText = pgtype.Text{String: *storeType, Valid: true}
	}

	var timezoneText pgtype.Text
	if timezone != nil {
		timezoneText = pgtype.Text{String: *timezone, Valid: true}
	}

	metaBytes := []byte("{}")
	if metadata != nil {
		b, err := json.Marshal(metadata)
		if err != nil {
			return utils.NewResponse(utils.CodeBadReq, "invalid store metadata", nil)
		}
		var parsed map[string]any
		if json.Unmarshal(b, &parsed) != nil || parsed == nil {
			return utils.NewResponse(utils.CodeBadReq, "invalid store metadata", nil)
		}
		if raw, present := parsed["inventory_settings"]; present {
			settings, ok := raw.(map[string]any)
			if !ok { return utils.NewResponse(utils.CodeBadReq, "invalid inventory settings", nil) }
			if value, present := settings["oversale_tracking_enabled"]; present {
				enabled, ok := value.(bool)
				if !ok { return utils.NewResponse(utils.CodeBadReq, "oversale tracking must be a boolean", nil) }
				if enabled {
					policy, err := uc.repo.GetApprovalPolicy(ctx, repository.GetApprovalPolicyParams{OrganizationID: orgID, Domain: "sap_invoice", Action: "stock_hold"})
					if err != nil || !policy.IsEnabled || !policy.RequiresApproval {
						return utils.NewResponse(utils.CodeBadReq, "enable the SAP stock hold approval policy before enabling oversale tracking", nil)
					}
				}
			}
		}
		metaBytes = b
	}
	store, err := uc.repo.CreateStore(ctx, repository.CreateStoreParams{
		OrganizationID: orgID,
		ParentStoreID:  parentID,
		Name:           name,
		Code:           code,
		StoreType:      storeTypeText,
		IsWarehouse:    pgtype.Bool{Bool: isWarehouse, Valid: true},
		IsPosEnabled:   pgtype.Bool{Bool: isPOSEnabled, Valid: true},
		Timezone:       timezoneText,
		IsActive:       pgtype.Bool{Bool: isActive, Valid: true},
		Metadata:       metaBytes,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeCreated, "store created successfully", storeToOutput(store))
}

// --------------------------------------------------
// Get Store
// --------------------------------------------------

func (uc *StoreUseCase) GetStore(ctx context.Context, id string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	storeID, err := strconv.ParseInt(id, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid store id", nil)
	}

	store, err := uc.repo.GetStore(ctx, int32(storeID))
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "store fetched successfully", storeToOutput(store))
}

// --------------------------------------------------
// List Stores
// --------------------------------------------------

func (uc *StoreUseCase) ListStores(
	ctx context.Context,
	limit, offset int32,
	isActive *bool,
	storeType *string,
) *repository.Response {

	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	orgResp := uc.getOrganizationID(ctx)
	if orgResp.StatusCode != utils.CodeOK {
		return orgResp
	}
	orgID := orgResp.Data.(int32)

	var activeBool pgtype.Bool
	if isActive != nil {
		activeBool = pgtype.Bool{Bool: *isActive, Valid: true}
	}

	var storeTypeText pgtype.Text
	if storeType != nil {
		storeTypeText = pgtype.Text{String: *storeType, Valid: true}
	}

	stores, err := uc.repo.ListStores(ctx, repository.ListStoresParams{
		OrganizationID: orgID,
		Limit:          limit,
		Offset:         offset,
		IsActive:       activeBool,
		StoreType:      storeTypeText,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	out := make([]StoreOutput, len(stores))
	for i := range stores {
		out[i] = storeToOutput(stores[i])
	}
	return utils.NewResponse(utils.CodeOK, "stores fetched successfully", out)
}

// --------------------------------------------------
// Update Store
// --------------------------------------------------

func (uc *StoreUseCase) UpdateStore(
	ctx context.Context,
	id string,
	name *string,
	storeType *string,
	isWarehouse *bool,
	isPOSEnabled *bool,
	timezone *string,
	isActive *bool,
	metadata any,
) *repository.Response {

	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	storeID, err := strconv.ParseInt(id, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid store id", nil)
	}

	var nameText pgtype.Text
	if name != nil {
		nameText = pgtype.Text{String: *name, Valid: true}
	}

	var storeTypeText pgtype.Text
	if storeType != nil {
		storeTypeText = pgtype.Text{String: *storeType, Valid: true}
	}

	var timezoneText pgtype.Text
	if timezone != nil {
		timezoneText = pgtype.Text{String: *timezone, Valid: true}
	}

	var warehouseBool pgtype.Bool
	if isWarehouse != nil {
		warehouseBool = pgtype.Bool{Bool: *isWarehouse, Valid: true}
	}

	var posBool pgtype.Bool
	if isPOSEnabled != nil {
		posBool = pgtype.Bool{Bool: *isPOSEnabled, Valid: true}
	}

	var activeBool pgtype.Bool
	if isActive != nil {
		activeBool = pgtype.Bool{Bool: *isActive, Valid: true}
	}

	var metaBytes []byte
	if metadata != nil {
		current, err := uc.repo.GetStore(ctx, int32(storeID))
		if err != nil {
			return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
		}
		var existing, incoming map[string]any
		if json.Unmarshal(current.Metadata, &existing) != nil || existing == nil {
			existing = map[string]any{}
		}
		encoded, err := json.Marshal(metadata)
		if err != nil || json.Unmarshal(encoded, &incoming) != nil || incoming == nil {
			return utils.NewResponse(utils.CodeBadReq, "invalid store metadata", nil)
		}
		if value, present := incoming["inventory_settings"]; present {
			settings, ok := value.(map[string]any)
			if !ok {
				return utils.NewResponse(utils.CodeBadReq, "invalid inventory settings", nil)
			}
			if value, present := settings["oversale_tracking_enabled"]; present {
				enabled, ok := value.(bool)
				if !ok {
					return utils.NewResponse(utils.CodeBadReq, "oversale tracking must be a boolean", nil)
				}
				if enabled {
					policy, err := uc.repo.GetApprovalPolicy(ctx, repository.GetApprovalPolicyParams{OrganizationID: current.OrganizationID, Domain: "sap_invoice", Action: "stock_hold"})
					if err != nil || !policy.IsEnabled || !policy.RequiresApproval {
						return utils.NewResponse(utils.CodeBadReq, "enable the SAP stock hold approval policy before enabling oversale tracking", nil)
					}
				}
			}
			previous, _ := existing["inventory_settings"].(map[string]any)
			if previous == nil {
				previous = map[string]any{}
			}
			for key, value := range settings {
				previous[key] = value
			}
			incoming["inventory_settings"] = previous
		}
		for key, value := range incoming {
			existing[key] = value
		}
		metaBytes, err = json.Marshal(existing)
		if err != nil {
			return utils.NewResponse(utils.CodeBadReq, "invalid store metadata", nil)
		}
	}

	store, err := uc.repo.UpdateStore(ctx, repository.UpdateStoreParams{
		Name:         nameText,
		StoreType:    storeTypeText,
		IsWarehouse:  warehouseBool,
		IsPosEnabled: posBool,
		Timezone:     timezoneText,
		IsActive:     activeBool,
		Metadata:     metaBytes,
		ID:           int32(storeID),
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "store updated successfully", storeToOutput(store))
}

// --------------------------------------------------
// Delete Store
// --------------------------------------------------

func (uc *StoreUseCase) DeleteStore(ctx context.Context, id string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	storeID, err := strconv.ParseInt(id, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid store id", nil)
	}

	if err := uc.repo.DeleteStore(ctx, int32(storeID)); err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "store deleted successfully", nil)
}

// --------------------------------------------------
// List POS Enabled Stores
// --------------------------------------------------
func (uc *StoreUseCase) ListPOSEnabledStores(ctx context.Context) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	orgResp := uc.getOrganizationID(ctx)
	if orgResp.StatusCode != utils.CodeOK {
		return orgResp
	}
	orgID := orgResp.Data.(int32)

	stores, err := uc.repo.ListPOSEnabledStores(ctx, orgID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	out := make([]StoreOutput, len(stores))
	for i := range stores {
		out[i] = storeToOutput(stores[i])
	}
	return utils.NewResponse(utils.CodeOK, "POS enabled stores fetched successfully", out)
}

// --------------------------------------------------
// List Warehouse Stores
// --------------------------------------------------
func (uc *StoreUseCase) ListWarehouseStores(ctx context.Context) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	orgResp := uc.getOrganizationID(ctx)
	if orgResp.StatusCode != utils.CodeOK {
		return orgResp
	}
	orgID := orgResp.Data.(int32)

	stores, err := uc.repo.ListWarehouseStores(ctx, orgID)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	out := make([]StoreOutput, len(stores))
	for i := range stores {
		out[i] = storeToOutput(stores[i])
	}
	return utils.NewResponse(utils.CodeOK, "warehouse stores fetched successfully", out)
}

// --------------------------------------------------
// List Stores by Parent
// --------------------------------------------------
func (uc *StoreUseCase) ListStoresByParent(ctx context.Context, parentStoreID int32, isActive *bool) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	var activeBool pgtype.Bool
	if isActive != nil {
		activeBool = pgtype.Bool{Bool: *isActive, Valid: true}
	}

	stores, err := uc.repo.ListStoresByParent(ctx, repository.ListStoresByParentParams{
		ParentStoreID: pgtype.Int4{Int32: parentStoreID, Valid: true},
		IsActive:      activeBool,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	out := make([]StoreOutput, len(stores))
	for i := range stores {
		out[i] = storeToOutput(stores[i])
	}
	return utils.NewResponse(utils.CodeOK, "stores by parent fetched successfully", out)
}

// --------------------------------------------------
// Get Storage Location Hierarchy
// --------------------------------------------------
func (uc *StoreUseCase) GetStorageLocationHierarchy(ctx context.Context, storeID int32, filterIsActive *bool) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	var filter interface{}
	if filterIsActive != nil {
		filter = *filterIsActive
	} else {
		filter = nil
	}

	hierarchy, err := uc.repo.GetStorageLocationHierarchy(ctx, repository.GetStorageLocationHierarchyParams{
		StoreID:        storeID,
		FilterIsActive: filter,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}

	return utils.NewResponse(utils.CodeOK, "storage location hierarchy fetched successfully", hierarchy)
}

// --------------------------------------------------
// Get Active Session
// --------------------------------------------------

func (uc *StoreUseCase) GetActiveSession(ctx context.Context, storeID string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	id, err := strconv.ParseInt(storeID, 10, 32)
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "invalid store id", nil)
	}

	sessions, err := uc.repo.ListActiveSessionsByStoreId(ctx, int32(id))
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch active sessions", nil)
	}

	return utils.NewResponse(utils.CodeOK, "active sessions fetched successfully", sessions)
}

// --------------------------------------------------
// Store Price Lists
// --------------------------------------------------

func parsePositiveStoreID(raw string) (int32, *repository.Response) {
	id, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || id <= 0 {
		return 0, utils.NewResponse(utils.CodeBadReq, "valid store_id is required", nil)
	}
	return int32(id), nil
}

// GetStorePriceLists returns all price lists assigned to a store.
func (uc *StoreUseCase) GetStorePriceLists(ctx context.Context, storeID string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, errResp := parsePositiveStoreID(storeID)
	if errResp != nil {
		return errResp
	}

	exists, err := uc.repo.StoreExists(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if !exists {
		return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
	}

	items, err := uc.repo.ListStorePriceLists(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "store price lists fetched successfully", items)
}

// GetStoreDefaultPriceList resolves the effective default price list for a store.
func (uc *StoreUseCase) GetStoreDefaultPriceList(ctx context.Context, storeID string) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, errResp := parsePositiveStoreID(storeID)
	if errResp != nil {
		return errResp
	}

	exists, err := uc.repo.StoreExists(ctx, id)
	if err != nil {
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	if !exists {
		return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
	}

	res, err := uc.repo.ResolveStoreDefaultPriceList(ctx, id)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "default price list not found", nil)
		}
		return utils.NewResponse(utils.CodeError, err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "store default price list resolved successfully", res)
}

// ReplaceStorePriceLists assigns/replaces the store's price lists.
func (uc *StoreUseCase) ReplaceStorePriceLists(ctx context.Context, storeID string, priceListIDs []int32, defaultPriceListID *int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, errResp := parsePositiveStoreID(storeID)
	if errResp != nil {
		return errResp
	}
	for _, plID := range priceListIDs {
		if plID <= 0 {
			return utils.NewResponse(utils.CodeBadReq, "price_list_ids must contain positive IDs", nil)
		}
	}
	if defaultPriceListID != nil && *defaultPriceListID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "default_price_list_id must be a positive ID", nil)
	}

	items, err := uc.repo.ReplaceStorePriceLists(ctx, id, priceListIDs, defaultPriceListID)
	if err != nil {
		switch {
		case errors.Is(err, repository.ErrStoreNotFound):
			return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
		case errors.Is(err, repository.ErrPriceListNotFound):
			return utils.NewResponse(utils.CodeBadReq, "one or more price_list_ids do not exist", nil)
		default:
			return utils.NewResponse(utils.CodeError, err.Error(), nil)
		}
	}
	return utils.NewResponse(utils.CodeOK, "store price lists updated successfully", items)
}

// SetStoreDefaultPriceList sets the store's default price list.
func (uc *StoreUseCase) SetStoreDefaultPriceList(ctx context.Context, storeID string, priceListID int32) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	id, errResp := parsePositiveStoreID(storeID)
	if errResp != nil {
		return errResp
	}
	if priceListID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "price_list_id is required", nil)
	}

	res, err := uc.repo.SetStoreDefaultPriceList(ctx, id, priceListID)
	if err != nil {
		switch {
		case errors.Is(err, repository.ErrStoreNotFound):
			return utils.NewResponse(utils.CodeNotFound, "store not found", nil)
		case errors.Is(err, repository.ErrPriceListNotFound):
			return utils.NewResponse(utils.CodeNotFound, "price list not found", nil)
		case errors.Is(err, repository.ErrPriceListInactive):
			return utils.NewResponse(utils.CodeBadReq, "price list is inactive", nil)
		default:
			return utils.NewResponse(utils.CodeError, err.Error(), nil)
		}
	}
	return utils.NewResponse(utils.CodeOK, "store default price list saved", res)
}
