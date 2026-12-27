package usecase

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// =====================================================
// Generic work order lifecycle: tenant-configurable
// stages, orders linked to sales orders, stage history,
// optional subcontract Service PO batching and mixed
// order hold/release via organization policy.
// =====================================================

const (
	notifEventWorkOrderStageChanged = "work_order.stage_changed"
	notifEventSalesOrderHold        = "sales_order.hold"
	policyHoldMixedOrder            = "hold_mixed_order_until_production_complete"
)

var validWorkOrderStatuses = map[string]bool{
	"draft":       true,
	"open":        true,
	"in_progress": true,
	"completed":   true,
	"cancelled":   true,
	"on_hold":     true,
}

type WorkOrderUseCase struct {
	repo *repository.Queries
}

func NewWorkOrderUseCase(repo *repository.Queries) *WorkOrderUseCase {
	return &WorkOrderUseCase{repo: repo}
}

func (uc *WorkOrderUseCase) WithRepository(repo *repository.Queries) *WorkOrderUseCase {
	cp := *uc
	cp.repo = repo
	return &cp
}

func (uc *WorkOrderUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

func woNumeric(v float64, scale int) pgtype.Numeric {
	var n pgtype.Numeric
	_ = n.Scan(fmt.Sprintf("%.*f", scale, v))
	return n
}

func pgUUIDOrNull(id *uuid.UUID) pgtype.UUID {
	if id == nil || *id == uuid.Nil {
		return pgtype.UUID{}
	}
	return pgtype.UUID{Bytes: *id, Valid: true}
}

func nullText(s string) pgtype.Text {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return pgtype.Text{}
	}
	return pgtype.Text{String: trimmed, Valid: true}
}

func nullInt4(p *int32) pgtype.Int4 {
	if p == nil || *p <= 0 {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *p, Valid: true}
}

func nullDateString(raw *string) pgtype.Date {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return pgtype.Date{}
	}
	t, err := time.Parse("2006-01-02", strings.TrimSpace(*raw))
	if err != nil {
		return pgtype.Date{}
	}
	return pgtype.Date{Time: t, Valid: true}
}

func optionalInt4(p *int32) pgtype.Int4 {
	if p == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *p, Valid: true}
}

// GenerateWorkOrderNumber returns a collision-resistant generic work order
// number in the format WO-YYYYMMDD-XXXXXX.
func GenerateWorkOrderNumber() string {
	var rnd [3]byte
	if _, err := rand.Read(rnd[:]); err != nil {
		ns := uint64(time.Now().UnixNano())
		rnd[0] = byte(ns >> 24)
		rnd[1] = byte(ns >> 16)
		rnd[2] = byte(ns >> 8)
	}
	return fmt.Sprintf("WO-%s-%s", time.Now().UTC().Format("20060102"), strings.ToUpper(hex.EncodeToString(rnd[:])))
}

// -----------------------------------------------------
// Work order stages
// -----------------------------------------------------

type CreateWorkOrderStageInput struct {
	OrganizationID        int32           `json:"organization_id"`
	Code                  string          `json:"code"`
	Name                  string          `json:"name"`
	Description           string          `json:"description"`
	SortOrder             int32           `json:"sort_order"`
	IsInitial             bool            `json:"is_initial"`
	IsTerminal            bool            `json:"is_terminal"`
	AllowedNext           []string        `json:"allowed_next"`
	DefaultNotifyCustomer bool            `json:"default_notify_customer"`
	Metadata              json.RawMessage `json:"metadata"`
}

type UpdateWorkOrderStageInput struct {
	Name                  *string         `json:"name,omitempty"`
	Description           *string         `json:"description,omitempty"`
	SortOrder             *int32          `json:"sort_order,omitempty"`
	IsInitial             *bool           `json:"is_initial,omitempty"`
	IsTerminal            *bool           `json:"is_terminal,omitempty"`
	AllowedNext           *[]string       `json:"allowed_next,omitempty"`
	DefaultNotifyCustomer *bool           `json:"default_notify_customer,omitempty"`
	IsActive              *bool           `json:"is_active,omitempty"`
	Metadata              json.RawMessage `json:"metadata,omitempty"`
}

func marshalStringArray(items []string) json.RawMessage {
	if items == nil {
		items = []string{}
	}
	b, _ := json.Marshal(items)
	return b
}

func (uc *WorkOrderUseCase) CreateWorkOrderStage(ctx context.Context, input CreateWorkOrderStageInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	code := strings.TrimSpace(input.Code)
	name := strings.TrimSpace(input.Name)
	if code == "" || name == "" {
		return utils.NewResponse(utils.CodeBadReq, "code and name are required", nil)
	}
	if input.IsInitial && input.IsTerminal {
		return utils.NewResponse(utils.CodeBadReq, "a stage cannot be both initial and terminal", nil)
	}
	if input.IsInitial {
		if err := uc.clearInitialStages(ctx, input.OrganizationID, uuid.Nil); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to reset initial stage: %v", err), nil)
		}
	}
	row, err := uc.repo.CreateWorkOrderStage(ctx, repository.CreateWorkOrderStageParams{
		OrganizationID:        input.OrganizationID,
		Code:                  code,
		Name:                  name,
		Description:           nullText(input.Description),
		SortOrder:             input.SortOrder,
		IsInitial:             input.IsInitial,
		IsTerminal:            input.IsTerminal,
		AllowedNext:           marshalStringArray(input.AllowedNext),
		DefaultNotifyCustomer: input.DefaultNotifyCustomer,
		Metadata:              rawJSONOrEmpty(input.Metadata),
	})
	if err != nil {
		if isUniqueViolation(err) {
			return utils.NewResponse(utils.CodeConflict, fmt.Sprintf("work order stage code %q already exists", code), nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create work order stage: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "work order stage created", row)
}

func (uc *WorkOrderUseCase) clearInitialStages(ctx context.Context, orgID int32, keepID uuid.UUID) error {
	stages, err := uc.repo.ListWorkOrderStagesByOrg(ctx, orgID)
	if err != nil {
		return err
	}
	for _, st := range stages {
		if !st.IsInitial || st.ID == keepID {
			continue
		}
		allowed := []string{}
		if len(bytes.TrimSpace(st.AllowedNext)) > 0 {
			_ = json.Unmarshal(st.AllowedNext, &allowed)
		}
		if _, err := uc.repo.UpdateWorkOrderStage(ctx, repository.UpdateWorkOrderStageParams{
			ID:                    st.ID,
			OrganizationID:        orgID,
			Name:                  st.Name,
			Description:           st.Description,
			SortOrder:             st.SortOrder,
			IsInitial:             false,
			IsTerminal:            st.IsTerminal,
			AllowedNext:           marshalStringArray(allowed),
			DefaultNotifyCustomer: st.DefaultNotifyCustomer,
			IsActive:              st.IsActive,
			Metadata:              st.Metadata,
		}); err != nil {
			return err
		}
	}
	return nil
}

func (uc *WorkOrderUseCase) ListWorkOrderStages(ctx context.Context, orgID int32, activeOnly bool) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	var (
		rows []repository.WorkOrderStage
		err  error
	)
	if activeOnly {
		rows, err = uc.repo.ListActiveWorkOrderStagesByOrg(ctx, orgID)
	} else {
		rows, err = uc.repo.ListWorkOrderStagesByOrg(ctx, orgID)
	}
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list work order stages: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "work order stages listed", rows)
}

func (uc *WorkOrderUseCase) UpdateWorkOrderStage(ctx context.Context, orgID int32, id uuid.UUID, input UpdateWorkOrderStageInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetWorkOrderStageByID(ctx, repository.GetWorkOrderStageByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "work order stage not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order stage: %v", err), nil)
	}
	name := existing.Name
	if input.Name != nil && strings.TrimSpace(*input.Name) != "" {
		name = strings.TrimSpace(*input.Name)
	}
	description := existing.Description
	if input.Description != nil {
		description = nullText(*input.Description)
	}
	sortOrder := existing.SortOrder
	if input.SortOrder != nil {
		sortOrder = *input.SortOrder
	}
	isInitial := existing.IsInitial
	if input.IsInitial != nil {
		isInitial = *input.IsInitial
	}
	isTerminal := existing.IsTerminal
	if input.IsTerminal != nil {
		isTerminal = *input.IsTerminal
	}
	if isInitial && isTerminal {
		return utils.NewResponse(utils.CodeBadReq, "a stage cannot be both initial and terminal", nil)
	}
	if isInitial && !existing.IsInitial {
		if err := uc.clearInitialStages(ctx, orgID, id); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to reset initial stage: %v", err), nil)
		}
	}
	allowedNext := existing.AllowedNext
	if input.AllowedNext != nil {
		allowedNext = marshalStringArray(*input.AllowedNext)
	}
	notify := existing.DefaultNotifyCustomer
	if input.DefaultNotifyCustomer != nil {
		notify = *input.DefaultNotifyCustomer
	}
	isActive := existing.IsActive
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	metadata := existing.Metadata
	if len(bytes.TrimSpace(input.Metadata)) > 0 {
		metadata = rawJSONOrEmpty(input.Metadata)
	}
	updated, err := uc.repo.UpdateWorkOrderStage(ctx, repository.UpdateWorkOrderStageParams{
		ID:                    id,
		OrganizationID:        orgID,
		Name:                  name,
		Description:           description,
		SortOrder:             sortOrder,
		IsInitial:             isInitial,
		IsTerminal:            isTerminal,
		AllowedNext:           allowedNext,
		DefaultNotifyCustomer: notify,
		IsActive:              isActive,
		Metadata:              metadata,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to update work order stage: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "work order stage updated", updated)
}

func (uc *WorkOrderUseCase) DeleteWorkOrderStage(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if _, err := uc.repo.GetWorkOrderStageByID(ctx, repository.GetWorkOrderStageByIDParams{ID: id, OrganizationID: orgID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "work order stage not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order stage: %v", err), nil)
	}
	if err := uc.repo.DeleteWorkOrderStage(ctx, repository.DeleteWorkOrderStageParams{ID: id, OrganizationID: orgID}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to delete work order stage: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "work order stage deleted", nil)
}

// -----------------------------------------------------
// Work orders
// -----------------------------------------------------

type CreateWorkOrderInput struct {
	OrganizationID        int32           `json:"organization_id"`
	StoreID               *int32          `json:"store_id,omitempty"`
	SalesOrderID          *uuid.UUID      `json:"sales_order_id,omitempty"`
	SalesOrderLineID      *uuid.UUID      `json:"sales_order_line_id,omitempty"`
	CustomerID            *uuid.UUID      `json:"customer_id,omitempty"`
	ProductID             int32           `json:"product_id"`
	ProductVariantID      *int32          `json:"product_variant_id,omitempty"`
	BomTemplateID         *uuid.UUID      `json:"bom_template_id,omitempty"`
	SpecTemplateID        *uuid.UUID      `json:"spec_template_id,omitempty"`
	CustomerSpecProfileID *uuid.UUID      `json:"customer_spec_profile_id,omitempty"`
	StageID               *uuid.UUID      `json:"stage_id,omitempty"`
	StageCode             string          `json:"stage_code"`
	Quantity              float64         `json:"quantity"`
	UomID                 *int32          `json:"uom_id,omitempty"`
	SpecSnapshot          json.RawMessage `json:"spec_snapshot,omitempty"`
	PriceAdjustment       *float64        `json:"price_adjustment,omitempty"`
	LeadTimeDays          *int32          `json:"lead_time_days,omitempty"`
	DueDate               *string         `json:"due_date,omitempty"`
	Notes                 string          `json:"notes,omitempty"`
	Metadata              json.RawMessage `json:"metadata,omitempty"`
	CreatedBy             *int32          `json:"created_by,omitempty"`
}

func (uc *WorkOrderUseCase) resolveInitialStage(ctx context.Context, orgID int32, stageID *uuid.UUID, stageCode string) (*repository.WorkOrderStage, *repository.Response) {
	if stageID != nil && *stageID != uuid.Nil {
		st, err := uc.repo.GetWorkOrderStageByID(ctx, repository.GetWorkOrderStageByIDParams{ID: *stageID, OrganizationID: orgID})
		if err != nil {
			return nil, utils.NewResponse(utils.CodeBadReq, "work order stage not found", nil)
		}
		if !st.IsActive {
			return nil, utils.NewResponse(utils.CodeBadReq, "work order stage is inactive", nil)
		}
		return &st, nil
	}
	if trimmed := strings.TrimSpace(stageCode); trimmed != "" {
		st, err := uc.repo.GetWorkOrderStageByCode(ctx, repository.GetWorkOrderStageByCodeParams{OrganizationID: orgID, Code: trimmed})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) && trimmed == "queued" {
				return nil, nil
			}
			return nil, utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("unknown work order stage %q", trimmed), nil)
		}
		if !st.IsActive {
			return nil, utils.NewResponse(utils.CodeBadReq, "work order stage is inactive", nil)
		}
		return &st, nil
	}
	st, err := uc.repo.GetInitialWorkOrderStage(ctx, orgID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to resolve initial work order stage: %v", err), nil)
	}
	return &st, nil
}

func (uc *WorkOrderUseCase) CreateWorkOrder(ctx context.Context, input CreateWorkOrderInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 || input.ProductID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and product_id are required", nil)
	}
	if input.Quantity <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "quantity must be greater than 0", nil)
	}
	product, err := uc.repo.GetProduct(ctx, input.ProductID)
	if err != nil || product.OrganizationID != input.OrganizationID {
		return utils.NewResponse(utils.CodeBadReq, "product not found in organization", nil)
	}
	if input.ProductVariantID != nil && *input.ProductVariantID > 0 {
		variant, vErr := uc.repo.GetProductVariant(ctx, *input.ProductVariantID)
		if vErr != nil || variant.ProductID != input.ProductID {
			return utils.NewResponse(utils.CodeBadReq, "product_variant_id does not belong to product", nil)
		}
	}
	if input.BomTemplateID != nil && *input.BomTemplateID != uuid.Nil {
		if _, err := uc.repo.GetBOMTemplateByID(ctx, repository.GetBOMTemplateByIDParams{ID: *input.BomTemplateID, OrganizationID: input.OrganizationID}); err != nil {
			return utils.NewResponse(utils.CodeBadReq, "BOM template not found in organization", nil)
		}
	}
	if input.SpecTemplateID != nil && *input.SpecTemplateID != uuid.Nil {
		if _, err := uc.repo.GetSpecTemplateByID(ctx, repository.GetSpecTemplateByIDParams{ID: *input.SpecTemplateID, OrganizationID: input.OrganizationID}); err != nil {
			return utils.NewResponse(utils.CodeBadReq, "spec template not found in organization", nil)
		}
	}
	if input.SalesOrderID != nil && *input.SalesOrderID != uuid.Nil {
		order, oErr := uc.repo.GetSalesOrderV2(ctx, *input.SalesOrderID)
		if oErr != nil || order.OrganizationID != input.OrganizationID {
			return utils.NewResponse(utils.CodeBadReq, "sales order not found in organization", nil)
		}
	}

	stage, resp := uc.resolveInitialStage(ctx, input.OrganizationID, input.StageID, input.StageCode)
	if resp != nil {
		return resp
	}
	stageCode := "queued"
	var stageID pgtype.UUID
	if stage != nil {
		stageCode = stage.Code
		stageID = pgtype.UUID{Bytes: stage.ID, Valid: true}
	}

	priceAdj := 0.0
	if input.PriceAdjustment != nil {
		priceAdj = *input.PriceAdjustment
	}
	specSnapshot := rawJSONOrEmpty(input.SpecSnapshot)
	metadata := rawJSONOrEmpty(input.Metadata)

	row, err := uc.repo.CreateWorkOrder(ctx, repository.CreateWorkOrderParams{
		OrganizationID:        input.OrganizationID,
		StoreID:               nullInt4(input.StoreID),
		WorkOrderNumber:       GenerateWorkOrderNumber(),
		SalesOrderID:          pgUUIDOrNull(input.SalesOrderID),
		SalesOrderLineID:      pgUUIDOrNull(input.SalesOrderLineID),
		CustomerID:            pgUUIDOrNull(input.CustomerID),
		ProductID:             input.ProductID,
		ProductVariantID:      nullInt4(input.ProductVariantID),
		BomTemplateID:         pgUUIDOrNull(input.BomTemplateID),
		SpecTemplateID:        pgUUIDOrNull(input.SpecTemplateID),
		CustomerSpecProfileID: pgUUIDOrNull(input.CustomerSpecProfileID),
		StageID:               stageID,
		StageCode:             stageCode,
		Status:                "open",
		Quantity:              woNumeric(input.Quantity, 3),
		UomID:                 nullInt4(input.UomID),
		SpecSnapshot:          specSnapshot,
		PriceAdjustment:       woNumeric(priceAdj, 2),
		LeadTimeDays:          optionalInt4(input.LeadTimeDays),
		DueDate:               nullDateString(input.DueDate),
		Notes:                 nullText(input.Notes),
		Metadata:              metadata,
		CreatedBy:             optionalInt4(input.CreatedBy),
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create work order: %v", err), nil)
	}
	_, _ = uc.repo.CreateWorkOrderStageHistory(ctx, repository.CreateWorkOrderStageHistoryParams{
		OrganizationID: input.OrganizationID,
		WorkOrderID:    row.ID,
		ToStageID:      stageID,
		ToStageCode:    stageCode,
		ToStatus:       "open",
		ChangedBy:      optionalInt4(input.CreatedBy),
		Metadata:       json.RawMessage(`{"event":"created"}`),
	})
	return uc.GetWorkOrder(ctx, input.OrganizationID, row.ID)
}

func (uc *WorkOrderUseCase) GetWorkOrder(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || id == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and id are required", nil)
	}
	row, err := uc.repo.GetWorkOrderWithDetails(ctx, repository.GetWorkOrderWithDetailsParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "work order not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order: %v", err), nil)
	}
	history, err := uc.repo.ListWorkOrderStageHistory(ctx, repository.ListWorkOrderStageHistoryParams{
		OrganizationID: orgID,
		WorkOrderID:    id,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order stage history: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "work order fetched", map[string]interface{}{
		"work_order":    row,
		"stage_history": history,
	})
}

type ListWorkOrdersFilter struct {
	OrganizationID int32
	Status         *string
	StageCode      *string
	StoreID        *int32
	SalesOrderID   *uuid.UUID
	PartnerID      *int32
	Page           int32
	Limit          int32
}

func (uc *WorkOrderUseCase) ListWorkOrders(ctx context.Context, filter ListWorkOrdersFilter) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if filter.OrganizationID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil)
	}
	page := filter.Page
	if page <= 0 {
		page = 1
	}
	limit := filter.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}
	var status pgtype.Text
	if filter.Status != nil && strings.TrimSpace(*filter.Status) != "" {
		status = pgtype.Text{String: strings.TrimSpace(*filter.Status), Valid: true}
	}
	var stageCode pgtype.Text
	if filter.StageCode != nil && strings.TrimSpace(*filter.StageCode) != "" {
		stageCode = pgtype.Text{String: strings.TrimSpace(*filter.StageCode), Valid: true}
	}
	rows, err := uc.repo.ListWorkOrdersByOrg(ctx, repository.ListWorkOrdersByOrgParams{
		OrganizationID: filter.OrganizationID,
		Status:         status,
		StageCode:      stageCode,
		StoreID:        optionalInt4(filter.StoreID),
		SalesOrderID:   pgUUIDOrNull(filter.SalesOrderID),
		PartnerID:      optionalInt4(filter.PartnerID),
		Offset:         (page - 1) * limit,
		Limit:          limit,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list work orders: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "work orders listed", map[string]interface{}{
		"work_orders": rows,
		"page":        page,
		"limit":       limit,
		"total":       len(rows),
	})
}

type UpdateWorkOrderInput struct {
	Quantity        *float64        `json:"quantity,omitempty"`
	UomID           *int32          `json:"uom_id,omitempty"`
	BomTemplateID   *uuid.UUID      `json:"bom_template_id,omitempty"`
	DueDate         *string         `json:"due_date,omitempty"`
	LeadTimeDays    *int32          `json:"lead_time_days,omitempty"`
	PriceAdjustment *float64        `json:"price_adjustment,omitempty"`
	Notes           *string         `json:"notes,omitempty"`
	Metadata        json.RawMessage `json:"metadata,omitempty"`
}

func (uc *WorkOrderUseCase) UpdateWorkOrder(ctx context.Context, orgID int32, id uuid.UUID, input UpdateWorkOrderInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetWorkOrderByID(ctx, repository.GetWorkOrderByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "work order not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order: %v", err), nil)
	}
	if existing.Status == "completed" || existing.Status == "cancelled" {
		return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("cannot update work order in status '%s'", existing.Status), nil)
	}
	quantity := specNumericFloat(existing.Quantity)
	if input.Quantity != nil {
		quantity = *input.Quantity
	}
	if quantity <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "quantity must be greater than 0", nil)
	}
	uomID := existing.UomID
	if input.UomID != nil {
		uomID = nullInt4(input.UomID)
	}
	bomTemplateID := existing.BomTemplateID
	if input.BomTemplateID != nil {
		if *input.BomTemplateID == uuid.Nil {
			bomTemplateID = pgtype.UUID{}
		} else {
			if _, bErr := uc.repo.GetBOMTemplateByID(ctx, repository.GetBOMTemplateByIDParams{ID: *input.BomTemplateID, OrganizationID: orgID}); bErr != nil {
				return utils.NewResponse(utils.CodeBadReq, "BOM template not found in organization", nil)
			}
			bomTemplateID = pgtype.UUID{Bytes: *input.BomTemplateID, Valid: true}
		}
	}
	dueDate := existing.DueDate
	if input.DueDate != nil {
		dueDate = nullDateString(input.DueDate)
	}
	leadTime := existing.LeadTimeDays
	if input.LeadTimeDays != nil {
		leadTime = optionalInt4(input.LeadTimeDays)
	}
	priceAdj := specNumericFloat(existing.PriceAdjustment)
	if input.PriceAdjustment != nil {
		priceAdj = *input.PriceAdjustment
	}
	notes := existing.Notes
	if input.Notes != nil {
		notes = nullText(*input.Notes)
	}
	metadata := existing.Metadata
	if len(bytes.TrimSpace(input.Metadata)) > 0 {
		metadata = rawJSONOrEmpty(input.Metadata)
	}
	updated, err := uc.repo.UpdateWorkOrder(ctx, repository.UpdateWorkOrderParams{
		ID:              id,
		OrganizationID:  orgID,
		Quantity:        woNumeric(quantity, 3),
		UomID:           uomID,
		BomTemplateID:   bomTemplateID,
		DueDate:         dueDate,
		LeadTimeDays:    leadTime,
		PriceAdjustment: woNumeric(priceAdj, 2),
		Notes:           notes,
		Metadata:        metadata,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to update work order: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "work order updated", updated)
}

func (uc *WorkOrderUseCase) DeleteWorkOrder(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetWorkOrderByID(ctx, repository.GetWorkOrderByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "work order not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order: %v", err), nil)
	}
	if existing.Status == "completed" || existing.Status == "in_progress" {
		return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("cannot delete work order in status '%s'", existing.Status), nil)
	}
	if err := uc.repo.DeleteWorkOrder(ctx, repository.DeleteWorkOrderParams{ID: id, OrganizationID: orgID}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to delete work order: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "work order deleted", nil)
}

type TransitionWorkOrderInput struct {
	ToStageID      *uuid.UUID      `json:"to_stage_id,omitempty"`
	ToStageCode    string          `json:"to_stage_code"`
	Status         string          `json:"status,omitempty"`
	Notes          string          `json:"notes,omitempty"`
	NotifyCustomer *bool           `json:"notify_customer,omitempty"`
	ChangedBy      *int32          `json:"changed_by,omitempty"`
	Metadata       json.RawMessage `json:"metadata,omitempty"`
}

func parseAllowedNext(raw json.RawMessage) []string {
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil
	}
	var list []string
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil
	}
	return list
}

func (uc *WorkOrderUseCase) TransitionStage(ctx context.Context, orgID int32, id uuid.UUID, input TransitionWorkOrderInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	current, err := uc.repo.GetWorkOrderByID(ctx, repository.GetWorkOrderByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "work order not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order: %v", err), nil)
	}
	if current.Status == "completed" || current.Status == "cancelled" {
		return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("work order is already %s", current.Status), nil)
	}

	var currentStage *repository.WorkOrderStage
	if current.StageID.Valid {
		if st, sErr := uc.repo.GetWorkOrderStageByID(ctx, repository.GetWorkOrderStageByIDParams{ID: current.StageID.Bytes, OrganizationID: orgID}); sErr == nil {
			currentStage = &st
			if st.IsTerminal {
				return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("work order stage %q is terminal", st.Code), nil)
			}
		}
	}

	var target *repository.WorkOrderStage
	if input.ToStageID != nil && *input.ToStageID != uuid.Nil {
		st, sErr := uc.repo.GetWorkOrderStageByID(ctx, repository.GetWorkOrderStageByIDParams{ID: *input.ToStageID, OrganizationID: orgID})
		if sErr != nil {
			return utils.NewResponse(utils.CodeBadReq, "target work order stage not found", nil)
		}
		target = &st
	} else {
		code := strings.TrimSpace(input.ToStageCode)
		if code == "" {
			return utils.NewResponse(utils.CodeBadReq, "to_stage_code or to_stage_id is required", nil)
		}
		st, sErr := uc.repo.GetWorkOrderStageByCode(ctx, repository.GetWorkOrderStageByCodeParams{OrganizationID: orgID, Code: code})
		if sErr != nil {
			return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("unknown work order stage %q", code), nil)
		}
		target = &st
	}
	if !target.IsActive {
		return utils.NewResponse(utils.CodeBadReq, "target work order stage is inactive", nil)
	}
	if target.Code == current.StageCode && current.Status != "open" {
		return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("work order is already at stage %q", target.Code), nil)
	}
	if currentStage != nil {
		allowed := parseAllowedNext(currentStage.AllowedNext)
		if len(allowed) > 0 {
			ok := false
			for _, code := range allowed {
				if code == target.Code {
					ok = true
					break
				}
			}
			if !ok {
				return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("stage %q is not an allowed next stage from %q", target.Code, currentStage.Code), nil)
			}
		}
	}

	nextStatus := current.Status
	if trimmed := strings.TrimSpace(input.Status); trimmed != "" {
		if !validWorkOrderStatuses[trimmed] {
			return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("invalid work order status %q", trimmed), nil)
		}
		nextStatus = trimmed
	} else if target.IsTerminal {
		nextStatus = "completed"
	} else if (current.Status == "draft" || current.Status == "open") && target.Code != current.StageCode {
		nextStatus = "in_progress"
	}

	targetStageID := pgtype.UUID{Bytes: target.ID, Valid: true}
	updated, err := uc.repo.TransitionWorkOrderStage(ctx, repository.TransitionWorkOrderStageParams{
		ID:             id,
		OrganizationID: orgID,
		StageID:        targetStageID,
		StageCode:      target.Code,
		Status:         nextStatus,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to transition work order stage: %v", err), nil)
	}
	if nextStatus == "completed" {
		_ = uc.applyWorkOrderCompletion(ctx, orgID, updated, input.ChangedBy)
	}
	if nextStatus == "cancelled" {
		_ = uc.applyWorkOrderCancellation(ctx, orgID, updated)
	}

	notify := target.DefaultNotifyCustomer
	if input.NotifyCustomer != nil {
		notify = *input.NotifyCustomer
	}
	fromStageID := pgtype.UUID{}
	if current.StageID.Valid {
		fromStageID = current.StageID
	}
	historyMetadata := rawJSONOrEmpty(input.Metadata)
	if _, err := uc.repo.CreateWorkOrderStageHistory(ctx, repository.CreateWorkOrderStageHistoryParams{
		OrganizationID: orgID,
		WorkOrderID:    id,
		FromStageID:    fromStageID,
		ToStageID:      targetStageID,
		FromStageCode:  pgtype.Text{String: current.StageCode, Valid: current.StageCode != ""},
		ToStageCode:    target.Code,
		FromStatus:     pgtype.Text{String: current.Status, Valid: current.Status != ""},
		ToStatus:       nextStatus,
		Notes:          nullText(input.Notes),
		NotifyCustomer: notify,
		ChangedBy:      optionalInt4(input.ChangedBy),
		Metadata:       historyMetadata,
	}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to record work order stage history: %v", err), nil)
	}

	enqueueWorkOrderEvent(ctx, uc.repo, orgID, notifEventWorkOrderStageChanged, "production",
		"Work order stage or status changed", "work_order", id.String(), map[string]any{
			"work_order_id":     id.String(),
			"work_order_number": updated.WorkOrderNumber,
			"from_stage_code":   current.StageCode,
			"to_stage_code":     target.Code,
			"from_status":       current.Status,
			"to_status":         nextStatus,
			"notify_customer":   notify,
			"notes":             input.Notes,
		})

	releaseStatus := ""
	if current.SalesOrderID.Valid {
		if st, rErr := EvaluateSalesOrderRelease(ctx, uc.repo, orgID, current.SalesOrderID.Bytes); rErr == nil {
			releaseStatus = st
		} else {
			releaseStatus = "error: " + rErr.Error()
		}
	}

	history, _ := uc.repo.ListWorkOrderStageHistory(ctx, repository.ListWorkOrderStageHistoryParams{
		OrganizationID: orgID,
		WorkOrderID:    id,
	})
	data := map[string]interface{}{
		"work_order":         updated,
		"stage_history":      history,
		"sales_order_status": releaseStatus,
	}
	return utils.NewResponse(utils.CodeOK, "work order stage transitioned", data)
}

func (uc *WorkOrderUseCase) ListWorkOrdersBySalesOrder(ctx context.Context, orgID int32, salesOrderID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	rows, err := uc.repo.ListWorkOrdersBySalesOrder(ctx, repository.ListWorkOrdersBySalesOrderParams{
		OrganizationID: orgID,
		SalesOrderID:   pgUUIDOrNull(&salesOrderID),
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list sales order work orders: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "sales order work orders listed", rows)
}

// -----------------------------------------------------
// Work order events & policy helpers
// -----------------------------------------------------

func enqueueWorkOrderEvent(ctx context.Context, repo *repository.Queries, orgID int32, eventTypeID, category, description, entityType, entityID string, payload any) {
	if repo == nil || orgID <= 0 || eventTypeID == "" {
		return
	}
	if err := repo.EnsureNotificationEventType(ctx, repository.EnsureNotificationEventTypeParams{
		ID:          eventTypeID,
		Category:    category,
		Description: pgtype.Text{String: description, Valid: true},
	}); err != nil {
		return
	}
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		payloadBytes = []byte(`{}`)
	}
	_, _ = repo.EnqueueNotificationEvent(ctx, repository.EnqueueNotificationEventParams{
		OrganizationID: orgID,
		EventTypeID:    eventTypeID,
		EntityType:     entityType,
		EntityID:       entityID,
		IdempotencyKey: fmt.Sprintf("%s:%s:%s:%d", eventTypeID, entityType, entityID, time.Now().UnixNano()),
		Payload:        payloadBytes,
	})
}

// ResolveOrgPolicyBool returns the effective boolean organization policy value
// for policyKey, falling back to fallback when absent or unparseable.
func ResolveOrgPolicyBool(ctx context.Context, repo *repository.Queries, orgID int32, policyKey string, fallback bool) bool {
	if repo == nil || orgID <= 0 || policyKey == "" {
		return fallback
	}
	rows, err := repo.ListOrgPoliciesWithDefinitions(ctx, orgID)
	if err != nil {
		return fallback
	}
	for _, r := range rows {
		if r.PolicyKey != policyKey {
			continue
		}
		var b bool
		if err := json.Unmarshal(r.EffectiveValue, &b); err == nil {
			return b
		}
		var s string
		if err := json.Unmarshal(r.EffectiveValue, &s); err == nil {
			if parsed, pErr := strconv.ParseBool(strings.TrimSpace(s)); pErr == nil {
				return parsed
			}
		}
		return fallback
	}
	return fallback
}

// DecideSalesOrderRelease is the pure release/hold decision helper.
// When holdPolicy is enabled and production work orders are still open, the
// order is placed on_hold. When all work orders complete, an on_hold order is
// released back to confirmed.
func DecideSalesOrderRelease(openWorkOrders int, holdPolicy bool, currentStatus string) (string, bool) {
	current := strings.TrimSpace(currentStatus)
	if holdPolicy && openWorkOrders > 0 {
		if current == string(repository.OrderStatusV2OnHold) {
			return current, false
		}
		return string(repository.OrderStatusV2OnHold), true
	}
	if openWorkOrders == 0 && current == string(repository.OrderStatusV2OnHold) {
		return string(repository.OrderStatusV2Confirmed), true
	}
	return current, false
}

// EvaluateSalesOrderRelease applies the mixed-order hold/release policy to a
// sales order based on its open production work orders.
func EvaluateSalesOrderRelease(ctx context.Context, repo *repository.Queries, orgID int32, salesOrderID uuid.UUID) (string, error) {
	if repo == nil || orgID <= 0 || salesOrderID == uuid.Nil {
		return "", nil
	}
	order, err := repo.GetSalesOrderV2(ctx, salesOrderID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", nil
		}
		return "", fmt.Errorf("load sales order: %w", err)
	}
	if order.OrganizationID != orgID {
		return "", fmt.Errorf("sales order does not belong to organization")
	}
	holdPolicy := ResolveOrgPolicyBool(ctx, repo, orgID, policyHoldMixedOrder, false)
	openRows, err := repo.ListOpenWorkOrdersBySalesOrder(ctx, repository.ListOpenWorkOrdersBySalesOrderParams{
		OrganizationID: orgID,
		SalesOrderID:   pgUUIDOrNull(&salesOrderID),
	})
	if err != nil {
		return "", fmt.Errorf("list open work orders: %w", err)
	}
	currentStatus := string(order.OrderStatus)
	nextStatus, changed := DecideSalesOrderRelease(len(openRows), holdPolicy, currentStatus)
	if !changed {
		return currentStatus, nil
	}
	if _, err := repo.UpdateOrderStatus(ctx, repository.UpdateOrderStatusParams{
		ID:          order.ID,
		OrderStatus: repository.OrderStatusV2(nextStatus),
	}); err != nil {
		return "", fmt.Errorf("update sales order status: %w", err)
	}
	var fromStatus repository.NullOrderStatusV2
	if currentStatus != "" {
		fromStatus = repository.NullOrderStatusV2{OrderStatusV2: repository.OrderStatusV2(currentStatus), Valid: true}
	}
	reason := "production_work_order_governance"
	if nextStatus == string(repository.OrderStatusV2Confirmed) {
		reason = "production_complete_release"
	}
	_, _ = repo.CreateOrderStatusHistory(ctx, repository.CreateOrderStatusHistoryParams{
		SalesOrderID:   order.ID,
		OrganizationID: orgID,
		FromStatus:     fromStatus,
		ToStatus:       repository.OrderStatusV2(nextStatus),
		Reason:         pgtype.Text{String: reason, Valid: true},
		Notes:          pgtype.Text{String: `{"source":"work_order_policy"}`, Valid: true},
	})
	enqueueWorkOrderEvent(ctx, repo, orgID, notifEventSalesOrderHold, "sales",
		"Sales order production hold or release applied", "sales_order", order.ID.String(), map[string]any{
			"sales_order_id":   order.ID.String(),
			"order_number":     order.OrderNumber,
			"from_status":      currentStatus,
			"to_status":        nextStatus,
			"open_work_orders": len(openRows),
			"hold_policy":      holdPolicy,
		})
	return nextStatus, nil
}

// -----------------------------------------------------
// Sales order -> work order hook
// -----------------------------------------------------

func specSnapshotFromLine(raw json.RawMessage, res *SpecResolution) json.RawMessage {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) > 0 && !bytes.Equal(trimmed, []byte("null")) && !bytes.Equal(trimmed, []byte("{}")) && json.Valid(trimmed) {
		return trimmed
	}
	if res == nil {
		return json.RawMessage(`{}`)
	}
	b, _ := json.Marshal(map[string]any{
		"template_code": res.TemplateCode,
		"values":        res.Values,
	})
	return b
}

// CreateFromSalesOrder creates production work orders for every sales order
// line whose product has an active spec link (customized or catalog products).
// It is safe to call inside an existing transaction: pass the tx-bound repo.
func CreateFromSalesOrder(
	ctx context.Context,
	repo *repository.Queries,
	orgID int32,
	storeID pgtype.Int4,
	salesOrderID uuid.UUID,
	createdBy pgtype.Int4,
) ([]repository.WorkOrder, error) {
	if repo == nil || orgID <= 0 || salesOrderID == uuid.Nil {
		return nil, fmt.Errorf("repository, organization_id and sales_order_id are required")
	}
	order, err := repo.GetSalesOrderV2(ctx, salesOrderID)
	if err != nil {
		return nil, fmt.Errorf("load sales order: %w", err)
	}
	if order.OrganizationID != orgID {
		return nil, fmt.Errorf("sales order does not belong to organization")
	}
	lines, err := repo.ListSalesOrderLinesV2(ctx, salesOrderID)
	if err != nil {
		return nil, fmt.Errorf("list sales order lines: %w", err)
	}

	var created []repository.WorkOrder
	for _, line := range lines {
		var variantPtr *int32
		if line.ProductVariantID.Valid {
			v := line.ProductVariantID.Int32
			variantPtr = &v
		}
		res, rErr := ResolveProductSpec(ctx, repo, orgID, line.ProductID, variantPtr, nil, line.CustomizationDetails)
		if rErr != nil {
			return created, fmt.Errorf("sales order line %d: %w", line.LineNumber, rErr)
		}
		if res == nil {
			continue
		}

		var bomID pgtype.UUID
		if bom, bErr := repo.GetDefaultBOMByProduct(ctx, repository.GetDefaultBOMByProductParams{
			OrganizationID:   orgID,
			ProductID:        line.ProductID,
			ProductVariantID: nullInt4(variantPtr),
		}); bErr == nil {
			bomID = pgtype.UUID{Bytes: bom.ID, Valid: true}
		}

		stageCode := "queued"
		var stageID pgtype.UUID
		if stage, sErr := repo.GetInitialWorkOrderStage(ctx, orgID); sErr == nil {
			stageCode = stage.Code
			stageID = pgtype.UUID{Bytes: stage.ID, Valid: true}
		}

		quantity := specNumericFloat(line.QuantityOrdered)
		if quantity <= 0 {
			quantity = 1
		}
		specTemplateID := pgtype.UUID{Bytes: res.SpecTemplateID, Valid: res.SpecTemplateID != uuid.Nil}
		metadata, _ := json.Marshal(map[string]any{
			"source":             "sales_order",
			"sales_order_number": order.OrderNumber,
			"spec_template_code": res.TemplateCode,
		})
		wo, cErr := repo.CreateWorkOrder(ctx, repository.CreateWorkOrderParams{
			OrganizationID:   orgID,
			StoreID:          storeID,
			WorkOrderNumber:  GenerateWorkOrderNumber(),
			SalesOrderID:     pgUUIDOrNull(&salesOrderID),
			SalesOrderLineID: pgtype.UUID{Bytes: line.ID, Valid: true},
			CustomerID:       order.CustomerID,
			ProductID:        line.ProductID,
			ProductVariantID: line.ProductVariantID,
			BomTemplateID:    bomID,
			SpecTemplateID:   specTemplateID,
			StageID:          stageID,
			StageCode:        stageCode,
			Status:           "open",
			Quantity:         woNumeric(quantity, 3),
			UomID:            line.UomID,
			SpecSnapshot:     specSnapshotFromLine(line.CustomizationDetails, res),
			PriceAdjustment:  woNumeric(res.PriceAdjustment, 2),
			LeadTimeDays:     optionalInt4(&res.LeadTimeDays),
			DueDate:          order.ExpectedDeliveryDate,
			Metadata:         metadata,
			CreatedBy:        createdBy,
		})
		if cErr != nil {
			return created, fmt.Errorf("create work order for line %d: %w", line.LineNumber, cErr)
		}
		_, _ = repo.CreateWorkOrderStageHistory(ctx, repository.CreateWorkOrderStageHistoryParams{
			OrganizationID: orgID,
			WorkOrderID:    wo.ID,
			ToStageID:      stageID,
			ToStageCode:    stageCode,
			ToStatus:       "open",
			ChangedBy:      createdBy,
			Metadata:       json.RawMessage(`{"event":"created_from_sales_order"}`),
		})
		created = append(created, wo)
	}

	if len(created) > 0 {
		if _, rErr := EvaluateSalesOrderRelease(ctx, repo, orgID, salesOrderID); rErr != nil {
			return created, rErr
		}
	}
	return created, nil
}

// -----------------------------------------------------
// Batch subcontract Service PO creation
// -----------------------------------------------------

// ServicePOLine is a computed line for a subcontract service purchase order
// derived from a single work order's quantity and price adjustment.
type ServicePOLine struct {
	WorkOrder repository.WorkOrder
	Quantity  float64
	UnitPrice float64
	Subtotal  float64
}

// ComputeServicePOLines deterministically computes service purchase order
// lines and the batch total for the supplied work orders. Non-positive
// quantities default to 1 and negative price adjustments clamp to 0.
func ComputeServicePOLines(orders []repository.WorkOrder) ([]ServicePOLine, float64) {
	lines := make([]ServicePOLine, 0, len(orders))
	total := 0.0
	for _, wo := range orders {
		qty := specNumericFloat(wo.Quantity)
		if qty <= 0 {
			qty = 1
		}
		unitPrice := specNumericFloat(wo.PriceAdjustment)
		if unitPrice < 0 {
			unitPrice = 0
		}
		subtotal := qty * unitPrice
		total += subtotal
		lines = append(lines, ServicePOLine{
			WorkOrder: wo,
			Quantity:  qty,
			UnitPrice: unitPrice,
			Subtotal:  subtotal,
		})
	}
	return lines, total
}

type AssignPartnerAndCreateServicePOInput struct {
	OrganizationID int32       `json:"organization_id"`
	StoreID        int32       `json:"store_id"`
	PartnerID      int32       `json:"partner_id"`
	WorkOrderIDs   []uuid.UUID `json:"work_order_ids"`
	CreatedBy      *int32      `json:"created_by,omitempty"`
	PoDate         *string     `json:"po_date,omitempty"`
}

func (uc *WorkOrderUseCase) AssignPartnerAndCreateServicePO(ctx context.Context, input AssignPartnerAndCreateServicePOInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 || input.StoreID <= 0 || input.PartnerID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id, store_id and partner_id are required", nil)
	}
	if len(input.WorkOrderIDs) == 0 {
		return utils.NewResponse(utils.CodeBadReq, "at least one work_order_id is required", nil)
	}
	partner, err := uc.repo.GetBusinessPartner(ctx, input.PartnerID)
	if err != nil || partner.OrganizationID != input.OrganizationID {
		return utils.NewResponse(utils.CodeBadReq, "partner not found in organization", nil)
	}

	seen := make(map[uuid.UUID]bool, len(input.WorkOrderIDs))
	orders := make([]repository.WorkOrder, 0, len(input.WorkOrderIDs))
	for _, woID := range input.WorkOrderIDs {
		if woID == uuid.Nil || seen[woID] {
			continue
		}
		seen[woID] = true
		wo, wErr := uc.repo.GetWorkOrderByID(ctx, repository.GetWorkOrderByIDParams{ID: woID, OrganizationID: input.OrganizationID})
		if wErr != nil {
			if errors.Is(wErr, pgx.ErrNoRows) {
				return utils.NewResponse(utils.CodeNotFound, fmt.Sprintf("work order %s not found", woID.String()), nil)
			}
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load work order %s: %v", woID.String(), wErr), nil)
		}
		if wo.Status == "completed" || wo.Status == "cancelled" {
			return utils.NewResponse(utils.CodeBadReq, fmt.Sprintf("work order %s is %s and cannot be assigned", wo.WorkOrderNumber, wo.Status), nil)
		}
		if wo.ServicePoID.Valid && wo.ServicePoID.Int32 > 0 {
			return utils.NewResponse(utils.CodeConflict, fmt.Sprintf("work order %s already has a service purchase order", wo.WorkOrderNumber), nil)
		}
		orders = append(orders, wo)
	}
	if len(orders) == 0 {
		return utils.NewResponse(utils.CodeBadReq, "no valid work order ids provided", nil)
	}

	activeRepo := uc.repo
	var tx pgx.Tx
	if pool := resolvePoolFromContext(ctx, nil); pool != nil {
		started, beginErr := pool.Begin(ctx)
		if beginErr != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to begin service PO transaction: %v", beginErr), nil)
		}
		tx = started
		defer func() { _ = tx.Rollback(ctx) }()
		activeRepo = uc.repo.WithTx(tx)
	}

	lines, total := ComputeServicePOLines(orders)
	woIDs := make([]string, 0, len(orders))
	woNumbers := make([]string, 0, len(orders))
	for _, sl := range lines {
		woIDs = append(woIDs, sl.WorkOrder.ID.String())
		woNumbers = append(woNumbers, sl.WorkOrder.WorkOrderNumber)
	}

	poMeta, _ := json.Marshal(map[string]any{
		"is_service_po":          true,
		"service_work_order_ids": woIDs,
		"work_order_numbers":     woNumbers,
		"partner_id":             partner.ID,
		"partner_name":           partner.Name,
	})
	poDate := time.Now()
	if parsed := parseDateString(input.PoDate); parsed != nil {
		poDate = *parsed
	}
	po, err := activeRepo.CreatePurchaseOrder(ctx, repository.CreatePurchaseOrderParams{
		OrganizationID:       input.OrganizationID,
		PoNumber:             generatePONumber(),
		PartnerID:            input.PartnerID,
		StoreID:              input.StoreID,
		PoDate:               utils.TimeToPgDate(&poDate),
		ExpectedDeliveryDate: pgtype.Date{},
		Status:               pgtype.Text{String: "draft", Valid: true},
		Subtotal:             woNumeric(total, 2),
		DiscountAmount:       woNumeric(0, 2),
		TaxAmount:            woNumeric(0, 2),
		TotalAmount:          woNumeric(total, 2),
		PriceListID:          pgtype.Int4{},
		CreatedBy:            optionalInt4(input.CreatedBy),
		Metadata:             poMeta,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create service purchase order: %v", err), nil)
	}

	for i, sl := range lines {
		lineMeta, _ := json.Marshal(map[string]any{
			"work_order_id":     sl.WorkOrder.ID.String(),
			"work_order_number": sl.WorkOrder.WorkOrderNumber,
			"service_line":      true,
		})
		if _, err := activeRepo.CreatePurchaseOrderLine(ctx, repository.CreatePurchaseOrderLineParams{
			PurchaseOrderID:  po.ID,
			ProductID:        sl.WorkOrder.ProductID,
			ProductVariantID: sl.WorkOrder.ProductVariantID,
			Quantity:         woNumeric(sl.Quantity, 3),
			UomID:            sl.WorkOrder.UomID,
			UnitPrice:        woNumeric(sl.UnitPrice, 2),
			DiscountAmount:   woNumeric(0, 2),
			TaxAmount:        woNumeric(0, 2),
			Subtotal:         woNumeric(sl.Subtotal, 2),
			LineTotal:        woNumeric(sl.Subtotal, 2),
			ReceivedQuantity: woNumeric(0, 3),
			LineNumber:       pgtype.Int4{Int32: int32(i + 1), Valid: true},
			Metadata:         lineMeta,
		}); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create service PO line: %v", err), nil)
		}
		if _, err := activeRepo.AssignWorkOrderPartner(ctx, repository.AssignWorkOrderPartnerParams{
			ID:             sl.WorkOrder.ID,
			OrganizationID: input.OrganizationID,
			PartnerID:      pgtype.Int4{Int32: input.PartnerID, Valid: true},
			ServicePoID:    pgtype.Int4{Int32: po.ID, Valid: true},
		}); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to assign partner to work order %s: %v", sl.WorkOrder.WorkOrderNumber, err), nil)
		}
	}

	if tx != nil {
		if err := tx.Commit(ctx); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to commit service PO transaction: %v", err), nil)
		}
	}

	return utils.NewResponse(utils.CodeCreated, "service purchase order created for work orders", map[string]interface{}{
		"purchase_order_id":        po.ID,
		"po_number":                po.PoNumber,
		"partner_id":               input.PartnerID,
		"total_amount":             total,
		"work_order_ids":           woIDs,
		"work_order_numbers":       woNumbers,
		"service_work_order_count": len(lines),
	})
}
