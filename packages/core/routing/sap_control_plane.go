package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterSAPControlPlaneRoutes(r *gin.RouterGroup, h *handler.SAPControlPlaneHandler) {
	// inherited-auth: JWTAuthMiddleware, TenantMiddleware (mounted on /api group)
	cp := r.Group("/v1/sap/control-panel")
	cp.Use(middleware.RequireSAPEntitlement())
	{
		cp.GET("/sync-scope", middleware.RequirePermission("sap", "view"), h.ListSyncScope)
		cp.PUT("/sync-scope/:domain", middleware.RequirePermission("sap", "update"), h.UpdateSyncScope)

		cp.GET("/approvals", middleware.RequirePermission("sap", "view"), h.ListApprovals)
		cp.PUT("/approvals/:domain/:action", middleware.RequirePermission("sap", "update"), h.UpdateApproval)

		cp.GET("/agent-health", middleware.RequirePermission("sap", "view"), h.ListAgentHealth)
		cp.POST("/agent/heartbeat", middleware.RequirePermission("sap", "update"), h.RecordHeartbeat)

		cp.GET("/quarantine", middleware.RequirePermission("sap", "view"), h.ListQuarantine)
		cp.POST("/quarantine/:id/resolve", middleware.RequirePermission("sap", "update"), h.ResolveQuarantine)

		cp.GET("/reconciliation", middleware.RequirePermission("sap", "view"), h.ReconciliationSummary)
	}
}
