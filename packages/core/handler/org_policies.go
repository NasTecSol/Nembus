package handler

import (
	"encoding/json"
	"net/http"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
)

type OrgPoliciesHandler struct {
	useCase *usecase.OrgPoliciesUseCase
}

func NewOrgPoliciesHandler(uc *usecase.OrgPoliciesUseCase) *OrgPoliciesHandler {
	return &OrgPoliciesHandler{useCase: uc}
}

func (h *OrgPoliciesHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

type updateOrgPolicyRequest struct {
	Value json.RawMessage `json:"value" binding:"required"`
}

// orgPolicyTargetOrg resolves :id and rejects cross-organization access (IDOR).
func orgPolicyTargetOrg(c *gin.Context) (int32, bool) {
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return 0, false
	}
	if caller, hasOrg := middleware.GetOrganizationIDFromContext(c); hasOrg && caller > 0 && caller != orgID {
		c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "organization does not match authenticated organization", nil))
		return 0, false
	}
	return orgID, true
}

func (h *OrgPoliciesHandler) ListOrgPolicies(c *gin.Context) {
	orgID, ok := orgPolicyTargetOrg(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	items, err := h.useCase.ListOrgPolicies(c.Request.Context(), repo, orgID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Organization policies retrieved", items))
}

func (h *OrgPoliciesHandler) UpdateOrgPolicy(c *gin.Context) {
	orgID, ok := orgPolicyTargetOrg(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req updateOrgPolicyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	updated, err := h.useCase.UpdateOrgPolicy(c.Request.Context(), repo, orgID, c.Param("policyKey"), req.Value)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Organization policy updated", updated))
}
