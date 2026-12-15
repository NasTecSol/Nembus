package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ProductVariantHandler struct {
	useCase *usecase.ProductVariantUseCase
}

func NewProductVariantHandler(uc *usecase.ProductVariantUseCase) *ProductVariantHandler {
	return &ProductVariantHandler{useCase: uc}
}

func (h *ProductVariantHandler) getRepositoryFromContext(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

// ---------------- CREATE ----------------

// CreateProductVariant handles POST /api/product-variants
// @Summary      Create product variant
// @Description  Create a new product variant
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string                          true  "Tenant identifier"
// @Param        Authorization header    string                          true  "Bearer token"
// @Param        body          body      CreateProductVariantRequest true  "Product variant payload"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants [post]
func (h *ProductVariantHandler) CreateProductVariant(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	var req CreateProductVariantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request", nil))
		return
	}

	arg, err := productVariantParams(req.ProductID, req.VariantSku, req.VariantName, req.VariantAttributes, req.IsActive, req.Metadata)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}

	resp := h.useCase.CreateProductVariant(c.Request.Context(), arg)
	c.JSON(resp.StatusCode, resp)
}

func productVariantParams(productID int32, sku, name string, attributes map[string]interface{}, active *bool, metadata map[string]interface{}) (repository.CreateProductVariantParams, error) {
	if productID <= 0 {
		return repository.CreateProductVariantParams{}, errors.New("product_id must be positive")
	}
	if strings.TrimSpace(sku) == "" {
		return repository.CreateProductVariantParams{}, errors.New("variant_sku is required")
	}
	if strings.TrimSpace(name) == "" {
		return repository.CreateProductVariantParams{}, errors.New("variant_name is required")
	}
	attrs := json.RawMessage("{}")
	if attributes != nil {
		encoded, err := json.Marshal(attributes)
		if err != nil {
			return repository.CreateProductVariantParams{}, errors.New("invalid variant_attributes")
		}
		attrs = encoded
	}
	meta := json.RawMessage("{}")
	if metadata != nil {
		encoded, err := json.Marshal(metadata)
		if err != nil {
			return repository.CreateProductVariantParams{}, errors.New("invalid metadata")
		}
		meta = encoded
	}
	activeValue := true
	if active != nil {
		activeValue = *active
	}
	return repository.CreateProductVariantParams{
		ProductID:         productID,
		VariantSku:        sku,
		VariantName:       pgtype.Text{String: name, Valid: true},
		VariantAttributes: attrs,
		IsActive:          pgtype.Bool{Bool: activeValue, Valid: true},
		Metadata:          meta,
	}, nil
}

// BulkCreateProductVariants inserts a product's variants atomically.
// @Summary      Bulk create product variants
// @Description  Creates 1 to 400 variants for one product in a single transaction. A duplicate SKU fails the whole batch.
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id    header  string                       true  "Tenant identifier"
// @Param        Authorization  header  string                       true  "Bearer token"
// @Param        body           body    BulkProductVariantRequest    true  "Product and variants"
// @Success      201  {object}  repository.Response
// @Failure      400  {object}  repository.Response
// @Failure      401  {object}  repository.Response
// @Failure      500  {object}  repository.Response
// @Router       /api/product-variants/bulk [post]
func (h *ProductVariantHandler) BulkCreateProductVariants(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	var req BulkProductVariantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request", nil))
		return
	}
	if req.ProductID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "product_id must be positive", nil))
		return
	}
	if len(req.Variants) == 0 || len(req.Variants) > 400 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "variants must contain between 1 and 400 rows", nil))
		return
	}
	args := make([]repository.CreateProductVariantParams, len(req.Variants))
	for i, variant := range req.Variants {
		arg, err := productVariantParams(req.ProductID, variant.VariantSku, variant.VariantName, variant.VariantAttributes, variant.IsActive, nil)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
			return
		}
		args[i] = arg
	}

	pool, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if !ok || pool == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "tenant database not available", nil))
		return
	}
	tx, err := pool.Begin(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "could not begin variant transaction", err.Error()))
		return
	}
	defer tx.Rollback(context.Background())

	txRepo := repo.WithTx(tx)
	created := make([]repository.ProductVariant, 0, len(args))
	for i, arg := range args {
		row, err := txRepo.CreateProductVariant(c.Request.Context(), arg)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "duplicate variant_sku: "+arg.VariantSku, nil))
				return
			}
			if errors.As(err, &pgErr) && pgErr.Code == "23503" {
				c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "product_id does not exist", nil))
				return
			}
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to create variant "+req.Variants[i].VariantSku, err.Error()))
			return
		}
		created = append(created, row)
	}
	if err := tx.Commit(c.Request.Context()); err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to commit variant batch", err.Error()))
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "product variants created successfully", created))
}

// ---------------- UPDATE ----------------

// UpdateProductVariant handles PUT /api/product-variants/variant/:variant_id
// @Summary      Update product variant
// @Description  Update an existing product variant
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string                          true  "Tenant identifier"
// @Param        Authorization header    string                          true  "Bearer token"
// @Param        id            path      int                             true  "Product variant ID"
// @Param        body          body      CreateProductVariantRequest true  "Product variant payload"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/variant/{variant_id} [put]
func (h *ProductVariantHandler) UpdateProductVariant(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	// Get variant ID from path
	idStr := c.Param("variant_id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product variant id", nil))
		return
	}

	// Bind JSON to DTO
	var req CreateProductVariantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request", err.Error()))
		return
	}

	// Marshal VariantAttributes to JSON
	var variantAttributesJSON json.RawMessage = json.RawMessage("{}")
	if req.VariantAttributes != nil {
		b, err := json.Marshal(req.VariantAttributes)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid variant_attributes", nil))
			return
		}
		variantAttributesJSON = b
	}

	// Marshal Metadata to JSON
	var metadataJSON json.RawMessage = json.RawMessage("{}")
	if req.Metadata != nil {
		b, err := json.Marshal(req.Metadata)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid metadata", nil))
			return
		}
		metadataJSON = b
	}

	// Prepare Update Params
	arg := repository.UpdateProductVariantParams{
		ID:                int32(id),
		VariantName:       pgtype.Text{String: req.VariantName, Valid: req.VariantName != ""},
		VariantAttributes: variantAttributesJSON,
		IsActive:          boolPtr(req.IsActive),
		Metadata:          metadataJSON,
	}

	// Call use case
	resp := h.useCase.UpdateProductVariant(c.Request.Context(), arg)
	c.JSON(resp.StatusCode, resp)
}

// ---------------- DELETE ----------------

// DeleteProductVariant handles DELETE /api/product-variants/variant/:variant_id
// @Summary      Delete product variant
// @Description  Delete a product variant by ID
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Product variant ID"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/variant/{variant_id} [delete]
func (h *ProductVariantHandler) DeleteProductVariant(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	idStr := c.Param("variant_id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product variant id", nil))
		return
	}

	resp := h.useCase.DeleteProductVariant(c.Request.Context(), int32(id))
	c.JSON(resp.StatusCode, resp)
}

// ---------------- TOGGLE ACTIVE ----------------

// ToggleProductVariantActive handles PATCH /api/product-variants/variant/:variant_id/toggle-active
// @Summary      Toggle product variant active status
// @Description  Enable or disable a product variant
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string                             true  "Tenant identifier"
// @Param        Authorization header    string                             true  "Bearer token"
// @Param        variant_id    path      int                                true  "Product variant ID"
// @Param        body          body      ToggleProductVariantActiveRequest true "Active status payload"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/variant/{variant_id}/toggle-active [patch]
func (h *ProductVariantHandler) ToggleProductVariantActive(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	idStr := c.Param("variant_id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product variant id", nil))
		return
	}

	var req ToggleProductVariantActiveRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request", nil))
		return
	}

	arg := repository.ToggleProductVariantActiveParams{
		ID:       int32(id),
		IsActive: pgtype.Bool{Valid: true, Bool: *req.IsActive},
	}

	resp := h.useCase.ToggleProductVariantActive(c.Request.Context(), arg)
	c.JSON(resp.StatusCode, resp)
}

// ---------------- GET BY ID ----------------

// GetProductVariant handles GET /api/product-variants/variant/:variant_id
// @Summary      Get product variant by ID
// @Description  Retrieve a product variant by its ID
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        id            path      int     true  "Product variant ID"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/variant/{variant_id} [get]
func (h *ProductVariantHandler) GetProductVariant(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	idStr := c.Param("variant_id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product variant id", nil))
		return
	}

	resp := h.useCase.GetProductVariant(c.Request.Context(), int32(id))
	c.JSON(resp.StatusCode, resp)
}

// ---------------- GET BY SKU ----------------

// GetProductVariantBySKU handles GET /api/product-variants/by-sku
// @Summary      Get product variant by SKU
// @Description  Retrieve a product variant by SKU
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        sku           query     string  true  "Variant SKU"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/by-sku [get]
func (h *ProductVariantHandler) GetProductVariantBySKU(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	sku := c.Query("sku")
	if sku == "" {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "sku query param required", nil))
		return
	}

	resp := h.useCase.GetProductVariantBySKU(c.Request.Context(), sku)
	c.JSON(resp.StatusCode, resp)
}

// ---------------- LIST ALL ----------------

// ListProductVariants handles GET /api/product-variants
// @Summary      List all product variants
// @Description  Retrieve all product variants
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Success      200          {object}  SuccessResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants [get]
func (h *ProductVariantHandler) ListProductVariants(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	resp := h.useCase.ListProductVariants(c.Request.Context())
	c.JSON(resp.StatusCode, resp)
}

// ---------------- LIST BY PRODUCT ----------------

// ListProductVariantsByProduct handles GET /api/product-variants/product/:product_id
// @Summary      List product variants by product
// @Description  Retrieve all variants of a specific product
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        product_id    path      int     true  "Product ID"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/product/{product_id} [get]
func (h *ProductVariantHandler) ListProductVariantsByProduct(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	idStr := c.Param("product_id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product id", nil))
		return
	}

	resp := h.useCase.ListProductVariantsByProduct(c.Request.Context(), int32(id))
	c.JSON(resp.StatusCode, resp)
}

// ---------------- LIST ACTIVE BY PRODUCT ----------------

// ListActiveProductVariantsByProduct handles GET /api/product-variants/active/:product_id
// @Summary      List active product variants by product
// @Description  Retrieve only active variants of a specific product
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        product_id    path      int     true  "Product ID"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/active/{product_id} [get]
func (h *ProductVariantHandler) ListActiveProductVariantsByProduct(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	idStr := c.Param("product_id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product id", nil))
		return
	}

	resp := h.useCase.ListActiveProductVariantsByProduct(c.Request.Context(), int32(id))
	c.JSON(resp.StatusCode, resp)
}

// ---------------- SEARCH ----------------

// SearchProductVariants handles GET /api/product-variants/search
// @Summary      Search product variants
// @Description  Search product variants by SKU, name, or product name
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id   header    string  true  "Tenant identifier"
// @Param        Authorization header    string  true  "Bearer token"
// @Param        sku           query     string  false "Variant SKU"
// @Param        name          query     string  false "Variant Name"
// @Param        product_name  query     string  false "Product Name"
// @Success      200          {object}  SuccessResponse
// @Failure      400          {object}  ErrorResponse
// @Failure      401          {object}  ErrorResponse
// @Failure      500          {object}  ErrorResponse
// @Router       /api/product-variants/search [get]
func (h *ProductVariantHandler) SearchProductVariants(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	// Get query parameters
	sku := c.Query("sku") // search term for variant SKU, variant name, or product name
	limitStr := c.Query("limit")
	limit := int32(10) // default limit
	if limitStr != "" {
		if l, err := strconv.Atoi(limitStr); err == nil {
			limit = int32(l)
		}
	}

	arg := repository.SearchProductVariantsParams{
		VariantSku: "%" + sku + "%", // because your SQL uses ILIKE $1
		Limit:      limit,
	}

	resp := h.useCase.SearchProductVariants(c.Request.Context(), arg)
	c.JSON(resp.StatusCode, resp)
}
