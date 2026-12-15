package handler

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils" // Assuming your NewResponse is here

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
)

func parseDefaultTaxCategoryID(raw json.RawMessage) (pgtype.Int4, bool, error) {
	if len(raw) == 0 {
		return pgtype.Int4{}, false, nil
	}
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return pgtype.Int4{}, true, nil
	}
	var id int32
	if err := json.Unmarshal(raw, &id); err != nil || id <= 0 {
		return pgtype.Int4{}, true, strconv.ErrSyntax
	}
	return pgtype.Int4{Int32: id, Valid: true}, true, nil
}

// OrganizationHandler holds the use case
type OrganizationHandler struct {
	useCase *usecase.OrganizationUseCase
}

// NewOrganizationHandler creates a new handler instance
func NewOrganizationHandler(uc *usecase.OrganizationUseCase) *OrganizationHandler {
	return &OrganizationHandler{
		useCase: uc,
	}
}

// getRepositoryFromContext extracts repository from Gin context
func (h *OrganizationHandler) getRepositoryFromContext(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		c.Abort()
		return nil
	}
	return repo
}

// CreateOrganization handles POST /organizations
// @Summary      Create a new organization
// @Description  Create a new organization with required name and code
// @Tags         organizations
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id  header    string  true  "Tenant identifier"
// @Param        Authorization  header    string  true  "Bearer token"
// @Param        organization      body      CreateOrganizationRequest  true  "Organization data"
// @Success      201  {object}  OrganizationResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/organizations [post]
func (h *OrganizationHandler) CreateOrganization(c *gin.Context) {
	// Get repository from context and set it on use case
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found", nil))
		return
	}
	h.useCase.SetRepository(repo)

	// Bind JSON input
	var req CreateOrganizationRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request: "+err.Error(), nil))
		return
	}
	defaultTaxCategoryID, _, err := parseDefaultTaxCategoryID(req.DefaultTaxCategoryID)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid default_tax_category_id", nil))
		return
	}
	var defaultTaxCategoryIDPtr *int32
	if defaultTaxCategoryID.Valid {
		defaultTaxCategoryIDPtr = &defaultTaxCategoryID.Int32
	}

	// Call UseCase
	resp := h.useCase.CreateOrganization(
		c.Request.Context(),
		req.Name,
		req.Code,
		req.LegalName,
		req.TaxID,
		req.CurrencyCode,
		req.FiscalYearVariant,
		req.IsActive,
		defaultTaxCategoryIDPtr,
	)

	// Respond with the standard response
	c.JSON(resp.StatusCode, resp)

}

// GetOrganization handles GET /organizations/:id
// @Summary      Get organization by ID
// @Description  Retrieve a specific organization by its ID
// @Tags         organizations
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id  header    string  true  "Tenant identifier"
// @Param        Authorization  header    string  true  "Bearer token"
// @Param        id            path      string  true  "Organization ID"
// @Success      200  {object}  OrganizationResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      404  {object}  ErrorResponse
// @Router       /api/organizations/{id} [get]
func (h *OrganizationHandler) GetOrganization(c *gin.Context) {
	// Get repository from context and set it on use case
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found", nil))
		return
	}
	h.useCase.SetRepository(repo)

	id := c.Param("id")

	// Call UseCase
	resp := h.useCase.GetOrganization(c.Request.Context(), id)
	// Return the standard response
	c.JSON(resp.StatusCode, resp)
}

// GetOrganizationByCode handles GET /organizations/code/:code
// @Summary      Get organization by code
// @Description  Retrieve a specific organization by its code
// @Tags         organizations
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id  header    string  true  "Tenant identifier"
// @Param        Authorization  header    string  true  "Bearer token"
// @Param        code            path      string  true  "Organization code"
// @Success      200  {object}  OrganizationResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      404  {object}  ErrorResponse
// @Router       /api/organizations/code/{code} [get]
func (h *OrganizationHandler) GetOrganizationByCode(c *gin.Context) {
	// Get repository from context and set it on use case
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	code := c.Param("code")
	org := h.useCase.GetOrganizationByCode(c.Request.Context(), code)
	if org.StatusCode != http.StatusOK {
		c.JSON(org.StatusCode, org.Message)
		return
	}

	c.JSON(http.StatusOK, org)
}

// ListOrganizations handles GET /organizations
// @Summary      List all organizations
// @Description  Retrieve a list of all organizations for the tenant
// @Tags         organizations
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id  header    string  true  "Tenant identifier"
// @Param        Authorization  header    string  true  "Bearer token"
// @Param        limit         query     int     false "Limit number of results"
// @Param        offset        query     int     false "Offset for pagination"
// @Param        is_active     query     bool    false "Filter by active status"
// @Success      200  {array}   OrganizationResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/organizations [get]
func (h *OrganizationHandler) ListOrganizations(c *gin.Context) {
	// Get repository from context and set it on use case
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		c.JSON(http.StatusInternalServerError,
			utils.NewResponse(utils.CodeError, "repository not found", nil),
		)
		return
	}
	h.useCase.SetRepository(repo)

	// Parse query parameters
	limitStr := c.DefaultQuery("limit", "100")
	offsetStr := c.DefaultQuery("offset", "0")
	isActiveStr := c.Query("is_active")

	limit, err := strconv.ParseInt(limitStr, 10, 32)
	if err != nil {
		limit = 100
	}

	offset, err := strconv.ParseInt(offsetStr, 10, 32)
	if err != nil {
		offset = 0
	}

	var isActive *bool
	if isActiveStr != "" {
		active, err := strconv.ParseBool(isActiveStr)
		if err == nil {
			isActive = &active
		}
	}

	resp := h.useCase.ListOrganizations(
		c.Request.Context(),
		int32(limit),
		int32(offset),
		isActive,
	)

	c.JSON(http.StatusOK, resp)
}

// UpdateOrganization handles PUT /organizations/:id
// @Summary      Update an organization
// @Description  Update an existing organization by its ID
// @Tags         organizations
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id  header    string  true  "Tenant identifier"
// @Param        Authorization  header    string  true  "Bearer token"
// @Param        id            path      string  true  "Organization ID"
// @Param        organization      body      UpdateOrganizationRequest  true  "Organization data"
// @Success      200  {object}  OrganizationResponse
// @Failure      400  {object}  ErrorResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      404  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/organizations/{id} [put]
func (h *OrganizationHandler) UpdateOrganization(c *gin.Context) {
	// Get repository from context and set it on use case
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	h.useCase.SetRepository(repo)

	id := c.Param("id")

	// Bind JSON input
	var req UpdateOrganizationRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request: "+err.Error(), nil))
		return
	}
	defaultTaxCategoryID, setDefaultTaxCategoryID, err := parseDefaultTaxCategoryID(req.DefaultTaxCategoryID)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid default_tax_category_id", nil))
		return
	}

	// Call UseCase
	// Call UseCase
	resp := h.useCase.UpdateOrganization(
		c.Request.Context(),
		id,
		req.Name,
		req.LegalName,
		req.TaxID,
		req.CurrencyCode,
		req.FiscalYearVariant,
		req.IsActive,
		req.Metadata,
		defaultTaxCategoryID,
		setDefaultTaxCategoryID,
	)

	// Respond with the standard response
	c.JSON(resp.StatusCode, resp)
}

// DeleteOrganization handles DELETE /organizations/:id
// @Summary      Delete an organization
// @Description  Delete an organization by its ID
// @Tags         organizations
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id  header    string  true  "Tenant identifier"
// @Param        Authorization  header    string  true  "Bearer token"
// @Param        id            path      string  true  "Organization ID"
// @Success      200  {object}  SuccessResponse
// @Failure      401  {object}  ErrorResponse
// @Failure      404  {object}  ErrorResponse
// @Failure      500  {object}  ErrorResponse
// @Router       /api/organizations/{id} [delete]
func (h *OrganizationHandler) DeleteOrganization(c *gin.Context) {
	// Get repository from context and set it on use case
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found", nil))
		return
	}
	h.useCase.SetRepository(repo)

	id := c.Param("id")

	// Call UseCase
	resp := h.useCase.DeleteOrganization(c.Request.Context(), id)
	if resp.StatusCode != http.StatusOK {
		c.JSON(resp.StatusCode, resp)
		return
	}

	// Return the standard response
	c.JSON(resp.StatusCode, resp)
}
