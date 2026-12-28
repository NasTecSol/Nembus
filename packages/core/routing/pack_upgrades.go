package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterPackUpgradeRoutes registers the opt-in LocalePack / SAP pack upgrade API.
func RegisterPackUpgradeRoutes(r *gin.RouterGroup, h *handler.PackUpgradeHandler) {
	// inherited-auth: JWTAuthMiddleware, TenantMiddleware (mounted on /api group)
	g := r.Group("/v1/admin/pack-upgrades")
	{
		g.POST("/preview", middleware.RequirePermission("tax:manage", "accounting:write"), h.Preview)
		g.POST("/apply", middleware.RequirePermission("tax:manage", "accounting:write"), h.Apply)
	}
}
