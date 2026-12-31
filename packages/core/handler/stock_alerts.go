package handler

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type StockAlertsHandler struct{}

func NewStockAlertsHandler() *StockAlertsHandler { return &StockAlertsHandler{} }

func (h *StockAlertsHandler) poolAndOrg(c *gin.Context) (*pgxpool.Pool, int32, bool) {
	return (&BusinessReportsHandler{}).poolAndOrg(c)
}

func (h *StockAlertsHandler) repoOrgUser(c *gin.Context) (*repository.Queries, int32, int32, bool) {
	repo, ok := c.Request.Context().Value(middleware.RepoKey).(*repository.Queries)
	if !ok {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "repository not found", nil))
		return nil, 0, 0, false
	}
	org, ok := middleware.GetOrganizationIDFromContext(c)
	if !ok || org <= 0 {
		c.JSON(http.StatusUnauthorized, utils.NewResponse(utils.CodeUnauthorized, "organization claim missing", nil))
		return nil, 0, 0, false
	}
	uid, ok := middleware.GetUserIDFromContext(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, utils.NewResponse(utils.CodeUnauthorized, "user claim missing", nil))
		return nil, 0, 0, false
	}
	n, err := strconv.ParseInt(uid, 10, 32)
	if err != nil || n <= 0 {
		c.JSON(http.StatusUnauthorized, utils.NewResponse(utils.CodeUnauthorized, "invalid user claim", nil))
		return nil, 0, 0, false
	}
	return repo, org, int32(n), true
}

func (h *StockAlertsHandler) writeErr(c *gin.Context, err error, fallback string) {
	switch {
	case errors.Is(err, usecase.ErrStockAlertValidation), errors.Is(err, usecase.ErrBusinessReportValidation):
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
	default:
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, fallback, nil))
	}
}

// GetStockAlerts godoc
// @Summary      Low-stock and out-of-stock alerts
// @Description  Evaluates current inventory_stock against product/store reorder thresholds.
// @Tags         inventory
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id header string false "Tenant identifier"
// @Param        store_id    query  int    false "Store ID filter"
// @Param        severity    query  string false "out_of_stock|low_stock|all" default(all)
// @Success      200 {object} utils.ApiResponse
// @Failure      400 {object} utils.ApiResponse
// @Failure      500 {object} utils.ApiResponse
// @Router       /api/v1/inventory/stock-alerts [get]
func (h *StockAlertsHandler) GetStockAlerts(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	storeID, err := parseInt32Query(c, "store_id")
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}
	severity := strings.ToLower(strings.TrimSpace(c.DefaultQuery("severity", "all")))
	report, err := usecase.GetStockAlerts(c.Request.Context(), pool, usecase.StockAlertFilter{
		OrganizationID: orgID,
		StoreID:        storeID,
		Severity:       usecase.StockAlertSeverity(severity),
	})
	if err != nil {
		h.writeErr(c, err, "failed to evaluate stock alerts")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "stock alerts", report))
}

// UpdateStockAlertThresholds godoc
// @Summary      Update product/store reorder thresholds
// @Description  Batch or single threshold update for stock alert evaluation.
// @Tags         inventory
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id header string false "Tenant identifier"
// @Param        body body usecase.UpdateStockAlertThresholdsRequest true "Threshold updates"
// @Success      200 {object} utils.ApiResponse
// @Failure      400 {object} utils.ApiResponse
// @Failure      500 {object} utils.ApiResponse
// @Router       /api/v1/inventory/stock-alerts/thresholds [put]
func (h *StockAlertsHandler) UpdateStockAlertThresholds(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	var req usecase.UpdateStockAlertThresholdsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid request body", nil))
		return
	}
	res, err := usecase.UpdateStockAlertThresholds(c.Request.Context(), pool, orgID, req)
	if err != nil {
		h.writeErr(c, err, "failed to update stock alert thresholds")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "stock alert thresholds updated", res))
}

// ListInbox godoc
// @Summary      List notification inbox
// @Description  Returns unread/recent stock alerts & periodic digest cards for the current user.
// @Tags         notifications
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id header string false "Tenant identifier"
// @Param        limit query int false "Limit" default(20)
// @Param        offset query int false "Offset" default(0)
// @Param        unread_only query bool false "Only unread items"
// @Success      200 {object} utils.ApiResponse
// @Router       /api/v1/notifications/inbox [get]
func (h *StockAlertsHandler) ListInbox(c *gin.Context) {
	repo, orgID, userID, ok := h.repoOrgUser(c)
	if !ok {
		return
	}
	limit := int32(20)
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			limit = int32(n)
		}
	}
	offset := int32(0)
	if raw := strings.TrimSpace(c.Query("offset")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = int32(n)
		}
	}
	unreadOnly := false
	if raw := strings.TrimSpace(c.Query("unread_only")); raw != "" {
		if b, err := strconv.ParseBool(raw); err == nil {
			unreadOnly = b
		}
	}
	resp, err := usecase.ListNotificationInbox(c.Request.Context(), repo, orgID, userID, limit, offset, unreadOnly)
	if err != nil {
		h.writeErr(c, err, "failed to list notification inbox")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "notification inbox", resp))
}

// EvaluateAlerts godoc
// @Summary      Evaluate stock alerts and sales/margin digests
// @Description  Idempotent evaluation emitting low-stock & digest notifications without duplicate spam.
// @Tags         notifications
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        x-tenant-id header string false "Tenant identifier"
// @Param        body body usecase.EvaluateAlertsRequest false "Evaluation options"
// @Success      200 {object} utils.ApiResponse
// @Router       /api/v1/notifications/inbox/evaluate-alerts [post]
func (h *StockAlertsHandler) EvaluateAlerts(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	repo, _, userID, ok := h.repoOrgUser(c)
	if !ok {
		return
	}
	var req usecase.EvaluateAlertsRequest
	_ = c.ShouldBindJSON(&req) // optional body
	resp, err := usecase.EvaluateStockAlertsAndDigests(c.Request.Context(), pool, repo, orgID, userID, req)
	if err != nil {
		h.writeErr(c, err, "failed to evaluate alerts")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "alerts evaluated", resp))
}

// MarkInboxRead godoc
// @Summary      Mark inbox notification as read
// @Description  Marks a notification as read for the current user.
// @Tags         notifications
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Notification ID (UUID)"
// @Success      200 {object} utils.ApiResponse
// @Router       /api/v1/notifications/inbox/{id}/read [post]
func (h *StockAlertsHandler) MarkInboxRead(c *gin.Context) {
	repo, orgID, userID, ok := h.repoOrgUser(c)
	if !ok {
		return
	}
	notifID, err := uuid.Parse(strings.TrimSpace(c.Param("id")))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid notification id", nil))
		return
	}
	item, err := usecase.MarkInboxNotificationRead(c.Request.Context(), repo, orgID, userID, notifID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to mark notification as read", nil))
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "notification marked as read", item))
}
