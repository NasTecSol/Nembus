package router

import (
	"github.com/gin-gonic/gin"

	"github.com/NasTecSol/nembus-core/handler"
)

func RegisterSAPMigrationRoutes(r *gin.RouterGroup, h *handler.SAPMigrationHandler) {
	// inherited-auth: AgentAPIKeyMiddleware, TenantMiddleware, RequireSAPEntitlement (mounted in app main)
	migration := r.Group("/migration")
	{
		migration.POST("/batch", h.IngestBatch)
	}
}
