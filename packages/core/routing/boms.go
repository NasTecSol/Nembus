package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterBOMRoutes registers BOM template & BOM line routes under an
// authenticated /api/v1 tenant group.
func RegisterBOMRoutes(r *gin.RouterGroup, h *handler.BOMHandler) {
	readPerm := middleware.RequirePermission(
		"products:view", "products:access",
		"inventory:view", "inventory:access",
		"manufacturing:view", "manufacturing:access",
	)
	writePerm := middleware.RequirePermission(
		"products:create", "products:update",
		"inventory:create", "inventory:update",
		"manufacturing:create", "manufacturing:update",
	)
	boms := r.Group("/boms")
	{
		boms.GET("", readPerm, h.ListBOMTemplates)
		boms.GET("/default", readPerm, h.GetDefaultBOM)
		boms.POST("", writePerm, h.CreateBOMTemplate)
		boms.GET("/:id", readPerm, h.GetBOMTemplate)
		boms.PUT("/:id", writePerm, h.UpdateBOMTemplate)
		boms.DELETE("/:id", writePerm, h.DeleteBOMTemplate)
		boms.GET("/:id/cost-estimate", readPerm, h.GetBOMCostEstimate)
		boms.GET("/:id/lines", readPerm, h.ListBOMLines)
		boms.POST("/:id/lines", writePerm, h.CreateBOMLine)
	}

	lines := r.Group("/bom-lines")
	{
		lines.PUT("/:id", writePerm, h.UpdateBOMLine)
		lines.DELETE("/:id", writePerm, h.DeleteBOMLine)
	}
}
