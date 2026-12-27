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

// WorkOrdersHandler serves ERP work order stage and work order endpoints.
type WorkOrdersHandler struct {
	useCase *usecase.WorkOrderUseCase
}

// NewWorkOrdersHandler constructs a WorkOrdersHandler.
func NewWorkOrdersHandler(uc *usecase.WorkOrderUseCase) *WorkOrdersHandler {
	return &WorkOrdersHandler{useCase: uc}
}

func (h *WorkOrdersHandler) getRepo(c *gin.Context) *repository.Queries {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok || repo == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found in context", nil))
		c.Abort()
		return nil
	}
	return repo
}

// ----- Work order stages -----

// ListWorkOrderStages handles GET /api/v1/work-order-stages.
func (h *WorkOrdersHandler) ListWorkOrderStages(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	resp := h.useCase.WithRepository(repo).ListWorkOrderStages(c.Request.Context(), orgID, queryBool(c, "active_only"))
	c.JSON(resp.StatusCode, resp)
}

// CreateWorkOrderStage handles POST /api/v1/work-order-stages.
func (h *WorkOrdersHandler) CreateWorkOrderStage(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req usecase.CreateWorkOrderStageInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	orgID, ok := authorizeWriteOrg(c, req.OrganizationID)
	if !ok {
		return
	}
	req.OrganizationID = orgID
	resp := h.useCase.WithRepository(repo).CreateWorkOrderStage(c.Request.Context(), req)
	c.JSON(resp.StatusCode, resp)
}

// UpdateWorkOrderStage handles PUT /api/v1/work-order-stages/:id.
func (h *WorkOrdersHandler) UpdateWorkOrderStage(c *gin.Context) {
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
	var req usecase.UpdateWorkOrderStageInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.WithRepository(repo).UpdateWorkOrderStage(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}

// DeleteWorkOrderStage handles DELETE /api/v1/work-order-stages/:id.
func (h *WorkOrdersHandler) DeleteWorkOrderStage(c *gin.Context) {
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
	resp := h.useCase.WithRepository(repo).DeleteWorkOrderStage(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// ----- Work orders -----

// ListWorkOrders handles GET /api/v1/work-orders.
func (h *WorkOrdersHandler) ListWorkOrders(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok {
		return
	}
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	filter := usecase.ListWorkOrdersFilter{OrganizationID: orgID}
	if v := strings.TrimSpace(c.Query("status")); v != "" {
		filter.Status = &v
	}
	if v := strings.TrimSpace(c.Query("stage_code")); v != "" {
		filter.StageCode = &v
	}
	if raw := c.Query("store_id"); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 32); err == nil && n > 0 {
			v := int32(n)
			filter.StoreID = &v
		}
	}
	if raw := c.Query("partner_id"); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 32); err == nil && n > 0 {
			v := int32(n)
			filter.PartnerID = &v
		}
	}
	if raw := c.Query("sales_order_id"); raw != "" {
		if id, err := uuid.Parse(raw); err == nil {
			filter.SalesOrderID = &id
		}
	}
	if raw := c.Query("page"); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 32); err == nil && n > 0 {
			filter.Page = int32(n)
		}
	}
	if raw := c.Query("limit"); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 32); err == nil && n > 0 {
			filter.Limit = int32(n)
		}
	}
	resp := h.useCase.WithRepository(repo).ListWorkOrders(c.Request.Context(), filter)
	c.JSON(resp.StatusCode, resp)
}

// GetWorkOrder handles GET /api/v1/work-orders/:id.
func (h *WorkOrdersHandler) GetWorkOrder(c *gin.Context) {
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
	resp := h.useCase.WithRepository(repo).GetWorkOrder(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// CreateWorkOrder handles POST /api/v1/work-orders.
func (h *WorkOrdersHandler) CreateWorkOrder(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req usecase.CreateWorkOrderInput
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
	resp := h.useCase.WithRepository(repo).CreateWorkOrder(c.Request.Context(), req)
	c.JSON(resp.StatusCode, resp)
}

// UpdateWorkOrder handles PUT /api/v1/work-orders/:id.
func (h *WorkOrdersHandler) UpdateWorkOrder(c *gin.Context) {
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
	var req usecase.UpdateWorkOrderInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	resp := h.useCase.WithRepository(repo).UpdateWorkOrder(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}

// DeleteWorkOrder handles DELETE /api/v1/work-orders/:id.
func (h *WorkOrdersHandler) DeleteWorkOrder(c *gin.Context) {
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
	resp := h.useCase.WithRepository(repo).DeleteWorkOrder(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// TransitionWorkOrderStage handles POST /api/v1/work-orders/:id/transition.
func (h *WorkOrdersHandler) TransitionWorkOrderStage(c *gin.Context) {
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
	var req usecase.TransitionWorkOrderInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		return
	}
	if req.ChangedBy == nil {
		req.ChangedBy = contextInt32UserID(c)
	}
	resp := h.useCase.WithRepository(repo).TransitionStage(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}

// BatchServicePO handles POST /api/v1/work-orders/batch-service-po.
func (h *WorkOrdersHandler) BatchServicePO(c *gin.Context) {
	repo := h.getRepo(c)
	if repo == nil {
		return
	}
	var req usecase.AssignPartnerAndCreateServicePOInput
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
	resp := h.useCase.WithRepository(repo).AssignPartnerAndCreateServicePO(c.Request.Context(), req)
	c.JSON(resp.StatusCode, resp)
}

// ListSalesOrderWorkOrders handles GET /api/v1/sales-orders/:id/work-orders.
func (h *WorkOrdersHandler) ListSalesOrderWorkOrders(c *gin.Context) {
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
	resp := h.useCase.WithRepository(repo).ListWorkOrdersBySalesOrder(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// GetWorkOrderMaterials handles GET /api/v1/work-orders/:id/materials.
func (h *WorkOrdersHandler) GetWorkOrderMaterials(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok { return }
	repo := h.getRepo(c)
	if repo == nil { return }
	id, ok := parseUUIDParam(c, "id")
	if !ok { return }
	resp := h.useCase.WithRepository(repo).GetWorkOrderMaterials(c.Request.Context(), orgID, id)
	c.JSON(resp.StatusCode, resp)
}

// ExplodeWorkOrderMaterials handles POST /api/v1/work-orders/:id/materials/explode.
func (h *WorkOrdersHandler) ExplodeWorkOrderMaterials(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok { return }
	repo := h.getRepo(c)
	if repo == nil { return }
	id, ok := parseUUIDParam(c, "id")
	if !ok { return }
	var req usecase.WorkOrderMaterialPlanInput
	_ = c.ShouldBindJSON(&req)
	if req.ActorID == nil { req.ActorID = contextInt32UserID(c) }
	resp := h.useCase.WithRepository(repo).ExplodeBOMForWorkOrder(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}

// IssueWorkOrderMaterials handles POST /api/v1/work-orders/:id/materials/issue.
func (h *WorkOrdersHandler) IssueWorkOrderMaterials(c *gin.Context) {
	orgID, ok := tenantOrgID(c)
	if !ok { return }
	repo := h.getRepo(c)
	if repo == nil { return }
	id, ok := parseUUIDParam(c, "id")
	if !ok { return }
	var req usecase.WorkOrderMaterialIssueInput
	_ = c.ShouldBindJSON(&req)
	if req.ActorID == nil { req.ActorID = contextInt32UserID(c) }
	resp := h.useCase.WithRepository(repo).IssueWorkOrderMaterials(c.Request.Context(), orgID, id, req)
	c.JSON(resp.StatusCode, resp)
}
