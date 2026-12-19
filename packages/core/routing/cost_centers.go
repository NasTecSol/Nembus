package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterCostCenterRoutes(r *gin.RouterGroup, h *handler.CostCentersHandler) {
	org := r.Group("/organizations/:id", middleware.RequirePermission("accounting:access"))
	cc := org.Group("/cost-centers")
	{
		cc.POST("", middleware.RequirePermission("accounting:write"), h.CreateCostCenter)
		cc.GET("", h.ListCostCenters)
		cc.PATCH("/:costCenterId", middleware.RequirePermission("accounting:write"), h.UpdateCostCenter)
	}
}
