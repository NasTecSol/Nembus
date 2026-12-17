package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/gin-gonic/gin"
)

func RegisterGlAccountMappingRoutes(r *gin.RouterGroup, h *handler.GlAccountMappingsHandler) {
	org := r.Group("/organizations/:orgId")
	m := org.Group("/gl-account-mappings")
	{
		m.POST("", h.CreateGlAccountMapping)
		m.GET("", h.ListGlAccountMappings)
		m.PATCH("/:id", h.UpdateGlAccountMapping)
		m.DELETE("/:id", h.DeleteGlAccountMapping)
	}
}