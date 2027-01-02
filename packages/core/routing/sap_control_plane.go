package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterSAPControlPlaneRoutes(r *gin.RouterGroup, h *handler.SAPControlPlaneHandler) {
	cp := r.Group("/v1/sap/control-panel")
	cp.Use(middleware.RequireIntegrationEntitlement("sap"))
	{
		cp.GET("/sync-scope", middleware.RequirePermission("sap:view", "sap:access"), h.ListSyncScope)
		cp.PUT("/sync-scope/:domain", middleware.RequirePermission("sap:update", "sap:manage"), h.UpdateSyncScope)

		cp.GET("/approvals", middleware.RequirePermission("sap:view", "sap:access"), h.ListApprovals)
		cp.PUT("/approvals/:domain/:action", middleware.RequirePermission("sap:update", "sap:manage"), h.UpdateApproval)

		cp.GET("/agent-health", middleware.RequirePermission("sap:view", "sap:access"), h.ListAgentHealth)
		// Backward-compatible alias for clients that still call /health.
		cp.GET("/health", middleware.RequirePermission("sap:view", "sap:access"), h.ListAgentHealth)
		cp.POST("/agent/heartbeat", middleware.RequirePermission("sap:update", "sap:manage"), h.RecordHeartbeat)

		cp.GET("/quarantine", middleware.RequirePermission("sap:view", "sap:access"), h.ListQuarantine)
		cp.POST("/quarantine/:id/resolve", middleware.RequirePermission("sap:update", "sap:manage"), h.ResolveQuarantine)

		cp.GET("/reconciliation", middleware.RequirePermission("sap:view", "sap:access"), h.ReconciliationSummary)
	}
}
