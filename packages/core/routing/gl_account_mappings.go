package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

func RegisterGlAccountMappingRoutes(r *gin.RouterGroup, h *handler.GlAccountMappingsHandler) {
	org := r.Group("/organizations/:id", middleware.RequirePermission("accounting:access"))
	m := org.Group("/gl-account-mappings")
	{
		m.POST("", h.CreateGlAccountMapping)
		m.GET("", h.ListGlAccountMappings)
		m.PATCH("/:mappingId", h.UpdateGlAccountMapping)
		m.DELETE("/:mappingId", h.DeleteGlAccountMapping)
	}
}