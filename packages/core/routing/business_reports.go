package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterBusinessReportRoutes registers cloud business analytics reports.
// All endpoints are tenant-scoped and require reports:view.
func RegisterBusinessReportRoutes(r *gin.RouterGroup, h *handler.BusinessReportsHandler) {
	g := r.Group("/v1/reports")
	g.Use(middleware.RequirePermission("reports:view", "reports:access"))
	{
		g.GET("/sales-summary", h.SalesSummary)
	}
}
