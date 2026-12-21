package handler

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
)

// ProductCatalogHandler handles admin product catalog requests.
type ProductCatalogHandler struct {
	useCase *usecase.ProductCatalogUseCase
}

type UpdateMasterProductCatalogDetailsRequest struct {
	Name        *string `json:"name"`
	Description *string `json:"description"`
	CategoryID  *int32  `json:"category_id"`
	BrandID     *int32  `json:"brand_id"`
	BaseUomID   *int32  `json:"base_uom_id"`
}

// GetProductCatalogPage returns a lightweight, filtered product page.
// @Summary      Get paginated product catalog
// @Description  Returns a lightweight product page with optional filters and selected fields. Variants and their attribute maps are not embedded.
// @Tags         products
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id    header  string  true   "Tenant identifier"
// @Param        Authorization  header  string  true   "Bearer token"
// @Param        limit          query   int     false  "Page size (default 50, max 100)"
// @Param        offset         query   int     false  "Page offset (default 0)"
// @Param        q              query   string  false  "Name or SKU contains"
// @Param        barcode        query   string  false  "Barcode prefix"
// @Param        category_id    query   int     false  "Exact category ID"
// @Param        brand_id       query   int     false  "Exact brand ID"
// @Param        is_active      query   bool    false  "Filter by active state"
// @Param        has_variants   query   bool    false  "Filter for products with active variants"
// @Param        sellable       query   bool    false  "Filter by sellable state"
// @Param        fields         query   string  false  "Comma-separated fields: sku, category, brand, base_uom, pack_levels, variant_count, barcode_count, stock, status, updated_at"
// @Success      200  {object}  usecase.ProductCatalogPage
// @Failure      400  {object}  repository.Response
// @Failure      401  {object}  repository.Response
// @Failure      500  {object}  repository.Response
// @Router       /api/products/catalog/page [get]
func (h *ProductCatalogHandler) GetProductCatalogPage(c *gin.Context) {
	orgID, hasOrg := middleware.GetOrganizationIDFromContext(c)
	if queryOrg := c.Query("organization_id"); queryOrg != "" {
		parsed, err := strconv.ParseInt(queryOrg, 10, 32)
		if err != nil || parsed <= 0 {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
			return
		}
		if hasOrg && orgID != int32(parsed) {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id does not match the authenticated organization", nil))
			return
		}
		orgID, hasOrg = int32(parsed), true
	}
	if !hasOrg || orgID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	limit, err := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 32)
	if err != nil || limit < 1 || limit > 100 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "limit must be between 1 and 100", nil))
		return
	}
	offset, err := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 32)
	if err != nil || offset < 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "offset must be non-negative", nil))
		return
	}

	fields, err := parseProductCatalogPageFields(c.Query("fields"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	params := repository.GetProductCatalogPageParams{
		OrganizationID: orgID,
		PageLimit:      int32(limit),
		PageOffset:     int32(offset),
	}
	if value := strings.TrimSpace(c.Query("q")); value != "" {
		params.Q = pgtype.Text{String: value, Valid: true}
	}
	if value := strings.TrimSpace(c.Query("barcode")); value != "" {
		params.BarcodePrefix = pgtype.Text{String: value, Valid: true}
	}
	for _, filter := range []struct {
		name string
		dest *pgtype.Int4
	}{
		{name: "category_id", dest: &params.CategoryID},
		{name: "brand_id", dest: &params.BrandID},
	} {
		if value := c.Query(filter.name); value != "" {
			parsed, err := strconv.ParseInt(value, 10, 32)
			if err != nil || parsed <= 0 {
				c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid "+filter.name, nil))
				return
			}
			*filter.dest = pgtype.Int4{Int32: int32(parsed), Valid: true}
		}
	}
	for _, filter := range []struct {
		name string
		dest *pgtype.Bool
	}{
		{name: "is_active", dest: &params.IsActive},
		{name: "has_variants", dest: &params.HasVariants},
		{name: "sellable", dest: &params.Sellable},
	} {
		if value := c.Query(filter.name); value != "" {
			parsed, err := strconv.ParseBool(value)
			if err != nil {
				c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid "+filter.name, nil))
				return
			}
			*filter.dest = pgtype.Bool{Bool: parsed, Valid: true}
		}
	}
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	uc := usecase.NewProductCatalogUseCase()
	uc.SetRepository(repo)
	resp := uc.GetPage(c.Request.Context(), params, fields)
	if resp.StatusCode >= http.StatusBadRequest {
		c.JSON(resp.StatusCode, resp)
		return
	}
	c.JSON(http.StatusOK, resp.Data)
}

func parseProductCatalogPageFields(raw string) ([]string, error) {
	allowed := []string{"sku", "category", "brand", "base_uom", "pack_levels", "variant_count", "barcode_count", "stock", "status", "updated_at"}
	valid := make(map[string]struct{}, len(allowed))
	for _, name := range allowed {
		valid[name] = struct{}{}
	}
	if strings.TrimSpace(raw) == "" {
		return allowed, nil
	}
	fields := make([]string, 0, len(allowed))
	seen := make(map[string]struct{})
	for _, field := range strings.Split(raw, ",") {
		field = strings.TrimSpace(strings.ToLower(field))
		if _, ok := valid[field]; !ok {
			return nil, fmt.Errorf("unsupported field: %s", field)
		}
		if _, ok := seen[field]; !ok {
			seen[field] = struct{}{}
			fields = append(fields, field)
		}
	}
	return fields, nil
}

// NewProductCatalogHandler creates a new ProductCatalogHandler.
func NewProductCatalogHandler(uc *usecase.ProductCatalogUseCase) *ProductCatalogHandler {
	return &ProductCatalogHandler{useCase: uc}
}

func (h *ProductCatalogHandler) getRepositoryFromContext(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

// ListProductsWithVariants handles GET /api/products/catalog
// @Summary      Admin product catalog
// @Description  Returns all master products with their variants embedded as a JSON array. Supports optional category filter and pagination.
// @Tags         products
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id      header    string  true   "Tenant identifier"
// @Param        Authorization    header    string  true   "Bearer token"
// @Param        organization_id  query     int     true   "Organization ID"
// @Param        category_id      query     int     false  "Filter by category ID (omit or 0 for all)"
// @Param        limit            query     int     false  "Page size (default 20)"
// @Param        offset           query     int     false  "Page offset (default 0)"
// @Success      200  {array}   ListProductsWithVariantsResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/products/catalog [get]
func (h *ProductCatalogHandler) ListProductsWithVariants(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}

	categoryIDStr := c.DefaultQuery("category_id", "")

	limitStr := c.DefaultQuery("limit", "20")
	offsetStr := c.DefaultQuery("offset", "0")

	limit, err := strconv.ParseInt(limitStr, 10, 32)
	if err != nil || limit <= 0 {
		limit = 20
	}
	offset, err := strconv.ParseInt(offsetStr, 10, 32)
	if err != nil || offset < 0 {
		offset = 0
	}

	resp := h.useCase.ListProductsWithVariants(
		c.Request.Context(),
		orgIDStr,
		categoryIDStr,
		int32(limit),
		int32(offset),
	)
	c.JSON(resp.StatusCode, resp)
}

// GetMasterProductCatalog handles GET /api/products/master-catalog
// @Summary      Master product catalog (detailed)
// @Description  Returns all master products with their base details, UOMs, conversions, pricing, variants, and barcodes nested. Supports optional category filter and search filter.
// @Tags         products
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id      header    string  true   "Tenant identifier"
// @Param        Authorization    header    string  true   "Bearer token"
// @Param        organization_id  query     int     true   "Organization ID"
// @Param        product_id       query     int     false  "Optional filter by product ID"
// @Param        category_id      query     int     false  "Optional filter by category ID"
// @Param        q                query     string  false  "Optional search query (SKU, product name, description, brand, category, barcode, variant)"
// @Param        search           query     string  false  "Alias for search query"
// @Param        limit            query     int     false  "Page size (default 100)"
// @Param        offset           query     int     false  "Page offset (default 0)"
// @Success      200  {object}  SuccessResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/products/master-catalog [get]
func (h *ProductCatalogHandler) GetMasterProductCatalog(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}

	productIDStr := c.Query("product_id")
	if productIDStr == "" {
		productIDStr = c.Query("id")
	}
	if productIDStr != "" {
		resp := h.useCase.GetMasterProductCatalogByID(
			c.Request.Context(),
			orgIDStr,
			productIDStr,
		)
		c.JSON(resp.StatusCode, resp)
		return
	}

	searchQuery := c.Query("q")
	if searchQuery == "" {
		searchQuery = c.Query("query")
	}
	if searchQuery == "" {
		searchQuery = c.Query("search")
	}
	if searchQuery == "" {
		searchQuery = c.Query("search_term")
	}

	categoryIDStr := c.Query("category_id")

	limitStr := c.DefaultQuery("limit", "100")
	offsetStr := c.DefaultQuery("offset", "0")

	limit, err := strconv.ParseInt(limitStr, 10, 32)
	if err != nil || limit <= 0 {
		limit = 100
	}
	offset, err := strconv.ParseInt(offsetStr, 10, 32)
	if err != nil || offset < 0 {
		offset = 0
	}

	if searchQuery != "" {
		resp := h.useCase.SearchMasterProductCatalog(
			c.Request.Context(),
			orgIDStr,
			searchQuery,
			int32(limit),
			int32(offset),
		)
		c.JSON(resp.StatusCode, resp)
		return
	}

	if categoryIDStr != "" && categoryIDStr != "0" {
		resp := h.useCase.GetMasterProductCatalogByCategory(
			c.Request.Context(),
			orgIDStr,
			categoryIDStr,
			int32(limit),
			int32(offset),
		)
		c.JSON(resp.StatusCode, resp)
		return
	}

	resp := h.useCase.GetMasterProductCatalog(
		c.Request.Context(),
		orgIDStr,
		int32(limit),
		int32(offset),
	)
	c.JSON(resp.StatusCode, resp)
}

// GetMasterProductCatalogByCategory handles GET /api/products/master-catalog/category/:categoryID
// @Summary      Master product catalog by category
// @Description  Returns master product catalog with full details (variants, pricing, barcodes, UOMs, conversions, inventory) filtered by a specific category with pagination.
// @Tags         products
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id      header    string  true   "Tenant identifier"
// @Param        Authorization    header    string  true   "Bearer token"
// @Param        categoryID       path      int     true   "Category ID"
// @Param        organization_id  query     int     true   "Organization ID"
// @Param        limit            query     int     false  "Page size (default 100)"
// @Param        offset           query     int     false  "Page offset (default 0)"
// @Success      200  {object}  SuccessResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/products/master-catalog/category/{categoryID} [get]
func (h *ProductCatalogHandler) GetMasterProductCatalogByCategory(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	categoryIDStr := c.Param("categoryID")
	if categoryIDStr == "" {
		categoryIDStr = c.Param("id")
	}

	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}

	limitStr := c.DefaultQuery("limit", "100")
	offsetStr := c.DefaultQuery("offset", "0")

	limit, err := strconv.ParseInt(limitStr, 10, 32)
	if err != nil || limit <= 0 {
		limit = 100
	}
	offset, err := strconv.ParseInt(offsetStr, 10, 32)
	if err != nil || offset < 0 {
		offset = 0
	}

	resp := h.useCase.GetMasterProductCatalogByCategory(
		c.Request.Context(),
		orgIDStr,
		categoryIDStr,
		int32(limit),
		int32(offset),
	)
	c.JSON(resp.StatusCode, resp)
}

// SearchMasterProductCatalog handles GET /api/products/master-catalog/search
// @Summary      Search master product catalog
// @Description  Searches master product catalog by SKU, product name, description, brand, category, variant, or barcode with nested details (UOMs, conversions, pricing, variants, barcodes, inventory) and pagination.
// @Tags         products
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id      header    string  true   "Tenant identifier"
// @Param        Authorization    header    string  true   "Bearer token"
// @Param        organization_id  query     int     true   "Organization ID"
// @Param        q                query     string  false  "Search query (SKU, product name, description, brand, category, barcode, variant)"
// @Param        query            query     string  false  "Alias for search query"
// @Param        search           query     string  false  "Alias for search query"
// @Param        search_term      query     string  false  "Alias for search query"
// @Param        limit            query     int     false  "Page size (default 100)"
// @Param        offset           query     int     false  "Page offset (default 0)"
// @Success      200  {object}  SuccessResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/products/master-catalog/search [get]
func (h *ProductCatalogHandler) SearchMasterProductCatalog(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}

	searchQuery := c.Query("q")
	if searchQuery == "" {
		searchQuery = c.Query("query")
	}
	if searchQuery == "" {
		searchQuery = c.Query("search")
	}
	if searchQuery == "" {
		searchQuery = c.Query("search_term")
	}

	limitStr := c.DefaultQuery("limit", "100")
	offsetStr := c.DefaultQuery("offset", "0")

	limit, err := strconv.ParseInt(limitStr, 10, 32)
	if err != nil || limit <= 0 {
		limit = 100
	}
	offset, err := strconv.ParseInt(offsetStr, 10, 32)
	if err != nil || offset < 0 {
		offset = 0
	}

	resp := h.useCase.SearchMasterProductCatalog(
		c.Request.Context(),
		orgIDStr,
		searchQuery,
		int32(limit),
		int32(offset),
	)
	c.JSON(resp.StatusCode, resp)
}

// GetMasterProductCatalogByID handles GET /api/products/master-catalog/product/:productID
// @Summary      Master product catalog by product ID
// @Description  Returns master product catalog with full details (variants, pricing, barcodes, UOMs, conversions, inventory) for a single product.
// @Tags         products
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id      header    string  true   "Tenant identifier"
// @Param        Authorization    header    string  true   "Bearer token"
// @Param        productID        path      int     true   "Product ID"
// @Param        organization_id  query     int     true   "Organization ID"
// @Success      200  {object}  SuccessResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      404  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/products/master-catalog/product/{productID} [get]
func (h *ProductCatalogHandler) GetMasterProductCatalogByID(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	productIDStr := c.Param("productID")
	if productIDStr == "" {
		productIDStr = c.Param("product_id")
	}
	if productIDStr == "" {
		productIDStr = c.Param("id")
	}

	orgIDStr := c.Query("organization_id")
	if orgIDStr == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}

	resp := h.useCase.GetMasterProductCatalogByID(
		c.Request.Context(),
		orgIDStr,
		productIDStr,
	)
	c.JSON(resp.StatusCode, resp)
}

// UpdateMasterProductCatalogDetails handles PATCH /api/products/master-catalog/product/:productID.
// @Summary      Update master product details
// @Description  Updates product name, description, category, brand, or base unit. Base unit changes are rejected when stock or transaction history exists.
// @Tags         products
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id      header  string  true  "Tenant identifier"
// @Param        Authorization    header  string  true  "Bearer token"
// @Param        productID        path    int     true  "Product ID"
// @Param        organization_id  query   int     true  "Organization ID"
// @Param        body             body    UpdateMasterProductCatalogDetailsRequest true "Fields to update"
// @Success      200 {object} SuccessResponse
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /api/products/master-catalog/product/{productID} [patch]
func (h *ProductCatalogHandler) UpdateMasterProductCatalogDetails(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)
	productID, err := strconv.ParseInt(c.Param("productID"), 10, 32)
	if err != nil || productID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid productID", nil))
		return
	}
	orgID, hasOrg := middleware.GetOrganizationIDFromContext(c)
	if value := c.Query("organization_id"); value != "" {
		parsed, parseErr := strconv.ParseInt(value, 10, 32)
		if parseErr != nil || parsed <= 0 || (hasOrg && orgID != int32(parsed)) {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid organization_id", nil))
			return
		}
		orgID, hasOrg = int32(parsed), true
	}
	if !hasOrg || orgID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization_id is required", nil))
		return
	}
	var req UpdateMasterProductCatalogDetailsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request body", nil))
		return
	}
	resp := h.useCase.UpdateMasterProductCatalogDetails(c.Request.Context(), orgID, int32(productID), usecase.UpdateMasterProductCatalogDetailsInput{
		Name: req.Name, Description: req.Description, CategoryID: req.CategoryID, BrandID: req.BrandID, BaseUomID: req.BaseUomID,
	})
	c.JSON(resp.StatusCode, resp)
}
