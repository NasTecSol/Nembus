package handler

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

type BusinessReportsHandler struct{}

func NewBusinessReportsHandler() *BusinessReportsHandler { return &BusinessReportsHandler{} }

func (h *BusinessReportsHandler) poolAndOrg(c *gin.Context) (*pgxpool.Pool, int32, bool) {
	pool, _ := c.Request.Context().Value(middleware.PoolKey).(*pgxpool.Pool)
	if pool == nil {
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "tenant database unavailable", nil))
		return nil, 0, false
	}
	orgID := int32(0)
	if v, exists := c.Get(string(middleware.OrgIDKey)); exists {
		switch n := v.(type) {
		case int32:
			orgID = n
		case int:
			orgID = int32(n)
		case int64:
			orgID = int32(n)
		case float64:
			orgID = int32(n)
		}
	}
	if orgID <= 0 {
		if raw := strings.TrimSpace(c.Query("organization_id")); raw != "" {
			if parsed, err := strconv.ParseInt(raw, 10, 32); err == nil && parsed > 0 {
				orgID = int32(parsed)
			}
		}
	}
	if orgID <= 0 {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "organization context is required", nil))
		return nil, 0, false
	}
	return pool, orgID, true
}

func parseReportDate(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, nil
	}
	t, err := time.Parse("2006-01-02", raw)
	if err != nil {
		return time.Time{}, err
	}
	return t, nil
}

func (h *BusinessReportsHandler) SalesSummary(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	period := usecase.SalesSummaryPeriod(strings.ToLower(strings.TrimSpace(c.DefaultQuery("period", "daily"))))
	dateFrom, err := parseReportDate(c.Query("date_from"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid date_from (expected YYYY-MM-DD)", nil))
		return
	}
	dateTo, err := parseReportDate(c.Query("date_to"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid date_to (expected YYYY-MM-DD)", nil))
		return
	}
	var storeID int32
	if raw := strings.TrimSpace(c.Query("store_id")); raw != "" {
		v, err := strconv.ParseInt(raw, 10, 32)
		if err != nil || v < 0 {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
			return
		}
		storeID = int32(v)
	}

	report, err := usecase.GetSalesSummaryReport(c.Request.Context(), pool, usecase.SalesSummaryFilter{
		OrganizationID: orgID,
		Period:         period,
		DateFrom:       dateFrom,
		DateTo:         dateTo,
		StoreID:        storeID,
	})
	if err != nil {
		switch {
		case errors.Is(err, usecase.ErrBusinessReportValidation):
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
		case errors.Is(err, usecase.ErrComplianceNotFound):
			c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "organization not found", nil))
		default:
			c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to generate sales summary report", nil))
		}
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "sales summary report", report))
}
