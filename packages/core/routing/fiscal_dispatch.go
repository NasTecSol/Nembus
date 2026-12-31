package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterFiscalDispatchRoutes mounts regime-agnostic fiscal dispatch endpoints.
// Dispatch is driven by tenant_fiscal_config.fiscal_regime (ZATCA/FBR/noop) and
// gated by the tenant's active integration packs (organizations.enabled_integrations),
// with no country conditionals in core invoicing.
func RegisterFiscalDispatchRoutes(rg *gin.RouterGroup, h *handler.FiscalDispatchHandler) {
	g := rg.Group("/v1/fiscal")
	g.GET("/config/validate", middleware.RequirePermission("tax:manage", "accounting:read"), h.ValidateConfig)
	g.GET("/submissions/:submissionId/status", middleware.RequirePermission("tax:manage", "accounting:read"), h.CheckStatus)
}
