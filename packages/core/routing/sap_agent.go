package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterSAPAgentRoutes(r *gin.RouterGroup, h *handler.SAPControlPlaneHandler) {
	agent := r.Group("/sap/agent")
	agent.Use(middleware.RequireIntegrationEntitlement("sap"))
	{
		agent.GET("/sync-manifest", h.GetAgentSyncManifest)
	}
}
