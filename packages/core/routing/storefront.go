package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterStorefrontRoutes mounts the headless storefront API under
// /api/storefront/v1 protected by StorefrontAPIKeyAuth.
func RegisterStorefrontRoutes(
	r *gin.Engine,
	masterRepo middleware.StorefrontKeyLookup,
	tenants middleware.TenantPoolResolver,
	h *handler.StorefrontCatalogHandler,
) {
	v1 := r.Group("/api/storefront/v1")
	v1.Use(middleware.StorefrontAPIKeyAuth(masterRepo, tenants))
	v1.Use(func(c *gin.Context) {
		if origin := c.GetHeader("Origin"); origin != "" {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Vary", "Origin")
		}
		c.Next()
	})
	{
		v1.GET("/catalog/products", h.ListProducts)
		v1.GET("/catalog/products/:id", h.GetProduct)
		v1.GET("/catalog/categories", h.ListCategories)
	}
}
