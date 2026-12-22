package handler

import (
	"net/http"
	"strconv"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/gin-gonic/gin"
)

type CostCentersHandler struct {
	useCase *usecase.CostCentersUseCase
}

func NewCostCentersHandler(uc *usecase.CostCentersUseCase) *CostCentersHandler {
	return &CostCentersHandler{useCase: uc}
}

func (h *CostCentersHandler) CreateCostCenter(c *gin.Context) {
	var input usecase.CreateCostCenterInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid request body", nil))
		return
	}

	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	input.OrganizationID = orgID
	repo := h.getRepo(c)
	if repo == nil {
		return
	}

	created, err := h.useCase.CreateCostCenter(c.Request.Context(), repo, input)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusCreated, utils.NewResponse(utils.CodeCreated, "Cost center created", created))
}

func (h *CostCentersHandler) ListCostCenters(c *gin.Context) {
	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	var isActive *bool
	if s := c.Query("is_active"); s != "" {
		if v, err := strconv.ParseBool(s); err == nil {
			isActive = &v
		}
	}

	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	list, err := h.useCase.ListCostCenters(c.Request.Context(), repo, orgID, isActive)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Success", list))
}

func (h *CostCentersHandler) UpdateCostCenter(c *gin.Context) {
	costCenterIDStr := c.Param("costCenterId")
	costCenterID, _ := strconv.ParseInt(costCenterIDStr, 10, 32)
	if costCenterID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid cost center ID", nil))
		return
	}

	var input usecase.UpdateCostCenterInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid request body", nil))
		return
	}

	orgID, ok := parseOrgIDParam(c)
	if !ok {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "Invalid Organization ID", nil))
		return
	}
	input.OrganizationID = orgID
	input.ID = int32(costCenterID)

	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	updated, err := h.useCase.UpdateCostCenter(c.Request.Context(), repo, input)
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "Success", updated))
}

func (h *CostCentersHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}
