package handler

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// tenantOrgID returns the authenticated organization ID or writes a 401.
func tenantOrgID(c *gin.Context) (int32, bool) {
	orgID, ok := middleware.GetOrganizationIDFromContext(c)
	if !ok || orgID <= 0 {
		c.JSON(http.StatusUnauthorized, utils.NewResponse(utils.CodeUnauthorized, "organization context missing", nil))
		return 0, false
	}
	return orgID, true
}

// authorizeWriteOrg validates that a body organization_id (when provided)
// matches the authenticated organization and returns the effective org ID.
func authorizeWriteOrg(c *gin.Context, bodyOrgID int32) (int32, bool) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return 0, false
	}
	if bodyOrgID > 0 && bodyOrgID != orgID {
		c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "organization_id does not match authenticated organization", nil))
		return 0, false
	}
	return orgID, true
}

// contextInt32UserID resolves the authenticated user ID as *int32 when numeric.
func contextInt32UserID(c *gin.Context) *int32 {
	uidStr, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		return nil
	}
	v, err := strconv.ParseInt(strings.TrimSpace(uidStr), 10, 32)
	if err != nil || v <= 0 {
		return nil
	}
	id := int32(v)
	return &id
}

// queryBool parses an optional boolean query parameter.
func queryBool(c *gin.Context, key string) bool {
	switch strings.ToLower(strings.TrimSpace(c.Query(key))) {
	case "1", "true", "yes":
		return true
	default:
		return false
	}
}

// SpecTemplatesHandler serves ERP spec template & product spec link endpoints.
type SpecTemplatesHandler struct {
	useCase *usecase.SpecTemplateUseCase
}

// NewSpecTemplatesHandler constructs a SpecTemplatesHandler.
func NewSpecTemplatesHandler(uc *usecase.SpecTemplateUseCase) *SpecTemplatesHandler {
	return &SpecTemplatesHandler{useCase: uc}
}

func (h *SpecTemplatesHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

// ListSpecTemplates handles GET /api/v1/spec-templates.
func (h *SpecTemplatesHandler) ListSpecTemplates(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	resp := h.useCase.WithRepository(repo).ListSpecTemplates(c.Request.Context(), orgID, queryBool(c, "active_only"))
	c.JSON(resp.StatusCode, resp)
}

// GetSpecTemplate handles GET /api/v1/spec-templates/:id.
func (h *SpecTemplatesHandler) GetSpecTemplate(c *gin.Context) {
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
	resp := h.useCase.WithRepository(repo).GetSpecTemplate(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// CreateSpecTemplate handles POST /api/v1/spec-templates.
func (h *SpecTemplatesHandler) CreateSpecTemplate(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req usecase.CreateSpecTemplateInput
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
	resp := h.useCase.WithRepository(repo).CreateSpecTemplate(c.Request.Context(), req)
	c.JSON(resp.StatusCode, resp)
}

// UpdateSpecTemplate handles PUT /api/v1/spec-templates/:id.
func (h *SpecTemplatesHandler) UpdateSpecTemplate(c *gin.Context) {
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
	var req usecase.UpdateSpecTemplateInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.WithRepository(repo).UpdateSpecTemplate(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}

// DeleteSpecTemplate handles DELETE /api/v1/spec-templates/:id.
func (h *SpecTemplatesHandler) DeleteSpecTemplate(c *gin.Context) {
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
	resp := h.useCase.WithRepository(repo).DeleteSpecTemplate(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// ListProductSpecLinks handles GET /api/v1/products/:id/spec-links.
func (h *SpecTemplatesHandler) ListProductSpecLinks(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	productID, ok := parseProductIDParam(c)
	if !ok {
		return
	}
	resp := h.useCase.WithRepository(repo).ListProductSpecLinksByProduct(c.Request.Context(), orgID, productID)
	c.JSON(resp.StatusCode, resp)
}

// CreateProductSpecLink handles POST /api/v1/products/:id/spec-links.
func (h *SpecTemplatesHandler) CreateProductSpecLink(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	productID, ok := parseProductIDParam(c)
	if !ok {
		return
	}
	var req usecase.CreateProductSpecLinkInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID, ok := authorizeWriteOrg(c, req.OrganizationID)
	if !ok {
		return
	}
	req.OrganizationID = orgID
	req.ProductID = productID
	resp := h.useCase.WithRepository(repo).CreateProductSpecLink(c.Request.Context(), req)
	c.JSON(resp.StatusCode, resp)
}

// UpdateProductSpecLink handles PUT /api/v1/products/:id/spec-links/:linkId.
func (h *SpecTemplatesHandler) UpdateProductSpecLink(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	linkID, ok := parseUUIDParam(c, "linkId")
	if !ok {
		return
	}
	var req usecase.UpdateProductSpecLinkInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.WithRepository(repo).UpdateProductSpecLink(c.Request.Context(), orgID, linkID, req)
	c.JSON(resp.StatusCode, resp)
}

// DeleteProductSpecLink handles DELETE /api/v1/products/:product_id/spec-links/:linkId
// and DELETE /api/v1/products/:product_id/spec-links?link_id=<uuid>.
func (h *SpecTemplatesHandler) DeleteProductSpecLink(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	raw := c.Param("linkId")
	if raw == "" {
		raw = c.Query("link_id")
	}
	if raw == "" {
		raw = c.Query("id")
	}
	linkID, err := uuid.Parse(strings.TrimSpace(raw))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid spec link id", nil))
		return
	}
	resp := h.useCase.WithRepository(repo).DeleteProductSpecLink(c.Request.Context(), orgID, linkID)
	c.JSON(resp.StatusCode, resp)
}

// parseProductIDParam parses the numeric :product_id (or :id) path parameter as product ID.
func parseProductIDParam(c *gin.Context) (int32, bool) {
	raw := strings.TrimSpace(c.Param("product_id"))
	if raw == "" {
		raw = strings.TrimSpace(c.Param("id"))
	}
	id, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid product id", nil))
		return 0, false
	}
	return int32(id), true
}
