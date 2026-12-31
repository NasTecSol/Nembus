package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterSpecTemplateRoutes registers spec template & product spec link
// routes under an authenticated /api/v1 tenant group.
func RegisterSpecTemplateRoutes(r *gin.RouterGroup, h *handler.SpecTemplatesHandler) {
	readPerm := middleware.RequirePermission(
		"products:view", "products:access",
		"inventory:view", "inventory:access",
		"purchasing:view", "purchasing:access",
		"manufacturing:view", "manufacturing:access",
	)
	writePerm := middleware.RequirePermission(
		"products:create", "products:update",
		"inventory:create", "inventory:update",
		"purchasing:create", "purchasing:update",
		"manufacturing:create", "manufacturing:update",
	)
	st := r.Group("/spec-templates")
	{
		st.GET("", readPerm, h.ListSpecTemplates)
		st.POST("", writePerm, h.CreateSpecTemplate)
		st.GET("/:id", readPerm, h.GetSpecTemplate)
		st.PUT("/:id", writePerm, h.UpdateSpecTemplate)
		st.DELETE("/:id", writePerm, h.DeleteSpecTemplate)
	}

	links := r.Group("/products/:product_id/spec-links")
	{
		links.GET("", readPerm, h.ListProductSpecLinks)
		links.POST("", writePerm, h.CreateProductSpecLink)
		links.PUT("/:linkId", writePerm, h.UpdateProductSpecLink)
		links.DELETE("/:linkId", writePerm, h.DeleteProductSpecLink)
		links.DELETE("", writePerm, h.DeleteProductSpecLink)
	}
}
