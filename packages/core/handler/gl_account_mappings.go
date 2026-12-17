package handler

import (
	"net/http"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
)

type GlAccountMappingsHandler struct {
	useCase *usecase.GlAccountMappingsUseCase
}

func NewGlAccountMappingsHandler(uc *usecase.GlAccountMappingsUseCase) *GlAccountMappingsHandler {
	return &GlAccountMappingsHandler{useCase: uc}
}

func (h *GlAccountMappingsHandler) getRepositoryFromContext(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		c.Abort()
		return nil
	}
	return repo
}

type createGlAccountMappingRequest struct {
	MappingType string `json:"mapping_type" binding:"required"`
	StoreID     *int32 `json:"store_id"`
	GlAccountID int32  `json:"gl_account_id" binding:"required"`
}

type updateGlAccountMappingRequest struct {
	MappingType *string `json:"mapping_type"`
	StoreID     *int32  `json:"store_id"`
	GlAccountID *int32  `json:"gl_account_id"`
}

func (h *GlAccountMappingsHandler) CreateGlAccountMapping(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	var req createGlAccountMappingRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.CreateGlAccountMapping(c.Request.Context(), usecase.CreateGlAccountMappingInput{
		OrganizationID: orgID,
		MappingType:    req.MappingType,
		StoreID:        req.StoreID,
		GlAccountID:    req.GlAccountID,
	})
	c.JSON(resp.StatusCode, resp)
}

func (h *GlAccountMappingsHandler) ListGlAccountMappings(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	resp := h.useCase.ListGlAccountMappings(c.Request.Context(), orgID)
	c.JSON(resp.StatusCode, resp)
}

func (h *GlAccountMappingsHandler) UpdateGlAccountMapping(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	var req updateGlAccountMappingRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.UpdateGlAccountMapping(c.Request.Context(), orgID, c.Param("mappingId"), usecase.UpdateGlAccountMappingInput{
		MappingType: req.MappingType,
		StoreID:     req.StoreID,
		GlAccountID: req.GlAccountID,
	})
	c.JSON(resp.StatusCode, resp)
}

func (h *GlAccountMappingsHandler) DeleteGlAccountMapping(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	resp := h.useCase.DeleteGlAccountMapping(c.Request.Context(), orgID, c.Param("mappingId"))
	c.JSON(resp.StatusCode, resp)
}