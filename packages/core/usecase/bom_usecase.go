package usecase

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// =====================================================
// Generic BOM (bill of materials) templates & lines.
// =====================================================

type BOMUseCase struct {
	repo *repository.Queries
}

func NewBOMUseCase(repo *repository.Queries) *BOMUseCase {
	return &BOMUseCase{repo: repo}
}

func (uc *BOMUseCase) WithRepository(repo *repository.Queries) *BOMUseCase {
	cp := *uc
	cp.repo = repo
	return &cp
}

func (uc *BOMUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

type CreateBOMTemplateInput struct {
	OrganizationID   int32           `json:"organization_id"`
	ProductID        int32           `json:"product_id"`
	ProductVariantID *int32          `json:"product_variant_id,omitempty"`
	Code             string          `json:"code"`
	Name             string          `json:"name"`
	Version          *int32          `json:"version,omitempty"`
	IsDefault        bool            `json:"is_default"`
	OutputQuantity   float64         `json:"output_quantity"`
	OutputUomID      *int32          `json:"output_uom_id,omitempty"`
	Metadata         json.RawMessage `json:"metadata,omitempty"`
	CreatedBy        *int32          `json:"created_by,omitempty"`
}

type UpdateBOMTemplateInput struct {
	Code           *string         `json:"code,omitempty"`
	Name           *string         `json:"name,omitempty"`
	Version        *int32          `json:"version,omitempty"`
	IsDefault      *bool           `json:"is_default,omitempty"`
	OutputQuantity *float64        `json:"output_quantity,omitempty"`
	OutputUomID    *int32          `json:"output_uom_id,omitempty"`
	IsActive       *bool           `json:"is_active,omitempty"`
	Metadata       json.RawMessage `json:"metadata,omitempty"`
}

type CreateBOMLineInput struct {
	OrganizationID     int32           `json:"organization_id"`
	BomTemplateID      uuid.UUID       `json:"bom_template_id"`
	ComponentProductID int32           `json:"component_product_id"`
	ComponentVariantID *int32          `json:"component_variant_id,omitempty"`
	Quantity           float64         `json:"quantity"`
	UomID              *int32          `json:"uom_id,omitempty"`
	ScrapPercentage    *float64        `json:"scrap_percentage,omitempty"`
	IsOptional         bool            `json:"is_optional"`
	SortOrder          int32           `json:"sort_order"`
	Metadata           json.RawMessage `json:"metadata,omitempty"`
}

type UpdateBOMLineInput struct {
	ComponentProductID *int32          `json:"component_product_id,omitempty"`
	ComponentVariantID *int32          `json:"component_variant_id,omitempty"`
	Quantity           *float64        `json:"quantity,omitempty"`
	UomID              *int32          `json:"uom_id,omitempty"`
	ScrapPercentage    *float64        `json:"scrap_percentage,omitempty"`
	IsOptional         *bool           `json:"is_optional,omitempty"`
	SortOrder          *int32          `json:"sort_order,omitempty"`
	Metadata           json.RawMessage `json:"metadata,omitempty"`
}

func bomNullableInt4(p *int32) pgtype.Int4 {
	if p != nil && *p > 0 {
		return pgtype.Int4{Int32: *p, Valid: true}
	}
	return pgtype.Int4{}
}

func int4ToPtr(n pgtype.Int4) *int32 {
	if !n.Valid {
		return nil
	}
	v := n.Int32
	return &v
}

// DetectBOMCycle rejects self-referencing components and any component whose
// existing BOM tree already contains the parent product.
func DetectBOMCycle(ctx context.Context, repo *repository.Queries, orgID int32, parentProductID, componentProductID int32) error {
	if parentProductID == componentProductID {
		return fmt.Errorf("component product cannot be the same as the BOM parent product")
	}
	ids, err := repo.ListBOMComponentTreeProductIDs(ctx, repository.ListBOMComponentTreeProductIDsParams{
		OrganizationID: orgID,
		ProductID:      componentProductID,
	})
	if err != nil {
		return fmt.Errorf("load component product tree: %w", err)
	}
	for _, id := range ids {
		if id == parentProductID {
			return fmt.Errorf("BOM cycle detected: component product %d already depends on parent product %d", componentProductID, parentProductID)
		}
	}
	return nil
}

func (uc *BOMUseCase) CreateBOMTemplate(ctx context.Context, input CreateBOMTemplateInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 || input.ProductID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and product_id are required", nil)
	}
	code := strings.TrimSpace(input.Code)
	name := strings.TrimSpace(input.Name)
	if code == "" || name == "" {
		return utils.NewResponse(utils.CodeBadReq, "code and name are required", nil)
	}
	product, err := uc.repo.GetProduct(ctx, input.ProductID)
	if err != nil || product.OrganizationID != input.OrganizationID {
		return utils.NewResponse(utils.CodeBadReq, "product not found in organization", nil)
	}
	var variantID pgtype.Int4
	if input.ProductVariantID != nil && *input.ProductVariantID > 0 {
		variant, vErr := uc.repo.GetProductVariant(ctx, *input.ProductVariantID)
		if vErr != nil || variant.ProductID != input.ProductID {
			return utils.NewResponse(utils.CodeBadReq, "product_variant_id does not belong to product", nil)
		}
		variantID = pgtype.Int4{Int32: *input.ProductVariantID, Valid: true}
	}
	outputQty := input.OutputQuantity
	if outputQty == 0 {
		outputQty = 1
	}
	if outputQty <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "output_quantity must be greater than 0", nil)
	}
	version := int32(1)
	if input.Version != nil && *input.Version > 0 {
		version = *input.Version
	}
	if input.IsDefault {
		if err := uc.repo.ClearDefaultBOMTemplatesByProduct(ctx, repository.ClearDefaultBOMTemplatesByProductParams{
			OrganizationID: input.OrganizationID,
			ProductID:      input.ProductID,
			ID:             uuid.Nil,
		}); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to clear default BOM: %v", err), nil)
		}
	}
	var createdBy pgtype.Int4
	if input.CreatedBy != nil && *input.CreatedBy > 0 {
		createdBy = pgtype.Int4{Int32: *input.CreatedBy, Valid: true}
	}
	row, err := uc.repo.CreateBOMTemplate(ctx, repository.CreateBOMTemplateParams{
		OrganizationID:   input.OrganizationID,
		ProductID:        input.ProductID,
		ProductVariantID: variantID,
		Code:             code,
		Name:             name,
		Version:          version,
		IsDefault:        input.IsDefault,
		OutputQuantity:   floatToNumeric(outputQty),
		OutputUomID:      bomNullableInt4(input.OutputUomID),
		Metadata:         rawJSONOrEmpty(input.Metadata),
		CreatedBy:        createdBy,
	})
	if err != nil {
		if isUniqueViolation(err) {
			return utils.NewResponse(utils.CodeConflict, fmt.Sprintf("BOM template %q version %d already exists", code, version), nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create BOM template: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "BOM template created", row)
}

func (uc *BOMUseCase) GetBOMTemplate(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || id == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and id are required", nil)
	}
	header, err := uc.repo.GetBOMTemplateByID(ctx, repository.GetBOMTemplateByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "BOM template not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load BOM template: %v", err), nil)
	}
	lines, err := uc.repo.ListBOMLinesByBOM(ctx, repository.ListBOMLinesByBOMParams{
		BomTemplateID:  id,
		OrganizationID: orgID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load BOM lines: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "BOM template fetched", map[string]interface{}{
		"template": header,
		"lines":    lines,
	})
}

func (uc *BOMUseCase) ListBOMTemplatesByProduct(ctx context.Context, orgID, productID int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || productID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and product_id are required", nil)
	}
	rows, err := uc.repo.ListBOMTemplatesByProduct(ctx, repository.ListBOMTemplatesByProductParams{
		OrganizationID: orgID,
		ProductID:      productID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list BOM templates: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "BOM templates listed", rows)
}

func (uc *BOMUseCase) GetDefaultBOM(ctx context.Context, orgID, productID int32, variantID *int32) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || productID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and product_id are required", nil)
	}
	row, err := uc.repo.GetDefaultBOMByProduct(ctx, repository.GetDefaultBOMByProductParams{
		OrganizationID:   orgID,
		ProductID:        productID,
		ProductVariantID: bomNullableInt4(variantID),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "default BOM template not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load default BOM: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "default BOM template fetched", row)
}

func (uc *BOMUseCase) UpdateBOMTemplate(ctx context.Context, orgID int32, id uuid.UUID, input UpdateBOMTemplateInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetBOMTemplateByID(ctx, repository.GetBOMTemplateByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "BOM template not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load BOM template: %v", err), nil)
	}
	code := existing.Code
	if input.Code != nil && strings.TrimSpace(*input.Code) != "" {
		code = strings.TrimSpace(*input.Code)
	}
	name := existing.Name
	if input.Name != nil && strings.TrimSpace(*input.Name) != "" {
		name = strings.TrimSpace(*input.Name)
	}
	version := existing.Version
	if input.Version != nil && *input.Version > 0 {
		version = *input.Version
	}
	isDefault := existing.IsDefault
	if input.IsDefault != nil {
		isDefault = *input.IsDefault
	}
	outputQty := specNumericFloat(existing.OutputQuantity)
	if input.OutputQuantity != nil {
		outputQty = *input.OutputQuantity
	}
	if outputQty <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "output_quantity must be greater than 0", nil)
	}
	outputUomID := existing.OutputUomID
	if input.OutputUomID != nil {
		outputUomID = bomNullableInt4(input.OutputUomID)
	}
	isActive := existing.IsActive
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	metadata := existing.Metadata
	if len(bytes.TrimSpace(input.Metadata)) > 0 {
		metadata = rawJSONOrEmpty(input.Metadata)
	}
	if isDefault && !existing.IsDefault {
		if err := uc.repo.ClearDefaultBOMTemplatesByProduct(ctx, repository.ClearDefaultBOMTemplatesByProductParams{
			OrganizationID: orgID,
			ProductID:      existing.ProductID,
			ID:             id,
		}); err != nil {
			return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to clear default BOM: %v", err), nil)
		}
	}
	updated, err := uc.repo.UpdateBOMTemplate(ctx, repository.UpdateBOMTemplateParams{
		ID:             id,
		OrganizationID: orgID,
		Code:           code,
		Name:           name,
		Version:        version,
		IsDefault:      isDefault,
		OutputQuantity: floatToNumeric(outputQty),
		OutputUomID:    outputUomID,
		IsActive:       isActive,
		Metadata:       metadata,
	})
	if err != nil {
		if isUniqueViolation(err) {
			return utils.NewResponse(utils.CodeConflict, fmt.Sprintf("BOM template %q version %d already exists", code, version), nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to update BOM template: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "BOM template updated", updated)
}

func (uc *BOMUseCase) DeleteBOMTemplate(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if _, err := uc.repo.GetBOMTemplateByID(ctx, repository.GetBOMTemplateByIDParams{ID: id, OrganizationID: orgID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "BOM template not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load BOM template: %v", err), nil)
	}
	if err := uc.repo.DeleteBOMTemplate(ctx, repository.DeleteBOMTemplateParams{ID: id, OrganizationID: orgID}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to delete BOM template: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "BOM template deleted", nil)
}

func (uc *BOMUseCase) validateBOMComponent(ctx context.Context, orgID int32, parentProductID, componentProductID int32, variantID *int32) *repository.Response {
	if componentProductID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "component_product_id is required", nil)
	}
	component, err := uc.repo.GetProduct(ctx, componentProductID)
	if err != nil || component.OrganizationID != orgID {
		return utils.NewResponse(utils.CodeBadReq, "component product not found in organization", nil)
	}
	if variantID != nil && *variantID > 0 {
		variant, vErr := uc.repo.GetProductVariant(ctx, *variantID)
		if vErr != nil || variant.ProductID != componentProductID {
			return utils.NewResponse(utils.CodeBadReq, "component_variant_id does not belong to component product", nil)
		}
	}
	if err := DetectBOMCycle(ctx, uc.repo, orgID, parentProductID, componentProductID); err != nil {
		return utils.NewResponse(utils.CodeBadReq, err.Error(), nil)
	}
	return nil
}

func (uc *BOMUseCase) CreateBOMLine(ctx context.Context, input CreateBOMLineInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if input.OrganizationID <= 0 || input.BomTemplateID == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and bom_template_id are required", nil)
	}
	bom, err := uc.repo.GetBOMTemplateByID(ctx, repository.GetBOMTemplateByIDParams{
		ID:             input.BomTemplateID,
		OrganizationID: input.OrganizationID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeBadReq, "BOM template not found in organization", nil)
	}
	if input.Quantity <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "quantity must be greater than 0", nil)
	}
	scrap := 0.0
	if input.ScrapPercentage != nil {
		scrap = *input.ScrapPercentage
	}
	if scrap < 0 || scrap > 100 {
		return utils.NewResponse(utils.CodeBadReq, "scrap_percentage must be between 0 and 100", nil)
	}
	if resp := uc.validateBOMComponent(ctx, input.OrganizationID, bom.ProductID, input.ComponentProductID, input.ComponentVariantID); resp != nil {
		return resp
	}
	row, err := uc.repo.CreateBOMLine(ctx, repository.CreateBOMLineParams{
		BomTemplateID:      input.BomTemplateID,
		OrganizationID:     input.OrganizationID,
		ComponentProductID: input.ComponentProductID,
		ComponentVariantID: bomNullableInt4(input.ComponentVariantID),
		Quantity:           floatToNumeric(input.Quantity),
		UomID:              bomNullableInt4(input.UomID),
		ScrapPercentage:    floatToNumeric(scrap),
		IsOptional:         input.IsOptional,
		SortOrder:          input.SortOrder,
		Metadata:           rawJSONOrEmpty(input.Metadata),
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to create BOM line: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeCreated, "BOM line created", row)
}

func (uc *BOMUseCase) ListBOMLines(ctx context.Context, orgID int32, bomTemplateID uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || bomTemplateID == uuid.Nil {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and bom_template_id are required", nil)
	}
	rows, err := uc.repo.ListBOMLinesByBOM(ctx, repository.ListBOMLinesByBOMParams{
		BomTemplateID:  bomTemplateID,
		OrganizationID: orgID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to list BOM lines: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "BOM lines listed", rows)
}

func (uc *BOMUseCase) UpdateBOMLine(ctx context.Context, orgID int32, id uuid.UUID, input UpdateBOMLineInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	existing, err := uc.repo.GetBOMLineByID(ctx, repository.GetBOMLineByIDParams{ID: id, OrganizationID: orgID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "BOM line not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load BOM line: %v", err), nil)
	}
	bom, err := uc.repo.GetBOMTemplateByID(ctx, repository.GetBOMTemplateByIDParams{
		ID:             existing.BomTemplateID,
		OrganizationID: orgID,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, "parent BOM template not found", nil)
	}
	componentID := existing.ComponentProductID
	if input.ComponentProductID != nil {
		componentID = *input.ComponentProductID
	}
	variantID := int4ToPtr(existing.ComponentVariantID)
	if input.ComponentVariantID != nil {
		variantID = input.ComponentVariantID
	}
	quantity := specNumericFloat(existing.Quantity)
	if input.Quantity != nil {
		quantity = *input.Quantity
	}
	if quantity <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "quantity must be greater than 0", nil)
	}
	scrap := specNumericFloat(existing.ScrapPercentage)
	if input.ScrapPercentage != nil {
		scrap = *input.ScrapPercentage
	}
	if scrap < 0 || scrap > 100 {
		return utils.NewResponse(utils.CodeBadReq, "scrap_percentage must be between 0 and 100", nil)
	}
	if (input.ComponentProductID != nil && *input.ComponentProductID != existing.ComponentProductID) ||
		(input.ComponentVariantID != nil && !equalInt32Ptr(variantID, int4ToPtr(existing.ComponentVariantID))) {
		if resp := uc.validateBOMComponent(ctx, orgID, bom.ProductID, componentID, variantID); resp != nil {
			return resp
		}
	} else if componentID == bom.ProductID {
		return utils.NewResponse(utils.CodeBadReq, "component product cannot be the same as the BOM parent product", nil)
	}
	uomID := existing.UomID
	if input.UomID != nil {
		uomID = bomNullableInt4(input.UomID)
	}
	isOptional := existing.IsOptional
	if input.IsOptional != nil {
		isOptional = *input.IsOptional
	}
	sortOrder := existing.SortOrder
	if input.SortOrder != nil {
		sortOrder = *input.SortOrder
	}
	metadata := existing.Metadata
	if len(bytes.TrimSpace(input.Metadata)) > 0 {
		metadata = rawJSONOrEmpty(input.Metadata)
	}
	updated, err := uc.repo.UpdateBOMLine(ctx, repository.UpdateBOMLineParams{
		ID:                 id,
		OrganizationID:     orgID,
		ComponentProductID: componentID,
		ComponentVariantID: bomNullableInt4(variantID),
		Quantity:           floatToNumeric(quantity),
		UomID:              uomID,
		ScrapPercentage:    floatToNumeric(scrap),
		IsOptional:         isOptional,
		SortOrder:          sortOrder,
		Metadata:           metadata,
	})
	if err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to update BOM line: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "BOM line updated", updated)
}

func (uc *BOMUseCase) DeleteBOMLine(ctx context.Context, orgID int32, id uuid.UUID) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if _, err := uc.repo.GetBOMLineByID(ctx, repository.GetBOMLineByIDParams{ID: id, OrganizationID: orgID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return utils.NewResponse(utils.CodeNotFound, "BOM line not found", nil)
		}
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to load BOM line: %v", err), nil)
	}
	if err := uc.repo.DeleteBOMLine(ctx, repository.DeleteBOMLineParams{ID: id, OrganizationID: orgID}); err != nil {
		return utils.NewResponse(utils.CodeError, fmt.Sprintf("failed to delete BOM line: %v", err), nil)
	}
	return utils.NewResponse(utils.CodeOK, "BOM line deleted", nil)
}

func equalInt32Ptr(a, b *int32) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}
