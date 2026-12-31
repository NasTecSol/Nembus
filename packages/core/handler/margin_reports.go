package handler

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/NasTecSol/nembus-core/usecase"
	"github.com/NasTecSol/nembus-core/utils"
	"github.com/gin-gonic/gin"
)

type MarginReportsHandler struct{}

func NewMarginReportsHandler() *MarginReportsHandler { return &MarginReportsHandler{} }

func parseMarginPeriod(c *gin.Context, def string) usecase.MarginReportPeriod {
	return usecase.MarginReportPeriod(strings.ToLower(strings.TrimSpace(c.DefaultQuery("period", def))))
}

func parseInt32Query(c *gin.Context, key string) (int32, error) {
	raw := strings.TrimSpace(c.Query(key))
	if raw == "" {
		return 0, nil
	}
	v, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || v < 0 {
		return 0, err
	}
	return int32(v), nil
}

func (h *MarginReportsHandler) ProductMargins(c *gin.Context) {
	pool, orgID, ok := (&BusinessReportsHandler{}).poolAndOrg(c)
	if !ok {
		return
	}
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
	storeID, err := parseInt32Query(c, "store_id")
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}
	categoryID, err := parseInt32Query(c, "category_id")
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid category_id", nil))
		return
	}
	report, err := usecase.GetProductMarginReport(c.Request.Context(), pool, usecase.ProductMarginFilter{
		OrganizationID: orgID,
		Period:         parseMarginPeriod(c, "monthly"),
		DateFrom:       dateFrom,
		DateTo:         dateTo,
		StoreID:        storeID,
		CategoryID:     categoryID,
	})
	if err != nil {
		h.writeErr(c, err, "failed to generate product margins report")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "product margins report", report))
}

func (h *MarginReportsHandler) ProfitLossSummary(c *gin.Context) {
	pool, orgID, ok := (&BusinessReportsHandler{}).poolAndOrg(c)
	if !ok {
		return
	}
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
	storeID, err := parseInt32Query(c, "store_id")
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return
	}
	report, err := usecase.GetProfitLossSummaryReport(c.Request.Context(), pool, usecase.ProfitLossFilter{
		OrganizationID: orgID,
		Period:         parseMarginPeriod(c, "monthly"),
		DateFrom:       dateFrom,
		DateTo:         dateTo,
		StoreID:        storeID,
	})
	if err != nil {
		h.writeErr(c, err, "failed to generate profit and loss summary")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "profit and loss summary", report))
}

func (h *MarginReportsHandler) simpleFilter(c *gin.Context, orgID int32, defaultPeriod string) (usecase.SimpleReportFilter, bool) {
	dateFrom, err := parseReportDate(c.Query("date_from"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid date_from (expected YYYY-MM-DD)", nil))
		return usecase.SimpleReportFilter{}, false
	}
	dateTo, err := parseReportDate(c.Query("date_to"))
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid date_to (expected YYYY-MM-DD)", nil))
		return usecase.SimpleReportFilter{}, false
	}
	storeID, err := parseInt32Query(c, "store_id")
	if err != nil {
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, "invalid store_id", nil))
		return usecase.SimpleReportFilter{}, false
	}
	return usecase.SimpleReportFilter{
		OrganizationID: orgID,
		Period:         parseMarginPeriod(c, defaultPeriod),
		DateFrom:       dateFrom,
		DateTo:         dateTo,
		StoreID:        storeID,
	}, true
}

func (h *MarginReportsHandler) InventoryTurnover(c *gin.Context) {
	pool, orgID, ok := (&BusinessReportsHandler{}).poolAndOrg(c)
	if !ok {
		return
	}
	f, ok := h.simpleFilter(c, orgID, "monthly")
	if !ok {
		return
	}
	report, err := usecase.GetInventoryTurnoverReport(c.Request.Context(), pool, f)
	if err != nil {
		h.writeErr(c, err, "failed to generate inventory turnover report")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "inventory turnover report", report))
}

func (h *MarginReportsHandler) Discounts(c *gin.Context) {
	pool, orgID, ok := (&BusinessReportsHandler{}).poolAndOrg(c)
	if !ok {
		return
	}
	f, ok := h.simpleFilter(c, orgID, "monthly")
	if !ok {
		return
	}
	report, err := usecase.GetDiscountsReport(c.Request.Context(), pool, f)
	if err != nil {
		h.writeErr(c, err, "failed to generate discounts report")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "discounts report", report))
}

func (h *MarginReportsHandler) PurchasesSummary(c *gin.Context) {
	pool, orgID, ok := (&BusinessReportsHandler{}).poolAndOrg(c)
	if !ok {
		return
	}
	f, ok := h.simpleFilter(c, orgID, "monthly")
	if !ok {
		return
	}
	report, err := usecase.GetPurchasesSummaryReport(c.Request.Context(), pool, f)
	if err != nil {
		h.writeErr(c, err, "failed to generate purchases summary report")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "purchases summary report", report))
}

func (h *MarginReportsHandler) SuppliersSummary(c *gin.Context) {
	pool, orgID, ok := (&BusinessReportsHandler{}).poolAndOrg(c)
	if !ok {
		return
	}
	f, ok := h.simpleFilter(c, orgID, "monthly")
	if !ok {
		return
	}
	report, err := usecase.GetSuppliersSummaryReport(c.Request.Context(), pool, f)
	if err != nil {
		h.writeErr(c, err, "failed to generate suppliers summary report")
		return
	}
	c.JSON(http.StatusOK, utils.NewResponse(utils.CodeOK, "suppliers summary report", report))
}

func (h *MarginReportsHandler) writeErr(c *gin.Context, err error, fallback string) {
	switch {
	case errors.Is(err, usecase.ErrBusinessReportValidation):
		c.JSON(http.StatusBadRequest, utils.NewResponse(utils.CodeBadReq, err.Error(), nil))
	case errors.Is(err, usecase.ErrComplianceNotFound):
		c.JSON(http.StatusNotFound, utils.NewResponse(utils.CodeNotFound, "organization not found", nil))
	default:
		c.JSON(http.StatusInternalServerError, utils.NewResponse(utils.CodeError, fallback, nil))
	}
}
