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
	c *handler.StorefrontCatalogHandler,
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
		// Bootstrap route (app config & capabilities)
		v1.GET("/bootstrap", handler.Bootstrap(masterRepo, tenants))

		// Catalog routes
		v1.GET("/catalog/products", c.ListProducts)
		v1.GET("/catalog/products/:id", c.GetProduct)
		v1.GET("/catalog/categories", c.ListCategories)

		// Commerce API routes
		v1.GET("/carts/:id", handler.GetStorefrontCart)
		v1.GET("/carts/by-guest", handler.GetActiveStorefrontCartByGuest)
		v1.POST("/carts", handler.CreateStorefrontCart)
		v1.POST("/carts/:id/items", handler.AddStorefrontCartItem)
		v1.POST("/carts/:id/checkout", handler.CheckoutStorefrontCart)
		v1.GET("/orders", handler.ListStorefrontOrders)
		v1.GET("/orders/:orderNumber", handler.GetStorefrontOrder)
		v1.GET("/orders/:orderNumber/invoice", handler.GetStorefrontOrderInvoice)

		// Account (storefront key scoped; customer identity resolved by customer_id param/JWT context)
		v1.GET("/account/loyalty", handler.GetStorefrontAccountLoyalty)
	}
}
