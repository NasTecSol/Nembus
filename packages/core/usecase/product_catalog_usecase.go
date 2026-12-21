package usecase

import (
	"context"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/jackc/pgx/v5/pgtype"
)

// ProductCatalogUseCase handles the admin product catalog (products + embedded variants).
type ProductCatalogUseCase struct {
	repo *repository.Queries
}

// NewProductCatalogUseCase creates a new ProductCatalogUseCase.
func NewProductCatalogUseCase() *ProductCatalogUseCase {
	return &ProductCatalogUseCase{}
}

// SetRepository sets the tenant-scoped repository for this request.
func (uc *ProductCatalogUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

func (uc *ProductCatalogUseCase) repoOrErr() *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}
	return nil
}

// UpdateMasterProductCatalogDetails updates the editable fields of a master product.
type UpdateMasterProductCatalogDetailsInput struct {
	Name        *string
	Description *string
	CategoryID  *int32
	BrandID     *int32
	BaseUomID   *int32
}

func (uc *ProductCatalogUseCase) UpdateMasterProductCatalogDetails(ctx context.Context, orgID, productID int32, input UpdateMasterProductCatalogDetailsInput) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}
	if orgID <= 0 || productID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "organization_id and product_id must be positive", nil)
	}
	if input.Name == nil && input.Description == nil && input.CategoryID == nil && input.BrandID == nil && input.BaseUomID == nil {
		return utils.NewResponse(utils.CodeBadReq, "provide at least one product field to update", nil)
	}
	if input.Name != nil {
		trimmed := strings.TrimSpace(*input.Name)
		if trimmed == "" {
			return utils.NewResponse(utils.CodeBadReq, "product name cannot be empty", nil)
		}
		input.Name = &trimmed
	}
	product, err := uc.repo.GetProduct(ctx, productID)
	if err != nil || product.OrganizationID != orgID {
		return utils.NewResponse(utils.CodeNotFound, "product not found", nil)
	}
	if input.CategoryID != nil {
		category, err := uc.repo.GetProductCategory(ctx, *input.CategoryID)
		if err != nil || !category.IsActive.Bool {
			return utils.NewResponse(utils.CodeBadReq, "category does not exist or is inactive", nil)
		}
	}
	if input.BrandID != nil {
		brand, err := uc.repo.GetBrandByID(ctx, *input.BrandID)
		if err != nil || !brand.IsActive.Bool {
			return utils.NewResponse(utils.CodeBadReq, "brand does not exist or is inactive", nil)
		}
	}
	if input.BaseUomID != nil {
		uom, err := uc.repo.GetUnitOfMeasure(ctx, *input.BaseUomID)
		if err != nil || !uom.IsActive.Bool {
			return utils.NewResponse(utils.CodeBadReq, "unit of measure does not exist or is inactive", nil)
		}
		if !product.BaseUomID.Valid || product.BaseUomID.Int32 != *input.BaseUomID {
			hasHistory, err := uc.repo.HasProductBaseUOMHistory(ctx, productID)
			if err != nil {
				return utils.NewResponse(utils.CodeError, "failed to check product unit history", err.Error())
			}
			if hasHistory {
				return utils.NewResponse(utils.CodeBadReq, "base unit cannot be changed after stock or transaction history exists; use a stock and unit conversion workflow", nil)
			}
		}
	}
	params := repository.UpdateMasterProductCatalogDetailsParams{
		OrganizationID: orgID,
		ID:             productID,
	}
	if input.Name != nil {
		params.UpdateName = true
		params.Name = pgtype.Text{String: *input.Name, Valid: true}
	}
	if input.Description != nil {
		params.UpdateDescription = true
		params.Description = pgtype.Text{String: *input.Description, Valid: true}
	}
	if input.CategoryID != nil {
		params.UpdateCategory = true
		params.CategoryID = pgtype.Int4{Int32: *input.CategoryID, Valid: true}
	}
	if input.BrandID != nil {
		params.UpdateBrand = true
		params.BrandID = pgtype.Int4{Int32: *input.BrandID, Valid: true}
	}
	if input.BaseUomID != nil {
		params.UpdateBaseUom = true
		params.BaseUomID = pgtype.Int4{Int32: *input.BaseUomID, Valid: true}
	}
	updated, err := uc.repo.UpdateMasterProductCatalogDetails(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to update master product", err.Error())
	}
	return utils.NewResponse(utils.CodeOK, "master product updated successfully", updated)
}

// ListProductsWithVariants returns all master products with their variants embedded as a JSON array.
// orgIDStr is required. categoryIDStr is optional — pass "" or "0" to fetch all categories.
func (uc *ProductCatalogUseCase) ListProductsWithVariants(
	ctx context.Context,
	orgIDStr string,
	categoryIDStr string,
	limit int32,
	offset int32,
) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil || orgID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid or missing organization_id", nil)
	}

	// Use 0 as the sentinel for "no category filter" (SQL: $2 = 0 OR p.category_id = $2).
	// Category IDs are always >= 1 so 0 is safe.
	var categoryID int32
	if categoryIDStr != "" && categoryIDStr != "0" {
		catID, err := strconv.ParseInt(categoryIDStr, 10, 32)
		if err != nil || catID < 0 {
			return utils.NewResponse(utils.CodeBadReq, "invalid category_id", nil)
		}
		categoryID = int32(catID)
	}

	if limit <= 0 {
		limit = 20
	}

	params := repository.ListProductsWithVariantsParams{
		OrganizationID: int32(orgID),
		Column2:        categoryID, // 0 = no filter, >0 = filter by that category
		Limit:          limit,
		Offset:         offset,
	}

	products, err := uc.repo.ListProductsWithVariants(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch product catalog", err.Error())
	}

	return utils.NewResponse(utils.CodeOK, "products fetched successfully", products)
}

// GetMasterProductCatalog returns the detailed master catalog for an organization with pagination.
func (uc *ProductCatalogUseCase) GetMasterProductCatalog(
	ctx context.Context,
	orgIDStr string,
	limit int32,
	offset int32,
) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil || orgID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid or missing organization_id", nil)
	}

	if limit <= 0 {
		limit = 100 // default 100 per page
	}
	if offset < 0 {
		offset = 0
	}

	// 1. Get total count
	totalCount, err := uc.repo.GetMasterProductCatalogCount(ctx, int32(orgID))
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch master product catalog count", err.Error())
	}

	// 2. Get catalog products
	params := repository.GetMasterProductCatalogParams{
		OrganizationID: int32(orgID),
		Limit:          limit,
		Offset:         offset,
	}
	catalog, err := uc.repo.GetMasterProductCatalog(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch master product catalog", err.Error())
	}

	// 3. Compute total pages
	totalPages := int32(0)
	if limit > 0 {
		totalPages = int32((totalCount + int64(limit) - 1) / int64(limit))
	}

	// 4. Return paginated response
	type PaginatedCatalog struct {
		TotalCount int64                                   `json:"total_count"`
		TotalPages int32                                   `json:"total_pages"`
		Page       int32                                   `json:"page"`
		Limit      int32                                   `json:"limit"`
		Data       []repository.GetMasterProductCatalogRow `json:"data"`
	}

	currentPage := (offset / limit) + 1

	respData := PaginatedCatalog{
		TotalCount: totalCount,
		TotalPages: totalPages,
		Page:       currentPage,
		Limit:      limit,
		Data:       catalog,
	}

	return utils.NewResponse(utils.CodeOK, "master product catalog fetched successfully", respData)
}

// GetMasterProductCatalogByCategory returns master products for a specific category with nested details and pagination.
func (uc *ProductCatalogUseCase) GetMasterProductCatalogByCategory(
	ctx context.Context,
	orgIDStr string,
	categoryIDStr string,
	limit int32,
	offset int32,
) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil || orgID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid or missing organization_id", nil)
	}

	categoryID, err := strconv.ParseInt(categoryIDStr, 10, 32)
	if err != nil || categoryID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid or missing category_id", nil)
	}

	if limit <= 0 {
		limit = 100 // default 100 per page
	}
	if offset < 0 {
		offset = 0
	}

	// 1. Get total count for category
	countParams := repository.GetMasterProductCatalogByCategoryCountParams{
		OrganizationID: int32(orgID),
		CategoryID:     pgtype.Int4{Int32: int32(categoryID), Valid: true},
	}
	totalCount, err := uc.repo.GetMasterProductCatalogByCategoryCount(ctx, countParams)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch master product catalog category count", err.Error())
	}

	// 2. Get catalog products for category
	params := repository.GetMasterProductCatalogByCategoryParams{
		OrganizationID: int32(orgID),
		CategoryID:     pgtype.Int4{Int32: int32(categoryID), Valid: true},
		Limit:          limit,
		Offset:         offset,
	}
	catalog, err := uc.repo.GetMasterProductCatalogByCategory(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch master product catalog by category", err.Error())
	}

	// 3. Compute total pages
	totalPages := int32(0)
	if limit > 0 {
		totalPages = int32((totalCount + int64(limit) - 1) / int64(limit))
	}

	type PaginatedCategoryCatalog struct {
		TotalCount int64                                             `json:"total_count"`
		TotalPages int32                                             `json:"total_pages"`
		Page       int32                                             `json:"page"`
		Limit      int32                                             `json:"limit"`
		Data       []repository.GetMasterProductCatalogByCategoryRow `json:"data"`
	}

	currentPage := (offset / limit) + 1

	respData := PaginatedCategoryCatalog{
		TotalCount: totalCount,
		TotalPages: totalPages,
		Page:       currentPage,
		Limit:      limit,
		Data:       catalog,
	}

	return utils.NewResponse(utils.CodeOK, "master product catalog by category fetched successfully", respData)
}

// SearchMasterProductCatalog searches master products by SKU, name, description, brand, category, barcode, or variant with pagination.
func (uc *ProductCatalogUseCase) SearchMasterProductCatalog(
	ctx context.Context,
	orgIDStr string,
	query string,
	limit int32,
	offset int32,
) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil || orgID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid or missing organization_id", nil)
	}

	if limit <= 0 {
		limit = 100 // default 100 per page
	}
	if offset < 0 {
		offset = 0
	}

	// 1. Get filtered total count
	countParams := repository.SearchMasterProductCatalogCountParams{
		OrganizationID: int32(orgID),
		Search:         query,
	}
	totalCount, err := uc.repo.SearchMasterProductCatalogCount(ctx, countParams)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to fetch master product catalog search count", err.Error())
	}

	// 2. Get catalog products matching search
	params := repository.SearchMasterProductCatalogParams{
		OrganizationID: int32(orgID),
		Search:         query,
		Limit:          limit,
		Offset:         offset,
	}
	catalog, err := uc.repo.SearchMasterProductCatalog(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeError, "failed to search master product catalog", err.Error())
	}

	// 3. Compute total pages
	totalPages := int32(0)
	if limit > 0 {
		totalPages = int32((totalCount + int64(limit) - 1) / int64(limit))
	}

	type PaginatedSearchCatalog struct {
		TotalCount int64                                      `json:"total_count"`
		TotalPages int32                                      `json:"total_pages"`
		Page       int32                                      `json:"page"`
		Limit      int32                                      `json:"limit"`
		Data       []repository.SearchMasterProductCatalogRow `json:"data"`
	}

	currentPage := (offset / limit) + 1

	respData := PaginatedSearchCatalog{
		TotalCount: totalCount,
		TotalPages: totalPages,
		Page:       currentPage,
		Limit:      limit,
		Data:       catalog,
	}

	return utils.NewResponse(utils.CodeOK, "master product catalog search results fetched successfully", respData)
}

// GetMasterProductCatalogByID returns master product details for a specific product ID.
func (uc *ProductCatalogUseCase) GetMasterProductCatalogByID(
	ctx context.Context,
	orgIDStr string,
	productIDStr string,
) *repository.Response {
	if resp := uc.repoOrErr(); resp != nil {
		return resp
	}

	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil || orgID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid or missing organization_id", nil)
	}

	productID, err := strconv.ParseInt(productIDStr, 10, 32)
	if err != nil || productID <= 0 {
		return utils.NewResponse(utils.CodeBadReq, "invalid or missing product_id", nil)
	}

	params := repository.GetMasterProductCatalogByIDParams{
		OrganizationID: int32(orgID),
		ProductID:      int32(productID),
	}

	product, err := uc.repo.GetMasterProductCatalogByID(ctx, params)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound, "product not found in master catalog", err.Error())
	}

	return utils.NewResponse(utils.CodeOK, "master product catalog item fetched successfully", product)
}
