package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/gin-gonic/gin"
)

func RegisterSAPAgentRoutes(r *gin.RouterGroup, h *handler.SAPControlPlaneHandler) {
	// inherited-auth: AgentAPIKeyMiddleware, TenantMiddleware, RequireSAPEntitlement (mounted in app main)
	agent := r.Group("/sap/agent")
	{
		agent.GET("/sync-manifest", h.GetAgentSyncManifest)
	}
}
