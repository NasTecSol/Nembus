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

// ComplianceReportsHandler exposes country-isolated statutory compliance reports.
type ComplianceReportsHandler struct{}

func NewComplianceReportsHandler() *ComplianceReportsHandler {
	return &ComplianceReportsHandler{}
}

func (h *ComplianceReportsHandler) poolAndOrg(c *gin.Context) (*pgxpool.Pool, int32, bool) {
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

func (h *ComplianceReportsHandler) reportFilter(c *gin.Context, orgID int32) (usecase.ComplianceReportFilter, bool) {
	filter := usecase.ComplianceReportFilter{OrganizationID: orgID}
	now := time.Now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if raw := strings.TrimSpace(c.Query("date_from")); raw != "" {
		t, err := time.Parse("2006-01-02", raw)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid date_from (expected YYYY-MM-DD)", nil))
			return usecase.ComplianceReportFilter{}, false
		}
		filter.DateFrom = t
	}
	if raw := strings.TrimSpace(c.Query("date_to")); raw != "" {
		t, err := time.Parse("2006-01-02", raw)
		if err != nil {
			c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid date_to (expected YYYY-MM-DD)", nil))
			return usecase.ComplianceReportFilter{}, false
		}
		filter.DateTo = t
	}
	if filter.DateFrom.IsZero() && filter.DateTo.IsZero() {
		filter.DateFrom = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
		filter.DateTo = today
	} else if filter.DateTo.IsZero() {
		filter.DateTo = today
	}
	if filter.DateTo.Before(filter.DateFrom) {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "date_from must be on or before date_to", nil))
		return usecase.ComplianceReportFilter{}, false
	}
	return filter, true
}

func writeComplianceReportError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, usecase.ErrComplianceValidation):
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
	case errors.Is(err, usecase.ErrComplianceCountryMismatch):
		c.JSON(http.StatusForbidden, utils.NewResponse(utils.CodeForbidden, "report is not available for this country", nil))
	case errors.Is(err, usecase.ErrComplianceNotFound):
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "organization not found", nil))
	default:
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, "failed to generate compliance report", nil))
	}
}

// Available handles GET /api/v1/reports/compliance/available.
func (h *ComplianceReportsHandler) Available(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	res, err := usecase.GetAvailableComplianceReports(c.Request.Context(), pool, orgID)
	if err != nil {
		writeComplianceReportError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "compliance reports available", res))
}

// VATReturn handles GET /api/v1/reports/compliance/vat-return (SA — ZATCA).
func (h *ComplianceReportsHandler) VATReturn(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	filter, ok := h.reportFilter(c, orgID)
	if !ok {
		return
	}
	res, err := usecase.GetComplianceVATReturn(c.Request.Context(), pool, filter)
	if err != nil {
		writeComplianceReportError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "ZATCA VAT return summary", res))
}

// BilingualFinancials handles GET /api/v1/reports/compliance/bilingual-financials (SA).
func (h *ComplianceReportsHandler) BilingualFinancials(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	filter, ok := h.reportFilter(c, orgID)
	if !ok {
		return
	}
	res, err := usecase.GetBilingualFinancialReport(c.Request.Context(), pool, filter)
	if err != nil {
		writeComplianceReportError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "bilingual trial balance and balance sheet", res))
}

// FBRSalesTax handles GET /api/v1/reports/compliance/fbr-sales-tax (PK).
func (h *ComplianceReportsHandler) FBRSalesTax(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	filter, ok := h.reportFilter(c, orgID)
	if !ok {
		return
	}
	res, err := usecase.GetFBRSalesTaxReconciliation(c.Request.Context(), pool, filter)
	if err != nil {
		writeComplianceReportError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "FBR monthly sales tax reconciliation", res))
}

// ProvincialTax handles GET /api/v1/reports/compliance/provincial-tax (PK).
func (h *ComplianceReportsHandler) ProvincialTax(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	filter, ok := h.reportFilter(c, orgID)
	if !ok {
		return
	}
	res, err := usecase.GetProvincialTaxBreakdown(c.Request.Context(), pool, filter)
	if err != nil {
		writeComplianceReportError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "provincial services tax breakdown", res))
}

// WHTLedger handles GET /api/v1/reports/compliance/wht-ledger (PK).
func (h *ComplianceReportsHandler) WHTLedger(c *gin.Context) {
	pool, orgID, ok := h.poolAndOrg(c)
	if !ok {
		return
	}
	filter, ok := h.reportFilter(c, orgID)
	if !ok {
		return
	}
	res, err := usecase.GetWHTDeductionLedger(c.Request.Context(), pool, filter)
	if err != nil {
		writeComplianceReportError(c, err)
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "WHT deduction ledger", res))
}
