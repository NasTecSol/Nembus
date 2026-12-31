package handler

import (
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
)

// BOMHandler serves ERP BOM template and BOM line endpoints.
type BOMHandler struct {
	useCase *usecase.BOMUseCase
}

// NewBOMHandler constructs a BOMHandler.
func NewBOMHandler(uc *usecase.BOMUseCase) *BOMHandler {
	return &BOMHandler{useCase: uc}
}

func (h *BOMHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

// ListBOMTemplates handles GET /api/v1/boms?product_id=.
func (h *BOMHandler) ListBOMTemplates(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	productID, err := strconv.ParseInt(c.Query("product_id"), 10, 32)
	if err != nil || productID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "product_id query parameter is required", nil))
		return
	}
	resp := h.useCase.WithRepository(repo).ListBOMTemplatesByProduct(c.Request.Context(), orgID, int32(productID))
	c.JSON(resp.StatusCode, resp)
}

// GetDefaultBOM handles GET /api/v1/boms/default?product_id=&variant_id=.
func (h *BOMHandler) GetDefaultBOM(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	productID, err := strconv.ParseInt(c.Query("product_id"), 10, 32)
	if err != nil || productID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "product_id query parameter is required", nil))
		return
	}
	var variantID *int32
	if raw := c.Query("variant_id"); raw != "" {
		if v, vErr := strconv.ParseInt(raw, 10, 32); vErr == nil && v > 0 {
			vv := int32(v)
			variantID = &vv
		}
	}
	resp := h.useCase.WithRepository(repo).GetDefaultBOM(c.Request.Context(), orgID, int32(productID), variantID)
	c.JSON(resp.StatusCode, resp)
}

// GetBOMTemplate handles GET /api/v1/boms/:id.
func (h *BOMHandler) GetBOMTemplate(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	id, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.useCase.WithRepository(repo).GetBOMTemplate(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// CreateBOMTemplate handles POST /api/v1/boms.
func (h *BOMHandler) CreateBOMTemplate(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req usecase.CreateBOMTemplateInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID, ok := authorizeWriteOrg(c, req.OrganizationID)
	if !ok {
		return
	}
	req.OrganizationID = orgID
	if req.CreatedBy == nil {
		req.CreatedBy = contextInt32UserID(c)
	}
	resp := h.useCase.WithRepository(repo).CreateBOMTemplate(c.Request.Context(), req)
	c.JSON(resp.StatusCode, resp)
}

// UpdateBOMTemplate handles PUT /api/v1/boms/:id.
func (h *BOMHandler) UpdateBOMTemplate(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	id, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	var req usecase.UpdateBOMTemplateInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.WithRepository(repo).UpdateBOMTemplate(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}

// DeleteBOMTemplate handles DELETE /api/v1/boms/:id.
func (h *BOMHandler) DeleteBOMTemplate(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	id, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.useCase.WithRepository(repo).DeleteBOMTemplate(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// ListBOMLines handles GET /api/v1/boms/:id/lines.
func (h *BOMHandler) ListBOMLines(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	bomID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.useCase.WithRepository(repo).ListBOMLines(c.Request.Context(), orgID, bomID)
	c.JSON(resp.StatusCode, resp)
}

// CreateBOMLine handles POST /api/v1/boms/:id/lines.
func (h *BOMHandler) CreateBOMLine(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	bomID, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	var req usecase.CreateBOMLineInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID, ok := authorizeWriteOrg(c, req.OrganizationID)
	if !ok {
		return
	}
	req.OrganizationID = orgID
	req.BomTemplateID = bomID
	resp := h.useCase.WithRepository(repo).CreateBOMLine(c.Request.Context(), req)
	c.JSON(resp.StatusCode, resp)
}

// UpdateBOMLine handles PUT /api/v1/bom-lines/:id.
func (h *BOMHandler) UpdateBOMLine(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	id, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	var req usecase.UpdateBOMLineInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.WithRepository(repo).UpdateBOMLine(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}

// DeleteBOMLine handles DELETE /api/v1/bom-lines/:id.
func (h *BOMHandler) DeleteBOMLine(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	id, ok := parseUUIDParam(c, "id")
	if !ok {
		return
	}
	resp := h.useCase.WithRepository(repo).DeleteBOMLine(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// GetBOMCostEstimate handles GET /api/v1/boms/:id/cost-estimate?quantity=.
func (h *BOMHandler) GetBOMCostEstimate(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok { return }
	repo := h.getRepo(c)
	if repo == nil { return }
	id, ok := parseUUIDParam(c, "id")
	if !ok { return }
	qty := 1.0
	if raw := c.Query("quantity"); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil && v > 0 { qty = v }
	}
	resp := h.useCase.WithRepository(repo).GetBOMCostEstimate(c.Request.Context(), orgID, id, qty)
	c.JSON(resp.StatusCode, resp)
}
