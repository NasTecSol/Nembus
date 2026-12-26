package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterStorefrontManufacturingRoutes mounts the storefront Backend APIs for
// product specs, customer spec profiles and order production tracking under
// /api/storefront (API key auth + customer identity headers for account
// endpoints). No UI is served here.
func RegisterStorefrontManufacturingRoutes(
	r *gin.Engine,
	masterRepo middleware.StorefrontKeyLookup,
	tenants middleware.TenantPoolResolver,
	h *handler.StorefrontManufacturingHandler,
) {
	base := r.Group("/api/storefront")
	base.Use(middleware.StorefrontAPIKeyAuth(masterRepo, tenants))
	base.Use(func(c *gin.Context) {
		if origin := c.GetHeader("Origin"); origin != "" {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Vary", "Origin")
		}
		c.Next()
	})
	{
		base.GET("/products/:slug/specs", h.GetProductSpecs)

		base.GET("/account/spec-profiles", h.ListSpecProfiles)
		base.POST("/account/spec-profiles", h.CreateSpecProfile)
		base.PUT("/account/spec-profiles", h.UpdateSpecProfile)
		base.PUT("/account/spec-profiles/:id", h.UpdateSpecProfile)

		base.GET("/orders/:orderNumber/production", h.GetOrderProduction)
	}
}
