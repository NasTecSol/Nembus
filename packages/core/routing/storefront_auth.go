package router

import (
	"github.com/NasTecSol/nembus-core/handler"
	"github.com/NasTecSol/nembus-core/middleware"
	"github.com/gin-gonic/gin"
)

// RegisterStorefrontAuthRoutes registers the storefront customer authentication
// routes under /api/storefront/v1/auth/*.
// These routes are protected by StorefrontAPIKeyAuth middleware.
func RegisterStorefrontAuthRoutes(r *gin.Engine, masterRepo middleware.StorefrontKeyLookup, tenants middleware.TenantPoolResolver, sa *handler.StorefrontAuthHandler) {
	v1 := r.Group("/api/storefront/v1")
	v1.Use(middleware.StorefrontAPIKeyAuth(masterRepo, tenants))
	auth := v1.Group("/auth")
	{
		auth.POST("/otp/request", sa.OTPRequest)
		auth.POST("/otp/verify", sa.OTPVerify)
		auth.POST("/refresh", sa.RefreshSession)
		auth.POST("/logout", sa.Logout)
		auth.GET("/me", sa.Me)
	}

	accountH := handler.NewStorefrontAccountHandler(sa.UseCase())
	acc := v1.Group("/account/addresses")
	{
		acc.GET("", accountH.ListAddresses)
		acc.POST("", accountH.CreateAddress)
		acc.GET("/:id", accountH.GetAddress)
	}
}
