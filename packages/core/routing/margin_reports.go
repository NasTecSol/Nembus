package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterMarginReportRoutes registers cloud margin/P&L/operational reports.
// All endpoints are tenant-scoped and require reports:view.
func RegisterMarginReportRoutes(r *gin.RouterGroup, h *handler.MarginReportsHandler) {
	g := r.Group("/v1/reports")
	g.Use(middleware.RequirePermission("reports:view", "reports:access"))
	{
		g.GET("/product-margins", h.ProductMargins)
		g.GET("/profit-loss-summary", h.ProfitLossSummary)
		g.GET("/inventory-turnover", h.InventoryTurnover)
		g.GET("/discounts", h.Discounts)
		g.GET("/purchases-summary", h.PurchasesSummary)
		g.GET("/suppliers-summary", h.SuppliersSummary)
	}
}
