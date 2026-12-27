package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterStorefrontManufacturingRoutes mounts the storefront Backend APIs for
// product specs, customer spec profiles and order production tracking under
// /api/storefront/v1 (API key auth + customer identity headers for account
// endpoints). No UI is served here.
func RegisterStorefrontManufacturingRoutes(
	r *gin.Engine,
	masterRepo middleware.StorefrontKeyLookup,
	tenants middleware.TenantPoolResolver,
	h *handler.StorefrontManufacturingHandler,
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
		v1.GET("/products/:slug/specs", h.GetProductSpecs)

		v1.GET("/account/spec-profiles", h.ListSpecProfiles)
		v1.POST("/account/spec-profiles", h.CreateSpecProfile)
		v1.PUT("/account/spec-profiles", h.UpdateSpecProfile)
		v1.PUT("/account/spec-profiles/:id", h.UpdateSpecProfile)

		v1.GET("/orders/:orderNumber/production", h.GetOrderProduction)
	}
}
