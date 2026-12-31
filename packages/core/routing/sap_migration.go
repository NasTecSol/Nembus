package router

import (
	"github.com/gin-gonic/gin"

	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
)

func RegisterSAPMigrationRoutes(r *gin.RouterGroup, h *handler.SAPMigrationHandler) {
	migration := r.Group("/migration")
	migration.Use(middleware.RequireIntegrationEntitlement("sap"))
	{
		migration.POST("/batch", h.IngestBatch)
	}
}
