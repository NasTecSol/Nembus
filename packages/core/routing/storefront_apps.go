package router

import (
	"github.com/NasTecSol/nembus-core/handler"

	"github.com/gin-gonic/gin"
)

// RegisterStorefrontAppsAdminRoutes mounts storefront app key management under
// /api/admin/storefront-apps inside an authenticated tenant group.
func RegisterStorefrontAppsAdminRoutes(r *gin.RouterGroup, h *handler.StorefrontAppsHandler) {
	apps := r.Group("/admin/storefront-apps")
	{
		apps.GET("", h.List)
		apps.POST("", h.Create)
		apps.DELETE("/:id", h.Delete)
	}
}
