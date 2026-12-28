package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterComplianceReportRoutes registers the country-isolated statutory
// compliance reporting API under /api/v1/reports/compliance.
func RegisterComplianceReportRoutes(r *gin.RouterGroup, h *handler.ComplianceReportsHandler) {
	// inherited-auth: JWTAuthMiddleware, TenantMiddleware (mounted on /api group)
	g := r.Group("/v1/reports/compliance")
	{
		perm := middleware.RequirePermission("reports:access", "accounting:access", "reports:view", "accounting:read")
		g.GET("/available", perm, h.Available)
		g.GET("/vat-return", middleware.RequirePermission("reports:access", "accounting:access", "accounting:read", "tax:manage"), h.VATReturn)
		g.GET("/bilingual-financials", middleware.RequirePermission("reports:access", "accounting:access", "accounting:read"), h.BilingualFinancials)
		g.GET("/fbr-sales-tax", middleware.RequirePermission("reports:access", "accounting:access", "accounting:read", "tax:manage"), h.FBRSalesTax)
		g.GET("/provincial-tax", middleware.RequirePermission("reports:access", "accounting:access", "accounting:read", "tax:manage"), h.ProvincialTax)
		g.GET("/wht-ledger", middleware.RequirePermission("reports:access", "accounting:access", "accounting:read", "tax:manage"), h.WHTLedger)
	}
}
