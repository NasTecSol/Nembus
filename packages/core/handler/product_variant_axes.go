package handler

import (
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ProductVariantAxesHandler struct {
	useCase *usecase.ProductVariantAxesUseCase
}

func NewProductVariantAxesHandler(uc *usecase.ProductVariantAxesUseCase) *ProductVariantAxesHandler {
	return &ProductVariantAxesHandler{useCase: uc}
}

func (h *ProductVariantAxesHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

// List returns the saved variant axes for a product in sort order.
// @Summary      List product variant axes
// @Description  Returns the product-scoped axes used to build variant combinations.
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id    header  string  true  "Tenant identifier"
// @Param        Authorization  header  string  true  "Bearer token"
// @Param        product_id     path    int     true  "Product ID"
// @Success      200  {object}  repository.Response
// @Failure      400  {object}  repository.Response
// @Failure      401  {object}  repository.Response
// @Failure      500  {object}  repository.Response
// @Router       /api/products/{product_id}/variant-axes [get]
func (h *ProductVariantAxesHandler) List(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	productID, err := strconv.ParseInt(c.Param("product_id"), 10, 32)
	if err != nil || productID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product_id", nil))
		return
	}
	h.useCase.SetRepository(repo)
	resp := h.useCase.List(c.Request.Context(), int32(productID))
	c.JSON(resp.StatusCode, resp)
}

type ReplaceProductVariantAxesRequest struct {
	Axes []usecase.ProductVariantAxisInput `json:"axes"`
}

// Replace replaces the complete set of variant axes for a product.
// @Summary      Replace product variant axes
// @Description  Atomically deletes omitted axes and creates or updates the submitted axes. Supports up to 6 axes and 400 implied combinations.
// @Tags         product-variants
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id    header  string                         true  "Tenant identifier"
// @Param        Authorization  header  string                         true  "Bearer token"
// @Param        product_id     path    int                            true  "Product ID"
// @Param        body           body    ReplaceProductVariantAxesRequest true "Full axis set"
// @Success      200  {object}  repository.Response
// @Failure      400  {object}  repository.Response
// @Failure      401  {object}  repository.Response
// @Failure      500  {object}  repository.Response
// @Router       /api/products/{product_id}/variant-axes [put]
func (h *ProductVariantAxesHandler) Replace(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	productID, err := strconv.ParseInt(c.Param("product_id"), 10, 32)
	if err != nil || productID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product_id", nil))
		return
	}
	var req ReplaceProductVariantAxesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request", nil))
		return
	}
	pool, ok := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if !ok || pool == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "tenant database not available", nil))
		return
	}
	tx, err := pool.Begin(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "could not begin axes transaction", err.Error()))
		return
	}
	defer tx.Rollback(c.Request.Context())
	h.useCase.SetRepository(repo.WithTx(tx))
	resp := h.useCase.Replace(c.Request.Context(), int32(productID), req.Axes)
	if resp.StatusCode >= http.StatusBadRequest {
		c.JSON(resp.StatusCode, resp)
		return
	}
	if err := tx.Commit(c.Request.Context()); err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to commit axes replacement", err.Error()))
		return
	}
	c.JSON(resp.StatusCode, resp)
}
