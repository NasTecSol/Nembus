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

type ChartOfAccountsHandler struct {
	useCase *usecase.ChartOfAccountsUseCase
}

func NewChartOfAccountsHandler(uc *usecase.ChartOfAccountsUseCase) *ChartOfAccountsHandler {
	return &ChartOfAccountsHandler{useCase: uc}
}

func (h *ChartOfAccountsHandler) getRepositoryFromContext(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "repository not found in context"})
		c.Abort()
		return nil
	}
	return repo
}

func parseOrgIDParam(c *gin.Context) (int32, bool) {
	orgIDStr := c.Param("id")
	orgID, err := strconv.ParseInt(orgIDStr, 10, 32)
	if err != nil || orgID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid orgId", nil))
		return 0, false
	}
	return int32(orgID), true
}

type createChartOfAccountRequest struct {
	AccountCode     string `json:"account_code" binding:"required"`
	AccountName     string `json:"account_name" binding:"required"`
	AccountType     string `json:"account_type" binding:"required"`
	ParentAccountID *int32 `json:"parent_account_id"`
	IsActive        bool   `json:"is_active"`
}

type updateChartOfAccountRequest struct {
	AccountName     *string `json:"account_name"`
	AccountType     *string `json:"account_type"`
	ParentAccountID *int32  `json:"parent_account_id"`
	IsActive        *bool   `json:"is_active"`
}

// CreateChartOfAccount POST /api/organizations/:orgId/chart-of-accounts
func (h *ChartOfAccountsHandler) CreateChartOfAccount(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	var req createChartOfAccountRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.CreateChartOfAccount(c.Request.Context(), usecase.CreateChartOfAccountInput{
		OrganizationID:  orgID,
		AccountCode:     req.AccountCode,
		AccountName:     req.AccountName,
		AccountType:     req.AccountType,
		ParentAccountID: req.ParentAccountID,
		IsActive:        req.IsActive,
	})
	c.JSON(resp.StatusCode, resp)
}

// ListChartOfAccounts GET /api/organizations/:orgId/chart-of-accounts
func (h *ChartOfAccountsHandler) ListChartOfAccounts(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	var isActive *bool
	if s := c.Query("is_active"); s != "" {
		v, err := strconv.ParseBool(s)
		if err == nil {
			isActive = &v
		}
	}
	resp := h.useCase.ListChartOfAccounts(c.Request.Context(), orgID, isActive)
	c.JSON(resp.StatusCode, resp)
}

// GetChartOfAccount GET /api/organizations/:orgId/chart-of-accounts/:id
func (h *ChartOfAccountsHandler) GetChartOfAccount(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	resp := h.useCase.GetChartOfAccount(c.Request.Context(), orgID, c.Param("accountId"))
	c.JSON(resp.StatusCode, resp)
}

// UpdateChartOfAccount PATCH /api/organizations/:orgId/chart-of-accounts/:id
func (h *ChartOfAccountsHandler) UpdateChartOfAccount(c *gin.Context) {
	repo := h.getRepositoryFromContext(c)
	if repo == nil {
		return
	}
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		return
	}
	h.useCase.SetRepository(repo)

	var req updateChartOfAccountRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.UpdateChartOfAccount(c.Request.Context(), orgID, c.Param("accountId"), usecase.UpdateChartOfAccountInput{
		AccountName:     req.AccountName,
		AccountType:     req.AccountType,
		ParentAccountID: req.ParentAccountID,
		IsActive:        req.IsActive,
	})
	c.JSON(resp.StatusCode, resp)
}